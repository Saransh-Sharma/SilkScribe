import base64
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch

import stage_macos as release


def encode(raw):
    return base64.b64encode(raw).decode("ascii")


class ReleaseGate(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.config = json.loads(release.CONFIG.read_text())
        self.args = self.config, release.REPOSITORY, "v" + self.config["version"]
        self.staged = self.root / "stage"
        self.archive = self.root / "macos" / "SilkScribe.app.tar.gz"
        self.archive.parent.mkdir()
        self.archive.write_bytes(b"synthetic archive")
        self.signature = self.archive.with_name(self.archive.name + ".sig")
        self.signature.write_text(encode(b"test signature"))
        (self.root / "dmg").mkdir()
        (self.root / "dmg" / "SilkScribe.dmg").write_bytes(b"synthetic installer")

    @patch("stage_macos.subprocess.run")
    def test_manifest_and_pinned_key(self, run):
        def verify(argv, check):
            self.assertTrue(check)
            self.assertEqual(argv[:3], ["minisign", "-V", "-q"])
            self.assertEqual(Path(argv[argv.index("-p") + 1]).read_bytes(),
                             base64.b64decode(self.config["plugins"]["updater"]["pubkey"]))
            self.assertEqual(Path(argv[argv.index("-x") + 1]).read_bytes(), b"test signature")
            self.assertEqual(Path(argv[-1]).read_bytes(), b"synthetic archive")
        run.side_effect = verify
        release.stage(self.root, self.staged, *self.args)
        run.assert_called_once()
        path = self.staged / "latest.json"
        data = json.loads(path.read_text())
        self.assertEqual(set(data["platforms"]), {"darwin-aarch64"})
        stem = f"SilkScribe_{self.config['version']}_aarch64"
        self.assertTrue((self.staged / (stem + ".dmg")).is_file())
        self.assertEqual(data["platforms"]["darwin-aarch64"]["url"],
                         f"{release.RELEASES}/download/{self.args[2]}/{stem}.app.tar.gz")
        for name in ["url", "signature", "version", "platform", "intel"]:
            changed = json.loads(path.read_text())
            if name == "version":
                changed["version"] = "9.9.9"
            elif name == "platform":
                del changed["platforms"]["darwin-aarch64"]
            elif name == "intel":
                changed["platforms"]["darwin-x86_64"] = changed["platforms"]["darwin-aarch64"]
            else:
                changed["platforms"]["darwin-aarch64"][name] = "incorrect"
            path.write_text(json.dumps(changed))
            with self.assertRaises(ValueError):
                release.validate(self.staged, *self.args)
            path.write_text(json.dumps(data))
        remote = self.root / "remote"
        shutil.copytree(self.staged, remote)
        release.compare(self.staged, remote, *self.args)
        next(remote.glob("*.dmg")).write_bytes(b"different installer")
        with self.assertRaises(ValueError):
            release.compare(self.staged, remote, *self.args)

    def test_unexpected_destination_version_duplicate_and_missing_assets(self):
        for repo, tag in [("another/repo", self.args[2]), (release.REPOSITORY, "v99.0.1")]:
            with self.assertRaises(ValueError):
                release.stage(self.root, self.staged, self.config, repo, tag)
        self.signature.unlink()
        with self.assertRaises(ValueError):
            release.stage(self.root, self.staged, *self.args)
        self.signature.write_text("invalid base64")
        with self.assertRaises(ValueError):
            release.check_signature(self.archive, self.config["plugins"]["updater"]["pubkey"])
        (self.archive.parent / "other.app.tar.gz").write_bytes(b"second archive")
        with self.assertRaises(ValueError):
            release.stage(self.root, self.staged, *self.args)

    @unittest.skipUnless(shutil.which("minisign"), "Real CLI runs on the release runner")
    def test_real_signature_and_changed_archive(self):
        # Exercise the actual Tauri base64 file format against a separate
        # verifier. Never read the developer's private key or log test keys.
        import os
        cli = release.CONFIG.parents[1] / "node_modules/@tauri-apps/cli/tauri.js"
        private = self.root / "disposable.key"
        env = {k: v for k, v in os.environ.items() if not k.startswith("TAURI_")}
        def signer(*args):
            subprocess.run(["bun", str(cli), "signer", *args], check=True,
                           cwd=self.root, env=env, stdout=subprocess.DEVNULL)
        signer("generate", "--ci", "-p", "test-only", "-w", str(private))
        self.signature.unlink()
        signer("sign", "-p", "test-only", "-f", str(private), str(self.archive))
        self.config["plugins"]["updater"]["pubkey"] = (self.root / "disposable.key.pub").read_text().strip()
        release.stage(self.root, self.staged, *self.args)
        next(self.staged.glob("*.app.tar.gz")).write_bytes(b"changed")
        with self.assertRaises(subprocess.CalledProcessError):
            release.validate(self.staged, *self.args)


if __name__ == "__main__":
    unittest.main()

"""Validate macOS update assets locally. This script has no network operations."""

import argparse
import base64
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

REPOSITORY = "Saransh-Sharma/SilkScribe"
RELEASES = f"https://github.com/{REPOSITORY}/releases"
CONFIG = Path(__file__).resolve().parents[2] / "src-tauri" / "tauri.conf.json"
PLATFORMS = ("darwin-aarch64", "darwin-x86_64")
MAX_BYTES = 2 * 1024**3


def require(condition, message):
    if not condition:
        raise ValueError(message)


def check_asset(path):
    require(path.is_file() and not path.is_symlink(), f"Missing release file: {path.name}")
    require(0 < path.stat().st_size < MAX_BYTES, f"Empty or oversized release file: {path.name}")


def validate_config(config, repository, tag):
    require(repository == REPOSITORY, "Unexpected release destination")
    require(re.fullmatch(r"v[0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?", tag)
            and tag == "v" + config["version"], "Expected a matching version tag")
    require(config["bundle"]["createUpdaterArtifacts"] is True, "Updater archive disabled")
    require(config["plugins"]["updater"]["endpoints"] == [f"{RELEASES}/latest/download/latest.json"],
            "Bundled updater endpoint does not match the release destination")


def check_signature(archive, public_key):
    signature = archive.with_name(archive.name + ".sig")
    check_asset(archive)
    check_asset(signature)
    require(signature.stat().st_size < 16_384, "Unexpected signature size")
    encoded = signature.read_text(encoding="ascii").strip()
    # Tauri base64-encodes both minisign files. Only trust the public key
    # shipped in the app configuration, never metadata from the archive.
    with tempfile.TemporaryDirectory() as private:
        key = Path(private) / "updater.pub"
        sig = Path(private) / "updater.minisig"
        key.write_bytes(base64.b64decode(public_key, validate=True))
        sig.write_bytes(base64.b64decode(encoded, validate=True))
        subprocess.run(["minisign", "-V", "-q", "-p", str(key), "-x", str(sig),
                        "-m", str(archive)], check=True)
    return encoded


def manifest(version, archive_name, signature):
    url = f"{RELEASES}/download/v{version}/{archive_name}"
    return {"version": version, "platforms": {
        platform: {"url": url, "signature": signature} for platform in PLATFORMS
    }}


def validate(directory, config, repository, tag):
    validate_config(config, repository, tag)
    stem = f"SilkScribe_{config['version']}_universal"
    archive = directory / (stem + ".app.tar.gz")
    expected = {archive.name, archive.name + ".sig", stem + ".dmg", "latest.json"}
    require({p.name for p in directory.iterdir()} == expected, "Unexpected asset set")
    for name in expected:
        check_asset(directory / name)
    signature = check_signature(archive, config["plugins"]["updater"]["pubkey"])
    latest = directory / "latest.json"
    require(latest.stat().st_size < 64_000, "Oversized update manifest")
    require(json.loads(latest.read_text()) == manifest(config["version"], archive.name, signature),
            "Manifest does not describe this signed universal archive")


def single_asset(directory, pattern):
    paths = [p for p in directory.glob(pattern) if not p.name.startswith("rw.")]
    require(len(paths) == 1, f"Expected exactly one {pattern} in {directory}")
    check_asset(paths[0])
    return paths[0]


def stage(bundle, directory, config, repository, tag):
    validate_config(config, repository, tag)
    archive = single_asset(bundle / "macos", "*.app.tar.gz")
    signature = archive.with_name(archive.name + ".sig")
    check_asset(signature)
    require(signature.stat().st_size < 16_384, "Unexpected signature size")
    dmg = single_asset(bundle / "dmg", "*.dmg")
    directory.mkdir()
    stem = f"SilkScribe_{config['version']}_universal"
    target = stem + ".app.tar.gz"
    for src, name in [(archive, target), (signature, target + ".sig"), (dmg, stem + ".dmg")]:
        shutil.copyfile(src, directory / name)
    latest = manifest(config["version"], target, signature.read_text(encoding="ascii").strip())
    (directory / "latest.json").write_text(json.dumps(latest, indent=2) + "\n")
    validate(directory, config, repository, tag)


def digest(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.digest()


def compare(staged, downloaded, config, repository, tag):
    validate(downloaded, config, repository, tag)
    for asset in staged.iterdir():
        require(digest(asset) == digest(downloaded / asset.name),
                f"Downloaded asset changed: {asset.name}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--repo", required=True)
    parser.add_argument("--stage", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--bundle", type=Path)
    mode.add_argument("--downloaded", type=Path)
    args = parser.parse_args()
    config = json.loads(CONFIG.read_text())
    if args.bundle:
        stage(args.bundle, args.stage, config, args.repo, args.tag)
    else:
        compare(args.stage, args.downloaded, config, args.repo, args.tag)


if __name__ == "__main__":
    main()

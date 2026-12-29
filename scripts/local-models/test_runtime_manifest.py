import importlib.util
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('package_runtime', pathlib.Path(__file__).with_name('package-runtime.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


spec = importlib.util.spec_from_file_location('verify_runtime', pathlib.Path(__file__).with_name('verify-runtime.py'))
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class RuntimeManifestTests(unittest.TestCase):
    def test_meeting_core_requires_matching_developer_id(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(verifier.subprocess, 'run') as run:
            root = pathlib.Path(directory)
            binary = root / 'MeetingCore'
            with self.assertRaisesRegex(ValueError, 'Missing'):
                verifier.verify_meeting_core(root, 'TEAM')
            binary.write_bytes(b'fake')
            binary.chmod(0o755)
            with self.assertRaisesRegex(ValueError, 'Mach-O'):
                verifier.verify_meeting_core(root, 'TEAM')
            binary.write_bytes(bytes.fromhex('cffaedfe'))
            run.return_value.stderr = 'Authority=Developer ID Application: Test\nTeamIdentifier=TEAM\n'
            report = verifier.verify_meeting_core(root, 'TEAM')
            self.assertEqual(report['verified_signatures'], 1)
            self.assertEqual(run.call_args_list[0].args[0], ['codesign', '--verify', '--strict', str(binary)])
            with self.assertRaisesRegex(ValueError, 'identity'):
                verifier.verify_meeting_core(root, 'OTHER')
            run.return_value.stderr = 'TeamIdentifier=TEAM\n'
            with self.assertRaisesRegex(ValueError, 'identity'):
                verifier.verify_meeting_core(root, 'TEAM')


    def test_dependency_bytes_and_symlinks_affect_fingerprint(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / 'worker').write_bytes(b'executable')
            (root / 'dependency').write_bytes(b'first')
            (root / 'alias').symlink_to('dependency')
            def fingerprint():
                module.write_manifest(root, 'notes')
                return json.loads((root / 'runtime-manifest.json').read_text())['sha256']
            first = fingerprint()
            self.assertEqual(first, fingerprint())
            (root / 'dependency').write_bytes(b'other')
            second = fingerprint()
            self.assertNotEqual(first, second)
            (root / 'alias').unlink()
            (root / 'alias').symlink_to('worker')
            self.assertNotEqual(second, fingerprint())


if __name__ == '__main__':
    unittest.main()

"""Smoke preparation must verify offline files and never accept unpublished packs."""
import hashlib
import json
import sys
from types import SimpleNamespace
import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('smoke', pathlib.Path(__file__).with_name('smoke.py'))
smoke = importlib.util.module_from_spec(spec)
spec.loader.exec_module(smoke)


class SmokePreparationTests(unittest.TestCase):
    def test_diarize_calls_offline_meeting_core_with_the_pinned_nemotron_pack(self):
        import json, sys
        from types import SimpleNamespace
        result = {'protocol': 1, 'result': {'turns': [
            {'start': 0, 'end': 1.2, 'speaker': 's1'},
            {'start': 0.8, 'end': 1.7, 'speaker': 's2'}]}}
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            catalog = root / 'src-tauri/resources/local-models.json'
            catalog.parent.mkdir(parents=True)
            catalog.write_text('[{"id":"nemotron-3"}]')
            (root / '.build').mkdir()
            with patch.object(smoke, 'ROOT', root), patch.object(sys, 'argv', [
                    'smoke.py','--task','diarize','--audio','fixture.wav']), \
                    patch.object(smoke, 'install', return_value='/pack') as install, \
                    patch.object(smoke.subprocess, 'run', return_value=SimpleNamespace(
                        stdout=json.dumps(result), returncode=0)) as run:
                smoke.main()
                install.assert_called_once_with({'id':'nemotron-3'},download=False)
                args, kwargs = run.call_args
                self.assertTrue(args[0][-1].endswith('/MeetingCore/MeetingCore'))
                self.assertIn('(deny network*)', args[0][-2])
                self.assertEqual(json.loads(kwargs['input'])['task'], 'nemotron')

    def test_strict_decoder_and_offline_preset_are_verified(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            catalog = root / 'src-tauri/resources/local-models.json'
            catalog.parent.mkdir(parents=True)
            catalog.write_text(json.dumps([{'id': key} for key in ['indic-flex', 'indic-flex-kv', 'nemotron-3-offline']]))
            (root / '.build').mkdir()
            result = {'lines':['test'], 'decoder':'cached', 'fallback':False,
                      'unclear_indices':[], 'truncated_indices':[]}

            def run(args, reply):
                with patch.object(smoke, 'ROOT', root), patch.object(sys, 'argv', [
                        'smoke.py', '--audio', 'fixture.wav', *args]), \
                        patch.object(smoke, 'install', side_effect=lambda p, download: '/' + p['id']), \
                        patch.object(smoke.subprocess, 'run', return_value=SimpleNamespace(
                            stdout=json.dumps({'protocol':1, 'result':reply}), returncode=0)) as worker:
                    smoke.main()
                    return json.loads(worker.call_args.kwargs['input'])

            flags = ['--task', 'flex', '--end', '10', '--cached']
            request = run(flags, result)
            self.assertEqual(request['decoder_path'], '/indic-flex-kv')
            self.assertEqual(request['model_path'], '/indic-flex')
            self.assertTrue(request['require_cached'])
            for fields in [{'fallback':True}, {'decoder':'legacy'}, {'truncated_indices':[0]}, {'unclear_indices':[0]}]:
                with self.assertRaises(SystemExit):
                    run(flags, {**result, **fields})
            checked = run(['--task', 'diarize', '--preset', 'offline', '--compute-units', 'cpuAndGPU'],
                          {'turns':[{'start':0,'end':2,'speaker':'s1'}], 'preset':'offline', 'compute_units':'cpuAndGPU'})
            self.assertEqual(checked['model_path'], '/nemotron-3-offline')

    def test_speaker_smoke_rejects_invalid_or_empty_intervals(self):
        for turns in ([], [{}], [{'speaker':'a','start':1,'end':0}],
                      [{'speaker':'b','start':0,'end':float('nan')}]):
            with self.assertRaises(ValueError):
                smoke.validate_turns({'turns':turns})

    def test_empty_unpublished_pack_is_rejected(self):
        with self.assertRaisesRegex(ValueError, 'no published artifacts'):
            smoke.install({'id': 'community-1', 'artifacts': []}, download=False)

    def test_offline_preparation_checks_hashes_without_fetching(self):
        with tempfile.TemporaryDirectory() as directory, patch.object(smoke, 'ROOT', pathlib.Path(directory)), patch.object(smoke.urllib.request, 'urlopen') as fetch:
            payload = b'valid model bytes'
            pack = {'id': 'test', 'artifacts': [{'path': 'weights.bin', 'bytes': len(payload),
                    'sha256': hashlib.sha256(payload).hexdigest(), 'url': 'https://example.invalid/weights'}]}
            with self.assertRaisesRegex(ValueError, 'Missing or corrupt'):
                smoke.install(pack, download=False)
            root = pathlib.Path(directory) / '.build/model-smoke/test'
            (root / 'weights.bin').write_bytes(payload)
            self.assertEqual(smoke.install(pack, download=False), str(root))
            (root / 'weights.bin').write_bytes(b'x' * len(payload))
            with self.assertRaisesRegex(ValueError, 'Missing or corrupt'):
                smoke.install(pack, download=False)
            fetch.assert_not_called()


if __name__ == '__main__':
    unittest.main()

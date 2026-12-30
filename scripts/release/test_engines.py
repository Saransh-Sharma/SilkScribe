import json
from pathlib import Path
import tempfile
import unittest

from engines import CATALOG, KINDS, package
from verify_size import check_app, check_size, DOWNLOAD_LIMIT


class ModularRelease(unittest.TestCase):
    def test_only_meeting_core_can_ship(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = Path(tmp)
            runtime = app / "Contents/Resources/resources/local-runtime"
            (runtime / "MeetingCore").mkdir(parents=True)
            (runtime / "MeetingCore/MeetingCore").write_bytes(b"fixture")
            check_app(app)
            (runtime / "speech-worker").mkdir()
            with self.assertRaises(ValueError):
                check_app(app)
            with self.assertRaises(ValueError):
                check_size("DMG", DOWNLOAD_LIMIT + 1, DOWNLOAD_LIMIT)

    def test_catalog_matches_workers(self):
        self.assertEqual(set(json.loads(CATALOG.read_text())), set(KINDS))

    def test_packaging_ignores_timestamps_and_rejects_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            worker = root / "notes-worker"
            worker.mkdir()
            manifest = worker / "runtime-manifest.json"
            manifest.write_text('{"kind":"notes"}')
            initial = package(root, root, "notes")
            manifest.touch()
            self.assertEqual(initial, package(root, root, "notes"))
            (worker / "link").symlink_to(manifest)
            with self.assertRaises(ValueError):
                package(root, root, "notes")

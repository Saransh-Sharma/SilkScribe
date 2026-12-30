"""Split the unchanged, notarized 1.1.1 workers into reproducible arm64 downloads."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import gzip
import json
import os
from pathlib import Path
import tarfile

from stage_macos import RELEASES, digest

KINDS = ("translation", "notes", "speech", "hinglish", "vision")
CATALOG = Path(__file__).resolve().parents[2] / "src-tauri/engines.json"
VERSION = "1.2.0"


def package(source, output, kind):
    directory = source / (kind + "-worker")
    name = f"SilkScribe-{kind}-arm64.tar.gz"
    archive = output / name
    manifest = directory / "runtime-manifest.json"
    if json.loads(manifest.read_text())["kind"] != kind:
        raise ValueError("Unexpected engine manifest")
    size = 0
    with archive.open("wb") as raw, gzip.GzipFile(
        filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=6
    ) as compressed, tarfile.open(fileobj=compressed, mode="w|") as tar:
        for path in sorted(directory.rglob("*")):
            if path.is_symlink():
                raise ValueError(f"Unexpected link in signed payload: {path}")
            if path.is_dir():
                continue
            if not path.is_file():
                raise ValueError(f"Unexpected file type: {path}")
            entry = tarfile.TarInfo(path.relative_to(directory).as_posix())
            entry.mode = 0o755 if os.access(path, os.X_OK) else 0o644
            entry.size = path.stat().st_size
            size += entry.size
            with path.open("rb") as stream:
                tar.addfile(entry, stream)
    return {
        "manifest": digest(manifest).hex(),
        "unpacked": size,
        "archive": {
            "url": f"{RELEASES}/download/v{VERSION}/{name}",
            "bytes": archive.stat().st_size,
            "sha256": digest(archive).hex(),
            "path": name,
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runtime", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--write-catalog", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        catalog = dict(zip(KINDS, pool.map(lambda k: package(args.runtime, args.output, k), KINDS)))
    if args.write_catalog:
        CATALOG.write_text(json.dumps(catalog, indent=2) + "\n")
    elif json.loads(CATALOG.read_text()) != catalog:
        raise SystemExit("Engine downloads differ from the pinned catalog")

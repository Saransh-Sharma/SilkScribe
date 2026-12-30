"""Fail the release if the DMG, updater or either installed copy grows too large."""
import argparse
from pathlib import Path

DOWNLOAD_LIMIT = 50_000_000
INSTALLED_LIMIT = 100_000_000


def check_size(name, size, limit):
    print(f"{name}: {size:,} bytes (limit {limit:,})")
    if not 0 < size <= limit:
        raise ValueError(f"{name} outside release budget")


def check_app(app):
    runtime = app / "Contents/Resources/resources/local-runtime"
    if {p.name for p in runtime.iterdir()} != {"MeetingCore"}:
        raise ValueError("Only MeetingCore may ship inside SilkScribe")
    if not (runtime / "MeetingCore/MeetingCore").is_file():
        raise ValueError("Missing MeetingCore")
    check_size(app, sum(p.stat().st_size for p in app.rglob("*") if p.is_file()), INSTALLED_LIMIT)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    parser.add_argument("downloads", nargs="*", type=Path)
    args = parser.parse_args()
    check_app(args.app)
    for asset in args.downloads:
        check_size(asset.name, asset.stat().st_size, DOWNLOAD_LIMIT)

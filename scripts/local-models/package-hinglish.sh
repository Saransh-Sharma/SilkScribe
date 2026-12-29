#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ "${1:-all}" != alternatives ]]; then
  bash scripts/local-models/build-meeting-core.sh
  uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind translation
fi
if [[ "${1:-all}" != flex ]]; then
  uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind hinglish
fi

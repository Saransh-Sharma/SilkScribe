#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../.."
scratch="$PWD/.build/core"
package=src-tauri/meeting-core
swift package --package-path "$package" --scratch-path "$scratch" resolve
# FluidAudio 0.17.4 Canary's unsigned exponent underflows for magnitudes < 1.
# Keep the bias adjustment positive. Fail if the pinned source changes.
python3 - "$scratch/checkouts/FluidAudio/Sources/FluidAudio/ASR/Canary/CanaryManager.swift" <<'PY'
from pathlib import Path
import sys
p = Path(sys.argv[1])
original = 'let e = exp - 15 + 127'
patched = 'let e = exp + (127 - 15)'
source = p.read_text()
if original in source:
    source = source.replace(original, patched)
elif patched not in source:
    sys.exit('Unexpected FluidAudio Canary source')
# Surface a missing EOS to the worker instead of committing a truncated clause.
ret = '        return generated'
check = '        if pos == s { throw NSError(domain: "SilkScribe.Flex", code: 256) }'
if check not in source:
    if source.count(ret) != 1:
        sys.exit('Unexpected Canary decoder termination')
    source = source.replace(ret, check + '\n' + ret)
if source != p.read_text():
    p.chmod(0o644)
    p.write_text(source)
PY
swift build -c release --package-path "$package" --scratch-path "$scratch" -j 4
out=src-tauri/resources/local-runtime/MeetingCore
mkdir -p "$out"
install -m 755 "$scratch/release/MeetingCore" "$out/MeetingCore"
install -m 644 "$scratch/checkouts/FluidAudio/LICENSE" "$out/FluidAudio-LICENSE"

identity="${APPLE_SIGNING_IDENTITY:--}"
if [[ "$identity" != "-" ]]; then
  codesign --force --options runtime --timestamp --sign "$identity" "$out/MeetingCore"
else
  codesign --force --sign - "$out/MeetingCore"
fi
codesign --verify --strict "$out/MeetingCore"

#!/bin/bash
# Exercise the Mac capture writer without opening any microphone or system input.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work/main.swift" "$work/check"; rmdir "$work"' EXIT
# The harness uses file-private types, keeping test hooks out of the app binary.
cat "$root/src-tauri/swift/meeting_capture.swift" > "$work/main.swift"
echo >> "$work/main.swift"
cat "$root/tests/native/meeting_capture.swift" >> "$work/main.swift"
xcrun swiftc "$work/main.swift" -o "$work/check"
"$work/check"

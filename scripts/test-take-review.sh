#!/bin/bash
# Run on a logged-in Mac. Displays a fictional nonactivating panel briefly.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work/main.swift" "$work/check"; rmdir "$work"' EXIT
cat "$root/src-tauri/swift/take_review.swift" > "$work/main.swift"
echo >> "$work/main.swift"
cat "$root/tests/native/take_review.swift" >> "$work/main.swift"
xcrun swiftc "$root/src-tauri/swift/edit_observation.swift" "$work/main.swift" -o "$work/check"
"$work/check"

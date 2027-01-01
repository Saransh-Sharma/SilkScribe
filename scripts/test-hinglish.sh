#!/bin/bash
# Replay synthetic speech offline with installed Mac voices and model packs.
# Prints the fictional phrases, their recognition and English translations.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -f "$work"/*.wav; rmdir "$work"' EXIT
base="$HOME/Library/Application Support/com.silkscribe.app"
export SILKSCRIBE_FIXTURE_DIR="$work"
export SILKSCRIBE_TEST_MODELS="${SILKSCRIBE_TEST_MODELS:-$base/local-models}"
if [[ -z "${SILKSCRIBE_TEST_TRANSLATOR:-}" ]]; then
    engines=("$base"/local-engines/translation-*/translation-worker)
    if [[ "${#engines[@]}" != 1 || ! -x "${engines[0]}" ]]; then
        echo "Set SILKSCRIBE_TEST_TRANSLATOR to the installed translation-worker." >&2
        exit 1
    fi
    export SILKSCRIBE_TEST_TRANSLATOR="${engines[0]}"
fi
export SILKSCRIBE_TEST_CASES="mix plan quiet-plan soft-plan new soft-new extra soft-mix"
say -v Lekha -o "$work/mix.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'फ्राइडे को launch नहीं करेंगे। Monday को testing के बाद करेंगे। [[slnc 1100]] Budget अभी approve नहीं हुआ है। [[slnc 1100]] मीरा कल report भेजेगी।'
say -v Lekha -o "$work/plan.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'शुक्रवार को हम launch नहीं करेंगे। [[slnc 1300]] सोमवार को testing के बाद launch करेंगे। [[slnc 1300]] बजट अभी approve नहीं हुआ है। [[slnc 1300]] मीरा कल report भेजेगी।'
say -v Lekha -o "$work/new.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'बुधवार को हम deploy नहीं करेंगे। [[slnc 1000]] आज तीन बजे review करेंगे। [[slnc 1200]] मीरा invoice approve नहीं करेगी। [[slnc 1000]] अगर client ने confirm किया तभी release करेंगे।'
say -v Lekha -o "$work/extra.wav" --file-format=WAVE --data-format=LEI16@16000 \
    'रवि कल client को email भेजेगा। [[slnc 1100]] गुरुवार को meeting नहीं होगी। [[slnc 1300]] आज budget की approval मिली है। [[slnc 1100]] अभी payment मत करो।'
for sample in plan new mix; do
    ffmpeg -loglevel error -i "$work/$sample.wav" -af 'volume=-48dB' -c:a pcm_s16le "$work/soft-$sample.wav"
done
ffmpeg -loglevel error -i "$work/plan.wav" -af 'volume=-24dB' -c:a pcm_s16le "$work/quiet-plan.wav"
cd "$root/src-tauri"
export CMAKE_POLICY_VERSION_MINIMUM=3.5
export TAURI_CONFIG='{"bundle":{"resources":[]}}'
cargo test --locked --offline --lib replay_hinglish -- --ignored --nocapture

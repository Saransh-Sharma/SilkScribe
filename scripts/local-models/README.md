# Local meeting engines

SilkScribe can turn a Hindi–English conversation into an editable English transcript, separate speakers, and draft a recap with sources. The meeting pipeline runs on your Mac. Download only the weights that match the work you want to do.

**Testing the app?** Start with [the local walkthrough](../../docs/product/local-testing.md). This guide is for building and verifying the inference components. See [validation status](IMPLEMENTATION-STATUS.md) for results and remaining limits.

## Choose a build

Use an Apple silicon Mac with macOS 15 or later, Xcode with Swift 6, stable Rust, Bun and uv. See [build prerequisites](../../BUILD.md). Run these commands from the repository root. Each creates executables under `src-tauri/resources/local-runtime/`, which is ignored by Git. Debug builds read this directory directly. Distribution builds include only MeetingCore. Quit and relaunch the development app after a worker rebuild.

| Goal                                             | Command                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Flex, Nemotron 3 and English translation         | `bash scripts/local-models/package-hinglish.sh flex`                                      |
| Add Maya and Trelis to that build                | `bash scripts/local-models/package-hinglish.sh alternatives`                              |
| All three Hindi–English paths in one command     | `bun run local:runtime:hinglish`                                                          |
| Add local notes, questions and recipe generation | `uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind notes`  |
| Add optional visual interpretation               | `bun run local:runtime:vision`                                                            |
| Add Qwen3 ASR and word alignment                 | `uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind speech` |
| Build all six components                         | `bun run local:runtime`                                                                   |

Each optional worker download includes its own Python runtime. Someone using that build does not need to install Python. A build without the workers can still use native dictation models, a private text notebook and native file transcription.

The Swift [MeetingCore package](../../src-tauri/meeting-core/Package.swift) pins FluidAudio 0.17.4. Its [build script](build-meeting-core.sh) patches an exponent conversion and surfaces decoder truncation in the local SwiftPM checkout under `.build/core`. Python workers have separate environments. In particular, Qwen ASR uses Transformers 4 while other paths use Transformers 5. The [packager](package-runtime.py) installs dependencies from hash-locked files in `src-tauri/workers/`, runs PyInstaller, signs native files inside out, checks dependency startup and writes a runtime manifest. Use `--resolve` only to review a deliberate dependency change.

## Install the model packs

In **Record meeting** or **Import audio**, choose **Hinglish · Flex** and use the download action. The base bundle pairs Flex with standard Nemotron 3 and Indic translation. Add a notes engine for summaries, questions and recipes. Check **Settings** for the optional cached decoder, alternative speech packs and shared-screen model.

The [catalog](../../src-tauri/resources/local-models.json) pins revisions, licenses, artifact sizes and SHA-256 values. These are approximate decimal **weight downloads**. See [first-use transfers](../../docs/product/engine-downloads.md) for optional engine sizes. Memory guidance in the catalog is separate. Leave space for partial downloads, model updates and the recording itself.

| Pack                            |            Download | Role                                                               |
| ------------------------------- | ------------------: | ------------------------------------------------------------------ |
| `indic-flex`                    |              698 MB | Recommended starting point for Hindi–English speech                |
| `nemotron-3`                    |              199 MB | Separates speaker turns using the fast128 preset                   |
| `indic-mt`                      |              776 MB | Translates mixed speech to English                                 |
| `indic-flex-kv`                 |              224 MB | Optional stateful decoder for Flex                                 |
| `maya`                          |             1.58 GB | Alternative speech engine                                          |
| `trelis`                        |             6.18 GB | Alternative Whisper speech engine for Hinglish                     |
| `qwen3.5-2b`                    |             1.75 GB | Smallest notes and chat pack                                       |
| `qwen3.5-9b` or `qwen3.6-27b`   | 5.98 GB or 16.08 GB | Larger notes engines                                               |
| `smolvlm`                       |              150 MB | Optional 256M, 4-bit local interpretation of a shared screen       |
| `qwen3-asr` and `qwen3-aligner` |    6.54 GB combined | Separate transcription path with alignment for supported languages |
| `nemotron-3-offline`            |              199 MB | Benchmark-only alternative to fast128                              |

Including the corresponding engines, the three base packs download **1.71 GB**, or **3.66 GB** with the 2B notes pack. The [pack installer](../../src-tauri/src/workspace/packs.rs) stages files and verifies them before activation. Meeting weights come directly from pinned Hugging Face sources. The community [Flex Core ML conversion](https://huggingface.co/simple-voice/indic-transcribe-flex-coreml) uses [Indic-Transcribe Flex](https://huggingface.co/bodhan-ai/indic-transcribe-flex). Review the Indic Open Model License, notices and the terms of each model before distributing it. The application license covers the app code.

Use `python3 scripts/local-models/meeting-packs.py` only when maintaining the catalog. It queries upstream metadata and rewrites its managed entries. Review any changes to file lists, licenses and digests. Building or using the app does not require regenerating the manifest.

## Follow a recording

1. **Capture.** Microphone and computer audio have separate tracks. The live preview uses the current dictation engine. On stop or import, the app prepares mono 16 kHz samples. An existing app-owned Float32 mix can be used directly. A 16 kHz import skips sample-rate conversion.
2. **Speakers.** MeetingCore runs Nemotron over the recording before Hindi–English recognition. [The Rust planner](../../src-tauri/src/workspace/hinglish.rs) splits overlaps into disjoint intervals and leaves ambiguous speech unlabeled. It respects capture breaks and can join quiet gaps up to 450 ms for one speaker. Individual tracks can veto a join if their speech cancels in the mix.
3. **Speech.** The Flex conversion uses a fixed Hindi mixed prompt and accepts up to 15 seconds per clip. The cached decoder isolates state per turn. A missing or incompatible cache can select the standard decoder at startup or first prediction. Strict benchmark mode rejects fallback. Maya and Trelis accept windows up to 30 seconds.
4. **English.** The worker passes raw recognition to local translation in memory. It checks literal quantities, negation, future intent, conditions and some changes from requests to assignments. The saved transcript uses English text and flags unclear passages. A person can check the audio and correct the passage. Verify names, numbers, deadlines and long stretches of English by ear.
5. **Notes.** A separate worker prepares summaries, decisions, actions and template sections in chronological steps. Citations point to transcript passages. Questionable details can be withheld for review. A valid citation cannot establish every factual claim.
6. **Optional context.** Selected-window analysis can capture participant labels, active speaker cues and shared text. Repeated evidence must agree with an unambiguous audio speaker. The app discards raw frames after analysis. Vision may yield to memory pressure while OCR continues.

The general Qwen3 ASR path has separate language and alignment rules. Explicit languages outside the alignment set can select Whisper large-v3. Automatic language detection can require that model in advance. Check [readiness](../../src-tauri/src/workspace/readiness.rs) before changing the selection UI.

## Memory, storage and recovery

- **Loading.** Installing weights is independent of loading them. The supervisor serializes inference, favors foreground dictation between eligible steps and checks whether the next model fits. It uses a cold estimate where available and records the larger of peak resident and reported device allocations. Admission allows 20% above the observed peak. These observations are specific to the local machine, model and runtime.
- **Release.** Speech stages use separate processes. The supervisor can retain one idle notes worker, up to 20 seconds after notes or 45 seconds after interactive requests with ample headroom. It shortens that interval to eight seconds below 6 GiB, and drops reuse below 3 GiB or under pressure. Thermal and swap signals can also suppress optional work. A running stage may have to finish before another process can use the same resources.
- **Recovery.** Completed native and Qwen chunks can resume from checkpoints. Qwen works in 120-second cores with overlap. A matching Hindi–English retry can reuse the saved speaker timeline. Notes checkpoint between generation steps. Changes to relevant inputs or runtime invalidate stale state. A failed notes step leaves a usable transcript available.
- **Retention.** The existing history database holds meeting records and indexes legacy voice typing. Dictation retention is independent of personal meetings and imports. After a successful recording job and a verified mix, the app removes the temporary microphone, system and normalized tracks. Interrupted jobs can use recovery tracks. Removing managed audio leaves the original imported file untouched. See [library recovery](../../docs/product/personal-library-recovery.md).

## Verify actual inference

Run `bun run test:workspace-worker` and the [native and browser checks](../../BUILD.md#verify-a-change) first. These tests alone cannot validate speech recognition. For a packaged smoke test, prepare a synthetic or consented mono 16 kHz WAV with at least ten seconds of speech. Replace the sample path below.

```sh
audio="/absolute/path/to/fixture.wav"
python3 scripts/local-models/smoke.py --task diarize --audio "$audio" --download
python3 scripts/local-models/smoke.py --task flex --audio "$audio" --end 10 --download
python3 scripts/local-models/smoke.py --task flex --cached --audio "$audio" --end 10 --download
python3 scripts/local-models/smoke.py --task notes --notes-model qwen3.5-2b --download
```

The smoke tool checks its own cache in `.build/model-smoke/`. It fetches missing artifacts only with `--download`, then runs the worker under network denial. Results, including raw text, stay in `.build/` and may print to the terminal. Keep them private. Pass `--runtime-root /path/to/SilkScribe.app/Contents/Resources/resources/local-runtime` for the embedded MeetingCore tests. For a separate notes or speech archive, extract into `<test-root>/notes-worker/` or `<test-root>/speech-worker/` respectively and pass `--runtime-root <test-root>`. Use archives verified against the signed catalog.

The Flex smoke test measures raw recognition. Use [paired qualification](QUALIFICATION.md) for translation, speaker attribution and complete notes, [human evaluation](EVALUATION.md) for factual support, and [app timing](APP-TIMING.md) for Stop through the saved notes render.

## Verify distribution builds

Development packaging defaults to ad-hoc signing. For distribution, supply `APPLE_SIGNING_IDENTITY` when building the workers and the outer app. Rebuild every changed worker before packaging. The verifier checks the app's Developer ID team, dependency file hashes, copied framework aliases, nested signatures and Python startup with networking denied. Run it on the bundled core and each extracted archive. Set `SILKSCRIBE_TEST_ENGINES` to the absolute directory holding the five release archives.

```sh
app="src-tauri/target/aarch64-apple-darwin/release/bundle/macos/SilkScribe.app"
runtime="$app/Contents/Resources/resources/local-runtime"
uv run --no-project --python 3.13 scripts/local-models/verify-runtime.py \
  "$runtime/MeetingCore" --signed-app "$app" --meeting-core \
  --output .build/MeetingCore-verification.json
(cd src-tauri && cargo test --lib signed_archives_work_offline -- --ignored --nocapture)
```

The [release workflow](../../.github/workflows/release-macos.yml) checks the size of the installed app, installer and updater separately. See the [release guide](../../docs/direct-download-release.md) for versioning and verification.

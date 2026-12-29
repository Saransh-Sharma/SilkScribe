# Local transcription workspace

Speech, translation, vision and note generation use isolated workers. The Mac app
ships the runtime. It downloads model files on demand and does not need a system
Python installation. The older Qwen3 ASR worker still needs Transformers 4.
Keep it separate from the Transformers 5 environments for Maya, Trelis and notes.

## Build the runtime

On Apple silicon with the Swift toolchain, Bun and uv, build all workers with

```sh
bun run local:runtime
```

Dependencies are hash-locked in `src-tauri/workers/requirements-*-macos-arm64.lock`.
Pass `--resolve` to the packaging script only when intentionally updating them.
The script creates relocatable PyInstaller bundles in
`src-tauri/resources/local-runtime/`, signs nested binaries inside-out, and runs
a packaged import check. These large artifacts are ignored by Git but included
by Tauri's existing `resources/**/*` packaging rule. Rebuild them when worker.py
changes. Before a release, package each worker with `--identity "Developer ID
Application: …"`; the default ad-hoc signature is development-only. Then sign
and notarize the containing app using the existing release workflow.

Do not advertise the complete runtime on Intel, Windows, Linux, or the Mac App
Store until the corresponding package and sandbox checks pass. Existing native
dictation and native file transcription are retained.

## Mixed Hindi and English

For a smaller development build, run `bash scripts/local-models/package-hinglish.sh flex`.
It builds the Swift MeetingCore executable and English translation worker. Use
`bun run local:runtime:hinglish` for Maya and Trelis as well. Use
`bun run local:runtime:vision` for SmolVLM. All three ASR choices require
macOS 15 or newer on Apple silicon. Rebuild before launching the app to copy
the workers into its resources. Set `APPLE_SIGNING_IDENTITY` for distribution.

Use **Record meeting** or **Import audio**, choose **Hinglish · Flex**, then
download missing dependencies. Expand the engine options for Maya or Trelis.
Choose a local notes model separately. Under meeting settings, connect a
[calendar](../../docs/calendar-release.md) or opt into window analysis. Screen
analysis is optional. The standard live preview stays on the dictation engine.

MeetingCore uses [FluidAudio](https://github.com/FluidInference/FluidAudio)
0.17.4. The build script fixes one unsigned exponent subtraction in the SwiftPM
scratch checkout. It does not alter global Swift packages. Flex uses
[Bodhan AI Indic-Transcribe Flex](https://huggingface.co/bodhan-ai/indic-transcribe-flex)
via [simple-voice's Core ML conversion](https://huggingface.co/simple-voice/indic-transcribe-flex-coreml).
Review the Indic Open Model License before distributing. Model weights are
downloaded directly from the pinned Hugging Face revisions. No hosted inference
is included. Run `python3 scripts/local-models/meeting-packs.py` to reproduce
the six new entries in the existing manifest. If upstream changed, review the
revision and license before updating the pin.

The conversion accepts at most 15 seconds per clip. Nemotron runs on the full
meeting, followed by bounded per-speaker clips. Simultaneous speech remains
unattributed. The optional ASR engines use 30-second windows. A separate local
translation worker processes the resulting lines in memory before storage.
Accuracy, especially for dates, names and crosstalk, needs human review.

## Publish Community-1 (legacy worker only)

The official weights are gated. There is no HF login or token field in the app.
A publisher with approved access runs:

```sh
.build/local-runtime-speech/venv/bin/python scripts/local-models/prepare-community.py .build/community-1
python3 scripts/local-models/manifest.py directory .build/community-1 community-1 \
  --base-url https://YOUR-DOWNLOAD-SERVER/community-1/PINNED-REVISION \
  --revision PINNED-REVISION --license CC-BY-4.0 \
  --name 'pyannote Community-1' --purpose speakers \
  --output .build/community-1-manifest.json
```

Upload the complete directory, preserving relative paths, then replace the
`community-1` entry in `src-tauri/resources/local-models.json` with this generated
manifest. The snapshot contains the segmentation, embedding, and pipeline
configuration; do not upload just one checkpoint. Preserve the model's license
and attribution. Validate offline pipeline loading before publishing.

Other entries already pin anonymously accessible HF model artifacts and hashes.
The MLX note weights are community conversions, and require accuracy validation
against the upstream weights before quality claims. Memory figures in the
catalog are conservative setup guidance, not benchmark results.

## Verify

```sh
bun run test:workspace-worker
CMAKE_POLICY_VERSION_MINIMUM=3.5 cargo test --manifest-path src-tauri/Cargo.toml --lib
bun run build
bun run lint
bunx playwright test
python3 scripts/local-models/smoke.py --task notes --download
python3 scripts/local-models/smoke.py --task transcribe --audio /absolute/fixture.wav --download
# After publishing and integrating the complete Community-1 manifest:
python3 scripts/local-models/smoke.py --task diarize --audio /absolute/fixture.wav --download
```

Smoke tests run the packaged executable under a macOS sandbox that denies all
network access. They download only when `--download` is explicitly supplied,
verify every artifact, and keep outputs in `.build/`.

## Storage and recovery

New tables live in the existing history database without changing the history
manager's migration version. Legacy dictations are indexed idempotently and
removed from the workspace when legacy retention removes them. Original text is
preserved. New meetings/files have independent explicit deletion.

Imports retain a managed source and normalize to 16 kHz mono incrementally.
Recordings keep microphone and computer tracks until explicit audio deletion;
interrupted captures can be recovered from those tracks. Audio deletion removes
all managed originals, normalized files, recovery tracks, and temporaries. It
never deletes the user's original imported file.

Jobs persist stage boundaries; interrupted jobs require explicit retry. Notes
failures preserve transcripts. Cancellation terminates the worker process and
leaves successful prior stages intact. Edits use revision checks, preserve timing
and original words, and mark notes stale. Renaming is per recording only.

## Remaining release acceptance checks

Community-1 requires the publisher bundle above. Test real microphone/system
capture, permission revocation, device removal, sleep, and loudspeaker echo on
hardware. Apple's voice processing is enabled for microphone capture, but echo
quality has not been certified. Validate multi-hour recordings, full-precision
versus quantized accuracy, supported-language word error and diarization error,
peak memory, and Developer ID notarized clean-machine startup. Workspace and player copy now covers all 17 locales. Structural checks pass;
native-language review is still required.

## Current validation (Apple Silicon development build)

See [implementation status](IMPLEMENTATION-STATUS.md) for current counts. Packaged
Qwen ASR/aligner, Qwen3.5-9B and Qwen3.6-27B notes pass basic inference with
network access denied. These smoke tests do not establish meeting accuracy,
quantization parity or multi-hour inference performance. Community-1 still needs
the publisher's bundle. See [evaluation instructions](EVALUATION.md) for scoring
annotated local results and recording provenance.

```sh
python3 scripts/local-models/smoke.py --task notes --notes-model qwen3.6-27b --step --download
```

Native and external inference share a lock and unload the native model before
worker stages. Qwen transcription now releases the worker and inference lock
between 120-second cores (with two seconds of overlap). Queued dictation gets
priority before the next worker starts. Waiting for the lock is cancellable.
Atomic checkpoints resume completed Qwen and native ASR chunks after a
restart, keyed to the model and language. Native jobs freeze the selected model
before processing so changing dictation settings does not mix models. A worker
must finish its current chunk before yielding. Notes checkpoint and
unload between each generation/consolidation step; diarization still holds the
lock for its whole stage. Notes checkpoints include the transcript, speaker
names, and installed model revision, so edits invalidate stale work. Local notes-worker peak-memory observations now inform admission against
current available memory, with a 20% allowance. Unmeasured first runs are labeled
as such. Observations are keyed to model installation and runtime metadata; they
are not certified reference-hardware recommendations or guaranteed bounds.

For a development app without updater credentials:

```sh
CARGO_INCREMENTAL=0 CMAKE_POLICY_VERSION_MINIMUM=3.5 bunx tauri build --debug --bundles app --no-sign --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

## Verify signed embedded runtimes

Packaging now writes `runtime-manifest.json` after signing, hashing every file
and recording symlinks. It materializes the standalone Python alias before
signing because Tauri dereferences resource symlinks. A framework-bound
signature copied to that standalone path is invalid even when the outer app
passes `codesign --deep`.

Run this for both `notes-worker` and `speech-worker` in the built app, using the
actual Developer ID team. It verifies hashes, nested signatures and dependency
startup under network denial, and produces a machine-readable report:

```sh
python3 scripts/local-models/verify-runtime.py \
  src-tauri/target/debug/bundle/macos/SilkScribe.app/Contents/Resources/resources/local-runtime/notes-worker \
  --team YOUR_TEAM_ID --offline-health --output .build/bundled-notes-runtime-verification.json
```

This is a separate release check from outer app signing, notarization and
clean-machine launch. Do not accept a package based solely on its outer signature.

The distribution build CLI automatically runs embedded runtime verification for
both worker directories when present. It derives the required team from the
signed app, requires each manifest, checks every nested signature and executes
offline health checks before accepting artifacts. Reports are saved beside the
build manifest. Legacy packages without premium runtime directories retain their
existing platform verification.

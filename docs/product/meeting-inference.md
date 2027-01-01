# From two voices to an English transcript

Try a short conversation where someone switches languages in the middle of a sentence. Include a change of plan, an amount and a named owner. Use a Hinglish model with speaker labels and open the finished transcript. Play the moment where the decision changed, correct any words or labels, then generate a recap. An import uses its own model preference. Live text during a recording comes from the dictation engine and can differ from the final transcript.

[Local walkthrough](./local-testing.md) · [Build the workers](../../scripts/local-models/README.md) · [Quiet speech and spelling](transcription-quality.md) · [Evidence and limits](./implementation-todos.md)

## Choose what to install

The full pipeline targets the direct desktop build on Apple silicon with macOS 15 or later. Meeting setup fetches missing engines from GitHub Releases and weights from Hugging Face. The table counts weights only. See [complete download sizes](engine-downloads.md) for engine sharing, storage and offline setup. The [catalog](../../src-tauri/resources/local-models.json) pins files, revisions, licenses, sizes and hashes. The [installer](../../src-tauri/src/workspace/packs.rs) downloads meeting weights directly from Hugging Face, stages partial files and checks integrity before activation. Keep space for the download, updates and the recordings themselves.

| Use | What runs | Model files only |
| --- | --- | ---: |
| Smaller Hindi-English setup | Indic-Transcribe Flex via Core ML with cached decoder, Nemotron 3 Fast128 and Indic translation | 1.90 GB together |
| Add caching to an older installation | Additional stateful decoder, used with Flex | 224 MB |
| Compare another transcript | Maya or Trelis Whisper Hinglish, reusing the speaker and translation packs | 1.58 or 6.18 GB |
| Write notes, ask questions, run recipes | Qwen3.5 2B, Qwen3.5 9B or Qwen3.6 27B via MLX | 1.75, 5.98 or 16.08 GB |
| Interpret shared visuals | SmolVLM 256M, 4-bit | 150 MB |
| Use the separate Qwen speech path | Qwen3 ASR and aligner | 6.54 GB together |

For Hindi and English speech with English output, setup considers complete installed routes in this order — Trelis, Maya and Flex. For English, it offers Parakeet v3 followed by Qwen3 ASR with its aligner. Choose Qwen3.5 2B for quick notes or 9B for more detail when enough memory is available. These are starting points. Verify the choices on your own recordings with the [private paired scorecard](../../scripts/benchmarks/README.md).

For a smaller trial with generated notes, budget **3.88 GB** for Flex, speakers, translation and the 2B notes pack including both engines. Download size measures transfer. Model memory, working buffers, other apps and meeting length all affect whether a job fits. The larger options need substantially more headroom. No comparative accuracy ranking has been established on personal meetings.

## Follow one turn

1. **Prepare audio.** The [capture path](../../src-tauri/swift/meeting_capture.swift) keeps microphone and computer audio on separate tracks. For recognition, SilkScribe can condition the authorized tracks independently and create a temporary mono 16 kHz mix. Playback keeps the original recording. A valid managed Float32 mix can be reused, and native 16 kHz material avoids resampling. The optional [live preview](../../src-tauri/src/workspace/live.rs) bounds segments and drops older queued previews if it falls behind. Preview drops do not remove audio from the saved recording.
2. **Place speakers.** [MeetingCore](../../src-tauri/meeting-core/Sources/MeetingCore/Runner.swift) runs Nemotron before mixed-language recognition. A matching retry can reuse a speaker timeline tied to the input, pack and runtime. Separate overlapping turns remain available for inspection. The recognizer processes disjoint intervals and leaves ambiguous speakers unnamed. Names are editable within a meeting.
3. **Plan clips.** The [planner](../../src-tauri/src/workspace/hinglish.rs) can join the same speaker across a quiet gap up to 450 ms. Blocks up to 20 ms must stay at or below −45 dBFS. Activity in either isolated track can veto a join. Pauses, redactions and ambiguous speaker boundaries break continuity. Longer intervals split near quiet material toward the end of a window. This Flex conversion accepts **15 seconds** per clip. Maya and Trelis accept up to 30 seconds.
4. **Recognize mixed speech.** Flex uses a fixed Hindi mixed prompt. The default [cached decoder](../../src-tauri/meeting-core/Sources/MeetingCore/CachedFlex.swift) creates fresh state for each clip. Startup or first-prediction incompatibility can fall back to standard Flex before accepting output. Strict benchmarks reject fallback. Bounded retries split truncated speech into smaller clips.
5. **Translate locally.** Raw recognition passes through local translation in memory. The saved mixed-language transcript targets English. Guards check quantities, negation, conditional language, future commitments and some request-to-assignment errors. If the translation is unclear, play the marked passage, edit it and confirm it before using it in answers. The pipeline does not preserve an intermediate Hindi-script transcript. Other paths, imported text and your own writing can retain their original language.
6. **Build the recap.** The notes worker reads eligible excerpts and reduces longer meetings in order. [Source checks](../../src-tauri/src/workspace/grounding.rs) can withhold questionable claims and point to turns for review. Correct a passage or confirm the transcript, then regenerate the affected notes. Listen to dates, ownership, numbers, English-only stretches and crosstalk. A real source can still be misinterpreted.

Qwen speech recognition has separate language and alignment requirements. Depending on the language selection, Whisper large-v3 may be required. See [readiness checks](../../src-tauri/src/workspace/readiness.rs). Nemotron 3 Fast128 remains the default for new and existing jobs without a selection. Choose Nemotron 3 Offline to compare a second local speaker model. Each pack is about 199 MB. The saved meeting retains that choice for retries, and a preset change invalidates the speaker checkpoint.

## When names can appear

With permission, the [window sampler](../../src-tauri/swift/screen_context.swift) checks a chosen Zoom, Google Meet or Teams window roughly once per second. One clear call can be selected automatically. Pick a window if the choice is ambiguous. Choose speaker identification and presentation understanding independently. Frames are discarded after local analysis by default. Timestamped text and speaker evidence can persist. Changing the window invalidates late results from the previous selection. Stopping screen analysis leaves audio running.

A visible name alone gives no speaking credit. The [matcher](../../src-tauri/src/workspace/screen.rs) checks repeated active cues against an unambiguous audio speaker. It requires at least three distinct observations separated by at least 1.5 seconds, with strong agreement by count and duration within a consistent capture context. An automatic assignment also requires the call window to match the selected audio app and process. With all computer audio, suggestions require confirmation. Microphone-only recordings, overlapping sources, paused intervals and untrusted clocks cannot supply an automatic name. Each timing check covers 400 ms of the separate audio tracks and uses the recorded timeline with pauses removed. Listen to the supporting cues before confirming or dismissing a suggestion. Manual corrections take priority. There is no cross-meeting voice enrollment.

A sharing indicator gates shared content. Local OCR supplies visible text. The optional vision worker can classify a chart, diagram, spreadsheet or demo and suggest limited visual details. Visual requests are spaced at least five seconds apart and may be skipped under pressure. Supported context can enrich associated speech. Check the actual source before quoting a figure or attributing a decision. Screen access is optional throughout.

**Saving a slide is a separate choice.** With selected slide saving enabled, one unchanged presentation crop can wait in memory. Saving rechecks the window, current slide and active recording. Only an explicit save writes that crop to this meeting’s local database. Saved slides are excluded from model prompts, search, exports and MCP. Deleting one slide keeps the extracted text. Removing screen context clears saved slides, extracted observations and unconfirmed automatic names. Manual edits and confirmed names remain, as do any earlier notes. Review those notes separately.

## What stays loaded

The [worker supervisor](../../src-tauri/src/workspace/worker.rs) and [memory policy](../../src-tauri/src/workspace/memory.rs) separate downloads from inference. Expect loading and processing stages on first use. Recording, dictation, notes and optional vision compete for the same unified memory.

| Situation | Expected behavior |
| --- | --- |
| First load | Estimate demand before starting a process. Later admissions use the larger of observed peak resident or device memory with a 20% allowance. |
| Long transcript | Reuse a speech process across its clips and release it at the end of its stage. Checkpoint supported work between stages or chunks. |
| Follow-up question | Keep at most one idle notes process, normally up to 20 seconds after notes and 45 seconds after an interactive request. |
| Tight memory | Shorten reuse to eight seconds below 6 GiB available. Below 3 GiB or under pressure, drop idle reuse. Thermal pressure or a rapid swap increase can delay optional work. |
| Little room during a run | Sustained critically low available memory can stop a worker. Keep the recording, free memory and retry. A completed transcript remains useful if notes fail. |

To compare speed, time [Stop and import separately](../../scripts/local-models/APP-TIMING.md), record peak memory and swap, and apply the [same acceptance tests](../../scripts/local-models/QUALIFICATION.md) to both outputs. A shorter diarization stage or fewer clips alone cannot establish end-to-end speed.

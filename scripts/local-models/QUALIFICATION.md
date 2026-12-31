# Paired Hindi–English worker qualification

This local benchmark runs diarization, ASR, translation and full English notes against [a scripted customer pilot](qualification-fixture.tsv). It is a synthetic regression check. Human conversations, room acoustics, capture, speaker names and end-to-end app latency need separate validation.

## Reproduce on Apple silicon

Prepare [signed workers](README.md) in `src-tauri/resources/local-runtime`, Python 3.10+, macOS voices Lekha and Rishi, ffmpeg and sufficient storage for selected packs. Review pack licences before downloading. The optional download step verifies sizes and SHA-256 values against pinned Hugging Face revisions. After installation, workers run serially in a network-denied macOS sandbox.

```sh
uv venv --python 3.13 .build/qualification/scorer
uv pip install --python .build/qualification/scorer/bin/python -r scripts/local-models/requirements-evaluation.txt
scorer=.build/qualification/scorer/bin/python
runner=scripts/local-models/qualification.py
report=scripts/local-models/score_qualification.py
"$scorer" -B -m unittest discover -s scripts/local-models -p test_qualification.py
python3 -B "$runner" --download --synthesize
"$scorer" -B "$report"
```

The commands above create the base recording and reference. Save existing results before rerunning `--synthesize` in the same directory. The default uses all three ASR engines. Each produces a separate translation, summary, decisions and action items. Workers share the exact same diarization and clip plan. Run files stay in the ignored `.build/qualification` folder. Use `--run-id NAME` on runner and scorer for independent outputs under `runs/NAME`. Named and diagnostic runs copy the base recording and reference on first use unless `--synthesize` is requested. Use a new ID for each fresh trial. Never run concurrent trials in one output directory.

| Option                               | Behavior                                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `--models flex`                      | Limit ASR engines. Accepts any unique subset of flex, maya and trelis                                                 |
| `--diagnostic`                       | Full diarization then four budget slots only. Pass to both runner and scorer                                          |
| `--synthesize --swap-voices`         | Reverse which voice speaks each script. Use a new run ID                                                              |
| `--gap-ms 450 --silence-db -45`      | Fixed planner defaults. Use zero gap for an unbridged control                                                         |
| `--cached-flex`                      | Require the pinned indic-flex-kv decoder. Fail on fallback or wrong decoder                                           |
| `--preset offline`                   | Use nemotron-3-offline instead of the default fast128 pack                                                            |
| `--compute-units cpuAndNeuralEngine` | Nemotron Core ML configuration. Other choices are all and cpuAndGPU. Core ML decides where to run within those limits |
| `--resume`                           | Verify stage manifests and reuse unchanged dependencies. Omit for fresh timing                                        |

### Rust clip plan

With the opt-in Rust test available, run the following from the repository root with model packs already installed. Keep the same ID, preset, compute units and fixture. The first command saves diarization only, leaving the full run marked incomplete. The Rust test must read that exact WAV and Nemotron response.

```sh
python3 -B "$runner" --run-id rust --models flex --diarize-only
fixture="$PWD/.build/qualification/runs/rust"
SILKSCRIBE_FIXTURE_DIR="$fixture" cargo test --manifest-path src-tauri/Cargo.toml --lib export_qualification_plan -- --ignored
python3 -B "$runner" --run-id rust --models flex --resume --plan-json "$fixture/production-clips.json"
"$scorer" -B "$report" --run-id rust
```

The importer checks WAV and full `nemotron.json` hashes, integer sample boundaries, chronology and the 15-second limit. The exported plan replaces the fixed planner. Both planners split at the five-minute scoring boundary or diagnostic edges before transcription. The resumed Rust trial is useful for accuracy. Its timing summary remains unavailable when any stage was reused.

## Scoring and scenarios

The fixture uses 20 fifteen-second slots of Hindi and English code-switching followed by the same scenario in English. Each line targets 13.6 seconds. The mixed-script synthesis text is a raw ASR reference. The app's final notes must be English. Run both voice orders because in a single recording script and speaker are confounded. Each four-slot diagnostic tests one voice only.

The fixed planner removes duplicated audio from overlapping turns and leaves ambiguous speakers unlabeled. It joins only consecutive turns with the same nonempty speaker and sufficient window space when every 320-sample block of the gap, including the final partial block, meets the RMS ceiling. It caps all clips at 15 seconds. The Rust planner additionally chooses production boundaries.

JiWER compares each half after NFC normalization, case folding, apostrophe normalization and punctuation handling that preserves signed numbers, decimals, dates and times. Script differences and paraphrases affect these lexical scores. Report raw ASR and translated English separately. Speaker-attributed WER uses one recording-wide DER mapping. Check blank, truncated and unclear flags. Review placeholders count as missing speech and stay out of the notes prompt.

For each engine, compare `MODEL-notes.json` with `MODEL.evidence.json` and the original audio. Copy `MODEL.review-template.json` to a separate `MODEL.review.json` under a review directory. Follow the [human review rubric](EVALUATION.md) and pass `--reviews DIRECTORY` to the scorer. Check the unapproved budget, Friday internal demo, conditional Monday pilot, estimate, screens, ticket and mobile deadlines. Repeated English paraphrases count once. Without judgments the report leaves factual support unmeasured.

## Timing discipline

Version 2 writes stage markers atomically after success. Resume checks requests, inputs, planner settings, pack revisions, binary and runtime-manifest hashes, upstream stage identities, responses and metrics. Changes invalidate dependent stages. The scorer checks the completed inventory and original WAV, reference and plan. Legacy runs need fresh inference. Checksums detect accidental changes and do not authenticate a maliciously rewritten run. Verify the complete packaged runtime separately before qualification.

Each trial starts fresh worker processes. This does not purge the OS file cache. The report sums one diarization, ASR, translation and notes call per engine only for complete, unreused runs with normal pressure at every sample. It excludes downloads, verification, planning and app overhead. Darwin peak RSS, memory footprint and worker device measurements are separate counters. Never sum their peaks. Three-second system pressure sampling can miss brief events.

For performance claims alternate at least five fresh baseline and candidate runs on the same machine, audio and settings. Record every trial including pressure exclusions. Compare median durations and peak memory by stage plus whole-path totals. A 10× target requires a measured ratio of at least ten on that path, alongside preserved mixed and English accuracy, speaker attribution, complete critical facts and no new contradictions. Validate [the app separately](APP-TIMING.md) on consented meetings before changing defaults.

## Recorded synthetic observations on Apple M4, 24 GiB, macOS 26.5.1

The 600-second 16 kHz mono PCM16 fixture used ffmpeg 9.1. Its SHA-256 was `6a070d46908142e305b54a7284230f5ab484d31d0ed113c8c7376cfa43faf049`. The 148 unbridged clips totaled 506.28 seconds and ranged from 0.32 to 6.96 seconds. None required a 15-second split or a search for a nearby pause.

Nemotron found two voices. The recording-wide optimal mapping gave **6.90% DER** with pyannote.metrics 4.1, zero collar and overlap included. Against 543.08 seconds of synthesized turn spans, 37.14 seconds were missed, 0.34 seconds were false alarms and no time was attributed to the wrong voice. Reference spans include pauses inside each turn, so some measured misses may be silence.

Replaying the saved turns against this PCM with the fixed planner and a −45 dBFS ceiling gave 148 calls at 0 ms, 115 at 300 ms and 75 at both 450 ms and 550 ms. The 450 ms plan processes 529.56 seconds with a longest clip of 13.58 seconds. Fewer invocations are a planning result. They establish neither wall-clock speedup nor transcription accuracy.

### Production planner and packaged workers

The Rust planner retained every sample of each original interval under its original speaker label in 75 requests, including the same 529.56 seconds of audio. A strict cached Flex probe repeated the first transcript identically when given turns A, B and A again. Repeatability checks state isolation. It cannot establish accuracy.

The [development run](IMPLEMENTATION-STATUS.md) also compared two Nemotron configurations on that recording. The following single runs include worker startup. The machine was busy and reported memory pressure. Changing both the pack and the permitted compute units prevents isolating either effect.

| Pack and allowed units | Duration |  Peak RSS |   DER |  Missed | False alarm | Wrong speaker |
| ---------------------- | -------: | --------: | ----: | ------: | ----------: | ------------: |
| fast128, all           |  53.65 s | 299.2 MiB | 6.90% | 37.14 s |      0.34 s |           0 s |
| offline, CPU and GPU   |  26.17 s | 392.1 MiB | 6.66% | 35.78 s |      0.41 s |           0 s |

The alternate pack remains benchmark-only. These durations cover diarization alone. The translation check retained a budget negation and a future commitment and withheld an incorrect Finance assignment for review. Another passage still got “support team” and “three customers” wrong without a flag. That failure matters for factual acceptance even when a transcript reads fluently.

## Compare speech paths before changing the Mac recommendation

Use [the 12 invented prompts](speech-fixture.tsv) for a first pass. Record each normally and quietly. The pause instruction is silent. Keep genuine whispers, distant speech, headset, loud and quiet participants, overlap, silence, fan, typing, and ordinary room noise separate. An attenuated copy is a diagnostic of one recording. Keep its speaker, case and repeat unchanged. Test independent voices and wording before ranking models.

Use a separate profile and fresh jobs with no reused checkpoints. Compare one device, build pair, workload and configuration pair per file. Keep build, engine versions, flags, memory pressure and energy in a separate test record. Randomize paired order. Have two bilingual reviewers check who did what, the amount and unit, time, condition, and any late negation. Resolve disagreements before scoring. A correct outcome requires verified English delivery to the intended destination. A successful paste dispatch alone is unverified. See [the timing protocol](APP-TIMING.md) for Stop and import.

Use one JSON object per attempt in a local JSON Lines file. Omit audio paths, text and personal identifiers. Use integer indices for speaker, case and repeat. Match those indices across arms. The example represents a fictional successful trial.

```json
{"arm":"baseline","workflow":"dictation","temperature":"warm","language":"mixed","scenario":"quiet","outcome":"correct","case":5,"speaker":1,"repeat":1,"duration_ms":3800,"elapsed_ms":820,"expected_facts":2,"preserved_facts":2}
```

```sh
python3 scripts/local-models/score_speech.py .build/qualification/attempts.jsonl
python3 -m unittest discover -s scripts/local-models -p test_score_speech.py
```

- Pair `baseline` and `candidate`. Use `cold` and `warm` separately. Keep 2–5 second dictation and long takes in separate files. Use `english`, `hindi`, `mixed`, or `none` for a noise control. The [scorer](score_speech.py) lists scenario and outcome values.
- Measure `elapsed_ms` from shortcut release to a correct insertion, clause end to correct live English, or Stop/import submission to rendered complete cited notes. Report verified completion within 1, 2 or 60 seconds respectively. Rejections, failures, timeouts, missed speech and withheld results remain in the denominator. Report intentional cancellations and privacy exclusions separately. The median and nearest-rank p95 use correct results only.
- Include every expected term or fact even on missed takes. Include unspoken challenge terms and false replacements. Record opening or closing word loss only for nonempty incorrect outputs. For ordinary English, record reference words and word errors including deletions. Use fact preservation and omissions for translation. Metrics require reviewer counts. Missing denominators yield null.
- Collect at least 100 short timing trials per finalist and language, rotating recordings. For each finalist run five cold and five warm 600-second meetings from Stop and from import. Inspect every outcome and unmatched pair. A paired latency difference covers only pairs with two correct results. Check regressions and independent speakers separately. This report grants no release approval.

### Check translation in the packaged app

The Python runner times workers directly. Measure the app separately with the pinned translation worker. The Rust host skips clearly English turns and sends each other distinct turn once per job. Compare an all-English fixture with a mixed meeting containing repeated lines. Verify that duplicates keep their individual times and speaker labels. A translation flag should follow every matching turn. A recognition flag should stay with the affected clip. Count a review marker as withheld.

### Compare Qwen worker reuse

For a debug build with the candidate speech worker built from [worker.py](../../src-tauri/workers/worker.py), compare the same job with `SILKSCRIBE_EXPERIMENTAL_SPEECH_REUSE` unset and set to `1`. Both variants submit the same 120-second cores with two seconds of overlap and checkpoint each completed core. Compare timestamps and words at every join. Cancel during the second core, resume and check for duplicates. Test renewed memory pressure, a different aligner revision, a new job, Hindi fallback and worker termination. The worker targets a three-second idle timeout, checked every two seconds. The pinned release worker predates the in-process weight cache. Its results cannot demonstrate that weights were reused. This trial is disabled in release builds.

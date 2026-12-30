# What you can test today

Start with a new note. Then try the [local walkthrough](./local-testing.md) in an isolated profile, import a short two-person conversation and verify one decision all the way from the audio to a cited draft. The [delivery log](./implementation-todos.md) records the build and evidence behind this assessment.

## Match the test to the build

| Environment | Useful tests | Additional requirements |
| --- | --- | --- |
| Web UI with fixtures | Navigation, editor, progress, source selection, exports and recovery states | Fixtures can simulate native responses. Use the desktop app to validate hardware, actual storage and inference. |
| Desktop app with no extra meeting workers | Private writing, library, local file and text workflows, configured dictation | Speech features still need a compatible speech model. Native platform features vary. |
| Direct Apple silicon build on macOS 15+ | Hindi-English imports and recordings, English notes, speaker separation, questions, recipes and optional visual context | Install [the selected engines and weights](engine-downloads.md) from meeting setup. Use [worker packaging](../../scripts/local-models/README.md) for source development. |
| Other targets | Test only the capabilities exposed in that build | Windows and Linux compile checks do not qualify the Apple inference path. Check [store-specific restrictions](../mac-app-store.md) independently. |

The native Mac capture implementation requires macOS 13 or later. Screen context needs macOS 14 or later. App-aware call detection needs macOS 14.2 or later. These are individual component minimums. Use the newer target above for the complete meeting pipeline.

## What works and what still needs evidence

| Area | Implemented and exercised | Outstanding qualification |
| --- | --- | --- |
| Personal Home | Blank notes, meeting links, calendar setup and recurring event preparation. A synthetic calendar and private note survived restart in the Mac app. | Provider consent, refresh, revocation, private feeds and signed system prompts with real accounts. |
| Capture and imports | Microphone and computer-audio selection, pause and resume, live preview, file transcription and pasted transcripts. Synthetic media exercised import and retry. | Long sessions, unplugging devices, sleep, echo, permission loss and low disk on real hardware. |
| Hindi-English speech | Flex, Maya and Trelis, speaker-first segmentation, local translation, uncertain-turn review and alternate transcript comparison. | Matched real recordings, code switches, long English stretches, distant microphones, amounts and negation. Known fixture errors remain. |
| Speakers and screen | Editable names, merge and undo, OCR and constrained visual interpretation. Rendered windows exercised the evidence path. | Real layouts, gallery changes, active speaker agreement, moving windows and revoked access in Zoom, Meet and Teams. |
| Recaps and drafts | English notes with citations, templates, personal enhancement, scoped questions and [53 recipes](./personal-recipes.md). Automated tests exercise the full catalog. | Human review of factuality, attribution and usefulness. Some model outputs omit details, add unsupported links or return no usable answer. |
| Personal library | Search, local dates, filing, transcript versions, private drafts, redaction, Trash and migration recovery. | Rehearse upgrades on representative copies of older libraries and verify retention over time. |
| Performance | On-demand models, memory admission, idle release, checkpoint validation and optional app timing. | Repeat paired Stop and import trials under controlled load. No tenfold speedup or subminute end-to-end claim is established. |
| Distribution | Apple silicon packaging with size limits, five separately verified signed engines and offline speech and notes smoke tests. | [Clean-machine installation and recovery](manual-end-to-end-checklist.md#installation-faults-and-app-updates), shared engine reuse and a signed app-to-app update with unchanged pins. |

## Interpret the checks

A passing worker health check confirms the executable can start. A synthetic test can reproduce a specific error. A successful end-to-end run should also preserve speakers, corrections, private writing and source support after restart. Keep these outcomes separate when reporting bugs.

[Product review](./workspace-review-and-improvement-plan.md) · [Manual acceptance](./manual-end-to-end-checklist.md) · [Build instructions](../../BUILD.md) · [Model validation](../../scripts/local-models/IMPLEMENTATION-STATUS.md)

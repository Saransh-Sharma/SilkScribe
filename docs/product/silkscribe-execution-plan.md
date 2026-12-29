# SilkScribe execution plan

[Product decisions](./silkscribe-meeting-experience.md) · [Selected Home](./silkscribe-home.html) · [Granola comparison](./granola-personal-feature-map.md) · [Calendar journeys](./calendar-onboarding.md) · [Recipe inventory](./personal-recipes.md) · [Local inference design](./meeting-inference.md)

## Build the meeting from start to finish

A person opens a calendar event, writes “Check Friday”, joins a call and starts recording. Two people switch between Hindi and English. They discuss a chart and move a deadline from Friday to Monday. The owner types a private concern. When the call ends, they get an English transcript, an editable recap and a draft that mentions Monday and excludes their private concern. They can inspect the supporting turn and the chart description even offline.

Use this as the first integrated acceptance case. Add a third speaker, an uncertain name, a paused interval, an interrupted download and a second meeting immediately afterward. The first note must retain its edits and evidence. The second must inherit no audio, speaker mappings, screenshots or chat state.

This is a proposed sequence for the existing Tauri, Rust, Swift and React app at revision `ae00353`. The first delivery target is the direct Apple Silicon build. The proposed Flex Core ML combination requires macOS 15 or newer. Detect capabilities before offering that download. Preserve existing dictation, imports and supported builds throughout. No new model performance has been measured in SilkScribe yet.

## Milestones and dependencies

| Milestone | Work items | Demonstrable outcome | What can proceed alongside it |
|---|---|---|---|
| 1. Prove feasibility | 01–03 | Run a real bilingual file through packaged local inference. Prove that window evidence is obtainable. Establish safe storage and draft boundaries. | Calendar registration, mock providers, design primitives and evaluation fixtures |
| 2. Make one usable meeting | 04–08 | From Home, write a note, record or import audio, resume after interruption and verify an English speaker turn against playback. | Calendar adapters and visual evidence experiments after the shared data contracts |
| 3. Add context | 09–12 | Prepare a calendar note, capture the chosen call, correct a speaker and see cited English notes that reflect a shared slide. | Calendar, screen analysis and editor work can use the same fictional meeting fixture |
| 4. Use the personal library | 13–16 | Find a prior decision, ask a scoped question, run all 53 recipes and review a private-safe local draft. | Recipe authoring, design polish, accessibility and migration tests |
| 5. Qualify and release | 17–18 | Pass native call, clean install, upgrade, offline, privacy, quality, recovery and performance checks. | Run the regression suite on each earlier change |

**Critical sequence.** Validate the actual models before committing to a default. Establish meeting identity and privacy rules before connecting a calendar or generating drafts. Establish a common audio clock before correlating screenshots and turns. Require reliable citations before enabling chat across notes. Keep unverified capabilities individually disabled until they pass their own checks.

### Integration order and fallback paths

| Work can start | Depends on | If the dependency slips |
|---|---|---|
| 01, then 02 and 03 in parallel | Reproducible baseline and safe fixtures | Use synthetic inputs for contracts. Keep real accuracy and native checks outstanding. |
| 04 and 09 | 03 for identity and persistence | Build all calendar states against a fake provider. Ship no unregistered sign-in flow. |
| 05 and 06 | 02 for adapter constraints and 03 for job ownership | Validate installer and session failures with a fixture worker. Never mark mock performance as native. |
| 07, then 08 | 04–06 and an offline speech path | Keep the existing transcription path accessible. Never label its output as a new model’s result. |
| 10 | 04, 07 and 09 | Start with a manually created occurrence or Mac calendar. Complete prior-meeting briefs when 14 lands. |
| 11 | Screen feasibility from 02, job scheduling from 06, timing and turns from 07–08 | Continue audio-only processing. Show which evidence was unavailable and retain numbered speakers. |
| 12 | 03, 04 and 08 | Use spoken evidence first. Add screen citations once 11 passes. Keep the user's own note available if generation fails. |
| 13 and 14 | 03 and 04 for personal organization, 12 for cited answers | Allow local text search immediately. Clearly disable generation if the text model cannot run. |
| 15 and 16 | 03 for audience checks, 12–14 for evidence and scope | Build recipe browsing and editing with fictional examples first. Keep drafts unavailable until privacy tests pass. |
| 17 and 18 | Every applicable integration above | Run checks continuously. A partial test build must list missing capabilities and cannot count as completion of this plan. |

### First engineering handoff

1. Start with an annotated sample, an offline test directory and a repeatable baseline report. Record the current dictation latency and test outcomes. Add a fake clock and a fixture provider before relying on calendar services.
2. For that same input capture the speaker intervals, bounded clip plan, English turns, memory trace and an English note with source IDs. Use a consented test call for native window checks. Preserve only sanitized test evidence.
3. Review the trace before splitting work further. If translation loses negation, test the same ASR text against the approved local notes model as a comparison. If the tiny vision model invents chart values, retain OCR and demand corroboration. Do not mask either failure with a larger download or a remote model.
4. Land the smallest end-to-end path with a writable draft, one recording, a usable final turn, a source jump and a safe local follow-up. Add optional providers and the remaining catalog against that same path. Keep this demo running in every milestone.

## Ownership and persistent data

Keep one local source of truth. The React window can close, crash or reload while the Rust process records and finishes work. UI remounts must never restart capture or a model job.

| Owner | Extend | Responsibility |
|---|---|---|
| React | [Workspace](../../src/components/workspace/Workspace.tsx), [editor](../../src/components/workspace/UserNotes.tsx), [API](../../src/components/workspace/api.ts) | Navigation, visible scope, editor selection, accessible progress, draft comparisons and recovery. Use versioned backend snapshots after reconnect. |
| Rust | [Workspace queue](../../src-tauri/src/workspace/mod.rs), [commands](../../src-tauri/src/workspace/commands.rs), [types](../../src-tauri/src/workspace/types.rs) | Validate every operation, own document and job revisions, schedule resources, enforce audience boundaries, decide what can be stored and exported. |
| SQLite | [Store](../../src-tauri/src/workspace/store.rs), [save queue](../../src/components/workspace/saveQueue.ts) | Durable drafts, occurrences, transcript revisions, evidence references, run checkpoints, local search and recipe versions. Keep audio in managed files. |
| Swift | [Meeting capture](../../src-tauri/swift/meeting_capture.swift), [calendar](../../src-tauri/swift/calendar.swift), [bridge build](../../src-tauri/build.rs) | Audio and host time, selected-window capture, Vision OCR, EventKit, native runtime integration and permission state. |
| Local workers | [Worker supervisor](../../src-tauri/src/workspace/worker.rs), [Python worker](../../src-tauri/workers/worker.py), [runtime packaging](../../scripts/local-models/package-runtime.py) | Bounded, cancellable inference sessions. Only the required model and scoped inputs enter a worker. No web access or autonomous tools. |

### Data contracts to settle in the first migrations

- **Meeting and occurrence.** Keep the existing document ID. Add an optional stable occurrence link and a separate series link. Allow preparation without an audio path. Record capture parts, clock offsets and revisions. Starting a recording for an existing draft must claim the same document atomically.
- **Sources.** Give every final turn an ID, start/end sample, speaker ID, English text, revision and uncertainty flags. Store manual corrections separately from generated English. Record screen evidence as a timestamp range, type, English excerpt or description, confidence and capture source. No frame column or thumbnail cache.
- **People.** Keep calendar invitees, visible attendees, speech clusters and confirmed contacts distinct. Store proposed names with references to observations. Store manual overrides separately. A contact can link notes across meetings. A voice cluster cannot.
- **Notes.** Add stable block IDs, nesting, ordering, origin, audience, revision and source references. Distinguish user writing, generated personal recap, supported meeting facts and local drafts for others. Cache invalidation must follow the cited revision. A personal edit cannot silently become a public source.
- **Library.** Add folder membership, series rules, contact links, search records, private chat threads with explicit scope, template sections, versioned recipes, favorites, runs and local review drafts. Index only eligible English content. Keep originals and derived text out of the wrong audience.
- **Jobs.** Store a unique run ID, document revision, input fingerprint, selected model revisions, stage, cursor, attempt, cancellation state, progress sequence and resumable error. Protect completed results from delayed writes by an older run. Treat one-shot draft generation differently from a persistent capture job.

Migrate additively. Back up the pre-upgrade database using a consistent SQLite snapshot. Run migrations against empty, existing, interrupted and partially imported libraries. Make a second launch a no-op. Keep legacy fields readable, preserve source files and record upgrade failures without printing meeting contents. Test rollback with a copy before enabling writes to the new schema.

## Ordered implementation backlog

Each item ends with an independently reviewable result. The checkboxes track implementation. The [verification log](./implementation-todos.md) separates completed code and local checks from hardware, account and distribution qualification.

### Milestone 1 · Prove feasibility

- [ ] **01. Establish baselines and fixtures.** Record the existing build, test results and cold/warm metrics on a representative Mac. Start provider registration and consent review early. Prepare consented bilingual audio, manually reviewed English references, synthetic calendars, fake private facts, and synthetic window sequences for each platform. Keep real meeting data outside the repository. Review the [existing acceptance status](./workspace-implementation-status.md) with a fresh run.

  **Exit test.** Reproduce current dictation, preview, file import, speaker edits, export and failed-job recovery. Record failures separately from regressions. Each annotated case has provenance, expected timing, language mix and intended speakers.

- [ ] **02. Prove the riskiest paths with packaged binaries.** On the same 10-minute input, run Nemotron, Flex, local translation and a short English recap. Probe Maya and Trelis with the same clips. Try one changed slide, chart and demo using a tiny local model. Inspect active-speaker cues in Zoom, Meet and Teams with screen recording permission. Measure memory before load, during work and after release.

  **Exit test.** Disconnect the network after installation and repeat in a signed development bundle without a developer cache. Report unsupported devices, missing operators, output errors, latency, disk space and peak memory. A silent model swap, a hosted inference request or a fabricated visual claim blocks that path. Use the [inference gates](./meeting-inference.md) to decide what needs another pass.

- [x] **03. Introduce the storage and privacy contracts.** Extend document decoding, migrations, typed commands and generated bindings. Build a single source selector for personal notes, private chat, citations and drafts for others. Put the audience check before retrieval, excerpt expansion, prompts, cache lookup and export serialization. Retain the existing self-export separately.

  **Exit test.** Put a unique private thought in typed notes, a paraphrase in the personal recap and a conflicting fact in another meeting. Verify none can be retrieved by a draft for others. Confirm a spoken fact independently supported by the target meeting remains available. Test the worker request as well as the result.

### Milestone 2 · Make one usable meeting

- [x] **04. Build the personal shell and durable editor.** Follow the [Home reference](./silkscribe-home.html). Use a quiet sidebar, narrow reading column, day groups, small avatars, a bottom chat composer and accessible keyboard navigation. Add Home, Chat, My notes, Voice typing, folders, Recipes, People, Companies, Trash and Settings. Keep unfinished destinations behind capability checks. Preserve global dictation shortcuts, history, dictionary and styling.

  **Exit test.** On a clean profile, New note works without calendar access or installed models. On upgrade, existing notes and dictations remain available. Rapid dictation never crowds Home. Switching between calendar draft, capture and review preserves selection, undo, scroll and unsaved edits.

- [x] **05. Deliver model setup and progress.** Extend [packs](../../src-tauri/src/workspace/packs.rs), [readiness](../../src-tauri/src/workspace/readiness.rs) and [progress](../../src/components/workspace/progress.ts). Make a dependency list for each action. Show missing bytes, source, license, platform, available disk space, optional components and current model. Support resume, verify, repair, remove and retry. Keep new meeting and import preferences independent.

  **Exit test.** A fresh user installs the recommended path directly from Hugging Face. Interrupt a download, corrupt a file, remove a dependency and retry. Never download Maya, Trelis or the larger notes model just because the user visited Settings.

- [x] **06. Replace repeated process startup with controlled reuse.** Implement the [resource policy](./meeting-inference.md) in Rust. Add a versioned worker session, one shared load per model, a finite work queue, cancellation, memory pressure handling and explicit release. Preserve the established path for engines that do not implement the session protocol.

  **Exit test.** A 100-turn meeting loads each consecutive stage once while memory permits. Dictation works during imports and meeting finalization. Critical pressure interrupts optional work, releases memory and preserves the last valid checkpoint. A second meeting cannot read the first meeting's context.

- [x] **07. Wire capture and imports to final English turns.** Reuse [live preview](../../src-tauri/src/workspace/live.rs), [capture recovery](../../src-tauri/src/workspace/capture.rs), [native decoding](../../src-tauri/src/workspace/decode.rs) and the existing batch import receipts. Add diarization-first processing for the three new engines. Allow audio-only meetings, microphone plus system audio and imported files. Keep supplied names and timestamps in pasted or imported transcripts. Avoid running speech models on text.

  **Exit test.** Compare uninterrupted and resumed jobs for the same recording. Validate pauses, overlap, long monologues, failed translation and missing models. No final turn leaks a private intermediate script, changes recording time or duplicates a neighboring phrase. Existing import choices remain intact.

- [x] **08. Ship an internal audio-only review path.** Reuse [Transcript](../../src/components/workspace/Transcript.tsx) for time navigation, playback, find, bulk speaker edits, merge, split, naming, undo and corrections. Add Botijo IDs scoped to this meeting. Let users retry finalization with a different installed engine as a candidate version. Keep corrections and show any unmatched edits before applying.

  **Exit test.** On the first demo, correct Speaker 2, undo a merge and retry partway through a long import. The right name, avatar, text and citations must survive relaunch. A meeting without a camera or screen permission is fully usable.

### Milestone 3 · Add context

- [x] **09. Implement calendar onboarding.** Follow the [calendar specification](./calendar-onboarding.md). Start with fake providers and EventKit, then add Google and Microsoft desktop sign-in, calendar selection, one-time .ics import and private subscriptions. Reuse the same flow after onboarding. Keep provider tokens in Keychain. Use read-only accounts. No sign-in is required for local notes.

  **Exit test.** Confirm Skip, offline start, wrong account, browser cancellation, blocked consent, denied EventKit, multiple accounts, bad feed, expired refresh, reconnect and removal. No other provider loses access when one fails.

- [x] **10. Unify reminders, preparation and recording.** Merge calendar and call detection into one occurrence-aware coordinator. Implement Today, next day, Join, Open note, Start recording, Snooze, mute series and quick attachment of an unscheduled call. Generate a requested pre-meeting brief from related local history. Keep titles private in alerts by default. Do not record automatically from an invitation.

  **Exit test.** A moved recurring event appears through three sources and triggers one reminder. A real simultaneous meeting triggers a chooser. Joining a call opens the prepared document. Starting the next call while the previous one finalizes leaves both documents intact.

- [x] **11. Add window context and speaker attribution.** Implement the [capture rules](./meeting-inference.md). Build a source picker with clear permissions, a visible indicator, pause, stop and switch controls. Analyze only the selected surface, timestamp observations against the audio clock and discard frames. Keep per-platform detection rules testable independently. Provide an evidence popover and one-step correction.

  **Exit test.** Verify all three platforms in gallery, speaker, presentation and browser-tab changes. Weak evidence leaves a number. No full-desktop fallback, hidden capture after pause, leaked screenshot, speaker carryover or inferred name from an invitation alone.

- [x] **12. Turn evidence into an editable English note.** Keep My notes, Enhanced and Transcript on the same document. Support Markdown shortcuts, nested bullets, tasks, pasted attachments, templates, custom sections, inline editing, date and folder controls. Preserve the distinction between personal text and generated text. Cite spoken claims and relevant screen changes separately. Show the source on keyboard focus or hover. Replace a section only after comparison, with Undo and Reapply.

  **Exit test.** The deadline example shows the final decision and the earlier slide with separate timestamps. Changing an underlying turn marks the result stale. Regenerating one section preserves unrelated edits. Failure of notes or vision leaves the transcript accessible. A user without a notes model can still type, correct and search.

### Milestone 4 · Use the personal library

- [x] **13. Build personal organization and retrieval.** Extend SQLite search, notes in multiple folders, recurring rules, people and company filters, date range, bulk move, recoverable trash and recent items. Keep command search separate from chat. Include imports. Exclude dictations from the meeting corpus by default. Apply the selected scope before ranking candidates and expanding neighbors.

  **Exit test.** Search a unique phrase from a folder, person, date and imported file. Repeat after removing membership and moving a note to Trash. Same-name people remain separable. A result returns to the exact passage. Large libraries page without loading all document bodies.

- [x] **14. Build cited chat and meeting preparation.** Replace isolated panels with a persistent composer and private threads. Show source selections as removable labels. Support current meeting, selected notes, folder, person, company and whole meeting library. Scope a live question to the preview available at request time. Save the answer's source revisions. For broad questions, summarize bounded groups and combine evidence without silently dropping older notes.

  **Exit test.** Compare a single call with the full week. The answer lists the meetings considered and links claims to their sources. A request with no evidence explains the gap. Canceling a long answer leaves the note editable. A request to revise one bullet touches only that bullet.

- [x] **15. Deliver the complete personal recipe experience.** Build [Discover, My recipes and the 53-item catalog](./personal-recipes.md). Start with one example from each stage and one private-safe draft. Then complete all categories, six featured entries, favorites, recent items, search aliases, grid/list, detail, Try, Add, Remix, Create, Test and Regenerate. Keep existing built-ins available. Record prompt provenance and compare expected behavior against expanded reference prompts during implementation.

  **Exit test.** Confirm 53 distinct entries and 67 placements. Run at least one supported and one missing-evidence scenario per entry. Test crossed scopes, multi-meeting input beyond the current cap, personal copies surviving catalog updates, and draft-only behavior from both built-in and remixed instructions.

- [x] **16. Finish the review and export path.** Email, calendar invitations, tickets and similar recipes produce editable local drafts. Never send, open a composer or create an item externally. Separate “Copy draft” from “Export personal archive”. Review exact text, keep supporting citations local unless intentionally included and keep export formats compatible. Invalidate previews when the selected evidence changes.

  **Exit test.** Repeat the private-thought case for direct draft creation, follow-ups, retries, template changes, copied text, saved drafts and multi-meeting summaries. Assert no remote writes, outbound composer actions or private-only facts. Verify that a private archive is explicitly labeled and remains local.

### Milestone 5 · Qualify and release

- [x] **17. Complete interaction details, deletion and accessibility.** Add Ruido cues through one native playback path. Suppress them during calls and ensure the mic never captures them. Respect mute, custom settings, selected output, appearance and Reduce Motion. Complete keyboard and VoiceOver navigation. Preserve existing localization while keeping generated meeting output in English. Implement the reviewed retention and redaction defaults below.

  **Exit test.** Test 200% zoom, narrow windows, long names, dark mode, keyboard-only onboarding, silent calls, headphones, input loss, low disk, hidden windows, sleep, crash and recovery. Verify no generated avatar or sound needs a network connection.

- [ ] **18. Qualify the complete app.** Build and sign workers, verify nested binaries and model manifests, package the app, and run on clean machines with and without network access. Exercise one fresh install and one upgrade with an existing library. Compare each result against the baseline and resolve regressions before enabling the relevant feature by default.

  **Exit test.** Attach the evidence listed below, including measured failures and unsupported configurations. Verify release rollback without deleting notes, models or unfinished work. Keep production distribution separate from approval to implement.

## Audio, deletion and recovery proposals

The existing [Swift recording path](../../src-tauri/swift/meeting_capture.swift) creates separate microphone, system and mixed files. [Preparation](../../src-tauri/src/workspace/mod.rs) can create a fourth normalized file. At 16,000 mono samples per second and four bytes per sample, a full hour is about 230 MB per track or 922 MB for four full-length copies. This is a format estimate. Actual file sizes depend on the sources and duration.

1. Track disk capacity separately from model memory. Warn before starting a long recording if capacity is low. Preserve the capture and explain recovery on disk exhaustion.
2. Keep the recovery tracks until the mix, final transcript and speaker work have passed integrity checks. After durable completion keep one verified playback source by default. Remove scratch copies only after confirming playback and retry can use the retained file. Never remove the user's source import.
3. Preserve current manual retention on upgrade. Offer automatic expiry for new captures and a Keep audio override. If audio is gone, allow transcript navigation and explain why Play and rerunning audio stages are unavailable. Deleting audio leaves supported text intact.
4. Distinguish fixing wording from permanent redaction. For redaction show the affected time range, speakers, overlap, derived notes, saved answers, search entries and audio. Require confirmation before the destructive edit. Mask the interval in managed playback without moving subsequent timestamps. Purge or invalidate source excerpts, screen evidence, indexes, checkpoints and affected generated drafts. Flag independently written text for review.
5. Journal destructive operations. On interruption, block access to the affected material until cleanup resumes. Prevent undo, restoration from Trash, reprocessing or a stale cache from reviving deleted content. Explain that SilkScribe cannot remove external originals, system backups or prior exports. Never claim forensic erasure.

## Evidence required to release

| Area | Evidence to attach | Block release if |
|---|---|---|
| Existing behavior | Before and after builds, tests, fixture snapshots, startup and dictation timings | Lost notes, broken imports or regression in capture reliability |
| Speech and translation | Paired results from all three models, turn timing, language slices, human English review and corrected examples | Critical reversals of decisions, owners, negation or dates on the release set, or raw intermediate script in final output |
| Speaker and screen | Labeled calls for each platform, false-name counts, attribution coverage, overlap and screen claim review | Confident false name on a required fixture, capture outside selection or unsupported factual chart claims |
| Memory and UX | Time-series traces for cold/warm loads, pressure, two consecutive meetings, dictation and one long batch | Repeated model loads per turn, dropped capture audio, unbounded queue or unreleased idle worker |
| Privacy | Inspected prompts, storage audit, offline runs, provider traffic audit, deletion/recovery tests | Private content in a draft, unauthorized network traffic, a saved frame or revived redaction |
| Product | Walkthrough of every onboarding branch, template changes, chat scope, recipe coverage and accessible navigation | A calendar or model failure prevents local writing, or a recipe performs an external action |
| Packaging | Clean install and upgrade reports, permissions, artifact checks, notices, signing and rollback rehearsal | An unsupported dependency, absent attribution, broken provider callback or reliance on a development environment |

### Repeatable verification

Run these from the SilkScribe checkout during implementation. Compare the baseline and candidate using the same dependencies and fixtures. Add native Swift tests and provider mocks as those targets are introduced. The existing [evaluation procedure](../../scripts/local-models/EVALUATION.md) defines how to distinguish a smoke run from a quality result.

```sh
bun run build
bun run lint
bun run check:translations
bun run test:unit
bun run test:playwright
bun run test:workspace-worker
cargo test --manifest-path src-tauri/Cargo.toml
python3 -m unittest discover -s scripts/local-models -p 'test_*.py'
```

For signed candidates, follow the [local runtime instructions](../../scripts/local-models/README.md) with the new runtime targets added. Report each platform, OS, memory tier, model revision, corpus revision, configuration, result and known gap. Never use built-in mock results as proof of native or packaged behavior.

### Rollout and rollback

Enable the new shell, calendar providers, meeting pipeline, screen analysis and recipe library independently in development. Start with fictional fixtures, then consented local recordings, then a signed clean-machine candidate. Disable only the affected feature if a runtime or provider fails qualification. Keep drafts readable and pending work retryable. Do not silently send inference elsewhere, change models or run old code against an incompatible database. Keep signed last-known-good packages and document the restore path before distribution.

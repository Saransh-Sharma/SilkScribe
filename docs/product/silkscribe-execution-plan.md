# Building and maintaining personal meetings

A SilkScribe meeting is one local document. You can start it before a call, leave it as private writing, or add audio and return later to check a decision against its source. This guide maps that experience to the implementation and the release checks that protect it.

[Try the product](./local-testing.md) · [Feature guide](./personal-feature-map.md) · [Delivery log](./implementation-todos.md) · [Release checks](./manual-end-to-end-checklist.md)

## Follow the document through the app

| Moment | Implementation | What must survive |
| --- | --- | --- |
| Open Home | [Workspace](../../src/components/workspace/Workspace.tsx), [personal views](../../src/components/workspace/Personal.tsx) and [calendar setup](./calendar-onboarding.md) | The personal library works without sign-in. A recurring event opens the right occurrence. Starting capture remains a separate choice. |
| Write before recording | [Editor](../../src/components/workspace/UserNotes.tsx), [save queue](../../src/components/workspace/saveQueue.ts), [blocks](../../src-tauri/src/workspace/blocks.rs) | Preserve drafts across navigation. Detect conflicting revisions. Keep the original writing when enhancing a recap. |
| Record or import | [Capture](../../src-tauri/src/workspace/capture.rs), [decode](../../src-tauri/src/workspace/decode.rs), [live text](../../src-tauri/src/workspace/live.rs) | Preserve actual timing, pauses and playable media. A file import can run without microphone access. Text without timing cannot acquire invented timestamps. |
| Inspect a call window | [Screen evidence](../../src-tauri/src/workspace/screen.rs) | Stop sample collection on permission loss. Reject stale window results. Retain evidence without building a screenshot archive. |
| Process audio | [Job coordinator](../../src-tauri/src/workspace/mod.rs), [worker supervision](../../src-tauri/src/workspace/worker.rs), [checkpoints](../../src-tauri/src/workspace/checkpoint.rs) | Bind progress and output to the active attempt. Use the selected meeting or import engine. Expose a recoverable failure if a dependency is missing. |
| Review a result | [Transcript versions](../../src-tauri/src/workspace/versions.rs), [citation UI](../../src/components/workspace/NoteCitations.tsx), [templates](../../src-tauri/src/workspace/templates.rs) | Protect manual changes when comparing another pass. A saved source excerpt keeps its original revision. Changed text can make notes stale. |
| Find and reuse | [Library](../../src-tauri/src/workspace/library.rs), [series](../../src-tauri/src/workspace/meeting_series.rs), [recipes](../../src-tauri/src/workspace/recipes.rs) | Keep scope explicit across dates, people, folders and selected meetings. Exclude Trash. A draft can be inspected before copying. |
| Export or remove | [Export renderer](../../src-tauri/src/workspace/export.rs), [privacy operations](../../src-tauri/src/workspace/privacy.rs), [upgrade snapshot](../../src-tauri/src/workspace/snapshot.rs) | Recheck preview content on write. Invalidate stale derivatives on redaction. Keep managed media deletion separate from deleting the meeting. |

## Trace a job that needs attention

1. Open the meeting and check the recording, source, engine and stage. A paused recording can resume. Save-only retains work for later processing. The live preview is provisional.
2. Check [model readiness](../../src-tauri/src/workspace/readiness.rs). A downloaded model still needs its executable and matching dependencies. Verify the packaged runtime if an installed pack cannot start.
3. Follow preparation, speaker separation when required, transcription and optional notes. The [progress UI](../../src/components/workspace/WorkProgress.tsx) interprets native progress. Keep retry, cancel and interrupted-job handling tied to the active attempt. Do not let late updates overwrite a newer result.
4. On retry, reuse only checkpoints with matching inputs. Mixed-language speech can reuse speaker turns. Intermediate untranslated text remains transient. A notes failure can leave a complete transcript ready for review.
5. For a disputed claim, inspect the cited excerpt and its timestamp. Compare the current text to earlier revisions, correct the transcript or speaker, and regenerate the relevant section. Verify undo and reopen behavior. See [the inference guide](./meeting-inference.md).

## Test privacy at the boundaries

Use fictional details that occur in only one source. Put one fact in audio, a second in the private notebook and a third in an unrelated meeting. Run a transcript-based recipe. Check both the prose and every citation. Repeat a question with private text explicitly included. Check a fresh archive preview, then opt into Notes and compare. A private idea can appear in enhanced personal notes or an archive you explicitly select. Review the complete output before copying.

Repeat after editing, redacting and moving a meeting to Trash. Check search results, drafts, cached versions and excerpts after restart. Test permanent deletion only in a disposable profile. Copies already exported or passed to another app are outside library retention. See [archive fields](./transcript-export-schema.md) and [recovery](./personal-library-recovery.md).

## Prepare a release

1. Run the [development walkthrough](./local-testing.md) in an isolated profile. Record the app revision and which workers are present.
2. Run [paired inference trials](../../scripts/local-models/QUALIFICATION.md) and [app timings](../../scripts/local-models/APP-TIMING.md). Compare the same inputs, pressure conditions and models. Retain failed runs.
3. Exercise [calendar authorization](../calendar-release.md), real calls and [manual acceptance](./manual-end-to-end-checklist.md) on the intended hardware. Keep private content out of logs and screenshots.
4. Follow [direct distribution](../direct-download-release.md) and evaluate [store constraints](../mac-app-store.md) independently. Only claim features included and tested in that package.
5. Record results and remaining limitations in the [delivery log](./implementation-todos.md). Carry the evidence into the [release assessment](./workspace-implementation-status.md).

# Personal meetings quality review

Use the [local walkthrough](./local-testing.md) for a first run and the [implementation status](./workspace-implementation-status.md) to check what your build supports. This review focuses on cases where a plausible-looking result can be wrong. Record actual outcomes in a private test log. Keep the [delivery log](./implementation-todos.md) for evidence that is safe to share.

## First priority — trust the record

| Risk | Exercise | Evidence to collect |
| --- | --- | --- |
| A recording stops unexpectedly | Pause, resume, change an input, interrupt processing and restart. Retry from Needs attention. | The original meeting remains playable where media was saved. Timing and pause boundaries survive. No duplicate appears. |
| A translation changes a commitment | Include a rejected budget, a conditional deadline and a request directed to someone else. Switch languages mid-sentence and include a long English passage. | Compare audio to text, review markers, notes and the resulting email. Count missing facts separately from invented ones. |
| The wrong speaker gets credit | Include overlap, a quiet participant and two similar names. Change the call layout and switch windows. Correct a speaker manually. | Compare anonymous labels, automatic names and manual changes separately. An uncertain speaker can remain unnamed. |
| An old source changes meaning | Replace a transcript line after generating a recap. Compare a second model, apply a change elsewhere and undo it. | The edited line survives. The saved citation retains its source wording and the document indicates stale notes. |
| Private context escapes | Place a unique test phrase only in private writing. Ask with and without private text, run a recipe and reopen export. | Inspect the text and source excerpts. Check that Notes resets and a changed preview must be reviewed again. |
| Removed content resurfaces | Redact a passage in a disposable profile. Restart, search, retry a stale edit and export again. | Check transcript versions, derived notes, images, speaker cues and managed audio. Inspect separately written private text and external copies independently. |

## Second priority — make daily use predictable

- **A week of recurring calls.** Add a calendar, reschedule one occurrence, cancel another and disconnect. Follow both Home and the reminder into the correct prep note. Check time zones, folder rules and existing writing.
- **A long-running library.** Search for a short non-Latin term and a longer phrase. Filter by date and person before selecting multiple meetings. Move one to Trash. Verify source scope and ordering in a weekly recap.
- **A distracted writer.** Type during capture, switch meetings quickly, paste a supported image, reopen, and resolve a conflicting edit. Use the keyboard and VoiceOver. The next meeting must never receive the previous draft.
- **A busy Mac.** Compare first load, follow-up, idle restart and competing dictation. Record delays visible in the UI, whether optional vision yields, and how much memory is returned. An explicit retry or smaller model is preferable to an unexplained stall.

## Decide whether an optimization is worth shipping

Keep the same machine, build, recording, reference annotations and template across trials. Vary one engine, decoder or scheduling choice at a time. Measure cold and warm Stop and import separately. Record complete runs, failures, elapsed time, peak memory, swap changes, unresolved review items and factual errors. Check the slowest cases by hand.

A quicker diarizer may leave the rest of the job unchanged. Joining clips may preserve audio yet change recognized words. Compare [worker-level results](../../scripts/local-models/QUALIFICATION.md) with [time to saved notes](../../scripts/local-models/APP-TIMING.md) and [human review](../../scripts/local-models/EVALUATION.md) before changing defaults. Use the [manual matrix](./manual-end-to-end-checklist.md) for distribution and device checks.

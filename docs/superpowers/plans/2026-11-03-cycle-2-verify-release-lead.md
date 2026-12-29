# SilkScribe verification and release handoff

The original development cycle introduced a common library for meetings and dictation. Work since then has made Home a personal agenda, added editable speaker attribution and introduced local recipes and cited answers. This file preserves the historical handoff link. Use the [implementation tracker](../../product/implementation-todos.md) for current status.

## What to protect

| Product area     | Contract                                                                                       | Evidence to collect                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Capture          | Recording starts deliberately. Pause, stop and recovery preserve the intended time boundaries. | Permission and device changes, interrupted writes, headset removal and a long session                 |
| Personal writing | The person controls which material enters a shared draft.                                      | A private checklist and attached image, ordinary export, a separate opt-in and a second clean preview |
| Transcription    | The chosen engine, actual speakers and available timing are clear.                             | A corrected bilingual recording with names, deadlines, overlap and an extended English section        |
| Notes            | Commitments, negations and uncertainty remain faithful to the recording.                       | Source links before and after a transcript correction, an ambiguous passage and replacement review    |
| Chat and recipes | Scope is explicit, evidence is inspectable and any action remains a draft.                     | Positive and missing-source examples, deleted sources, changed folders and an empty week              |
| Calendar         | Source selection is optional and a note opens independently of Join.                           | File import, offline return, provider consent, refresh, disconnect and revoked access                 |
| Voice typing     | A shortcut, visible status and an editable result work in the destination app.                 | Hold, toggle, cancellation, a silent microphone, paste failure and cleanup timeout                    |
| Local resources  | Inactive work yields memory and the current operation remains understandable.                  | First load, warm reuse, repeated jobs, dictation during capture and memory recovery                   |
| Distribution     | The installed app matches its channel and can recover from a failed update.                    | Signed artifacts, nested worker checks, offline startup, upgrade and rollback                         |

## Decision record

A release record should identify the commit, distribution channel, operating system, Mac model, memory, engine packs and exact input. Record pass, failure and untested cases separately. Preserve first-run failures and describe any retry. Share only sanitized diagnostics and synthetic examples.

- Run the [interface plan](../../ui-ux-overhaul-execution-plan.md) and the [manual packaged-app checklist](../../product/manual-end-to-end-checklist.md).
- Use [worker qualification](../../../scripts/local-models/QUALIFICATION.md) for paired synthetic evaluation and [app timing](../../../scripts/local-models/APP-TIMING.md) for the complete editor journey.
- Check [calendar configuration](../../calendar-release.md), [library recovery](../../product/personal-library-recovery.md) and [direct distribution](../../direct-download-release.md).
- Evaluate the [sandboxed Store package](../../mac-app-store.md) separately. Only advertise capabilities verified in the submitted package.
- Keep development changes under [Unreleased](../../../CHANGELOG.md#unreleased) until a corresponding release is available.

# Meeting experience acceptance plan

Use this checklist when changing the desktop interface. It describes observable behavior to test. A checked release needs evidence from the actual build. Store test results in the [implementation tracker](product/implementation-todos.md) with the commit, machine, distribution and test date.

## Prepare a realistic example

Start with the [local testing guide](product/local-testing.md). Use fictional people, a project called Product pilot and two dated meetings in a shared folder on the test machine. Keep a second copy outside the profile for recovery. Use the following facts throughout the test.

- The first meeting proposes Friday for launch.
- The next meeting moves launch to Monday. Sam will send a revised plan by Thursday.
- The budget is awaiting approval. Finance needs an estimate. Nobody has agreed to produce the estimate.
- A private checklist says “Ask whether this date is realistic.” Put a unique fictional phrase in it to detect accidental inclusion.

Use the same facts in a typed transcript and a recording with permission. Text-only sources exercise note handling and search. A recording is necessary to test waveform, timing, speaker separation and playback.

## First visit and return

Run these checks against the [illustrated screens](product/field-notes.md). Use the [public samples](https://saransh-sharma.github.io/SilkScribe/) for the web rows. Use a separate Mac profile for native recording and shortcut tests.

| Start | Try | Pass condition |
| --- | --- | --- |
| Fresh Mac profile | Delay or reject settings. Type a line, move the caret, press Return and retry a failed save. | Local art appears before settings. No permission sheet opens. One private page holds the text at the original caret. |
| Unfinished line | Open the sample and finish it. Use **Continue your private note** on Home. | The sample leaves no meeting. The private line survives in memory until saved or the session ends. |
| Voice practice | Type manually, cancel a take, switch focus and then complete a real insertion in practice. | Only the successful insertion celebrates. Editing and recovery preserve the sentence. |
| Recording setup | Disconnect the mic before Start. Return to writing. Retry with mic only, then pause and resume. | No false live state. Title and writing survive. Confirm a fresh native write before the bar and orb show Recording. |
| Source review | Correct a turn after opening its draft. Try to keep or copy the old draft. | Show that the passage changed. Require a fresh check. Keep private writing separate. |
| Returning profile | Reopen Welcome from Settings, then relaunch. Change the theme at a fixed time. | Home opens again. The greeting still matches the clock. The painting follows the theme. |
| Website on a phone | Turn the star to evening. Open the promise, press Escape, reopen, reveal Sam’s words and select **Read the meeting notes**. | Focus returns to the trigger on Escape. Following the link puts the selected row in view, including in landscape. |
| Website postcard | Cancel a hold. Try again, pause motion and select the finished reply. | The original reply survives cancellation. The sample never asks for a mic or sends anything. |

## Journeys

| Journey          | Exercise                                                                                                                                        | Expected outcome                                                                                                                                         |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agenda           | Open the same event from Home and a reminder. Try Join after an unsaved edit.                                                                   | A note opens independently of the call. A failed save leaves the editor available for recovery.                                                          |
| Recording        | Select microphone and computer audio independently. Copy the heads-up, pause, resume and stop.                                                  | The orb and editor agree about recording state. A copied notice is recorded as a copy only.                                                              |
| Context          | Select a supported meeting window, switch tabs, change the presentation and revoke access.                                                      | An ambiguous target requires a choice. Stale or unrelated content stays out of the meeting. Screen frames are discarded.                                 |
| Speakers         | Compare a clean handoff with overlap, a pinned silent participant and two equal display names.                                                  | Strong evidence can name a speaker. Conflicts remain unresolved. A manual rename survives processing.                                                    |
| Import           | Try an audio file, a batch with one bad file and a pasted transcript. Cancel partway and retry.                                                 | Keep valid work and explain failed items. The text-only route needs no speech engine.                                                                    |
| English notes    | Use the supported Hindi–English preset with single-language stretches. Check dates and the request for an estimate.                             | Preserve meaning and speaker turns in English. Review ambiguous passages against audio. Do not turn a request into an assigned action.                   |
| Personal writing | Change a checklist, preview it, switch tabs and undo. Add a deliberately pasted sample image.                                                   | The editor keeps text, checklist state and private attachments distinct. Reopen after a restart.                                                         |
| Citations        | Generate notes, follow a decision to its source, edit the transcript and compare another result.                                                | Evidence still identifies its source. Review changes before replacement. A prior citation cannot silently adopt a different revision.                    |
| Chat             | Ask when the plan is due. Restrict the sources to the first meeting, then include the second.                                                   | The answer reflects the selected sources. Missing information remains unresolved.                                                                        |
| Recipes          | Try **Trace decision history**, **Draft a follow-up email** and **Write weekly recap**. Repeat with an empty selection or no relevant material. | Show eligible inputs, review the draft and check citations. A missing source cannot silently broaden the query. No message leaves the app automatically. |
| Share            | Open the export preview, inspect the body, opt in to private content where supported and reopen.                                                | The ordinary preview excludes personal writing. The next preview resets the opt-in. Timed exports require genuine timing.                                |
| Library          | Search for “Friday”, open a hit, move two meetings, visit the folder, trash one and restore it.                                                 | Focus lands at the match. Search, grouping and folder membership reflect the change.                                                                     |
| Voice typing     | Dictate in a second app, try a dictionary correction, mute the microphone and test optional cleanup failure.                                    | Explain where the text went. Preserve the original words when cleanup fails.                                                                             |

## Resilience and accessibility

- Exercise keyboard navigation from Home to an event, transcript, citation, draft and export preview. Confirm focus restoration on Escape. Check icon-only controls with a screen reader.
- Check both appearances with reduced motion, right-to-left text and 200% zoom. Try long event titles, similarly named people, long folder names, multiline recipe drafts and an empty Library.
- Simulate missing weights, a failed verification, low space, low memory, a disconnected microphone and a closed call window. Check the recovery action and whether the source is safe before promising a retry.
- Test an interrupted import while taking notes. A background update should never move the insertion point or replace a newer edit. Timing samples must count incomplete generation, errors and cancellation separately.
- Check native permission recovery, headset removal, multiple monitors, the meeting orb and voice typing in other apps. Use a clean profile separate from personal meetings.

## Repeatable checks

Run from the repository root after installing the dependencies in [BUILD.md](../BUILD.md).

```sh
bun run lint
bun run build
bun run check:translations
bun run test:unit
bun run test:workspace-worker
bun run test:playwright
bun run build:site
bun run test:site
```

Use the focused specs below when diagnosing a failure. Browser fixtures use simulated app state. Record the first failure and any retry separately.

| Behavior                          | Tests                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Welcome, Home and follow-up | [First line and recovery](../tests/a1Integration.spec.ts), [Home](../tests/a1Home.spec.ts), [Review](../tests/a1Review.spec.ts) |
| Practice and recording | [Postcard](../tests/postcard.spec.ts), [recording controls](../tests/recordingFlow.spec.ts), [shared signal](../tests/unit/recordingSignal.test.ts) |
| Public website | [Welcome](../site/tests/welcome.spec.ts), [reply](../site/tests/voice-tryout.spec.ts), [private draft](../site/tests/draft.spec.ts), [navigation](../site/tests/pages.spec.ts) |
| App shell and recording indicator | [Presentation](../tests/presentation.spec.ts), [dropdowns](../tests/dropdown-portal.spec.ts)            |
| Setup, event matching and Join    | [Calendar](../tests/calendar.spec.ts), [joining](../tests/calendarJoin.spec.ts)                         |
| Personal notes and rewrites       | [Editor](../tests/privateEditor.spec.ts), [rewrite review](../tests/privateRewrite.spec.ts)             |
| Capture and screen privacy        | [Meeting media](../tests/meetingMedia.spec.ts), [window privacy](../tests/screenPrivacy.spec.ts)        |
| Answers and drafts                | [Live questions](../tests/liveQuestions.spec.ts), [recipes](../tests/personalRecipes.spec.ts)           |
| Source integrity                  | [Citations](../tests/noteCitations.spec.ts), [transcript versions](../tests/transcriptVersions.spec.ts) |
| Search and recovery               | [Library tools](../tests/libraryTools.spec.ts), [workspace journeys](../tests/workspace.spec.ts)        |

## Release evidence

Use the [manual checklist](product/manual-end-to-end-checklist.md) for the packaged app and [app timing protocol](../scripts/local-models/APP-TIMING.md) for end-to-end performance. Record the exact start and end points, cold or warm condition, memory pressure and failures. Compare the final text against the reference facts before reporting speed. A local build, a signed direct download and the sandboxed Store package each need their own evidence.

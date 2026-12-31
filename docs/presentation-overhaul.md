# The SilkScribe meeting experience

A useful meeting note makes it easy to answer three questions. What did I hear? What did I write down? What am I comfortable sharing? The editor keeps those answers connected while preserving the boundaries between them.

## Walk through one meeting

Follow the [sample launch review](product/examples/launch-review.vtt) from a private question to a checked draft. Compare the [1.4.0 screens](product/field-notes.md) and [layout rules](../SilkDesign.md).

**Before a calendar is connected**, type “Who’s getting the estimate?” on Welcome. Return opens the private page. **Set up recording** opens the same writing beside the audio choices. **Explore a meeting** keeps the unfinished line available from Home during this session.

**When the call ends**, check the difference between a promise and an unanswered question. Sam owns the plan. Nobody owns the estimate. Open **Check source** and read the words at 09:05 before drafting the follow-up.

| Moment              | What the person sees                                           | What to verify                                                                                                                        |
| ------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Before the call     | A calendar row with its title, time and a separate Join action | Opening the note keeps the call closed. A fresh installation can create a note with no calendar.                                      |
| During the call     | A place to write, a live preview and a small recording control | Typing remains responsive. Pause and stop stay reachable. Computer audio and screen context have distinct choices.                    |
| At a speaker change | A speaker label next to a timestamp and an avatar              | The label remains editable. A guess never takes precedence over a deliberate correction.                                              |
| While processing    | A named stage and useful progress                              | Preparing a model can show elapsed time. Turn counts and audio duration appear only once measured. Keep the person’s notes available. |
| Reviewing a change  | “Moved from Friday to Monday” with a source link               | Open the passage, listen if audio exists and return to the same place. Keep a corrected passage available for review.                           |
| Resolving ambiguity | A **Needs review** list of affected passages                   | Keeping one statement leaves other flags alone. Editing focuses the chosen turn. Confirm changes after reopening.                     |
| Sharing             | A draft or export preview                                      | Confirm the audience sees only the intended material. Private text and manually attached images require careful review.               |
| Next week           | A recent item, a folder or a question in Chat                  | Find the corrected date. Check which meetings and which revision supplied the answer.                                                 |

## Three different surfaces

**Main window.** The agenda, recent list and question box share Home. Library handles deeper search and filing. Keep personal writing, generated notes and the transcript visually distinct. Use the space beside a claim to show its source. Keep the source text available when a recording has expired.

**Meeting orb.** The orb and editor share [one recording state](product/motion-and-avatars.md#keep-real-capture-honest). Wait for a successful microphone write after Start and Resume. Show the difference between an invitation to take notes, a recording in progress, a pause and a stopped meeting. The notice to participants is a reminder. People still need to ask for consent. Maintain keyboard access and avoid interrupting the call when a model finishes loading.

**Voice typing indicator.** Show when dictation is listening, processing, unable to hear input or unable to clean up text. When dictation overlaps a meeting, communicate its effect on capture. The waveform supplements the state label. Keep a readable fallback if the graphics backend is unavailable.

## Where the behavior lives

| Concern                              | Source                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First launch and voice practice | [Welcome and lessons](../src/components/workspace/IllustratedLessons.tsx), [voice setup](../src/components/workspace/FirstLight.tsx), [practice](../src/components/workspace/MorningLight.tsx) |
| Home, navigation, setup and progress | [Workspace](../src/components/workspace/Workspace.tsx), [Personal](../src/components/workspace/Personal.tsx), [WorkProgress](../src/components/workspace/WorkProgress.tsx)        |
| Notes, review and version comparison | [Transcript](../src/components/workspace/Transcript.tsx), [Your notes](../src/components/workspace/UserNotes.tsx), [Versions](../src/components/workspace/TranscriptVersions.tsx) |
| Evidence and drafts                  | [Source draft](../src/components/workspace/SourceDraft.tsx), [Note citations](../src/components/workspace/NoteCitations.tsx), [Chat](../src/components/workspace/AskPanel.tsx), [Recipes](../src/components/workspace/RecipesPage.tsx)         |
| Window choice and private material   | [Screen context](../src/components/workspace/ScreenContext.tsx), [Meeting privacy](../src/components/workspace/MeetingPrivacy.tsx)                                                |
| Secondary windows                    | [Meeting orb](../src/meeting-orb/), [Voice typing indicator](../src/overlay/), [Native placement](../src-tauri/src/overlay.rs)                                                    |

## Evidence for changes

Use fictional material in screenshots. Show a claim and the exact supporting turn together. Demonstrate narrow and wide layouts, light and dark appearance, keyboard navigation, reduced motion, right-to-left labels and large text. Verify that a transient state never covers Stop, the selected passage or the exit from a dialog.

[Browser fixtures](../src/test-fixtures/) cover repeatable layout and interaction states. A signed Mac build is needed to test device routing, real calendar consent, screen access and native floating windows. Record the build, fixture, environment and any untested state in the [verification tracker](product/implementation-todos.md).

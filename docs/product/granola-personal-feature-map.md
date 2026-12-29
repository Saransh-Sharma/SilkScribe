# Granola for one person on a Mac

[Return to the SilkScribe brief](./silkscribe-meeting-experience.md)

This comparison distinguishes what was visible in Granola 7.971.5 on this Mac, what the help center describes, and what SilkScribe could do locally. It uses no personal meeting material. The design proposals are for review.

## The main interaction

**One meeting, one note.** Imagine preparing a question for Wednesday’s launch review, adding a bullet while someone presents, then asking who agreed to test a fix. Keep the same title, note, selection and scroll position. Open the answer’s source at the relevant line of English and play the corresponding audio.

| Moment | Observed in Granola on this Mac | Proposed personal experience in SilkScribe |
|---|---|---|
| Open the app | A quiet sidebar, Coming up, recent notes grouped by date, a suggested task query, Search and New note. | Start with today’s calls and recent notes. Remove invitation, team, referrals and account setup from the main path. Surface installation only when an action needs it. |
| Find something | A command palette groups meetings, people, companies, folders, navigation and settings. | Search without leaving the note. Show whether an item opens a result, starts a command or asks a question. Keep imported meetings searchable. |
| Prepare | Calendar reminders and detected calls have separate controls. Users can mute prompts by app and choose visible calendars. | Keep a draft for each event occurrence. Clicking a calendar reminder, opening Home and starting capture should converge on that draft. Keep join, open note and record distinct. |
| Write | My notes and Transcript are separate views in a document with an editable title and a persistent chat composer. | Give the editor most of the window. Keep the cursor in place while captions, model progress and autosave update. Put speaker and capture status in the margins. |
| Pause or return | Paused capture shows Resume and Generate notes. Transcript segments show timestamps, speaker labels and selection controls. | Resume on the same timeline. Offer an explicit new note for a different call. Preserve unsaved writing and recognize interrupted recordings. |
| Review | The Enhanced menu switches views, regenerates notes and finds templates. The document has nested editable bullets, per-item actions, a date, folder controls and Resume. | Lead with the English recap. Reveal the relevant transcript or screen evidence at the point of use. Review changed sections before replacement and keep undo available. |
| Follow up | A bottom composer and a follow-up email action stay close to the note. Share and Copy link occupy the header. | Draft an email locally. End at an editable preview. Keep user-initiated copy and local file export separate from generating a draft. |
| Import | The app offers transcript import through paste or file and processes it in the background. | Reuse the same note for audio, text or timed transcript imports. Preserve supplied names and timestamps. Avoid loading audio models for already transcribed text. |
| Configure | Calendar, language, jargon, speaker tags, snapshots, reminders, privacy and voice typing have separate controls. Permission state is visible independently of toggles. | Show what is available now, the reason a feature is paused and one action to restore it. Separate spoken language from English output. |

**Visual reference.** At roughly 1,200 × 840 points the installed app used a warm gray rail about 192 points wide and a cream canvas. Home centered a roughly 625 point column under a serif Coming up heading. The agenda grouped days on a white surface with fine dividers. Recent notes used borderless rows with a small icon, title, attendee line and right-aligned time. A floating Ask anything field sat near the bottom. Preferences used grouped rows and olive switches. These are observations at one size.

**Other observed surfaces.** My notes had Notes, Companies and People views. Chat offered recent threads, suggested recipes, attachments, dictation and model selection. The Recipes gallery grouped reusable actions by when they help, including before, during and after a meeting. Voice typing had separate dictionary, substitutions, app styles and history controls. The audit covered Home, search, preferences, a paused transcript and a completed note. Actual recording, speaker detection, AI responses and processing progress remain untested in Granola.

## Personal features to reproduce

These details come from Granola’s documentation. A live meeting and its automatic actions were not exercised.

| Journey | Local design proposal | Evidence |
|---|---|---|
| Before the call | Offer a brief with cited prior decisions and open tasks from related meetings. Never treat invited people as proof of attendance. | [Pre-meeting briefs](https://docs.granola.ai/help-center/taking-notes/pre-meeting-briefs) · [Notifications](https://docs.granola.ai/help-center/taking-notes/notifications) |
| Write and enhance | Support Markdown shortcuts, lists, checkboxes and private drafts. Let people see which recap bullets came from their writing and which have spoken evidence. Pasted attachments are distinct from automatically sampled screens. | [Taking notes](https://docs.granola.ai/help-center/taking-notes/taking-notes-in-granola) · [Enhanced notes](https://docs.granola.ai/help-center/taking-notes/ai-enhanced-notes) |
| Verify a source | Hover or focus a citation to reveal an English excerpt. Jump to playback. Keep search, selection and copy in the transcript. Decide how redaction affects recorded audio and derived content. | [Transcription](https://docs.granola.ai/help-center/taking-notes/transcription) |
| Understand the screen | Use active-speaker signals for names. Replace the image stack with time ranges, extracted text and short visual descriptions. Include the user’s own presentations when a window can be identified or chosen. | [Speaker tags](https://docs.granola.ai/help-center/taking-notes/speaker-attribution) · [Snapshots](https://docs.granola.ai/help-center/taking-notes/capture-shared-screens) |
| Ask and revise | Keep private threads and show their scope. Support follow-ups within a note, selected notes, folders, people and the whole library. Apply edits only to the target selection with Undo and Reapply. | [Chat](https://docs.granola.ai/help-center/getting-more-from-your-notes/chatting-with-your-meetings) |
| Reuse a format | Use / in the editor for templates and / in chat for recipes. Let users save instructions, customize sections, and find recent or favorite actions. | [Templates](https://docs.granola.ai/help-center/taking-notes/customise-notes-with-templates) · [Recipes](https://docs.granola.ai/help-center/getting-more-from-your-notes/recipes) |
| Organize | Show people and companies as filters over personal history. Allow multiple folders, recurring meeting rules, bulk actions and recoverable deletion. Keep voice identity specific to each meeting. | [People and companies](https://docs.granola.ai/help-center/people-and-companies) · [Folders](https://docs.granola.ai/help-center/sharing/folders/spaces-and-folders) · [Trash](https://docs.granola.ai/help-center/taking-notes/deleting-notes) |
| Follow up | Show a local draft for review. Leave external actions for a later release. | [Follow-ups](https://docs.granola.ai/help-center/taking-notes/follow-up-emails) · [Sharing](https://docs.granola.ai/help-center/sharing/sharing-notes) |
| Dictate elsewhere | Keep global shortcuts, style controls, dictionary and correction history. Distinguish dictating into chat from recording a meeting. | [Voice typing](https://docs.granola.ai/help-center/voice-typing/intro) |

## What changes in SilkScribe

- **One document.** [Calendar events](../../src-tauri/src/calendar.rs) expose a count of invitees. [Capture](../../src-tauri/src/workspace/capture.rs) creates a new document. Add occurrence and series references and attach recording to a prepared note. Keep separate lists of invitees, visible attendees and confirmed speakers.
- **Editor continuity.** The current [typed notes editor](../../src/components/workspace/UserNotes.tsx) saves plain text and remounts across stages. Keep the editor mounted, preserve drafts across failure and flush changes before generating or sharing.
- **Context for chat.** [The current shortcut](../../src/components/workspace/Workspace.tsx) returns to Home. Give commands and contextual chat separate shortcuts. Apply scope before ranking search results and before adding neighboring passages.
- **Sharing.** The current [Share Notes action](../../src/components/workspace/Transcript.tsx) asks for notes. The [exporter](../../src-tauri/src/workspace/export.rs) inserts typed notes, and the [notes worker](../../src-tauri/workers/worker.py) uses those points in the recap. Hiding the typed section alone can still reveal private thoughts. Keep a local document export distinct from the copy prepared for another person.
- **Follow-ups.** The [recipe input builder](../../src-tauri/src/workspace/recipes.rs) adds typed notes before transcript passages. Test the same private-only fact in Share, a follow-up email, a multi-meeting recipe and a regenerated draft. Check the model input and final preview for leaks. Retain a fact independently supported by the meeting while removing the user's private inference about it.
- **Interruptions.** Test a private draft, a late participant, a shared slide, a paused recording, two back-to-back calls and a retry in one session. The first meeting must keep its original edits and evidence. No text or speaker identity should carry into the second meeting by accident.

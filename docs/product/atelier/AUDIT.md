# SilkScribe journey audit

[Open the illustrated report](audit.html) · [Compare the nine directions](index.html)

I saved a recording for later. The next screen said “Recording saved” and offered “Try again.” Which one should I believe?

The illustrated postcard makes a first sentence feel like yours. Keep it. Give daily tasks simpler feedback, especially when a shortcut fails or the mic goes quiet.

Show where the sentence landed. Say which inputs are live. When audio is saved, explain whether transcription will start or needs a download.

## Baseline

Reviewed the public site and fictional desktop fixtures from 99a5775, version 1.3.8. The installed app reports 1.3.8 and passed deep, strict signature verification. Both public links resolve to one Apple silicon DMG, 30,787,201 bytes. The disk image passed hdiutil verification. SHA-256 b1aa5a0c1d3a9a5f6760f9f52692e9809506857c4c0fbab3a86bdb79085b2e60.

Local e6efe4e is 1.3.7. Its Fn pill included a glowing orb and elapsed time, with a single-line excerpt limited to 64 characters. Released 1.3.8 uses a dot and waveform, an ink stroke while decoding, and a result of up to 120 graphemes with line breaks. Reduced motion substitutes a label for the stroke. Keep the separate meeting timer and pause button.

The 1.3.8 snapshot built and passed 260 Chromium desktop tests and 52 site tests across Chromium and WebKit. The Mac writer passed injected-buffer checks with a compiler warning about the device name pointer. Translation validation passed with English fallback warnings. An earlier run omitted the sample file. The evidence collector resolved the bundled font files directly to avoid a development server path restriction.

Both means separate 1360 × 920 light and 820 × 640 dark Chromium captures unless labeled. Reduced motion was the default. We also played the wide lesson and compact practice in normal motion, interrupted practice’s demo, tested both sidebar states, and used keyboard navigation. Settings and first launch used the App entry. Practice events, mock downloads, correction, recipe drafts and the mic-only setup used focused fixtures. A null agenda response broke the full startup mock for the unprepared recording form. The isolated workspace fixture supplied the fallback evidence.

No humans were timed or interviewed. The site and App built-in examples differ. Desktop correction, export and draft tests used fictional Product design review fixtures. The mixed-language example is an extension. No fresh installation, permission database, physical shortcut, user library, actual call, model inference, VoiceOver session or offline Mac restart was exercised. Browser results establish only the tested interface states.

## 12 findings · 5 high, 6 medium, 1 low

No confirmed critical failure. Priority combines consequence and ease of recovery.

### 01 · A privacy promise contradicts its own switch

**High · Trust · R4** · [Evidence](evidence/access-enabled.jpg)

I enabled library access for AI apps in the fixture. Settings explained that a connected app could forward text. The sidebar still said “Everything stays on this device.” No data transfer was tested. Someone could connect a reader believing no content can leave the Mac. Disabling access restored the switch.

Name the boundary at the point of choice. Use “Local notebook · AI access on” with a direct route to revoke. Test every combination of cloud cleanup and library access.

Workspace.tsx 2110–16 · Preferences.tsx 180–195 · Shared copy and settings logic

### 02 · Saving for later looks like a failure

**High · Recording · M4** · [Evidence](evidence/saved-compact.jpg)

After Stop and save audio, the note says “Recording saved.” Below it, Processing, Try again and Set up engines compete. Two links touch. The native stage also covers unavailable processing. A person intending to defer transcription may retry needlessly. A real interruption needs stronger guidance than a successful save.

Give the saved file one clear action, “Transcribe when ready.” Persist the reason for stopping. Check deliberate save, missing packs and failed finalization after restarting offline.

Transcript.tsx 1295–1373 · capture.rs 342–355, 390–411 · Storage, queue and UI

### 03 · A second press can start listening later

**High · Voice · V2** · [Evidence](evidence/fn-transcribing.jpg)

Source review shows a press during transcription can wait. A release can withdraw it. With tap-to-lock, a short tap can queue hands-free listening. The current bar has no separate waiting state. People may start speaking before audio is captured or assume the next take is cancelled. This is a risk inferred from code.

Show “Waiting for the previous sentence” and the actual release or cancel behavior. Test a held key, tap and stale request against delayed insertion on a Mac.

transcription_coordinator.rs 12–21, 147–190, 231–256 · RecordingOverlay.tsx 16–35 · Native events and overlay

### 04 · The input labels are hard to read

**High · Accessibility · M2 / V4** · [Evidence](evidence/orb-gated.jpg)

Computer audio uses 11 px type. On the busy backdrop its computed foreground against the sampled background measured 2.59∶1 in light mode and 3.42∶1 in dark mode. Both fall below 4.5∶1 for ordinary text. When dictation borrows the mic, the user needs to tell which track continues. “Your mic is left out of the meeting” could also sound like a conferencing mute.

Strengthen the labels in both themes. Say “SilkScribe skips your mic while you dictate. Your call stays unchanged.” Test actual continuing sources and recheck contrast against varied backgrounds.

MeetingOrb.tsx 742–785 · MeetingOrb.css 193–203 · WCAG 1.4.3 · Type, tokens and copy

### 05 · Pause leaves the next Tab on Stop

**High · Keyboard · M3** · [Evidence](evidence/pause-compact.jpg)

I focused Pause and pressed Space. Once the fixture was paused, keyboard focus belonged to the page body. Tab moved to Stop and transcribe. A keyboard user expecting Resume could end capture. No accidental stop was observed.

Keep focus on the same control through a confirmed state change unless the person moved away. Test slow or failed resume from both entry points.

RecordingBar.tsx 150–180 · evidence/access-checks.json · Focus handling and regression test

### 06 · A call starts soon. Where can I write?

**Medium · First use · F1 / F2** · [Evidence](evidence/relaunch-compact.jpg)

The website starts with decisions. Welcome emphasizes dictation, a sample and import. Open Home leads to a calendar invitation and voice setup reminder. At 820 × 640 the empty-state private note button began at y=641. New note remained visible at the top. The useful no-setup route exists, but the surrounding prompts can imply prerequisites. Completing Welcome also says little about which task is familiar.

Offer “Prepare a meeting” beside voice typing, with an immediate writing line and optional calendar. Keep the silent sample nearby. Retire hints independently after success or dismissal.

IllustratedLessons.tsx 1243–1305 · Workspace.tsx 3489–3529 · App.tsx 219–232 · New entry and per-task state

### 07 · The guide teaches a different key

**Medium · First use · F4 / V1** · [Evidence](evidence/lesson-compact.jpg)

Practice correctly displayed Option + Space. Its illustrated reply lesson used fn and “Hold to talk.” Even the lesson picker shows fn. Someone who changed a conflicting shortcut can rehearse a key that will not work. The saved shortcut is still available in Voice typing.

Pass binding and mode into the lesson. Make the sample button operable without invoking the real shortcut. Repeat with tap, hold and an alternate key.

IllustratedLessons.tsx 182–185, 322–370, 1105 · VoicePage.tsx 329–330 · Shared shortcut formatter

### 08 · Permission repair starts outside the task

**Medium · Keyboard · F4** · [Evidence](evidence/setup.jpg)

Entering voice setup landed focus on the page body. Sequential Tab took 20 presses to Allow microphone. The first stop is a skip link, so this is the plain Tab path, not the shortest one. People following the displayed instruction have to rediscover it after crossing navigation. The practice field later receives focus correctly.

Focus the task heading on entry. Keep the next Tab near the repair and leave skip available. Never request permission on focus.

Workspace.tsx 1951–1962 · FirstLight.tsx 485–520 · Focus routing

### 09 · The overlay reveals words but gives little room for repair

**Medium · Voice · V1 / V3** · [Evidence](evidence/fn-miss.jpg)

Success previews words for 1.5–3.6 seconds. A failed paste can copy instead, or end at “Couldn’t paste or copy.” More help appears inside the main window. History saves separately. A shared screen may display private words. In another app the fallback can disappear before the next step is understood. Neither disclosure nor lost text was observed.

Offer confirmation without words while keeping source feedback visible. Show “Check recent dictation” on failure. Offer recovery only when text was retained. Test clipboard-only and no-history cases.

actions.rs 127–161, 395–452 · overlay.rs 70–93, 538–545 · App.tsx 146–165 · Overlay preference and retention checks

### 10 · The example changes just as the user can apply it

**Medium · Discovery · F3 / R3** · [Evidence](evidence/proof-compact.jpg)

The public example centers on a pending budget and Sam’s Thursday plan. The desktop lesson switches to Mira, Devin and legal review. The editable postcard then promotes another demo. Each story is coherent, but a person cannot follow the same promise through the transition. The first sentence has no equally prominent path to using the key elsewhere.

Carry one example from website to guided source check. Name a separate tutorial if retained. Offer “Use this shortcut in your app” beside the optional lesson, then let the user leave.

site/src/content.ts 15–34 · IllustratedLessons.tsx 26–75 · VoicePage.tsx 357–371 · Content and first-use routing

### 11 · Which model do I need?

**Medium · Setup · M1 / R1 / R2** · [Evidence](evidence/resume-compact.jpg)

The recording setup groups choices under a workflow. After a paused download, Settings lists engine identifiers and individual Resume actions. The test inventory uses synthetic sizes. It takes extra interpretation to decide whether a call, a file or a recap is ready offline. An installed voice model does not establish final meeting readiness.

Show “Ready to record” and “Needs translation to finish” independently. Retain the workflow destination beside Resume. Compare interrupted install, prepared offline use and low memory on real packs.

Workspace.tsx 1776–1851 · readiness.rs 156–175 · tests/libraryTools.spec.ts 87–118 · Readiness model and navigation

### 12 · Usage counts take the place of the last useful line

**Low · Everyday use · V1** · [Evidence](evidence/voice-compact.jpg)

The compact page gives words today, dictations today and streak a full row before the last result. The saved key and mode are already easy to locate. When recovering an insertion, the most useful item is the actual phrase. Whether people value streaks remains open.

Move metrics below recent items or into history. Compare the effort to retrieve a phrase after a failed paste. Keep the custom binding visible.

VoicePage.tsx 166–225, 498–524 · Layout only

## Task results

Pass covers the exercise in its stated fixture. Partial means a variant or native dependency remains. Blocked means the deciding behavior requires a native test.

| Task | Result | Start | Observed | Limits and recovery | Evidence | Findings |
|---|---|---|---|---|---|---|
| F1 · Try before a call | Partial | Public · 375 & 1360 | From the site, I opened the budget evidence, checked Sam’s promise and followed Support and Privacy links. Both download buttons target the same 1.3.8 file, even without JavaScript. | No clean installation or user verdict on download costs. Show installer size and optional packs separately. | [site mobile](evidence/site-mobile.jpg) · [site desktop](evidence/site-desktop.jpg) · [budget mobile](evidence/budget-mobile.jpg) · [install desktop](evidence/install-desktop.jpg) · [privacy mobile](evidence/privacy-mobile.jpg) | 06 10 11 |
| F2 · Write a private agenda | Pass | Fresh · slow 1360 / failed 820 | Open Home → New note → type → Back → reopen. The same fictional sentence returned without an access prompt. The keyboard landed in the text field. | The second empty-state route is below the compact fold. A real disk restart is outside this fixture. | [private slow](evidence/private-slow.jpg) · [private failed](evidence/private-failed.jpg) · [relaunch compact](evidence/relaunch-compact.jpg) | 06 |
| F3 · Try the silent lesson | Pass | Fresh · both | Explore → pause and play → seek → skip. All four questions and six source reveals worked. Finish and reload reached empty Home. No permission request or new work appeared. | The desktop example changes cast and decision. Keep the exact phrase reveal, replay and exit. | [demo](evidence/demo.jpg) · [questions compact](evidence/questions-compact.jpg) · [proof](evidence/proof.jpg) · [relaunch](evidence/relaunch.jpg) | 10 |
| F4 · Dictate a first sentence | Partial | Fresh + prepared · both | Try voice typing → repair access → resolve shortcut → practice. A typed draft survived controls. A simulated success with no changed text exposed a retry. New inserted text earned an editable postcard. | Practice events were synthetic. The existing test also ignores a take begun elsewhere. Verify a physical shortcut and focus loss on a Mac. | [welcome](evidence/welcome.jpg) · [setup](evidence/setup.jpg) · [conflict](evidence/conflict.jpg) · [practice](evidence/practice.jpg) · [missed](evidence/missed.jpg) · [postcard](evidence/postcard.jpg) · [guide](evidence/guide.jpg) · [lesson compact](evidence/lesson-compact.jpg) | 07 08 10 |
| V1 · Insert between lines | Partial | Prepared · both + 400 × 116 | The saved Option + Space binding and hold mode appeared in Voice typing. Hands-free, cleanup skipped and delivered text each had distinct overlay states. | The second application and actual cursor were not exercised. Confirm a single insertion between unchanged lines. | [voice](evidence/voice.jpg) · [shortcut compact](evidence/shortcut-compact.jpg) · [Fn locked](evidence/fn-locked.jpg) · [Fn cleanup](evidence/fn-cleanup.jpg) · [Fn inserted](evidence/fn-inserted.jpg) | 07 09 12 |
| V2 · Speak again immediately | Blocked | Busy · source + overlay | Reviewed the held, withdrawn and locked second-press branches in Rust. The overlay models transcription and hands-free states separately. | No native key sequence. Do not treat static states as proof of start order, duplicate prevention or cancellation. | [Fn transcribing](evidence/fn-transcribing.jpg) · [Fn transcribing dark](evidence/fn-transcribing-dark.jpg) · [Fn locked dark](evidence/fn-locked-dark.jpg) · [Fn cancelled](evidence/fn-cancelled.jpg) | 03 |
| V3 · Recover failed insertion | Partial | Repair · both + overlay | The fixture showed a shortcut conflict, preserved the draft after a failed insertion and accepted a fresh practice take. The external bar distinguishes copy fallback from double failure. | Real focus changes during paste, revoked access and delivery into another document remain unverified. | [conflict](evidence/conflict.jpg) · [missed compact](evidence/missed-compact.jpg) · [Fn copied](evidence/fn-copied.jpg) · [Fn miss](evidence/fn-miss.jpg) | 07 09 |
| V4 · Dictate during capture | Partial | Active · expanded orb | Compared the recording and gated panels. The mic indicator drops while computer audio can continue. The native manager releases the gate on stop or cancel. | Independent states and source inspection only. Verify both audio tracks and the conference app with a consenting test call. | [orb recording](evidence/orb-recording.jpg) · [orb gated](evidence/orb-gated.jpg) · [orb gated dark](evidence/orb-gated-dark.jpg) | 04 |
| M1 · Prepare a recurring call | Partial | Prepared + missing input · both | The Join suite reopened the prepared occurrence without capture. Direct Record reused the note. Missing computer audio offered an explicit mic-only start. Denial led to repair. | Real reminder delivery, duplicate notification handling on macOS and source loss during a call remain unverified. | [home compact](evidence/home-compact.jpg) · [orb reminder](evidence/orb-reminder.jpg) · [note](evidence/note.jpg) · [denied](evidence/denied.jpg) · [repair](evidence/repair.jpg) · [mic only](evidence/mic-only.jpg) · [single](evidence/single.jpg) | 06 11 |
| M2 · Check the signal | Partial | Prepared + lost input · both | I compared a dual-source recording, a zero-sample warning and a failed microphone start. The note remained available. The Swift writer passed controlled first-write and silence checks. | Gate, silence, disconnected hardware and the room’s actual audibility still need a live playback check. | [record](evidence/record.jpg) · [silence compact](evidence/silence-compact.jpg) · [failed](evidence/failed.jpg) · [orb error](evidence/orb-error.jpg) | 04 |
| M3 · Pause and return | Partial | Active · both + orb | Pause → Resume → Stop worked on the same simulated note. Space on Pause lost keyboard focus. The Swift harness discarded paused buffers. | Cross-Space panel clicks and an interrupted native resume were not exercised. Recheck the first successful write before returning to Recording. | [pause compact](evidence/pause-compact.jpg) · [orb paused](evidence/orb-paused.jpg) · [record compact](evidence/record-compact.jpg) | 05 |
| M4 · Keep audio for later | Partial | Deferred · both + source | Stop and save audio kept private writing, exposed a player and displayed a saved message beside retry controls. Rust distinguishes failed finalization but shares a stage for deferred work. | Only the silent-input fixture publishes a fresh saved-stage event. A real offline restart, job retry and failed recap remain unverified. | [saved](evidence/saved.jpg) · [saved compact](evidence/saved-compact.jpg) | 02 11 |
| R1 · Import an interview | Partial | Denied capture · 820 / 1360 | Audio import opened with a pending file despite denied capture. The sample VTT showed all three statements with no player. The browser tests cover partial import and resumed pack controls. | The fixture puts raw VTT into one segment and uses sample sizes. Timed parsing, genuine audio decoding and network restart need native verification. | [import](evidence/import.jpg) · [sample](evidence/sample.jpg) · [resume](evidence/resume.jpg) | 11 |
| R2 · Correct a mixed-language turn | Partial | Review · both | Opened two uncertain claims, kept one and moved focus to 0:09 to edit the other. Engine tests exercise independent recording and import choices, swaps and undo. | The text correction was English. No real Hindi–English overlap, speaker recognition or translated audio was measured. | [mixed](evidence/mixed.jpg) · [uncertain](evidence/uncertain.jpg) · [correction compact](evidence/correction-compact.jpg) · [speakers](evidence/speakers.jpg) | 11 |
| R3 · Draft a follow-up | Partial | Review · both + site | The site preserved Monday, pending budget and Thursday. Separately, an edited fixture showed stale notes. The export preview excluded ORCHARD until Notes was selected. A fresh draft required review. | Different scripted examples. No live model, real export file or single native chain. The fixture preview serializes data independently of the selected format. | [budget desktop](evidence/budget-desktop.jpg) · [read](evidence/read.jpg) · [draft](evidence/draft.jpg) · [export compact](evidence/export-compact.jpg) | 09 10 |
| R4 · Recover yesterday’s meeting | Partial | Returning · both | Escape restored search focus. A new search and Enter opened the matching note. Suite cases covered folders, saved meetings, Trash and restore. Space enabled and then disabled external access in a mock. | Scenarios ran separately. Verify persistence across an actual restart. The sidebar claim did not reflect the mock permission. | [search](evidence/search.jpg) · [library compact](evidence/library-compact.jpg) · [settings](evidence/settings.jpg) · [Settings · privacy compact](evidence/prefs-privacy-compact.jpg) · [access enabled](evidence/access-enabled.jpg) | 01 |

## What to keep

Keep the skip link, the prompt-free sample, the editable first sentence and the ability to write in a prepared note without an engine. The strongest return paths restore search focus, open the exact uncertain turn and exclude private writing from export until explicitly requested.

## Options to compare

**First five minutes · A1 · A3 · B3**

Offer two useful destinations, writing or speaking, before setup. Keep a silent meeting close by. Offer a single optional guided example. More narrative, one more detour for a busy caller.

**A second sentence · C1 · A2**

Keep the cursor in the draft. Show quiet delivery, a queued take and a recovery action when needed. Use a command window with explicit history and retry. Easier to inspect, more focus changes.

**Joining a call · B3 · B1**

Open the prepared note. Keep the selected source beside one deliberate Record action. Start from the next agenda entry, then review readiness. Better for recurring meetings, less direct for unscheduled work.

**Checking a decision · A1 · C2 · B2**

Reveal the cited line in place, keep the answer and show corrections beside their effect. Start from a timeline or person. Strong for audio and recurring conversations, weaker for an untimed note.

**Tomorrow morning · B1 · C3**

Return to the same document with an explicit status and one action for unfinished work. Lead with a review queue. Strong for a backlog, but a blank queue gives little help to a newcomer.

## Verification

Next, verify two rapid takes in a scratch document and check actual audio across pause, mic loss and dictation. Restart offline after deliberately saving. Ask a first-time reviewer to find the Thursday owner and prepare a call without setup. Record the first choice, where they hesitate, and whether they can repeat it unassisted.

[Practice to postcard · 820 × 640](evidence/motion.mp4) · [A silent lesson · 1360 × 920](evidence/demo1360.mp4) · [Pause and resume · 820 × 640](evidence/toggle.mp4)

[Run log](evidence/verification.txt) · [Browser checks](evidence/inspect.mjs) · [Accessibility results](evidence/access-checks.json)

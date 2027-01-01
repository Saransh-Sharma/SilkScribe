# Try SilkScribe on your Mac

Start with a launch review. Can you find the decision, tell who promised an update and catch a budget request that nobody approved? The first exercise uses fictional text and works offline. The later exercises add audio, local AI and a live call separately, so you can tell exactly which part needs attention.

[First meeting](./silkscribe-meeting-experience.md) · [Model choices](./meeting-inference.md) · [Release checklist](./manual-end-to-end-checklist.md)

## Choose a clean library

For the signed Mac release, [install the DMG and choose downloads](engine-downloads.md). Use a fresh macOS account for a genuinely empty test library. Quit other copies of SilkScribe. If you're building from source, follow the [build guide](../../BUILD.md) and use a distinct identifier for this trial.

```sh
bun install --frozen-lockfile
bun run tauri dev --config '{"identifier":"com.silkscribe.qa.local"}'
```

This keeps the trial library and downloads in a different application data directory. Reuse that identifier to resume. Debug builds can use [locally built Apple silicon workers](../../BUILD.md#build-the-apple-silicon-meeting-engines). A debug checkout can hide a missing download. Repeat installation tests with the signed app. The browser fixture is useful for layout checks and simulates native commands.

On a fresh launch, expect the illustrated welcome with no permission prompt. Choose **Explore a meeting**. Follow Mira and Devin, check each answer against the highlighted words and choose **Finish**. Home should open with **Coming up** and no new meeting in the library. Relaunch with microphone and Accessibility permissions off. Home should still open.

To revisit the first screen, choose **Settings → General → Open Welcome**. Type “Can we move the launch?” and move the cursor before “launch”. Explore the sample and return. Choose **Continue your private note** on Home to open the same line. Try starting from Welcome again, this time pressing Return. Check the cursor position and reopen the note after a restart. Neither route should start recording.

From **Voice typing**, check each missing permission. Open the relevant pane only by pressing its button. Return to the app and use the displayed shortcut to dictate a sentence. Check that the postcard celebrates once, keeps edits while you explore the lessons and returns to Home on **Finish**. A failed insertion should offer a retry. Typing by hand or using a sample should never count as a successful dictation.

In **Settings → General**, switch between Light and Dark, then select System to follow the Mac. Open a saved meeting from **Pinned** and confirm that the bookmark and title survive a relaunch. The upload arrow next to **Record** opens **Import audio**.

## Walk through Home with a keyboard or mouse

- Press **⌘J**, search for a phrase in a sample transcript and open it with Return. Try searching again from the meeting. Escape should restore focus. Type in the question bar to replace the weekly recap suggestion with **Ask**.
- With upcoming events on two days, choose **Next day** in **Coming up**. Tab through a meeting or hover over it to find **Add to folder**. Open the title and check the scheduled date. Preparing the page should leave the microphone idle. Use **Back** to return to the same event, then **Today** to reset the agenda.
- Open **New note** and type `/stand` on an empty line. Press Return to insert the standup outline and ⌘Z to undo. Escape dismisses the menu without deleting the filter. Use the sidebar toggle to navigate while writing.
- Scroll through recent meetings. Open a row’s **Note options** and press Escape. Open the note, then go back and check that focus and scroll position return. Select two sample meetings to file them together.
- In a sample with two speakers, add a unique phrase in **Your notes**. Choose **Transcript → Edit transcript**, select one passage and choose **Copy selected passages**. Paste into a local scratch file and check that the speaker and chosen words appear without the private phrase or other turns.

## Check recording and push-to-talk separately

Run `bash scripts/test-meeting-capture.sh` on a Mac to send controlled buffers through the Swift writer. It uses a temporary file and never opens a device. Run `bunx playwright test tests/recordingFlow.spec.ts tests/presentation.spec.ts` for the note and orb fixtures. Both checks leave hardware behavior unverified.

1. On a disposable profile, allow the mic and leave computer audio off. Type a fictional line in **New note**, confirm **Mic only** and click **Record**. Check that the same note stays open. Speak and then go quiet. Confirm the level responds and the timer advances during silence. Check the saved samples too. A moving clock alone cannot establish audible capture. Expect a warning for three seconds of digital zeros, including in the expanded orb. Test a real external voice for dual-source meetings because echo cancellation can suppress speech played on the same Mac.
2. Switch to another app and Space. Check the orb on the display where capture began. Expand it and pause. The note and orb should agree on the frozen time. Say a distinct phrase while paused. Resume from the note, say another phrase, stop and play back. Only the phrases outside the pause should be audible. Repeat with computer audio enabled using consenting test participants.
3. Unplug a selected external mic. Check that the app reports the problem and preserves the note. Restore input, retry and confirm a fresh meter reading. Test with Reduce Motion on and off.
4. End the meeting. In a blank local document, hold the physical Fn key with hold-to-talk selected. Speak a fictional sentence, release, and verify one insertion at the cursor. Repeat twice, including after switching apps. Test the configured alternative binding separately. Record the first missing step among press, mic activity, release, decoding and insertion. A registered shortcut or a programmatic start alone cannot verify this path.

## Test recovery on a disposable profile

- Decline notifications. Verify the reminder controls still work and allow a return to Notifications. With permission, test fictional Teams and Zoom meetings on cold and warm launches. Try a duplicate click, an edited or missing link, a cancellation, a muted calendar and two simultaneous events. Verify hidden titles, no double reminder and no automatic recording.
- Check the setup hint on Home and First light in Voice typing. Hover a step and activate it from the keyboard. A failed shortcut should elicit a shake. Restore registration and check that practice opens. Repeat with Reduce Motion and Pause ambient motion. Text and controls should remain available.
- Use a fictional transcript with two speaker labels. Open Speakers, choose a voice and link your portrait. Check the result in playback. Undo the link and verify the other speaker is unchanged.
- Revoke each voice permission separately. Home and Voice typing should agree after returning. Check the Audio selectors, restore access and test one hold and release in a blank document.
- With SilkScribe closed, move a test voice model to a backup. Confirm the warning on launch. Restore the folder, focus the window again and check that the warning clears without a download.

## 1. Find the original words

- [ ] Open [launch-review.vtt](./examples/launch-review.vtt) as plain text. Copy the entire file including `WEBVTT`. Choose **Home → Paste transcript**, paste the text and choose **Import transcript**. Look for **Imported transcript** in your library.
- [ ] With focus in the transcript, use **⌘F** to find “approved”. Use Return and Shift-Return to move between matches and Escape to clear the search. Check the three passages below. Text imports have no audio track. A timestamp in text alone cannot play sound.
- [ ] Write “Private rehearsal code PEAR-729” in **Your notes**. Close the note, reopen it from Library, quit and relaunch. Confirm the text is still there.
- [ ] Try a transcript-only export. Read the preview and the saved file. Look for the speaker names, all three turns and the absence of the rehearsal code. Including notes in a personal archive can include private material.

| Time  | Speaker | Evidence to check                                   |
| ----- | ------- | --------------------------------------------------- |
| 04:18 | Mira    | The launch moves from Friday to Monday for testing. |
| 06:42 | Dev     | Approval is pending. There is no final amount.      |
| 09:05 | Sam     | Sam will send the revised plan by Thursday.         |

## 2. Turn the discussion into a draft

- [ ] In meeting settings, choose an installed local notes model or download the 2B model. Generate notes in English. Inspect the references for the date change and budget. A correct answer preserves the word “pending”.
- [ ] Ask “Who will send what, and by when?” Then ask “What amount was approved?” A useful answer to the second question points out the missing information.
- [ ] Open **Recipes → Draft a follow-up email** with this meeting selected. Compare the output with the table. Try **List outstanding items** and **Prep next meeting**. Verify the draft has no invented owner or budget amount. It should remain a draft.
- [ ] Inspect the actual text before copying or sharing. Keep your private thoughts out of the shared version. Report any unexpected inclusion of the rehearsal code with this fictional example. Generated text can be wrong even when it has a citation.

## 3. Put a meeting on Home

Run this from the repository root to create a disposable calendar file for **tomorrow at 10 am** in your current time zone. The command prints its location. It never contacts a calendar service.

```sh
bun scripts/meeting-trial.ts
```

- [ ] Choose **Calendars → Import or subscribe**. Select the printed `.ics` path using **Command-Shift-G** in the Mac file picker. Check the preview, import and look for “Launch review (sample)” in **Coming up**. This invitation has no attendees or join URL.
- [ ] Open the event and add a preparation question. Return to the event and check your question. The pasted transcript and this event are separate exercises.
- [ ] Try a calendar already on the Mac, select one calendar and refresh. Check that unselected calendars stay out of the agenda. A file is a snapshot. A subscribed feed can refresh. Treat a private feed URL like a credential.
- [ ] In a build with [provider registration](../calendar-release.md), try browser sign-in, cancellation, selection, refresh and disconnection for Google or Microsoft. If setup is unavailable, use the Mac calendar or file path above. [More calendar scenarios](./calendar-onboarding.md)

### Try the interface on a small screen

- [ ] In Home, toggle **Week**. Use the arrow keys to focus another date and Return to select it. Return to **Today**. Use the bell to inspect reminder settings. No meeting should start.
- [ ] In **Chat**, try a two-line question with Shift+Return. Select a slash recipe and check the sources before running it. After using three different single-meeting transcript recipes, look for **Favorites and recent recipes** under **Write from this meeting**. Moving through the choices should only preview them.
- [ ] Open notes with several sections. Choose a heading in **Jump to section**, then widen the window to try the side links. Turn on Reduce Motion and repeat. A selected heading should receive keyboard focus.
- [ ] Open the website sample, replay the call and pause the example. Check the budget against the speaker’s words. Compare the email and action items. Try the shortcut reveal with Return. The demo uses fictional material and never asks for microphone access.

## 4. Compare speech models on the same recording

Use a supported Apple silicon Mac. Start with **Hinglish · Flex**, Nemotron 3 speaker separation and the English translation pack. Your voice typing model handles live preview separately. Complete downloads while online. The app can load a model into memory later even when the download is complete.

Make a short recording with two consenting speakers. Leave a pause between turns. Add at least 40 seconds of uninterrupted English, then switch back to mixed speech. Use the same audio each time.

| Speaker | Read aloud                                                                                                 |
| ------- | ---------------------------------------------------------------------------------------------------------- |
| A       | Friday ko launch nahi karenge. Monday ko karte hain, testing ke baad.                                      |
| B       | Budget abhi approve nahi hua hai. Final estimate ka wait kar rahe hain.                                    |
| A       | I will send the revised plan by Thursday. We agreed on a launch date, but we still need a budget decision. |
| B       | Ek correction, revised plan Sam bhejega.                                                                   |

- [ ] Choose **Import audio**. Follow separation, transcription and translation. Check the final English text for negatives, corrections, dates and names. The correction makes Sam the final owner. Check playback around the language switches.
- [ ] Rename **Speaker 1** and **Speaker 2** in the meeting. Check other turns from the same speaker, reopen the meeting, then check a different meeting for unintended renaming.
- [ ] Compare speaker separation on the same file with Nemotron 3 Fast128 and Offline. Install only the selected pack for each trial. Confirm Fast128 stays the default for a legacy meeting. Check that a resumed job uses its original preset and that switching presets invalidates cached turns. A missing pack should link to the selected download.
- [ ] Repeat the import with Maya and Trelis in separate trial meetings. Score each against the spoken facts, missed words, speaker changes and silence. Keep natural crosstalk as a separate stress test. A scripted clip cannot measure performance on your everyday calls.

## 5. Test a live call and a shared screen

- [ ] Get permission from everyone. Use a test call in Zoom, Google Meet or Teams. Choose **Record meeting**, allow the requested Mac permissions and select the intended audio source. Confirm both sides are audible on playback. If only one side is present, check the input and computer audio settings separately.
- [ ] Enable window analysis for the test. Check automatic selection with one clear call window, then try manual selection with two candidates. Confirm the selected window before showing any material. Use a slide with “Trial forecast 14 → 18” and a rising line. Change the slide, pause capture and show a different number while paused.
- [ ] Check each screen feature separately. When presentation understanding is off, expect no slide text or images. With speaker identification off, expect no participant names or speaker clues. Stop screen context from the orb while audio continues. On lock, permission loss, tab changes or a closed call, expect screen analysis to suspend. If the chosen audio app quits before startup, recording should require a new choice. It must never widen to the whole computer.
- [ ] Choose **Stop and transcribe**. Compare the final transcript with the live preview. Check the timestamped screen evidence, chart description and the absence of the paused slide. By default the app discards frames after processing. Derived text can stay with the meeting. A small model can miss or misread a chart.
- [ ] Take turns across several active-speaker highlights. In an app-scoped recording the system audio and the selected call must belong to the same app process. Automatic names require three independent episodes of isolated remote audio with a consistent visible speaking cue. Check the supporting times against playback. Repeat with all computer audio for suggestions requiring review. Mic-only audio, overlapping voices, pinned tiles, participant lists and unfamiliar windows must never assign names. Confirm, dismiss, undo and manually rename a speaker, then reopen the meeting.
- [ ] Repeat with selected slide saving turned on. One stable crop can wait in memory. Choose **Save slide** for one slide only. Try switching slides during the save and verify the app rejects a stale choice. After stopping, reopen the note and check the slide timestamp, delete it, then remove screen context. Confirm earlier automatic names return to numbered labels while confirmed or manually edited names remain. Saved images should never appear in notes, search, exports or MCP results.
- [ ] Run `bunx playwright test tests/meetingScreen.spec.ts tests/meetingMedia.spec.ts tests/noteCitations.spec.ts` for browser fixtures. For on-device OCR of synthetic call layouts, run the compile and test commands in `src-tauri/swift/tests/ScreenContextTests.swift`. Both suites use fictional data. A live call still needs separate verification.

## 6. Check speed, recovery and privacy

- [ ] With downloads complete, disconnect the network and repeat a local import and recipe. Calendar updates, provider sign-in and remote dictation services require a connection.
- [ ] In Activity Monitor watch memory pressure and the SilkScribe workers during a first and second run, then again after idle time. Record the time to first progress, completion time, peak memory and what remains resident. A warm worker can remain briefly for reuse. Installed files stay on disk.
- [ ] Cancel a test job, reopen it, check **Needs attention** if shown and retry from retained audio. Confirm the private text survived. Avoid deleting the recording until playback and retry checks are complete.
- [ ] Try [voice typing](../voice-typing.md) in a scratch document. Check insertion, cancellation and a custom replacement separately from meeting transcription.

When reporting a problem, include the build, macOS version, chip, RAM, installed packs, selected language, elapsed time and the first unexpected step. Use fictional examples. Omit credentials, private links, personal recordings and real meeting notes. Remove the test source and sample meetings when finished.

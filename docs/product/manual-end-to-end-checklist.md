# Manual acceptance for the desktop app

For a local development run start with the [walkthrough](./local-testing.md). This checklist adds clean-machine, real-device and release tests. Run commands from the repository root. Use a disposable profile and fictional or consented material. Record build, hardware, OS, settings, worker fingerprints and pack revisions alongside each result. Mark missing prerequisites as blocked.

## 1. Verify direct downloads

- [ ] Start without an account, calendar, model or permissions. Create a note, navigate away and reopen. Inspect it after restart.
- [ ] On Apple silicon with macOS 15 or later, select Hinglish · Flex for meetings. Verify the planned download includes Nemotron 3 and Indic translation. Change the import selection independently. Install the 2B notes model for a compact first run.
- [ ] Interrupt installation, restart and resume. Check that progress accounts for existing bytes. Verify installed sizes and SHA-256 against the [catalog](../../src-tauri/resources/local-models.json). Exercise repair on a disposable damaged install.
- [ ] Check the pinned Hugging Face sources, pack licenses and attribution. Test Maya and Trelis separately when the machine has sufficient headroom. Verify the standard path still works without the optional cached decoder.

## 2. Distribution packaging

For release owners, use the [direct release guide](../direct-download-release.md) and [worker verification](../../scripts/local-models/README.md#verify-distribution-builds). On the build machine configure the Developer ID identity, notarization and updater secrets outside the repository. Build MeetingCore with the same signing identity as the app. Keep optional engines separate.

```sh
bash scripts/local-models/build-meeting-core.sh
bun run app:build -- doctor --mode distribution --arch aarch64
bun run app:build -- build --mode distribution --arch aarch64 --bundles app,dmg
```

- [ ] Verify that only MeetingCore ships in the runtime folder of both the mounted DMG and extracted updater. Verify the five optional archives independently. Check nested signatures, matching fingerprints, offline startup, stapling, Gatekeeper, installer and updater signatures.
- [ ] Install the resulting package on a clean Mac without development tools, Python or a Hugging Face login. Compare observed transfers against [the download guide](engine-downloads.md). Record only asset names and byte counts. Exclude credentials and request headers.

### Installation faults and app updates

Use a disposable macOS account. Start each independent trial with a known inventory of installed packs. The [delivery log](implementation-todos.md) distinguishes the checks already run from this acceptance plan.

| Trial | Expected result |
| --- | --- |
| Launch offline with an empty library, paste the sample and restart | The library works. No optional engine is necessary to read the sample. |
| Install Flex and 2B notes with no other selections | Only translation and notes engine archives are needed. The Flex, Nemotron, Indic translation and 2B weight sets complete. |
| Pause during an archive, quit, then resume. Repeat with a large weight file | Resumed bytes count once. A full response to a range request safely restarts that file. A partial engine cannot launch. |
| Simulate a damaged archive and a truncated weight in a test fixture | Reject each before activation. Retrying fetches the failed file. A previously valid installation remains usable. |
| Fill a disposable test volume until there is room for the compressed engine but insufficient space to unpack | Stop with a space warning. Free space and retry. Check the app library and earlier completed packs. |
| Add 9B after 2B on a suitable Mac and remove 2B | Only the new weights are needed. A fresh offline question using 9B still works. |
| Apply a signed app update with identical engine pins | No engine or weight download. Compare installed identities, restart offline and generate a new transcript and recap. |
| Test a changed identity in a dedicated signed test build | Only the changed engine needs replacement. Cancel once, then complete setup and test both the new feature and an unaffected feature. |

## 3. Product setup on a clean Mac

- [ ] Skip calendar setup. Connect a sample calendar later. Open a recurring event, type questions, join, return and confirm the same note. Repeat after moving an occurrence. Follow [provider acceptance](../calendar-release.md) for registered clients.
- [ ] With microphone and Accessibility denied, import WAV, MP3, M4A, FLAC and OGG files. Check playback. Paste plain text and timed subtitles. Only timed content should offer timed export.
- [ ] Select a microphone and computer-audio source, handle permission prompts and restart if macOS requests it. Record two consenting speakers. Pause, resume and stop. Try Save for later separately. Check overlap and unnamed turns against the audio.
- [ ] Enable screen context separately. Test each supported call app, two candidate windows, switching sources, a shared chart and revoked permission. Verify evidence timing, retained text, unchanged manual names and the absence of saved screenshots.
- [ ] Generate English notes. Check corrections, uncertainty markers, sourced dates, owners, negations and assignment language. Reopen the saved meeting. A notes failure must leave a usable completed transcript.
- [ ] Put a unique fictional phrase in private writing. Verify scope in questions, recipes and export previews. Opt into Notes and reopen export to check reset. Review how a personal enhancement can use the notebook.

## 4. Local and offline verification

- [ ] After installation, block networking and repeat import, recording, speech, speaker separation, notes, playback and export. Restart offline and repeat. Connected calendar refresh and new model downloads need network access.
- [ ] Run [packaged smoke tests](../../scripts/local-models/README.md#verify-actual-inference). The smoke cache is separate from the app. Use `--download` only when populating it. Check actual speaker turns and timestamps against annotated speech. Keep raw output private.
- [ ] Time both [Stop and import through rendered notes](../../scripts/local-models/APP-TIMING.md). Record failures, memory pressure, swap, peak usage and whether idle workers release memory.

- Test microphone unplug/replug, output-device changes, permission denial/revocation, sleep/wake, near-full disk, interrupted import/recording, worker crashes, cancellation and app restart. Use a disposable test account/storage volume for fault testing. Verify saved media is recoverable and retry does not duplicate documents.
- Test headphones and loudspeaker echo, overlapping voices, mixed languages, accents, silence and multi-hour meetings. Review transcripts, timestamps, recording-wide identities and source-supported notes against annotations. Follow [evaluation instructions](../../scripts/local-models/EVALUATION.md), including full-precision/quantized and CPU/acceleration comparisons on identical input.
- Edit text, rename/merge/reassign speakers, create notes, replace one generated notes section, search, close/reopen and restart. Verify edits persist and stale-note status is correct. Export TXT, Markdown, SRT, VTT and JSON. Inspect them in independent consumers.
- Delete managed audio and verify transcript and notes remain. Move a meeting to Trash, check exclusion from search and drafts, restore and reopen. Verify redaction and permanent deletion on separate disposable records. Confirm existing dictations survive migration and independent retention settings.
- Review VoiceOver, keyboard-only navigation, 200% zoom, both themes, reduced motion and Arabic RTL. Have native speakers review translated copy.

## 4b. Real Mac integrations

Run these cases with the relevant settings enabled. Record the host app and permissions. Use synthetic text and test credentials throughout.

| Test | Expected result |
| --- | --- |
| Clipboard restore | Copy an image, then dictate into Notes. Verify the text lands, the image returns and a clipboard manager does not save the temporary dictation. Repeat in Slack or VS Code while indexing to catch premature restoration. |
| Sensitive clipboard | Copy a fictional password from a password manager. Dictate, then check that the sensitive item was not put back on the clipboard. |
| Remote desktop | Dictate into Screen Sharing or Microsoft Remote Desktop. Check that the remote side receives the text and that delayed pasting can use the retained clipboard. |
| Per-app styles | Try the same sentence with different styles in Messages and Mail. Verify that nearby text is excluded in a password field. |
| Command mode | Select text in TextEdit, Mail, Slack and VS Code. Hold the configured command shortcut and say “make this shorter”. Check replacement and clipboard restoration. Repeat with no selection and immediately after launching an Electron app to exercise copy fallback. |
| Hands-free and held keys | Tap briefly, wait for Hands-free and press again. Repeat while the microphone starts slowly. In toggle mode, stop a command with keys held. Verify the release-keys prompt and unchanged selection. Check ordinary dictation separately. |
| Call detection on macOS 14.2+ | Leave Slack idle and join Zoom or Teams. Time the prompt, verify the named app and capture scope, mute briefly and check for duplicate prompts. End the call. Repeat with Always-on microphone enabled. Voice Memos alone should not trigger an offer. |
| Calendar reminders | Enable reminders, connect a source and watch an upcoming invitation without relaunching. Compare the prompt to the configured lead time, open the prepared note and verify the occurrence title. |
| Live text | Use `scripts/dictation-latency.ts` with Parakeet V3 for a day each with preview disabled and enabled. Investigate p95 `total_ms` increases above 300 ms. |
| Questions | Time a first question and a follow-up. Open each citation and play it where possible. Ask again during transcription, check any busy message and confirm dictation still works. |
| Preview languages | On a Mac set to Japanese, inspect the initial app and tray languages. Enable Preview languages in Settings → General and verify both surfaces. |
| Draft review | Generate a follow-up and a weekly recap. Inspect claims and sources before copying. Check pasted text in a local scratch file. No message should be sent or calendar item created. |
| External library access | In a fictional profile, enable “Let AI apps read your library”. Add the copied MCP configuration to a trusted client, restart and ask for a test meeting. Disable access in SilkScribe. Check the next request is refused. |
| Memory over time | Leave call detection and calendar refresh active for a day. Compare `leaks SilkScribe`, resident memory and child processes at idle before and after the run. |

## 5. Release acceptance

Record results against the exact app build, model hashes/revisions, worker fingerprints, hardware, OS and test corpus. Fix failed acceptance cases before release. Accuracy, factuality, memory bounds and clean-machine behavior must not be inferred from tiny smoke tests or signature success.

Record outstanding failures and missing hardware in the [qualification log](./implementation-todos.md). Check the [release matrix](./workspace-implementation-status.md) before publishing feature claims.

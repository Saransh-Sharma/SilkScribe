# Meeting engine verification

Use [the setup guide](README.md) to build the local runtime, [local testing](../../docs/product/local-testing.md) to exercise SilkScribe, and [the release checklist](../../docs/product/implementation-todos.md) for open acceptance work.

## What runs where

| Path                  | What to exercise                                                                             | What a pass establishes                                                     |
| --------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Browser fixture       | Synthetic meetings, review queue, citations, private writing, calendar and export flows      | Frontend behavior against simulated native commands                         |
| Native desktop        | Real audio import, managed media, editing, recovery and persisted state                      | Behavior of the installed build with the selected permissions and resources |
| Apple silicon workers | Nemotron 3, Flex or alternatives, English translation, notes, optional screen interpretation | Behavior of the specific runtime, downloaded packs, inputs and hardware     |
| Release package       | Verification inside the app, clean installation, permissions, offline inference and update   | Evidence about the signed artifact the user will receive                    |

A successful run in one row does not qualify the others. In particular the live preview uses the dictation engine. Check the saved transcript and English notes after final processing.

## Recorded development checks

The [PR 10 development run](https://github.com/Saransh-Sharma/SilkScribe/pull/10) used an Apple M4 with 24 GiB and significant concurrent activity. Treat these as historical observations. Rerun affected checks on the exact build under review.

- Native testing covered 285 Rust tests plus three opt-in checks using a temporary Keychain entry, ffprobe and the synthetic planner fixture. The frontend ran 93 unit tests. Worker, model-tooling and release suites passed 48, 34 and three tests respectively.
- Chromium passed 185 of 186 cases on the first attempt. A private-editor case timed out before the fixture loaded, passed on retry and passed three more runs with retries disabled.
- An isolated, ad-hoc debug app opened a synthetic five-turn meeting with two seeded review items. Keeping one passage and correcting the other cleared both flags. The correction persisted after reopening, with budget and deadline unchanged. A read-only database check after exit confirmed the edit and SQLite integrity.
- Rebuilt workers passed signature, offline startup and manifest checks covering 9,937 entries. This happened separately from the desktop review test. See [paired qualification](QUALIFICATION.md) for the speech results, including a missed factual error.
- Frontend production build, lint, translations, Rust formatting and Clippy passed. The Store configuration compiled with two unused-code warnings. Windows and Linux compilation is separate from desktop or worker acceptance.

Earlier packaged Qwen ASR, alignment and larger notes engines passed short English smoke tests with networking denied. Reverify every included worker after packaging. Older signatures and performance samples cannot qualify a new binary.

## Remaining acceptance work

- [ ] Score three to five consented bilingual meetings with [independent reference and factual review](EVALUATION.md). Include long English stretches, overlap, changed amounts, negation, names, deadlines and microphone distance.
- [ ] Measure [Stop and import to complete notes](APP-TIMING.md) separately on an idle Mac. Repeat cold and warm runs. Include lower-memory machines, pressure transitions and long recordings.
- [ ] Check Zoom, Meet and Teams live with actual permissions, pause, speaker changes, shared content, device switches and capture interruptions. Inspect visible labels, missed speech and false attribution.
- [ ] Exercise direct calendar sign-in, refresh, revocation and disconnect using [registered desktop clients](../../docs/calendar-release.md). Test VoiceOver, denied permissions and offline recovery.
- [ ] Verify all shipped components inside the [signed direct-download app](../../docs/direct-download-release.md), including clean installation, notarization, rollback and updater compatibility. Repeat supported workflows on other target platforms.

Keep raw audio, reference files, reports and personal screenshots out of Git. Record the revision, chosen packs, runtime fingerprints, hardware and any failed trials alongside each local result.

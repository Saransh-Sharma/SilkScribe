# Personal meetings delivery and validation

[Engineering guide](./silkscribe-execution-plan.md) · [Local walkthrough](./local-testing.md) · [Release matrix](./manual-end-to-end-checklist.md)

## Apple silicon release 1.2.0

The [release change](https://github.com/Saransh-Sharma/SilkScribe/commit/36ca0c48545be37ce8d8deb742d07d62a4cc26db) separates the app, five optional engines and model files. See [download sizes and setup](engine-downloads.md) and [release verification](../direct-download-release.md). Older bundle counts below describe earlier builds.

### Evidence for this change

- The local Rust library suite passed 291 tests with four opt-in checks skipped in the default run. The frontend passed 99 unit tests. The build CLI passed 32 tests when run with explicit test paths.
- A separate opt-in Rust run checked archive digests, extracted the actual five signed archives through the app installer code and ran the runtime verifier with networking denied. It checked 1,049 Developer ID signatures and 21,940 manifest records. Each engine answered its startup probe.
- In separate network-denied runs with preloaded model files, Qwen3 speech and alignment returned the move from Friday to Monday, pending budget and Thursday review from synthesized speech. On a different two-turn text fixture, Qwen3.5 9B returned two summary statements with the expected source IDs. These trials exercised individual executables with cached inputs. They leave the first download, microphone path and complete in-app session untested.

### Next checks in order

1. **First use on a clean Mac.** Follow the [installation matrix](manual-end-to-end-checklist.md#installation-faults-and-app-updates) without a developer checkout or model cache. Measure time and bytes through the first usable transcript, then through the first cited recap. Pass when the standard path needs only its two optional engines and a second new example works offline after restart.
2. **Recovery under interruption.** Pause once in each transfer stage. Exercise an interrupted extraction, insufficient space and a failed integrity check in a disposable account. Compare requested byte ranges, accepted file digests, available packs and saved meetings before and after retry. Keep network traces free of request tokens and meeting content.
3. **App-only update.** Install a second signed version with the same engine pins. Test a new transcription and question after relaunch. Require zero engine and model bytes in the update. Repeat with one changed pin in a test build and check that only that engine is replaced.
4. **Storage after switching models.** Measure actual disk use after adding 9B, removing 2B and cancelling a vision transfer. The current app retains shared engines. Before adding cleanup, map every installed pack to its consumers, include staged files and running jobs, and test removal without breaking the remaining offline models.
5. **Investigate duplication only if measured.** Group identical files across engines by digest and count duplicate compressed and installed bytes separately. Evaluate common dependencies only where Python, native libraries and Transformers versions are compatible. Compare cold start, signature verification and isolated recovery with today's independent archives. Keep the smaller app and updater limits in every trial.

## Interface and website

See the [delivery log](./rare-ui-delivery.md) for the recording controls, model and calendar experiences, personal recipes, source-linked walkthrough, browser tests and scoped performance measurements. The measurements below refer to their original revisions.

## Reliability work at revision `511c654`

[PR #10](https://github.com/Saransh-Sharma/SilkScribe/pull/10) follows the personal meetings work in PRs #7–9. Results below are specific to the tested revisions and development environment. Older counts and smoke results are retained for comparison.

- [x] Local checks passed for 285 native tests plus three opt-in checks covering synthetic Keychain rotation, independent subtitle parsing and production clip export. The frontend passed 93 unit tests. Workers passed 48 tests, model tooling 34 and release tooling three. Formatting, Clippy, lint, strict translation checks, frontend production build and local store compilation ran. The store build emitted two unused warnings.
- [x] Chromium passed 185 journeys on the first attempt. A private-editor fixture timed out, passed on retry and then passed three repetitions with retries disabled.
- [x] In a separate ad-hoc Mac development profile, exercise two synthetic review flags at 0:03 and 0:12. Keep the budget line, edit the other and reopen. Both choices persisted, review cleared and SQLite quick check returned `ok`. This tested the editor on seeded data.
- [x] Check signatures and network-denied health for the tested development workers. Manifest validation covered 9,937 entries across translation (90), notes (3,584) and Hinglish (6,263). This is a subset of the full release package.

### One synthetic diarization trial per configuration

A 600-second two-voice fixture ran on an M4 with 24 GiB under memory pressure. Scoring included overlap, zero collar and the reference pauses.

| Configuration | Diarization time | Diarization error | Peak resident memory |
| --- | ---: | ---: | ---: |
| Standard fast128, all compute units | 53.65 s | 6.90% | 299 MiB |
| Experimental offline, CPU and GPU | 26.17 s | 6.66% | 392 MiB |

Compute settings differed. These individual observations cannot rank engines or predict time to a saved recap. Controlled trials and human acceptance remain open below.

## Delivery

- [x] 01 · Record baselines, add synthetic meetings, calendar fixtures, privacy canaries and window simulations.
- [x] 02 · Run packaged Nemotron, Flex, Maya, Trelis, translation, notes and vision smoke tests on Apple silicon.
- [x] 03 · Add event identity, explicit private retrieval, transcript-only draft inputs and Trash exclusion.
- [x] 04 · Implement meetings-first Home, personal navigation, standalone prep notes, private editing and a separate Voice typing page.
- [x] 05 · Add pinned Hugging Face manifests, dependency setup, repair and download progress. Preserve separate meeting and import choices.
- [x] 06 · Run ASR once per stage and reuse a single notes process by installed model and runtime. Evict on capture, competing inference, memory pressure, or idle timeout.
- [x] 07 · Separate speakers before ASR on mixed speech, bound turns, leave overlaps unnamed and translate in memory. Preserve live dictation preview and import plain text or timed subtitles.
- [x] 08 · Keep playback, source timestamps, retries, speaker corrections and local review usable without screen access.
- [x] 09 · Add skippable onboarding and settings for Google, Microsoft, Mac calendars, ICS and subscribed feeds. See the [provider checklist](../calendar-release.md).
- [x] 10 · Link reminders and manual starts to occurrence notes. Prepare from earlier meetings and file recurring events.
- [x] 11 · Sample a confirmed call window, discard frames, retain timestamped text and speaker evidence, and use a 4-bit SmolVLM 256M for visual categories.
- [x] 12 · Generate English notes with citations, review changes and retain the original private writing independently.
- [x] 13 · Add multiple folders, series rules, person and company labels, scoped search, Trash and restore.
- [x] 14 · Add scoped private threads, explicit private-note questions, cited answers, live preview excerpts and meeting preparation.
- [x] 15 · Implement all 53 recipe entries, gallery, search, saved recipes, remix, testing, grouped generation and review.
- [x] 16 · Keep external actions draft-only. Separate review and copy from personal archive export.
- [x] 17 · Integrate local Botijo avatars, Ruido interactions, retention controls, redaction journaling and recovery tests.
- [ ] 18 · Qualify production signing, performance and real-world behavior. Open checks below.
- [x] 19 · Published and reviewed [PR #7](https://github.com/Saransh-Sharma/SilkScribe/pull/7).

## PR review and integration

- [x] Verify private block sources and guarded edits, migration recovery, image redaction and speaker identity disambiguation.
- [x] Reproduce and address Windows ONNX Runtime directory creation during the compile check.
- [x] Test scoped token parsing, provider error handling, pagination boundaries and local Keychain rotation with synthetic values.
- [x] Build and exercise grouped generation and transient live questions, including 151 selected meetings in Chromium and 2,500 in Rust.
- [x] Exercise real Ruido rendering, native route decisions, stale playback cancellation and native Vision text recognition on rendered fixtures.
- [x] Add cold memory estimates, guard active generation under sustained pressure, and release idle workers.
- [x] Wire signed worker packaging, optional provider build variables and post-bundle validation into the macOS release workflow.
- [x] Exercise the signed development app with a clean, isolated local library, a synthetic calendar and mixed-language audio.
- [x] Verify the available bundled workers without network access. Track the final platform checks and merge on [PR #7](https://github.com/Saransh-Sharma/SilkScribe/pull/7).

## Follow-up after merging PR #7

- [x] Reconcile the model catalog and smoke commands with direct Nemotron downloads. Remove obsolete speaker dependencies.
- [x] Test download cancellation and activation recovery, checkpoint identity, silence-aware splitting, load progress, memory admission and bounded retries.
- [x] Verify alternate transcript comparisons, protected corrections, section undo and redo in native store and browser tests.
- [x] In the ad-hoc signed desktop app reopen a synthetic Flex transcript, merge two speakers, undo, compare Maya on the saved audio, apply two changes, undo and reapply. The corrected budget line stayed protected. Memory admission offered Maya and held back Trelis.
- [x] Add sentence-level checks for dropped negation, defer translation for clear English modal clauses and exclude flagged evidence from automatic notes, chat, recipes and accepted comparison changes. A marker remains in the editable transcript with the original playback position. This heuristic cannot catch all errors or recover words lost during recognition.
- [x] Exercise Apple Vision on rendered call windows and verify changes to the selected source invalidate stale context.
- [x] Add the [paired worker comparison](../../scripts/local-models/QUALIFICATION.md). The ten-minute synthetic Nemotron pass separated two voices. Local Rust checks passed 258 tests plus both opt-in tests. Worker and model tooling passed 39 and 17 tests.
- [ ] Complete all three ten-minute ASR runs under controlled load. The first Flex run stopped at 9 of 148 clips after 16m32s with concurrent compilers and memory pressure. No valid ASR score was produced.
- [x] Run platform checks and resolve packaging, privacy, translation and memory review findings on [PR #8](https://github.com/Saransh-Sharma/SilkScribe/pull/8).

## Personal journeys audit after PR #8

- [x] Open the prepared note when joining from either the Home calendar or reminder.
- [x] Display time-aligned screen evidence on note citations and let users change the personal date without editing the event.
- [x] Filter the Library by local date before pagination, open the precise transcript hit and file a selection without losing other folder memberships.
- [x] Review and apply a local rewrite to one selected bullet without changing other notes.
- [x] Account for downloaded bytes when resuming model setup.
- [x] Synchronize primary folders with Organize, bound the weekly recap to the current time and suppress obsolete file links when a provider event moves or loses its link.
- [x] Run native, browser and localization checks. The first [Mac check](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52503714776) reported 273 Rust tests passing and two opt-in tests. Of 177 Chromium tests, two dropdown tests needed retries. After fixing menu positioning and focus, both passed five consecutive runs with retries disabled.

[PR #9](https://github.com/Saransh-Sharma/SilkScribe/pull/9) records the review and platform checks. Development bundles use a separate synthetic library and ad-hoc signing. The production qualification requirements below remain open.

## Earlier personal meetings verification

Baseline on this Mac was 203 Rust tests, 21 frontend unit tests and 137 Playwright tests. One Rust test was ignored.

- [x] 246 Rust tests passed, two ignored in the standard run. The opt-in Keychain rotation test also passed on this Mac. Cargo fmt and Clippy checked the library.
- [x] 82 frontend unit tests and 36 Python worker tests passed. All 53 recipes were exercised with mocked generation.
- [x] TypeScript, ESLint and the Vite production build passed. Strict translation validation passed across 16 non-English locales. Computer Use exposed an issue with the application’s inline fallbacks. The calendar fixture now loads the production translation setup.
- [x] 161 Chromium tests passed in one run with three workers.
- [x] 10 synthetic Swift screen checks, 20 targeted calendar and related Rust checks, and simulated redaction recovery.
- [x] Direct model downloads checked against pinned sizes and hashes. No model weights, private calls, provider secrets or captured frames belong in Git.

## Model checks and limitations

- A synthesized English call moved a launch from Friday to Monday. FluidAudio 0.17.4 initially trapped converting half precision values. The Swift build now adjusts the unsigned exponent in its isolated checkout. Flex in Hindi mixed mode transcribed some English phonetically. The first translation dropped a sentence. Splitting by sentence preserved the reschedule on retest. Maya and Trelis both recovered the change on this same short sample.
- A packaged 9B MLX worker processed fictional Roman Hindi-English input. It kept Friday, Thursday and the unapproved budget, answered the speaker question correctly and excluded the private test concern from the outward email. It overinterpreted an acknowledgment and omitted a standalone private point from the recap. The original remains in the private editor. A prompt adjustment alone still overinterpreted courtesy, so the final source removes standalone thank-you phrases from recap inputs. A regression test and a repeat run of the final source kept the deadline, negation and owner and omitted the unsupported acknowledgment. The packaged measurement preceded that filter.
- The packaged notes, follow-up and answer took approximately 56, 14 and 8 seconds in one reused process with about 5.61 GB peak reported device allocation. This is one smoke run under load. Two synthetic chart classifications took 14–40 seconds depending on the worker location and concurrent activity. Unrestricted captions invented numbers, so interpretations are constrained and corroborated against speech. OCR supplies visible details.

## Native development verification

The ad-hoc signed app ran on Apple silicon in an isolated profile. Computer Use opened a recurring ICS event, typed a private note, navigated away and reopened it after restart. Calendar settings showed the configured file and unavailable direct sign-in choices. The Google and Microsoft client variables were absent. No real account, participant or system permission was used.

A 16-second synthetic Hindi-English import exposed a second ASR pass after Flex. After the fix, retry completed and separated two voices, retained the Friday-to-Monday change and Thursday deadline, but mistranslated the budget negation. The editor saved the correction and both new names. The 2B recap kept the dates and linked to the correct passage, but omitted the budget. A follow-up initially returned a date as a citation. The worker now asks for structured source IDs and leaves ambiguous first-person email commitments for review. After rebuilding, Computer Use confirmed that copying remained disabled until the owner was edited, the question returned Thursday with a supporting passage, and private writing appeared only in the opted-in export preview. Reopening the same export reset the opt-in.

The 2B worker ran offline on one synthetic two-passage example across all 53 recipes after a private question in the same process. 52 recipes returned text with valid source IDs. The product feedback recipe returned no supported answer. None repeated the test-only private phrase. Some drafts invented links between facts, assumed an identity or misclassified pipeline risks. The app therefore asks for review before copying first-person claims. The last worker changes cover multiline email signatures and structured source objects. A rerun of the latter input correctly resolved its IDs but still inferred a cause for a reschedule. These checks do not establish model accuracy.

The initial offline health checks covered 15,567 manifest entries and 565 nested ad-hoc signatures across translation, Hinglish, vision and notes. The Swift MeetingCore binary and app passed separate signature checks. The development bundle did not contain the legacy Qwen ASR worker. Developer ID, Gatekeeper and notarization require the release credentials.

The smaller 2B MLX pack generated English notes with source IDs and an English email draft from two fictional English turns under network denial. Its peak reported device allocation was approximately 1.48 GB. Some answers lacked usable citations and were suppressed. A raw code-switching prompt lost a budget detail. The default transcription pipeline translates speech before summarization. The 0.8B alternative failed strict JSON validation and is excluded.

## Release qualification outside the development build

- [ ] Validate real bilingual meetings and extended English stretches, distant microphones, conflicts, owner and deadline accuracy and interruptions on 8, 16 and 24 GB Macs. Verify native capture, dictation coexistence, disk limits and measured cold/warm memory recovery under sustained use.
- [ ] Validate real Zoom, Meet and Teams layouts and permission loss. Optimize cold vision startup. Chart, diagram and demo understanding is conservative. Do not rely on inferred names without review.
- [ ] Supply registered OAuth client IDs and exercise provider consent, refresh, revocation, private feeds, calendar reconciliation and signed macOS permission prompts.
- [ ] Independently review all recipe outputs on human-annotated examples. Automated coverage includes the entire gallery, 151 selected meetings in the UI and 2,500 meetings in native reduction tests.
- [ ] Verify hardware audio routes, VoiceOver and long-running upgrades across supported machines. Ruido now uses offline rendering with native output selection, capture suppression and cancellation.
- [ ] Qualify the complete Developer ID build on a clean offline machine, including notarization, nested signatures and rollback. See [personal library recovery](./personal-library-recovery.md).

## Accuracy and performance after PR #9

Baseline `3fdfb65`. Implementation and validation are tracked separately.

- [x] Score overlapping speech, matched speakers, critical facts and unsupported claims. Bind cached [benchmark stages](../../scripts/local-models/QUALIFICATION.md) to their inputs and report incomplete runs.
- [x] Use the production planner on the ten-minute script. Preserve pause boundaries, overlapping speech and isolated channel activity. Avoid resampling 16 kHz PCM or duplicating an app-owned Float32 mix.
- [x] Pin the optional stateful Flex decoder and offline Nemotron pack. Require the requested implementation in benchmark mode. Keep the offline diarizer experimental.
- [x] Reuse prompt planning across notes steps and reduce chunks chronologically. Release idle workers under pressure and bound speech reads and capture buffering.
- [x] Separate call evidence and protect manual speaker names. Keep rejected claims out of notes and offer timestamped transcript review.
- [x] Invalidate dependent personal data and test supported and missing evidence for all 53 recipes with simulated outputs.
- [x] Test installer and updater metadata checks with disposable signatures before any release upload.
- [x] Add a [one-run, content-free timer](../../scripts/local-models/APP-TIMING.md) for Stop and import through saved notes rendering. Count incomplete notes, unresolved review and missing requested speakers as failures.
- [x] Exercise native, Swift, frontend, worker and benchmark tests. Check review, correction and autosave in a synthetic browser profile.
- [x] Exercise the development app and verify the worker subset listed above.
- [ ] Confirm the final hosted checks on the exact merge candidate.
- [ ] Run paired cold and warm trials on an idle M4 with 24 GB RAM. Keep Stop and import results separate. Record wall time, peak memory, swap change and failures for at least five runs per condition.
- [ ] Compare Flex, Maya and Trelis on the same synthetic and consented recordings. Human review must cover long stretches of English, negation, conditions, numbers, owner assignment, dates, interruptions and speaker attribution.
- [ ] Gate alternate prompts, stage concurrency and changes to defaults on correctness, measured available memory and the serial baseline. A ten-minute meeting in under 60 seconds is a target.

### Local evidence

The same stored Nemotron response for 600 seconds of scripted 16 kHz audio generated 148 intervals in the earlier plan and 75 in the production import plan. An interval intersection check found all original speech covered under the original speaker labels. Audio sent to ASR increased from 506.28 to 529.56 seconds as short silent gaps were retained. Fewer calls do not establish accuracy or elapsed time. A preliminary 65-clip run resampled the input and is excluded.

The Mac reported memory pressure during development. The controlled trials above remain open. Synthetic layouts, temporary Keychain credentials and generated signing fixtures do not verify a real call, provider consent or a distributed update.

The network-denied cached Flex worker returned identical text on a repeated speaker A, B, A test without fallback. Three short excerpts took 124.52 seconds. A subsequent fresh worker with three longer production windows took 16.64 seconds. Input sizes, system load and system caches differed. These runs cannot measure a speedup. The updated translator preserved the budget negation and the future commitment, and flagged a request incorrectly translated into an assignment. The other turn still confused “support team” and “three customers”. The fixture is a regression diagnostic and fails factual acceptance.

# Personal meetings implementation

[Execution plan](./silkscribe-execution-plan.md) · Base ae00353 · Branch feature/personal-meetings

These checkboxes track delivered work and separate outstanding release checks. The design documents describe targets, including work beyond this PR.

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
- [x] 19 · Published and checked [draft PR #7](https://github.com/Saransh-Sharma/SilkScribe/pull/7).

## Verification

Baseline on this Mac was 203 Rust tests, 21 frontend unit tests and 137 Playwright tests. One Rust test was ignored.

- [x] 222 Rust tests passed, one ignored. Cargo fmt and Clippy checked the library.
- [x] 77 frontend unit tests and 30 Python worker tests passed. All 53 recipes were exercised with mocked generation.
- [x] TypeScript, ESLint and the Vite production build passed. The translation checker warns about English fallback for new UI strings.
- [x] 149 browser tests passed. Two earlier runs were interrupted by the development server reloading after documentation writes.
- [x] 10 synthetic Swift screen checks, 20 targeted calendar and related Rust checks, and simulated redaction recovery.
- [x] Direct model downloads checked against pinned sizes and hashes. No model weights, private calls, provider secrets or captured frames belong in Git.

## Model checks and limitations

- A synthesized English call moved a launch from Friday to Monday. FluidAudio 0.17.4 initially trapped converting half precision values. The Swift build now adjusts the unsigned exponent in its isolated checkout. Flex in Hindi mixed mode transcribed some English phonetically. The first translation dropped a sentence. Splitting by sentence preserved the reschedule on retest. Maya and Trelis both recovered the change on this same short sample.
- A packaged 9B MLX worker processed fictional Roman Hindi-English input. It kept Friday, Thursday and the unapproved budget, answered the speaker question correctly and excluded the private test concern from the outward email. It overinterpreted an acknowledgment and omitted a standalone private point from the recap. The original remains in the private editor. A prompt adjustment alone still overinterpreted courtesy, so the final source removes standalone thank-you phrases from recap inputs. A regression test and a repeat run of the final source kept the deadline, negation and owner and omitted the unsupported acknowledgment. The packaged measurement preceded that filter.
- The packaged notes, follow-up and answer took approximately 56, 14 and 8 seconds in one reused process with about 5.61 GB peak reported device allocation. This is one smoke run under load. Two synthetic chart classifications took 14–40 seconds depending on the worker location and concurrent activity. Unrestricted captions invented numbers, so interpretations are constrained and corroborated against speech. OCR supplies visible details.

## Remaining release gates

- [ ] Validate real bilingual meetings and extended English stretches, distant microphones, conflicts, owner and deadline accuracy and interruptions on 8, 16 and 24 GB Macs. Verify native capture, dictation coexistence, disk limits and measured cold/warm memory recovery under sustained use.
- [ ] Validate real Zoom, Meet and Teams layouts and permission loss. Optimize cold vision startup. Chart, diagram and demo understanding is conservative. Do not rely on inferred names without review.
- [ ] Supply registered OAuth client IDs and exercise provider consent, refresh, revocation, Keychain, private feeds, calendar reconciliation and signed macOS permission prompts.
- [ ] Expand block-level provenance and migration/rollback coverage. Current personal writing uses the existing editor, durable note identities and explicit labels. It does not provide a full block editor, automatic contact identity resolution or a pre-upgrade database snapshot.
- [ ] Live questions currently use excerpts. Final generation uses bounded groups and reports grouped progress. Extend beyond 100 selected meetings or 2,000 passages and qualify output on human-reviewed examples of every recipe.
- [ ] Verify all audio routes and mute behavior on hardware. Ruido uses Web Audio in the workspace, with meeting suppression. Complete native output routing, VoiceOver, translation coverage, 200% zoom and long-running upgrade tests.
- [ ] Rebuild the final workers, test the complete signed app on a clean offline machine and verify nested signatures, notarization and rollback before production distribution.

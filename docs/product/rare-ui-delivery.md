# SilkScribe interface delivery

[Accepted plan](rare-ui-plan.md) · [Component review](rare-ui-component-review.md)

- [x] P0 · Record the design baseline, component choices and performance goals.
- [x] P0 · Shared presentation components, attribution and license.
- [x] P1 · Recording signal states and native bounds.
- [x] P2 · Wire audio levels to the editor, floating recorder and dictation overlay.
- [x] P3 · Models, loading, job progress, settings and feedback.
- [x] P4 · Calendar, onboarding, navigation and personal organization.
- [x] P5 · Transport, checklist feedback, navigation and evidence.
- [x] P6 · Prompt, quick recipes, private draft review and sharing.
- [x] P7 · Marketing walkthrough and responsive source review.
- [x] P8 · Support, privacy, discovery, distribution and credits.
- [x] P9 · Run local automated checks, computer-use journeys, memory probes and keyboard checks. See the release-only checks below.
- [x] P9 · Package trial, update documentation and review changes.

## Source inventory

The [component review](rare-ui-component-review.md) links each original file under [components/ui at 3f3bd9b7](https://github.com/swamimalode07/rare-ui/tree/3f3bd9b7aa87763955e0ce8ed135937b0f0aa7f1/components/ui). These are app-specific adaptations of the visuals and interactions. The original demos and framework dependencies are not bundled. See [Rare UI](https://rareui.com) by Swami Malode and the [full terms](../../src/ui/rare/LICENSE). Credits appear in Settings, the README and the site footer. The desktop includes the full notice and site builds copy it to `rare-ui-license.txt`.

| Original .tsx file stems | Local implementation | Changes |
| --- | --- | --- |
| glow-orb | `src/ui/rare/GlowOrb`, `src/meeting-orb/recordingSignal.ts`, `RecordingBar`, `RecordingOverlay` | Bound the halo to a small CSS gradient, clamped real levels, text state and motion preferences. The site explicitly illustrates sample input. |
| waitlist-envelope, orbit-list | `DraftEnvelope`, `RecipeReel`, `workspace/RecipeShortlist`, `CitedAnswer`, `site/src/walkthrough.tsx` | One draft surface and a keyboard-accessible shortlist. Draft review and copy protection stay in the host. |
| subscription-calendar, scratch-card | `WeekStrip`, `RevealCard`, `AgendaWeek`, `OnboardingPractice`, site walkthrough | Seven local dates, no billing data. The shortcut reveal offers a direct button and creates a canvas context only on pointer use. |
| ai-status, step-player, model-picker | `WorkSteps`, `WorkProgress`, `Generation`, `ScreenContext`, `ModelPicker`, `CalendarFlow` and walkthrough | Real steps have a read-only current phase. Only the fictional site replay is freely navigable. The existing picker owns install and selection. |
| prompt-box, voice-note, task-list | `AskPanel`, `ui/AudioPlayer`, `privateEditor.css`, `site/src/site.css` | Keep IME, slash selection, seek controls, private checklists and source lineage. No second audio context. |
| rail-toc, scroll-progress | `SectionRail`, `Transcript`, `site/src/shared.tsx` | Passive scroll listener and coalesced reads, one progress fill, narrow-window jump control and plain links on guides. |
| folder-component, hook-sidebar, animated-counter, notification-bell | `FolderStack`, `Workspace`, `Personal`, `personal.css` | Use real folder, route, attention and reminder state. Count motion only on a changed value. |
| theme-selector, toast | `settings/ThemeSelector`, `App.tsx`, `theme.css` | Native radio semantics, current settings store and one existing Sonner host. |
| gooey-nav, faq | `site/src/shared.tsx`, `site/src/site.css`, `site/src/walkthrough.tsx` | Selected navigation treatment without an SVG filter. Disclosures remain usable with scripting disabled. |

Shared components live under `src/ui/rare`. App hosts are under `src/components/workspace` unless indicated. All use the existing React, CSS, browser and application APIs. No new runtime dependencies, remote scripts, fonts or model calls are required.

## Resource-conscious verification

Run browser suites sequentially. Both default to one worker. Start only one native preview at a time and quit it before running the next build. Avoid starting model jobs on a Mac already under memory pressure. With the development server running, `node scripts/measure-interface.mjs` measures synthetic playback and 20 round trips from Home to a meeting, Notes and back. It launches one headless browser and closes it on failure as well as success. It is a Chromium test of the interface, separate from native process memory or inference timing.

### Observed results on this Mac

- Single-worker desktop suite passed all 207 scenarios, including pause and both stop choices, microphone gating, caption recovery, calendar cancellation, keyboard navigation, input composition, draft copy guards, long transcripts, private sharing and playback of all five test formats. One additional focused test passed for drag, pin, hover, collapse while saving and hide, bringing coverage to 208 scenarios. The 99 frontend unit tests passed. The production frontend type check, lint and Rust formatting passed. Translation validation allows English fallback in the preview languages.
- Both production site engines passed all 28 tests combined. Direct computer use covered the date picker, empty day, pause, resume, stage changes, budget source, email draft, reset, recipe and shortcut interactions and both guide routes. Offline checks opened the packaged trial with networking disabled, followed the citation and navigated to support and back.
- Production marketing JavaScript totals 74.41 kB gzip (50.09 shared + 24.32 marketing), about 5 kB over the reviewed build. The guide entry points add 2.31 kB for Support and 2.14 kB for Privacy. The site replay probe ended with 605 nodes and 172 listeners. JavaScript heap after garbage collection moved from 2.76 MB after five runs to 2.93 MB after 30. No active animation or interval remained after reset.
- The desktop probe used a synthetic WAV and one Chromium session per revision on the same Mac. The p95 covers the Home click through the second frame, excluding IPC. The table is one comparison of the development fixtures. It does not measure total resident memory, model throughput, or battery usage.

| Desktop browser measurement | Baseline 2a59ea6 | Current |
| --- | ---: | ---: |
| Frame requests during two seconds of playback | 120 | 0 |
| Native time updates over the same period | 7 | 8 |
| Heap in MiB after warmup / ten / twenty cycles | 16.49 / 16.90 / 17.04 | 16.74 / 17.18 / 17.12 |
| Nodes and listeners, stable at all three checkpoints | 877 / 280 | 902 / 281 |
| Home p95 in milliseconds | 29.4 | 29.7 |

Use the same source and model versions for qualification. Keep real calls and account consent separate from deterministic demos.

### Native and release checks

- [x] Build an isolated ad hoc debug preview and verify its signature with `codesign --verify --deep --strict`. Include the updated offline website, test guide, sample transcript, calendar and synthetic recording.
- [x] Use the packaged app to skip calendar setup, import the fictional WebVTT, verify all three speakers and sentences, open Notes, select and clear a slash recipe without inference, check all installed engine groups and change the theme before restoring System. Return to Home and verify the example is listed. Quit the preview after testing.
- [x] Use computer controls with mocked capture to select Hinglish, start the meeting, check both meters, pause, resume and save audio. Open the floating panel, verify both speaker labels, then close the test tabs and servers.
- [ ] With consent, verify the microphone, computer audio, dictation gating, window selection and shared-screen evidence on a real call. Verify actual native panel focus, drag and multi-display positioning. Test Google and Microsoft sign-in in a build with registered OAuth clients. The local preview has no provider credentials.
- [ ] Qualify native process and webview RSS, CPU, energy and paired inference runs on an otherwise idle Mac. Recheck the UI with VoiceOver and a controlled mobile network profile. Do not infer a speedup for transcription from browser measurements.
- [ ] Complete distribution signing, notarization and hosted release checks before public distribution.
- [x] Native library tests passed 285 cases with 3 opt-in tests ignored (temporary Keychain credentials, independent subtitle parsing and qualification export). No real accounts, live participants or microphone recordings were used.

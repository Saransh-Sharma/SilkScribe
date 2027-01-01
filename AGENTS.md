# SilkScribe repository guide

SilkScribe is a local-first personal meeting notebook with voice typing. The desktop shell uses Tauri 2, Rust and React with TypeScript. Home puts upcoming and recent meetings first. A calendar connection, a microphone and a downloaded model are unnecessary for writing a private note.

## Field Notes design contract

Read [the illustrated screen guide](docs/product/field-notes.md) and [the motion and avatar guide](docs/product/motion-and-avatars.md) before changing the desktop or site. [SilkDesign.md](SilkDesign.md) contains the token reference. The current components and tests take precedence over older proposals in `docs/product`. Treat a proposal as an experiment until approved or implemented.

### Start from the journey

- New profiles see Welcome. Let people start a private note, try voice typing, set up recording, explore the sample meeting, import or go Home. Open Welcome again from Settings → General without resetting onboarding. Returning profiles open Home. Paint the local artwork while settings load. Test a delayed or rejected settings read. Startup, resume and focus may check readiness silently. Opening Privacy settings or a prompt takes a deliberate user action.
- Protect the distinction between the **Home agenda** and the **voice postcard**. Home has a contained panorama, horizontal week, upcoming events and recent work. First light, practice and the guide fill the available pane. Keep the sidebar usable. No white surround, nested postcard, duplicate setup summary or automatic new note.
- A saved shortcut is part of the instruction. Show its actual binding and mode. Keep the active document and cursor intact. Only a take that started in the practice field and inserted new text there earns the first-sentence celebration. Preserve the session draft through recovery, the optional guide and Home.
- The silent lesson uses scripted words, timestamps and examples. Retain all four questions, six source reveals, clear next steps and Finish to Home. Slack is a demo choice. Real reminder actions support validated Teams and Zoom invitations and prepare transcription. Never begin recording from a reminder or lesson.
- Keep the Fn voice overlay avatar-free and timer-free. Follow the [voice indicator states](docs/product/motion-and-avatars.md#voice-typing-over-another-app). The meeting orb retains its separate pause controls and elapsed time.

### Choose the right owner

| Work | Start in | Verify |
| --- | --- | --- |
| Welcome and the first line | `src/components/workspace/{IllustratedLessons.tsx,welcome.css,Workspace.tsx}`, `src-tauri/src/workspace/personal.rs` | Return keeps the cursor. The first line and document commit together. A detour through the sample retains an unsaved line in memory. |
| Recording setup and review | `src/components/workspace/{Workspace.tsx,Transcript.tsx,UserNotes.tsx,SourceDraft.tsx,capture.css,meetingPaper.css}` | Keep writing during setup, retry, pause, dismiss, check source validity before copying or appending. |
| Meeting sources and model choices | `src/components/workspace/{ScreenSetup.tsx,ScreenContext.tsx,ScreenReview.tsx,meetingScreen.ts,setupPlan.ts,meetingModels.ts}`, `src/meeting-orb/` | Check denied screen access with a working mic, explicit slide saves, speaker evidence and undo, one-use backups and separate recording and import selections. |
| Paper, art and type | `src/components/field/{paper.css,scenery.css,Scenery.tsx,light.ts}`, `src/components/workspace/{graphiteAgenda.css,voiceStationery.css}` | Check the greeting at midnight, both themes at one time, narrow crops and sidebar access |
| Identity and expression | `src/components/field/Portrait.tsx`, `speaker.ts`, `movement.ts` | Stable self, rename, reversible speaker assignment, pause, seek, gap and overlap |
| Permission repair and practice | `src/App.tsx`, `src/components/workspace/{voiceAccess.ts,FirstLight.tsx,MorningLight.tsx,VoicePage.tsx}` | Revoked grants, model missing, conflict, failed insertion, focus outside the app |
| Lessons | `IllustratedLessons.tsx` and `illustrations.css` in the workspace | Pause, replay, skip, evidence, keyboard focus and exits |
| Dictionary and edit review | `src/components/settings/{DictionarySettings,CustomWords}.tsx`, `src/components/workspace/Transcript.tsx`, `src-tauri/src/learning/`, `src-tauri/swift/edit_observation.swift` | Verify explicit opt-in, two independent saved edits, approval, dismissal, removal and keyboard focus. Check native editor behavior separately. |
| Shared controls | `src/ui/rare/`, `src/components/ui/` | Adapt the existing component with its attribution, focus and data contract |
| Public Welcome and voice | `site/src/{Welcome,VoiceTryout,cast,scenery}.tsx` | Switch daylight, open Sam’s source, interrupt a hold and try the silent reply with motion off |
| Public meeting | `site/src/{story,walkthrough,examples}.tsx` | Scroll both ways, check private writing, deep links, mobile controls, focus, pause and both downloads |

### Review before handing off

1. Name the stable composition, the foreground change, what causes it, what interrupts it and the still alternative. Keep the artwork peripheral to dense work. Animate the active subject within a fixed hit area.
2. Reuse the saved portrait for the owner and stable identities for others. Use the installed Botijo wrapper, a sustained pose and one event-driven gesture. Gate background work by visibility, pause and reduced motion. Use measured audio levels only for real capture.
3. Verify an interrupted transition as well as its endpoint. Test compact and wide windows, light and dark appearance, the sidebar in both states, keyboard operation and motion disabled. Check for scroll jumps, hidden controls, stale callbacks and clips over text.
4. Run the relevant tests from the [motion review checklist](docs/product/motion-and-avatars.md#accessibility-performance-and-review). Show a settled frame and a short motion example for visible changes. Use fictional content. State whether results came from a fixture, native automation or physical hardware. A visual demo cannot verify real push to talk.
5. Keep the guides, screenshots and this routing table current when introducing a new pattern. Never include real notes, credentials or private calendar data as design evidence.

## Development commands

Install stable Rust, Bun, Node.js and the [platform prerequisites](BUILD.md). Run these commands from the repository root.

```sh
bun install --frozen-lockfile
bun run dev                 # Browser fixture on port 1420
bun run tauri dev           # Desktop app, starts its own Vite process
bun run build               # TypeScript and frontend production build
bun run preview             # Built frontend only
bun run site:dev            # Marketing website
bun run build:site          # Prepare assets, type-check, build and prerender
bun run preview:site
```

Run one development server per port. For CMake compatibility, use `CMAKE_POLICY_VERSION_MINIMUM=3.5 bun run tauri dev`. Preview the [fictional meeting](http://localhost:1420/playwright/workspace-fixture.html) in a browser before testing the native app. Use a separate application identifier for storage tests. See [local testing](docs/product/local-testing.md).

The Silero VAD ships in `src-tauri/resources/models/`. Native dictation weights download through the app. On Apple silicon macOS 15 or later, see [meeting workers](scripts/local-models/README.md) for setup. `bun run local:runtime` builds the full set of executables. It can take substantial time and disk space. Select individual workers for focused tests. The packaged app downloads weights separately as needed.

For release builds see [the build CLI](docs/build-cli.md) and [Mac release checks](docs/direct-download-release.md). `bun run tauri build` uses the normal Tauri configuration. After replacing `Banner.png` or `src/assets/silkscribe.svg`, run `bun run brand:sync` and `bun run build`.

## Code map

| Area                          | Entry points                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Desktop and tray              | `src-tauri/src/lib.rs`, `main.rs`, `cli.rs`, `tray.rs` and `settings.rs`                                                     |
| Meeting interface             | `src/App.tsx`, `src/components/workspace/Workspace.tsx`, `src/meeting-orb/` and `src/components/onboarding/`                 |
| Meeting backend               | `src-tauri/src/workspace/mod.rs` schedules processing, `commands.rs` exposes actions and `types.rs` defines the shared data  |
| Storage and recovery          | `workspace/store.rs`, `library.rs`, `privacy.rs`, `snapshot.rs`, `versions.rs` and `checkpoint.rs` under `src-tauri/src/`    |
| Calendar and call suggestions | `src-tauri/src/calendar.rs`, `calendar/`, `call_watch.rs` and `meeting_orb.rs`                                               |
| Recording and screen evidence | `src-tauri/swift/meeting_capture.swift`, `screen_context.swift` and `src-tauri/src/workspace/{capture,live,screen}.rs`       |
| Speech and translation        | `src-tauri/meeting-core/`, `src-tauri/workers/meeting.py` and `src-tauri/src/workspace/hinglish.rs`                          |
| Models and memory             | `src-tauri/resources/local-models.json` and `src-tauri/src/workspace/{packs,readiness,memory,worker}.rs`                     |
| Notes and recipes             | `src-tauri/workers/worker.py` and `src-tauri/src/workspace/{grounding,recipes,templates}.rs`                                 |
| Voice typing                  | `src-tauri/src/managers/`, `audio_toolkit/`, `shortcut/` and `commands/`, plus `src/overlay/` and `src/components/settings/` |
| Frontend state                | `src/hooks/`, `src/stores/`, `src/components/workspace/api.ts` and generated `src/bindings.ts`                               |
| Product and public site       | `docs/product/`, `site/` and the separate `vite.site.config.ts`                                                              |

## Behavior to preserve

- Tauri manages shared native state. Commands request work, events report progress and the React editor consumes persisted, versioned results. Preserve cancellation, revision checks and the ability to recover earlier work.
- Preserve direct recording on a prepared note. **Record** starts capture on that document. **Set up recording** opens options when access or screen context needs review. Keep the source explicit and a mic-only path available without computer audio. Both the note and floating orb use `recordingSignal`. Require a successful native write before showing Recording, including after Resume. Run `bash scripts/test-meeting-capture.sh` on macOS and follow [the hardware checks](docs/product/local-testing.md#check-recording-and-push-to-talk-separately) before claiming end-to-end success.
- Recording and importing have different permission needs. Capture starts explicitly. A live preview can use the current dictation engine. Final Hindi–English processing separates speakers with Nemotron 3, recognizes bounded turns with the chosen engine and translates locally to English. Preserve ambiguous passages for review.
- Save personal writing independently of generated notes. Preserve source references through corrections, exclude unresolved claims from derived answers and keep private writing out of shared material by default. Recipes prepare drafts. Never silently send one.
- Screen context is optional and restricted to the chosen call window and any explicitly selected presentation window. Discard frames after analysis. Keep only a timestamped presentation snapshot when the user opts in and chooses **Save current slide**. Respect pause, permission loss, target changes and manual speaker edits. Keep actual meeting content and credentials out of logs, tests and screenshots.
- Local inference, connected calendars, optional remote dictation cleanup and external library access through MCP have different data boundaries. Describe those boundaries accurately in UI and docs.
- Native dictation uses the selected speech engine, the audio manager, Silero voice activity detection and configured insertion behavior. A second launch routes control flags to the running instance. Settings use the Tauri store and reactive frontend state.

## Verification

Run the relevant [checks](BUILD.md#verify-a-change) before handing off. The Rust export test regenerates `src/bindings.ts`. Use `bun run check:translations` after UI changes. Follow the [copy guide](docs/copy-style-guide.md) and [translation guide](CONTRIBUTING_TRANSLATIONS.md). Keep release evidence precise about what used fixtures, native hardware, model weights and signed installers.

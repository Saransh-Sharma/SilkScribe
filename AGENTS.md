# SilkScribe repository guide

SilkScribe is a local-first personal meeting notebook with voice typing. The desktop shell uses Tauri 2, Rust and React with TypeScript. Home puts upcoming and recent meetings first. A calendar connection, a microphone and a downloaded model are unnecessary for writing a private note.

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
- Recording and importing have different permission needs. Capture starts explicitly. A live preview can use the current dictation engine. Final Hindi–English processing separates speakers with Nemotron 3, recognizes bounded turns with the chosen engine and translates locally to English. Preserve ambiguous passages for review.
- Save personal writing independently of generated notes. Preserve source references through corrections, exclude unresolved claims from derived answers and keep private writing out of shared material by default. Recipes prepare drafts. Never silently send one.
- Screen context is optional and restricted to the chosen call window. Discard frames after analysis. Respect pause, permission loss, target changes and manual speaker edits. Keep actual meeting content and credentials out of logs, tests and screenshots.
- Local inference, connected calendars, optional remote dictation cleanup and external library access through MCP have different data boundaries. Describe those boundaries accurately in UI and docs.
- Native dictation uses the selected speech engine, the audio manager, Silero voice activity detection and configured insertion behavior. A second launch routes control flags to the running instance. Settings use the Tauri store and reactive frontend state.

## Verification

Run the relevant [checks](BUILD.md#verify-a-change) before handing off. The Rust export test regenerates `src/bindings.ts`. Use `bun run check:translations` after UI changes. Follow the [copy guide](docs/copy-style-guide.md) and [translation guide](CONTRIBUTING_TRANSLATIONS.md). Keep release evidence precise about what used fixtures, native hardware, model weights and signed installers.

# SilkScribe development notes

Read [AGENTS.md](AGENTS.md) for the current architecture and [BUILD.md](BUILD.md) for commands. First launch opens Welcome. Returning users land on Home. The persistent personal library, calendar links, speaker corrections, evidence review and draft-only outputs live alongside native dictation.

## Designing an interaction

Use [Field Notes](docs/product/field-notes.md) for composition, the [motion and avatar guide](docs/product/motion-and-avatars.md) for behavior and [SilkDesign.md](SilkDesign.md) for tokens. Read the root [design contract](AGENTS.md#field-notes-design-contract). The original public storyboard and historical plans are references. Preserve the current runtime's privacy and input behavior.

Before editing, trace one complete path through the relevant components. Write down the starting screen, triggering event, visible response, evidence of completion, cancellation path and return destination. Resolve these questions in the implementation and tests.

| If the change involves | Ask during review |
| --- | --- |
| A new illustrated screen | What can the user do with all movement paused? Which layer supplies an accessible name? Does the illustration reach the pane edges while prose stays readable? |
| A speaker or guide | Does the same person keep their shape, color and finish? Is the reaction a one-time event? Can keyboard users perform the same action without hover? |
| A state change | What is the authoritative event? What happens when it arrives late, twice or after Back? Could a timer falsely imply success? |
| A scrolling scene | Can the visitor reverse direction or jump straight to the ending? Does offscreen work stop? Are the links still available in the static layout? |
| The recording indicator | Does silence look silent? Do time, status and Stop remain legible while the signal updates? |
| The first run | Does Welcome paint before any request? Can an offline visitor explore and Finish at Home with no model, calendar, microphone or new document? |

### Implementation defaults

Use the scoped paper tokens, Instrument Serif headings, Manrope controls, painted artwork and stable layout tracks. Keep expressive motion in the subject. The sidebar's print responds by a few pixels. Use the full-width voice pane and the small Home panorama in their own contexts. Avoid surrounding either with a second frame. Reuse the Rare UI adaptations in `src/ui/rare` and retain their license.

On desktop, extend `Portrait` and `useMovement`. On the website, extend `Face` and `Motion`. Keep an actor's identity separate from its pose. Allocate reactions at event boundaries. Clear timers, observers and gaze targets on interruption. Preserve named controls, live status, current focus and a still endpoint. The first successful practice take can dance once. A sample, a settings refresh or returning to the postcard must not retrigger it.

### Evidence to leave for the next agent

Include the exact route and fixture flags, a fictional before and after, the case most likely to regress, automated checks and the native checks still outstanding. Use `tests/field.spec.ts` for portrait persistence, `tests/postcard.spec.ts` for first-run transitions, `tests/workspace.spec.ts` for recovery and geometry, `tests/calendarJoin.spec.ts` for notification handoff and `site/tests/pages.spec.ts` for the public story. Pair screenshots with a timing or state assertion. A still image cannot show that the speaker stopped moving, the timer was cancelled or a finish action restored the user's work.

## Development commands

```sh
bun install --frozen-lockfile
bun run tauri dev
# For CMake compatibility on macOS
CMAKE_POLICY_VERSION_MINIMUM=3.5 bun run tauri dev

bun run lint
bun run lint:fix
bun run format
bun run format:check
bun run build
bun run test:unit
bun run test:workspace-worker
bunx playwright test --workers=1
```

Run the native tests without copying large embedded resources.

```sh
cd src-tauri && TAURI_CONFIG='{"bundle":{"resources":[]}}' CMAKE_POLICY_VERSION_MINIMUM=3.5 cargo test --lib
```

The `export_workspace_bindings` test regenerates `src/bindings.ts`. Include intentional changes with native API edits.

Silero VAD is checked in. For actual local speech, English notes and screen interpretation, prepare [the native workers](scripts/local-models/README.md) and restart Tauri. Use [the local testing walkthrough](docs/product/local-testing.md) to distinguish an editor fixture from a live Mac workflow and a packaged inference run. See [the build CLI](docs/build-cli.md) before packaging.

## Internationalization

Use i18next for user-facing desktop strings. ESLint checks JSX. Add keys to `src/i18n/locales/en/translation.json` and render them through `useTranslation()`. Follow [the copy guide](docs/copy-style-guide.md). When existing English changes, inspect `bun scripts/prune-locale-keys.ts --dry-run` and run `bun scripts/prune-locale-keys.ts` before entering new translations. Run `bun run check:translations`. See [the translation guide](CONTRIBUTING_TRANSLATIONS.md) for plural families, preview languages, right-to-left layouts and tray review.

## Code Style

### Rust

- Run `cargo fmt` and `cargo clippy` before committing
- Handle errors explicitly (avoid unwrap in production)
- Use descriptive names, add doc comments for public APIs

### TypeScript and React

- Strict TypeScript, avoid `any` types
- Functional components with hooks
- Tailwind CSS for styling
- The `@/` alias maps to `./src/`

## Commit Guidelines

Use conventional commit prefixes.

- `feat:` new features
- `fix:` bug fixes
- `docs:` documentation
- `refactor:` code refactoring
- `chore:` maintenance

## CLI Parameters

The desktop executable supports control flags for voice typing, window managers and autostart. The MCP entry point reads the library only after the person enables access. Check the permissions of the external client before sharing any personal data.

### Implementation files

- `src-tauri/src/cli.rs` - CLI argument definitions (clap derive)
- `src-tauri/src/main.rs` - Argument parsing before Tauri launch
- `src-tauri/src/lib.rs` - Applying CLI overrides (setup closure + single-instance callback)
- `src-tauri/src/signal_handle.rs` - `send_transcription_input()` reusable function

### Available flags

| Flag                     | Description                                                                                     |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| `--toggle-transcription` | Toggle recording on/off on a running instance (via `tauri_plugin_single_instance`)              |
| `--toggle-post-process`  | Toggle recording with post-processing on/off on a running instance                              |
| `--cancel`               | Cancel the current operation on a running instance                                              |
| `--start-hidden`         | Launch without showing the main window (tray icon still visible)                                |
| `--no-tray`              | Launch without the system tray icon (closing window quits the app)                              |
| `--debug`                | Enable debug mode with verbose (Trace) logging                                                  |
| `--mcp`                  | Serve the library read-only over MCP on stdin/stdout when “Let AI apps read your library” is on |

### How the flags work

- CLI overrides apply to the current run and preserve saved settings
- Remote control flags (`--toggle-transcription`, `--toggle-post-process`, `--cancel`) work by launching a second instance that sends its args to the running instance via `tauri_plugin_single_instance`, then exits
- `send_transcription_input()` in `signal_handle.rs` is shared between signal handlers and CLI to avoid code duplication
- `CliArgs` is stored in Tauri managed state (`.manage()`) so it's accessible in `on_window_event` and other handlers

## Debug Mode

Press `Cmd+Shift+D` on macOS or `Ctrl+Shift+D` on Windows and Linux to access debug features.

## Platform Notes

- **macOS** uses Metal where supported. Text insertion may need Accessibility. Native meeting capture requires macOS 13+, window analysis 14+, and the Hindi–English workflow requires Apple silicon on macOS 15+ outside the Store build.
- **Windows** uses Vulkan and has a separate code-signing path.
- **Linux** uses Vulkan. Check shortcuts, insertion and overlays on the target display server.

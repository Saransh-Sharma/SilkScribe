# SilkScribe development notes

Read [AGENTS.md](AGENTS.md) for the current architecture and [BUILD.md](BUILD.md) for commands. SilkScribe opens on meetings. The persistent personal library, calendar links, speaker corrections, evidence review and draft-only outputs live alongside native dictation.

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

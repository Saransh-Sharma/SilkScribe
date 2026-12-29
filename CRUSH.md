# SilkScribe development commands

See [the repository map](AGENTS.md), [build guide](BUILD.md) and [local testing guide](docs/product/local-testing.md). SilkScribe combines a personal meeting notebook, a local inference pipeline and system-wide voice typing. Keep microphone capture, optional screen context and private notes under the person's control.

```sh
bun install --frozen-lockfile
bun run tauri dev
CMAKE_POLICY_VERSION_MINIMUM=3.5 bun run tauri dev  # CMake compatibility
bun run dev                                        # Frontend only
bunx tsc --noEmit
bun run build
bun run lint
bun run test:unit
bun run test:workspace-worker
bun run check:translations
bunx playwright test --workers=1
bun run build:site
```

The voice activity detector is already in the repository. For packaged engines, see [the worker build guide](scripts/local-models/README.md). For installers, see [the build CLI](docs/build-cli.md). Use synthetic fixtures, keep meeting content out of logs and check real device permissions independently of the browser UI.

## Code style

### Rust

Use `anyhow` with descriptive error context and propagate failures with `?`. Follow existing manager ownership and initialization patterns. Use `Arc<Mutex<T>>` for shared mutable state where appropriate and release locks before blocking work. Name functions and variables in `snake_case` and types in `PascalCase`. Log at the appropriate level without recording meeting content.

### TypeScript and React

Use functional components, typed props and existing validation schemas. Group imports by external libraries, internal modules and relative imports. Prefer named imports and `import type` for types. Use `PascalCase` for components and `camelCase` for variables and functions. Destructure props with defaults when useful. Reuse context and composition for shared concerns. Use `useCallback` when stable function identity matters.

Handle errors with clear feedback and roll back failed optimistic updates. Keep private notes separate from generated output and guard stale responses when switching meetings.

# SilkScribe Build CLI

The build CLI provides one native workflow for cleaning, diagnosing, building,
signing, notarizing, verifying, and collecting SilkScribe desktop artifacts.
It builds only the current operating system. Run it on macOS, Windows, or Linux
to produce that platform's packages.

## Decide what to package

For regular development start with [Build SilkScribe locally](../BUILD.md) or the [testing walkthrough](product/local-testing.md). From the repository root run `bun install --frozen-lockfile`. Check which resources exist before running the CLI. It bundles the workers present in `src-tauri/resources/local-runtime/`. Downloadable model weights are installed separately in the app.

On Apple silicon with macOS 15 or later, use a focused build for a Hindi–English meeting with speakers, an English transcript and generated notes.

```bash
bash scripts/local-models/package-hinglish.sh flex
uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind notes
bun run app:build -- build --mode adhoc --arch host --bundles app --yes
```

For distribution, build the full runtime with the same signing identity as the app. The [meeting engine guide](../scripts/local-models/README.md) covers rebuilding individual workers and checking the final bundle. Set [calendar client IDs](calendar-release.md) before compilation for Google and Microsoft sign-in. Use the [Store packaging path](mac-app-store.md) for the sandboxed edition.

## Quick Start

Launch the interactive wizard.

```bash
bun run app:build
```

For scripts or CI, supply the mode, architecture and bundles explicitly.

```bash
bun run app:build -- build --mode adhoc --arch host --bundles app,dmg --yes
bun run app:build -- rebuild --mode distribution --arch universal
bun run app:build -- clean --mode adhoc --dry-run --yes
bun run app:build -- doctor --mode distribution
```

Use the built-in documentation for the complete command reference.

```bash
bun run app:build -- --help
bun run app:build -- help examples
bun run app:build -- help troubleshooting
```

## Commands

| Command   | Behavior                                                        |
| --------- | --------------------------------------------------------------- |
| `build`   | Incremental release build, verification, and collection         |
| `rebuild` | Guarded cleanup followed by a build                             |
| `clean`   | Remove generated frontend, selected target, and artifact output |
| `doctor`  | Validate tools, resources, packaging utilities, and credentials |
| `help`    | Show general or topic-specific documentation                    |

The CLI accepts the following options.

```text
--mode adhoc|distribution
--arch host|aarch64|x86_64|universal
--bundles <comma-separated-list>
--output <directory>
--yes
--open / --no-open
--verbose
--dry-run
--help
--version
```

Missing choices are prompted when running in a terminal. Fully specified
commands are suitable for automation. `--dry-run` runs planning and preflight
and prints all cleanup paths and commands without changing files.

## Platform Matrix

| Host    | Ad hoc                                  | Distribution                                            |
| ------- | --------------------------------------- | ------------------------------------------------------- |
| macOS   | Ad hoc signed `app` and `dmg`           | Developer ID signed, notarized, and stapled             |
| Windows | Unsigned `nsis` and `msi` installers    | Azure Trusted Signed installers                         |
| Linux   | Unsigned `appimage`, `deb`, `rpm` files | OS-unsigned packages with signed Tauri updater archives |

Distribution mode enables Tauri updater artifacts and requires
`TAURI_SIGNING_PRIVATE_KEY`. The optional
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` is used for encrypted keys.

macOS supports Apple Silicon, Intel, and universal builds. Universal builds
require both targets.

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
```

Windows and Linux currently build the host architecture only.

## macOS Distribution

Install a valid Developer ID Application certificate and verify it.

```bash
security find-identity -v -p codesigning
```

Select the same identity for the workers and app.

```bash
export APPLE_SIGNING_IDENTITY="Developer ID Application: Name (TEAMID)"
```

Configure App Store Connect API notarization.

```bash
export APPLE_API_ISSUER="<issuer UUID>"
export APPLE_API_KEY="<key ID>"
export APPLE_API_KEY_PATH="$HOME/private_keys/AuthKey_<key ID>.p8"
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.tauri/silkscribe.key"
```

On Apple silicon, package the signed runtime before the distribution build.

```bash
bun run local:runtime
bun run app:build -- doctor --mode distribution --arch universal
bun run app:build -- rebuild --mode distribution --arch universal --bundles app,dmg
```

The CLI validates the app and DMG with `codesign`, `xcrun stapler` and `spctl`. It verifies the worker directories present in the macOS distribution bundle. A partial app can pass this check. The [tagged release workflow](direct-download-release.md) requires MeetingCore and all five Python workers for speech, notes, translation, alternative Hindi–English engines and vision. A universal host app still needs Apple silicon to run those workers.

## Windows Distribution

Install `trusted-signing-cli` and authenticate through an Azure service
principal.

```powershell
$env:AZURE_CLIENT_ID = "<client ID>"
$env:AZURE_CLIENT_SECRET = "<client secret>"
$env:AZURE_TENANT_ID = "<tenant ID>"
$env:TAURI_SIGNING_PRIVATE_KEY = "C:\secure\silkscribe.key"
```

An authenticated Azure CLI session from `az login` is also accepted. The Tauri
distribution overlay preserves SilkScribe's checked-in Azure endpoint, account,
certificate profile, and description.

```powershell
bun run app:build -- doctor --mode distribution
bun run app:build -- build --mode distribution --bundles nsis,msi
```

Generated installers must report a valid Authenticode signature.

## Linux Builds

Install the native prerequisites in [BUILD.md](../BUILD.md). The CLI checks the
selected package utilities.

- AppImage uses `patchelf`
- Debian uses `dpkg-deb`
- RPM uses `rpmbuild`

```bash
bun run app:build -- doctor --mode adhoc
bun run app:build -- rebuild --mode adhoc --bundles appimage,deb,rpm
```

Linux packages are not OS-signed. Distribution mode signs only Tauri updater
archives.

## Cleanup Safety

Inspect the planned paths with `--dry-run` before cleaning. The standard cleanup covers three locations.

- `dist/`
- The selected `src-tauri/target/<target>/`
- The matching artifact directory

The [cleanup guard](../scripts/build-cli/clean.ts) rejects the repository root, direct symlink targets and paths outside both the repository and configured output root. Choose a dedicated output directory. With the standard layout, `.build/`, model resources, dependencies, Bun caches, Cargo registries and Rust toolchains survive cleanup.

## Artifacts

The default output follows this structure.

```text
artifacts/<version>/<platform>/<architecture>/<mode>/
```

The directory contains the native bundles, updater files when enabled,
`build.log`, and `manifest.json`. The manifest records SHA-256 hashes, the Git
commit and dirty state, build timestamps, selected formats, and verification
results.

To choose a dedicated output root, use `--output`.

```bash
bun run app:build -- build --output /path/to/output
```

## Help and Troubleshooting

Choose one of the following help topics.

```text
commands, examples, modes, artifacts, credentials, macos, macos-signing,
macos-notarization, windows, windows-signing, linux, updater-signing,
troubleshooting, exit-codes
```

Ask for help on a specific workflow.

```bash
bun run app:build -- help macos-notarization
bun run app:build -- help windows-signing
bun run app:build -- help updater-signing
```

Exit codes are `0` for success, `1` for build or validation failure, `2` for
invalid usage, and `130` for cancellation. Failed builds retain their
`build.log` and any generated artifacts for diagnosis.

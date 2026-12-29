# macOS Direct Download Release

The [tag workflow](../.github/workflows/release-macos.yml) uses the normal Tauri configuration to build a universal macOS app and DMG. It signs with Developer ID, notarizes, staples, verifies the packaged runtime and creates an **unpublished draft**. The host app has Apple silicon and Intel slices. MeetingCore and the packaged Python workers require Apple silicon. For a sandboxed build see [Mac App Store release](mac-app-store.md).

## Before signing

Use [the local walkthrough](product/local-testing.md) first. Run a recording and an import through the final transcript, English notes, timestamp review and export. Check that private writing remains private. With packs installed, repeat offline. Verify the [calendar configuration](calendar-release.md) for each sign-in provider intended to ship. The workflow accepts both calendar client IDs as repository variables and the optional Google installed-client exchange value as a secret.

## Required GitHub Secrets

| Secret                               | Purpose                                                                                  |
| ------------------------------------ | ---------------------------------------------------------------------------------------- |
| `APPLE_CERTIFICATE`                  | Base64-encoded Developer ID Application certificate and private key exported as a `.p12` |
| `APPLE_CERTIFICATE_PASSWORD`         | Export password for the `.p12`                                                           |
| `KEYCHAIN_PASSWORD`                  | Temporary CI keychain password                                                           |
| `APPLE_API_ISSUER`, `APPLE_API_KEY`  | App Store Connect issuer and key IDs                                                     |
| `APPLE_API_PRIVATE_KEY`              | App Store Connect `.p8` key contents                                                     |
| `TAURI_SIGNING_PRIVATE_KEY`          | Tauri updater key matching the public key in `src-tauri/tauri.conf.json`                 |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | Password if the updater private key is encrypted                                         |

Keep key material outside the repository. Existing clients verify updates against the public key shipped with their installed version. If the corresponding private key is unavailable, stop the upgrade rollout and resolve key continuity before distributing an update.

## Local Distribution Build

Set the local [signing and notarization variables](build-cli.md#macos-distribution) first. The local CLI expects `APPLE_API_KEY_PATH` pointing to the private key file. Start on Apple silicon with [the worker prerequisites](../scripts/local-models/README.md) installed.

```bash
bun install --frozen-lockfile
rustup target add aarch64-apple-darwin x86_64-apple-darwin
export APPLE_SIGNING_IDENTITY="Developer ID Application: Name (TEAMID)"
bun run local:runtime
bun run app:build -- doctor --mode distribution --arch universal
bun run app:build -- rebuild --mode distribution --arch universal --bundles app,dmg
```

Inspect `artifacts/<version>/macos/universal/distribution/`. Verify [all six embedded components](../scripts/local-models/README.md#verify-distribution-builds) and the selected model downloads. Model weights install after launch.

## GitHub Release Command

Match the semantic version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Include any corresponding `src-tauri/Cargo.lock` changes in the release commit. Pushing the tag starts the release workflow. Only run this step for an approved release on the reviewed commit.

```bash
tag="v$(bun -p 'require("./package.json").version')"
git tag "$tag"
git push origin "$tag"
```

The `Release macOS` workflow creates a draft in `Saransh-Sharma/SilkScribe`. Review the uploaded DMG, updater archive, signature, generated `latest.json` and release notes before publication.

## Verification

The workflow validates that the tag matches all app version fields, then verifies the signed app and stapled artifacts. Substitute the actual paths of the app and DMG for these examples.

```bash
codesign --verify --deep --strict --verbose=2 SilkScribe.app
xcrun stapler validate SilkScribe.app
xcrun stapler validate SilkScribe.dmg
spctl --assess --type execute --verbose=4 SilkScribe.app
```

After publishing, confirm the updater metadata is available from this endpoint.

```text
https://github.com/Saransh-Sharma/SilkScribe/releases/latest/download/latest.json
```

## Before uploading

The tag workflow builds on its runner. The only GitHub Release upload command is [GitHub CLI draft creation](https://cli.github.com/manual/gh_release_create) after verification. A failed build, stale tag, missing worker, empty or oversized file, mismatched signature, or mismatched installed app stops the workflow before that command. The runner checks both Apple silicon and Intel slices of the host app. Embedded meeting workers still require Apple silicon.

Run the offline staging tests without Apple credentials or a GitHub token.

```bash
python3 -B -m unittest discover -s scripts/release -v
```

The real signature round trip uses the installed Tauri CLI and a disposable key when [Minisign](https://jedisct1.github.io/minisign/) is installed. The release job requires this tool. The local staging command verifies the actual archive against the updater public key from the app configuration. It decodes the Tauri signature for verification and preserves the original encoded signature in both architecture entries of the [static updater manifest](https://v2.tauri.app/plugin/updater/#static-json-file).

```bash
python3 scripts/release/stage_macos.py \
  --bundle src-tauri/target/universal-apple-darwin/release/bundle \
  --stage "$(mktemp -d)/verified-release" \
  --repo Saransh-Sharma/SilkScribe \
  --tag "v$(bun -p 'require("./package.json").version')"
```

The stage must be new and contain exactly four files after verification. These are the DMG, the universal app archive, its detached signature and `latest.json`. If the bundler only notarized the app, the build step submits the DMG to Apple and staples its ticket. The workflow also mounts the staged DMG read-only and unpacks the signed archive, checking the app version, identifier, universal binary, code signatures and resource envelope against the build.

The workflow downloads the draft again, checks its updater signature and compares every SHA-256 digest with the local stage. A failed upload or download check can leave an incomplete **unpublished** draft. Keep it unpublished and inspect the failed check before retrying. The workflow never replaces existing releases. Confirm an upgrade from the previous signed version on an isolated profile before publishing.

## Source previews

A separate `source-X.Y.Z` tag on the current reviewed main commit publishes a source-only prerelease using `docs/releases/X.Y.Z.md`. Use this only for an explicitly requested preview. It has no installer, stays out of the latest download and leaves the signed `vX.Y.Z` workflow independent. Never attach a locally signed test build to a source preview.

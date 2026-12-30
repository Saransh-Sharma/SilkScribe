# macOS Direct Download Release

The [tag workflow](../.github/workflows/release-macos.yml) signs and notarizes the Apple silicon app and DMG. The installer and updater each have a 50 MB limit. The unpacked app has a 100 MB limit. Only MeetingCore ships inside the application. See [Mac App Store release](mac-app-store.md) for the separate sandboxed build.

## Optional engines

The signed app pins the URL, size, SHA-256 and manifest identity of each archive in [engines.json](../src-tauri/engines.json). The 1.2.0 workflow splits the unchanged signed workers from the checksum-pinned, stapled 1.1.1 DMG. It checks every nested signature and runs each extracted engine with networking denied. Model weights are separate.

For a compatible app update, keep the existing URLs and manifest identities. Never replace published archives. If worker source or dependencies change, build, sign, notarize and verify the new payloads first. Update the engine release version and source in [the packager](../scripts/release/engines.py) and workflow, regenerate the catalog with `--write-catalog`, then test all five archives. A changed MeetingCore requires a new signed native binary.

The app installs engines in its data directory under `local-engines`, keyed by manifest identity. A cancelled transfer can resume. The app checks the archive before extraction and verifies the executable before activation. Test a fresh Flex installation with translation and notes, then repeat offline and after an app-only update. Neither the optional vision engine nor the two alternative speech workers should be needed.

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
rustup target add aarch64-apple-darwin
export APPLE_SIGNING_IDENTITY="Developer ID Application: Name (TEAMID)"
bash scripts/local-models/build-meeting-core.sh
bun run app:build -- doctor --mode distribution --arch aarch64
bun run app:build -- rebuild --mode distribution --arch aarch64 --bundles app,dmg
```

Inspect `artifacts/<version>/macos/aarch64/distribution/`. Verify [the embedded core and the separate engines](../scripts/local-models/README.md#verify-distribution-builds).

## GitHub Release Command

Match the semantic version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`. Include any corresponding `src-tauri/Cargo.lock` changes in the release commit. Pushing the tag starts the release workflow. Only run this step for an approved release on the reviewed commit.

```bash
tag="v$(bun -p 'require("./package.json").version')"
git tag "$tag"
git push origin "$tag"
```

The `Release macOS` workflow creates a draft in `Saransh-Sharma/SilkScribe`. Ordinary tags leave it unpublished. For the approved 1.2.0 release only, use an annotated tag with the exact message `Publish verified SilkScribe v1.2.0` in place of the lightweight tag above. The workflow publishes only after confirming the tag points to the verified commit on main and the draft download matches every staged file.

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

The tag workflow builds on its runner. The only GitHub Release upload command is [GitHub CLI draft creation](https://cli.github.com/manual/gh_release_create) after verification. A failed build, stale tag, missing worker, empty or oversized file, mismatched signature, or mismatched installed app stops the workflow before that command. The runner checks that each copy of the host executable is arm64 only.

Run the offline staging tests without Apple credentials or a GitHub token.

```bash
python3 -B -m unittest discover -s scripts/release -v
```

The real signature round trip uses the installed Tauri CLI and a disposable key when [Minisign](https://jedisct1.github.io/minisign/) is installed. The release job requires this tool. The local staging command verifies the actual archive against the updater public key from the app configuration. It decodes the Tauri signature for verification and preserves the original encoded signature in the Apple silicon entry of the [static updater manifest](https://v2.tauri.app/plugin/updater/#static-json-file).

```bash
python3 scripts/release/stage_macos.py \
  --bundle src-tauri/target/aarch64-apple-darwin/release/bundle \
  --stage "$(mktemp -d)/verified-release" \
  --repo Saransh-Sharma/SilkScribe \
  --tag "v$(bun -p 'require("./package.json").version')"
```

The stage must be new and contain exactly four files after verification. These are the DMG, the Apple silicon app archive, its detached signature and `latest.json`. If the bundler only notarized the app, the build step submits the DMG to Apple and staples its ticket. The workflow also mounts the staged DMG read-only and unpacks the signed archive, checking the app version, identifier, arm64 binary, code signatures and resource envelope against the build.

The workflow downloads the draft again, checks its updater signature and compares every SHA-256 digest with the local stage. A failed upload or download check can leave an incomplete **unpublished** draft. Keep it unpublished and inspect the failed check before retrying. The workflow never replaces existing releases. The 1.2.0 draft also includes five separately verified engine archives. These are checked separately from the four updater and installer files.

## Source previews

A separate `source-X.Y.Z` tag on the current reviewed main commit publishes a source-only prerelease using `docs/releases/X.Y.Z.md`. Use this only for an explicitly requested preview. It has no installer, stays out of the latest download and leaves the signed `vX.Y.Z` workflow independent. Never attach a locally signed test build to a source preview.

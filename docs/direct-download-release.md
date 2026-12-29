# macOS Direct Download Release

SilkScribe direct-download releases use the normal Tauri configuration, not the Mac App Store configuration. The release workflow builds a universal macOS DMG, signs it with a Developer ID Application certificate, notarizes and staples the artifacts, and publishes a draft GitHub Release.

## Required GitHub Secrets

- `APPLE_CERTIFICATE`: Base64-encoded `.p12` export of the Developer ID Application certificate.
- `APPLE_CERTIFICATE_PASSWORD`: Password used when exporting the `.p12`.
- `KEYCHAIN_PASSWORD`: Temporary CI keychain password.
- `APPLE_API_ISSUER`: App Store Connect API issuer ID.
- `APPLE_API_KEY`: App Store Connect API key ID.
- `APPLE_API_PRIVATE_KEY`: Contents of the App Store Connect `.p8` private key.
- `TAURI_SIGNING_PRIVATE_KEY`: Tauri updater private key, as content or a path supported by Tauri.
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`: Optional password for the Tauri updater private key.

The updater public key in `src-tauri/tauri.conf.json` must match `TAURI_SIGNING_PRIVATE_KEY`. If the private key for the current public key is unavailable, generate a new Tauri signing key pair and update the public key before publishing the first release from this repository.

## Local Distribution Build

Use the build CLI to validate credentials, create a universal build, notarize
and staple it, verify it with Gatekeeper, and collect the result:

```bash
bun run app:build -- doctor --mode distribution --arch universal
bun run app:build -- rebuild --mode distribution --arch universal --bundles app,dmg
```

Local artifacts are written to:

```text
artifacts/<version>/macos/universal/distribution/
```

See [build-cli.md](build-cli.md) for credential setup, built-in help topics,
dry-run behavior, and troubleshooting.

## GitHub Release Command

Set the same semantic version in `package.json`, `src-tauri/tauri.conf.json`, and `src-tauri/Cargo.toml`, then push a matching tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The `Release macOS` workflow creates a draft release in `Saransh-Sharma/SilkScribe`. Review the uploaded DMG, updater archives, signatures, generated `latest.json`, and release notes before publishing the draft.

## Verification

The workflow validates that the tag matches all app version fields, then verifies the signed app and stapled artifacts with:

```bash
codesign --verify --deep --strict --verbose=2 SilkScribe.app
xcrun stapler validate SilkScribe.app
xcrun stapler validate SilkScribe.dmg
spctl --assess --type execute --verbose=4 SilkScribe.app
```

After publishing, confirm that the updater metadata is downloadable at:

```text
https://github.com/Saransh-Sharma/SilkScribe/releases/latest/download/latest.json
```

## Before uploading

The tag workflow now builds locally on its runner. The only upload command is [GitHub CLI draft creation](https://cli.github.com/manual/gh_release_create) after verification. A failed build, stale tag, missing worker, empty or oversized file, mismatched signature, or mismatched installed app stops the workflow before that command. The runner checks both Apple silicon and Intel slices of the host app. Embedded meeting workers still require Apple silicon.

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

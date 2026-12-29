# Mac App Store Release

This guide covers the sandboxed Apple silicon build. To exercise the full Hindi–English meeting workflow or the Apple Calendar bridge, use [the direct build](../BUILD.md). For a Developer ID installer use [the separate distribution workflow](direct-download-release.md).

## Build Command

```bash
bun install --frozen-lockfile
rustup target add aarch64-apple-darwin
bun run tauri:build:mas
```

The `tauri:build:mas` script selects the following configuration.

- `src-tauri/tauri.mas.conf.json`
- `src-tauri/Entitlements.mas.plist`
- Cargo feature `mac-app-store`
- Cargo `--no-default-features`
- `VITE_MAC_APP_STORE=1`
- rustup's toolchain from `~/.cargo/bin`

This command is a local readiness build. App Store Connect requires a signed
`.pkg`, so use the packaging command below for the actual upload artifact.

The readiness build targets Apple silicon (`aarch64-apple-darwin`) and
sets the Mac App Store minimum system version to macOS 12.0. A universal build
was attempted, but the current ONNX Runtime dependency path does not provide
prebuilt `x86_64-apple-darwin` binaries for this feature set.

## App Store Package Command

Install a provisioning profile for `com.silkscribe.app` and the matching app and installer certificates. Substitute the exact names from the signing keychain. The [packaging script](../scripts/build-mas-package.mjs) accepts an Apple Distribution or 3rd Party Mac Developer Application identity for the app, and a Mac Installer Distribution or 3rd Party Mac Developer Installer identity for `productbuild`.

Build a package locally without uploading.

```bash
export MAS_PROVISION_PROFILE="$HOME/Downloads/SilkScribe_Mac_App_Store.provisionprofile"
export MAS_APP_SIGNING_IDENTITY="Apple Distribution: Name (TEAMID)"
export MAS_INSTALLER_SIGNING_IDENTITY="3rd Party Mac Developer Installer: Name (TEAMID)"
bun run tauri:package:mas
```

Only for an approved submission, keep those variables set and supply the App Store Connect issuer and key ID. The upload command rebuilds the package.

```bash
APPLE_API_ISSUER="<issuer UUID>" \
APPLE_API_KEY_ID="<key ID>" \
bun run tauri:upload:mas
```

The API private key must be available to `altool` as
`AuthKey_<key ID>.p8` in one of Apple's supported private key directories, such
as `~/.appstoreconnect/private_keys/`.

The package name uses the version from `package.json`.

```text
src-tauri/target/mas/SilkScribe_<version>_mas.pkg
```

## Mac App Store Entitlements

The checked-in entitlements declare five capabilities and identifiers.

- `com.apple.security.app-sandbox`
- `com.apple.application-identifier`
- `com.apple.developer.team-identifier`
- `com.apple.security.device.microphone`
- `com.apple.security.network.client`

Do not add temporary exception entitlements unless App Review gives a concrete reason to do so.

The checked-in entitlements use team ID `CJ43UNM3AR` and bundle ID
`com.silkscribe.app`. If the App Store Connect app is moved to another team,
update `src-tauri/Entitlements.mas.plist` before signing.

## App Store Build Differences

- The Tauri updater plugin is not initialized and the frontend update UI is hidden.
- Tauri `macOSPrivateApi` is disabled.
- External script paste mode is disabled.
- The macOS `osascript` mute fallback is disabled.
- [Apple Calendar access](../src-tauri/src/calendar.rs) and the [Hindi–English runtime](../src-tauri/src/workspace/hinglish.rs) exclude the Store feature. Verify unavailable states and recovery options.
- The [Tauri overlay](../src-tauri/tauri.mas.conf.json) grants limited permissions to the meeting orb. Check actual sandbox behavior for file selection, sign-in callbacks, audio devices and any included worker processes. A successful compilation cannot verify those workflows.
- The current app has no StoreKit or in-app purchase setup.

## Local Verification

After local readiness building, verify the output to catch accidental direct
distribution signing.

```bash
codesign -dvvv --entitlements - "src-tauri/target/aarch64-apple-darwin/release/bundle/macos/SilkScribe.app"
```

Confirm the output includes `com.apple.security.app-sandbox`, `com.apple.security.device.microphone`, and `com.apple.security.network.client`.

After packaging, verify the App Store-signed app.

```bash
APP="src-tauri/target/aarch64-apple-darwin/release/bundle/macos/SilkScribe.app"
codesign --verify --deep --strict --verbose=2 "$APP"
codesign -dvvv --entitlements - "$APP"
test -f "$APP/Contents/embedded.provisionprofile"
test -f "$APP/Contents/PrivacyInfo.xcprivacy"
plutil -p "$APP/Contents/Info.plist"
```

Confirm the bundle ID is `com.silkscribe.app`, version matches `package.json`, encryption
is declared with `ITSAppUsesNonExemptEncryption=false`, the app has a sandbox
entitlement, and the package is signed with the installer identity.

Install the package under a clean test account and check the workflows you intend to advertise.

- [ ] First launch, skipping optional setup, writing a private note, quitting and reopening.
- [ ] Selecting a transcript or audio file, working offline after a model download, and recovery from denial or interrupted access.
- [ ] Calendar setup, cancellation, reminders and provider availability in the signed sandbox.
- [ ] Microphone prompts, refusal and recovery, global shortcut recording, insertion into another app, history and optional cleanup.
- [ ] Recording, speaker labels, note generation and export for each workflow exposed by the submitted build. Verify that missing capabilities are clearly identified and private writing stays out of shared drafts.
- [ ] Offline relaunch and upgrade from the previous sandboxed version.

## App Store Connect Notes

Tailor the review notes to the tested submission and list any required steps to reach the enabled features.

SilkScribe is a personal notebook and voice typing app. Users can write a private meeting note without signing in. Dictation records microphone input and transcribes locally. The global shortcut and text insertion features may ask for Input Monitoring and Accessibility permissions. Model files download for use on the Mac. The sandboxed app omits the in-app updater and in-app purchases.

When enabled, calendar connections retrieve events from the selected source. Optional dictation cleanup can send dictated text to the provider selected in Settings. Explain these choices in the review instructions for the submitted build.

## App Store Connect Metadata

Use [the product listing](app-store-metadata.md) for copy, privacy and support URLs, keywords, screenshots and final review. Confirm the listing reflects the signed Store build.

# macOS Direct Download Release

The [tag workflow](../.github/workflows/release-macos.yml) signs and notarizes the Apple silicon app and DMG. The installer and updater each have a 50 MB limit. The unpacked app has a 100 MB limit. Only MeetingCore ships inside the application. See [Mac App Store release](mac-app-store.md) for the separate sandboxed build.

## Published 1.6.0 measurements

The [signed 1.6.0 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.6.0) has a 32,246,435-byte DMG and 32,966,749-byte updater. The [release workflow](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53196848451) checked the draft before publication. Both public downloads passed Gatekeeper and ticket checks on the Mac. See [digests, tests and limits](releases/1.6.0-checks.md).

## Published 1.5.8 measurements

The [1.5.8 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.5.8) passed [signing, notarization and draft checks](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53159167463). The disk image is 32,076,912 bytes and the signed updater archive is 32,783,405 bytes. Both public downloads passed signature, Gatekeeper and ticket validation. This supersedes 1.5.5, which held direct TV files for review but inserted playback captured through the Mac microphone. See [verification and limitations](releases/1.5.8-checks.md).

## 1.5.5 prerelease measurements

The [1.5.5 prerelease](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.5.5) passed [signing, notarization and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53149288644). The disk image is 32,070,803 bytes and the signed updater archive is 32,768,017 bytes. Both public downloads passed signature, Gatekeeper and ticket validation. The unpublished 1.5.3 and 1.5.4 test builds were superseded during noisy-room checks. See [verification and limitations](releases/1.5.5-checks.md).

## Published 1.5.2 measurements

The [1.5.2 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.5.2) passed [signing, notarization and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53131131270). The DMG is 32,048,240 bytes and the signed updater archive is 32,740,329 bytes. All four public file digests, the updater signature, Gatekeeper and stapled tickets were verified. See the [signed app and audio checks](releases/1.5.2-checks.md).

## Published 1.5.0 measurements

The [1.5.0 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.5.0) passed [signing, notarization and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53043951688). The DMG is 32,015,480 bytes, the updater archive is 32,705,001 bytes and the Apple silicon app is 67,250,008 bytes. Both public app copies passed signature, Gatekeeper and stapled ticket checks. See the [checksums and test limits](releases/1.5.0-checks.md).

## Published 1.4.0 measurements

The [1.4.0 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.4.0) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/53016982057). The Apple silicon DMG is 31,744,038 bytes, the updater archive is 32,430,515 bytes and the unpacked app is 66,735,784 bytes.

All four public files matched GitHub’s SHA-256 digests. The signed update matched the live manifest. Gatekeeper accepted both copies of the app. The stapled tickets validated on the DMG and both app bundles. See the [workflow results and hardware limits](releases/1.4.0-checks.md).

## Published 1.3.8 measurements

The [1.3.8 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.8) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52991987548). The Apple silicon DMG is 30,787,201 bytes, the updater archive is 31,451,718 bytes and the unpacked app is 65,750,120 bytes. All four public downloads matched GitHub’s SHA-256 digests. The updater signature and live manifest passed verification. Gatekeeper accepted both copies of the app, and the stapled tickets validated on the DMG and both app bundles.

## Published 1.3.7 measurements

The [1.3.7 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.7) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52963839790). The Apple silicon installer is 30,787,636 bytes. All four public downloads matched their SHA-256 digests. The updater signature and manifest, Gatekeeper assessment and stapled tickets passed verification after download.

## Published 1.3.6 measurements

**Use 1.3.7 or later for mic-only notes.** During verification on a MacBook Pro, the timer and saved file advanced while every audio sample was zero. Core Audio reported repeated downlink timestamp faults. Check the actual saved waveform and play back a spoken sentence after each capture change.

The [1.3.6 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.6) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52959485295). The Apple silicon installer is 30,784,587 bytes. All four public downloads matched their SHA-256 digests. The updater signature and manifest, Gatekeeper assessment and stapled tickets passed verification after download.

## Published 1.3.5 measurements

The [1.3.5 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.5) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52942236223). The Apple silicon installer is 30,779,188 bytes. All four public download digests, the updater signature, Gatekeeper assessment and stapled tickets were verified after publication.

## Published 1.3.4 measurements

The [1.3.4 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.4) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52928744327). The Apple silicon installer is 30,570,992 bytes. All four public download digests, the updater signature, Gatekeeper assessment and stapled tickets were verified after publication.

## Published 1.3.3 measurements

The [1.3.3 release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.3) passed [signing and publication](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52926581789). The Apple silicon installer is 30,543,374 bytes. All four public download digests, the updater signature, Gatekeeper assessment and stapled tickets were verified after publication.

## Published 1.3.0 measurements

The [Field Notes release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.3.0) passed the [signing and publication checks](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52855653578). The public DMG is 30,278,102 bytes, the signed updater is 30,948,032 bytes and the installed app is 65,173,489 bytes. These figures exclude optional engines and models. All four downloads matched GitHub’s SHA-256 digests. The updater signature, notarization tickets and Gatekeeper assessment passed on the downloaded artifacts.

The app reuses the 1.2.0 engine catalog. Keep those release assets available when updating the website.

## Published 1.2.0 measurements

The [signed release](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.2.0) passed the [release workflow](https://github.com/Saransh-Sharma/SilkScribe/actions/runs/52849746220). Both public downloads were checked against the GitHub digests. The updater signature matched the app's public key. Gatekeeper accepted the arm64 app from each download. File lengths below exclude optional downloads.

| Artifact | 1.1.1 bytes | 1.2.0 bytes | Reduction |
| --- | ---: | ---: | ---: |
| DMG | 1,405,239,863 | 28,936,910 | 97.9% |
| Signed app update | 1,423,369,787 | 29,744,307 | 97.9% |
| Installed app | 4,335,689,564 | 63,960,362 | 98.5% |

See [first-use downloads](product/engine-downloads.md) before planning offline use. The [acceptance checklist](product/manual-end-to-end-checklist.md) covers new installations, recovery and compatible updates.

## Optional engines

The signed app pins the URL, size, SHA-256 and manifest identity of each archive in [engines.json](../src-tauri/engines.json). The 1.2.0 workflow splits the unchanged signed workers from the checksum-pinned, stapled 1.1.1 DMG. It checks every nested signature and runs each extracted engine with networking denied. Model weights are separate.

For a compatible app update, keep the existing URLs and manifest identities. Never replace published archives. If worker source or dependencies change, build, sign, notarize and verify the new payloads first. Update the engine release version and source in [the packager](../scripts/release/engines.py) and workflow, regenerate the catalog with `--write-catalog`, then test all five archives. A changed MeetingCore requires a new signed native binary.

The app installs engines in its data directory under `local-engines`, keyed by manifest identity. A cancelled transfer can resume. The app checks the archive before extraction and verifies the executable before activation. Test a fresh Flex installation with translation and notes, then repeat offline and after an app-only update. Neither the optional vision engine nor the two alternative speech workers should be needed.

## Why the earlier download was large

The 1.1.1 DMG was 1,405,239,863 bytes. Its updater carried another full app in a 1,423,369,787 byte archive. The installed app contained 4,335,689,564 bytes of files. Five independent workers accounted for about 98.3% of that installed size. Each carried its own runtime, native dependencies and libraries so that the algorithms could run without a system Python installation. Model weights were already separate. The prior DMG was already Apple silicon only.

| Optional engine | 1.1.1 installed bytes | 1.2.0 on-demand download bytes |
| --- | ---: | ---: |
| Speech | 1,473,662,914 | 462,921,177 |
| Hinglish | 1,363,654,890 | 406,864,101 |
| Vision | 739,266,129 | 266,529,433 |
| Notes | 565,105,711 | 195,136,316 |
| Translation | 121,449,431 | 38,888,646 |
| All five | 4,263,139,075 | 1,370,339,673 |

The [base resource list](../src-tauri/tauri.conf.json) now includes the catalog, VAD, settings, sounds and images. The [distribution overlay](../src-tauri/tauri.distribution.conf.json) adds MeetingCore explicitly. CI leaves a dummy speech worker in the source directory to catch broad resource globs. The [size check](../scripts/release/verify_size.py) rejects any sibling of MeetingCore in the final runtime directory. Run it on the built app, the mounted DMG copy and the unpacked updater copy. Use file lengths for comparisons. Finder and allocated disk blocks can differ.

### Reproduce the engine split

On an Apple silicon release machine, start in the repository root with GitHub CLI and uv available. Use an empty working directory with room for the source DMG, the five compressed archives and temporary extraction. This reproduces the 1.2.0 catalog without rewriting it.

```bash
set -euo pipefail
work=$(mktemp -d)
mkdir "$work/mounted"
gh release download v1.1.1 --repo Saransh-Sharma/SilkScribe \
  --pattern SilkScribe_1.1.1_aarch64.dmg --dir "$work"
dmg="$work/SilkScribe_1.1.1_aarch64.dmg"
echo "d114c986ac49db71c1b23d1e1646ba329df6b6f173a2d0c3bca0a9bb883df992  $dmg" | shasum -a 256 -c -
hdiutil attach "$dmg" -readonly -nobrowse -mountpoint "$work/mounted"
trap 'hdiutil detach "$work/mounted"' EXIT
app="$work/mounted/SilkScribe.app"
xcrun stapler validate "$app"
codesign --verify --deep --strict "$app"
uv run --no-project --python 3.12.11 python scripts/release/engines.py \
  "$app/Contents/Resources/resources/local-runtime" "$work/engines"
export SILKSCRIBE_TEST_ENGINES="$work/engines"
(cd src-tauri && cargo test --lib signed_archives_work_offline -- --ignored --nocapture)
```

Run the block as a Bash script so the exit trap detaches the image. Keep the five verification reports with the release evidence. The archive check needs a working Rust build environment and application resources as described in [BUILD.md](../BUILD.md). Do not skip a digest mismatch by regenerating the pins.

### Engine integrity and recovery

1. The signed app compiles in the catalog. A model maps to zero or one extra executable. Selecting a workflow may request several models. The app checks the manifest identity and expected binary before treating an engine as present.
2. The [transfer code](../src-tauri/src/workspace/packs.rs) checks free space, stages files, validates range responses and verifies length and SHA-256. An engine requires room for compressed and expanded data together. Its transfer runs before the corresponding model files.
3. The [engine installer](../src-tauri/src/workspace/engines.rs) accepts regular files under a fresh temporary directory. It rejects path traversal, links, duplicate entries, unexpected expanded length, the wrong manifest or an executable without the required Developer ID signature. The release job additionally checks nested signatures and network-denied startup.
4. After verification, the installer activates the directory under `local-engines/<kind>-<manifest hash>` in app data. The weights marker remains independent in `local-models`. A failed rename attempts to restore the previous directory. A cancelled transfer can retain staged bytes. Test the actual feature after a repair because checking a weight set alone cannot prove that its engine launches.

### Keeping compatible updates small

The 1.2.0 tag is the initial engine host. Keep these URLs reachable even after a new release becomes latest. The workflow still obtains MeetingCore from the pinned 1.1.1 DMG, so that build input must also remain accessible until replaced. Review changes in `src-tauri/meeting-core`, `src-tauri/workers` and `scripts/local-models` before tagging. New source alone will not refresh these prebuilt binaries. For a changed worker, update the workflow's source, version condition, packaging and upload steps together. Compare the new catalog with the old one and retain unchanged pins where possible.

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

The `Release macOS` workflow creates a draft in `Saransh-Sharma/SilkScribe`. For 1.5.8, use an annotated tag with the message `Stage SilkScribe v1.5.8 for signed hardware checks`. Keep the release in draft while verifying the downloaded installer, long dictation, a TV-only control and meeting imports on the Mac. Publish the verified draft manually and compare the public downloads with the tested files before changing the website. The workflow's explicit publication message bypasses the hardware step and must be avoided for this test.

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

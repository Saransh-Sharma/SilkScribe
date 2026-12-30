# Build SilkScribe locally

SilkScribe opens on your meetings. Write a private note, import a transcript, or use the microphone and system audio to capture both sides of a call on a supported Mac. The same desktop app also provides voice typing. Start with the smallest build that exercises the workflow you need.

| What you want to try                                                                                       | What to run                                                                                |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Home, calendar setup, the transcript editor and recipe gallery with fictional data                         | [Browser fixture](#preview-without-a-microphone)                                           |
| A real personal library, pasted text or dictation                                                          | [Desktop app](#run-the-desktop-app)                                                        |
| Speaker separation, Hindi–English transcription, English notes, local chat or shared-screen interpretation | [Apple silicon meeting engines](#build-the-apple-silicon-meeting-engines)                  |
| A distributable installer                                                                                  | [Build CLI](docs/build-cli.md) and [release verification](docs/direct-download-release.md) |

## Prepare the checkout

Install [Bun](https://bun.sh/), a current Node.js runtime for tools that invoke `node`, [stable Rust](https://rustup.rs/) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your platform. The browser fixture needs only the JavaScript tools.

```sh
git clone https://github.com/Saransh-Sharma/SilkScribe.git
cd SilkScribe
bun install --frozen-lockfile
```

If you already have a checkout, run the install command from its root. To test a pull request, use its branch before installing or building. The Silero voice activity detector is [checked in](src-tauri/resources/models/silero_vad_v4.onnx). Dictation models and meeting model weights download separately from inside the app.

### Native requirements

- **macOS** — Install Xcode and its command-line tools, plus CMake. Use `xcode-select --install` if the command-line tools are missing. Native meeting capture needs macOS 13 or later. Selected-window analysis uses macOS 14 or later. For the full meeting workflow, use an Apple silicon Mac running macOS 15 or later, the direct build, a Swift 6 toolchain and [uv](https://docs.astral.sh/uv/).
- **Windows** — Install Visual Studio C++ Build Tools, CMake, the Vulkan SDK and WebView2. A short Cargo target path helps avoid long shader output paths. See [the Windows CI setup](.github/workflows/ci.yml) if CMake does not detect the Visual Studio generator.
- **Linux** — Use the distribution packages below. Availability of global shortcuts and text insertion varies by display server. Test these in a real desktop session.

```sh
# Ubuntu or Debian
sudo apt-get update
sudo apt-get install build-essential cmake clang pkg-config \
  libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev \
  libgtk-layer-shell-dev libasound2-dev libxdo-dev libssl-dev \
  libvulkan-dev vulkan-tools glslc patchelf

# Fedora
sudo dnf groupinstall "Development Tools"
sudo dnf install alsa-lib-devel pkgconf openssl-devel vulkan-devel \
  gtk3-devel webkit2gtk4.1-devel libappindicator-gtk3-devel librsvg2-devel \
  gtk-layer-shell gtk-layer-shell-devel libxdo-devel cmake clang

# Arch Linux
sudo pacman -S base-devel alsa-lib pkgconf openssl vulkan-devel \
  gtk3 webkit2gtk-4.1 libappindicator-gtk3 librsvg gtk-layer-shell \
  xdotool cmake clang
```

Windows and Linux CI check that the Rust library compiles. System audio capture, the Apple calendar bridge and the full local model runtime have separate Mac requirements.

## Preview without a microphone

```sh
bun run dev
```

Open [the workspace fixture](http://localhost:1420/playwright/workspace-fixture.html) and select **Product design review**. Try [the version with two passages to review](http://localhost:1420/playwright/workspace-fixture.html?reviewSources=1). The fixture simulates desktop commands. Use it to check navigation, keyboard focus and editor layout. Use the native app for persistence, permissions and inference. Stop Vite before starting Tauri on the same port.

## Run the desktop app

```sh
bun run tauri dev
```

Tauri starts Vite on port 1420 and builds the Rust backend. A regular development launch can use your existing library. For a separate test library, quit other copies and launch with a different application identifier. This changes the default app data directory. It cannot isolate every system permission, external account or Keychain service. Use test accounts and fictional data.

```sh
bun run tauri dev --config '{"identifier":"com.silkscribe.qa.local"}'
```

If an older native dependency fails CMake policy checks, prefix the command with `CMAKE_POLICY_VERSION_MINIMUM=3.5` in a POSIX shell. PowerShell users can set `$env:CMAKE_POLICY_VERSION_MINIMUM = "3.5"` before running it.

On first launch, choose **Get started** → **Skip for now**, review reminders and select **Open Home**. Start with **New note** or **Paste transcript** without granting microphone or Accessibility access. The shortcut **Join a meeting now** opens a blank note. For dictation, choose **Set up voice typing**, install a speech engine, choose a shortcut and allow the requested microphone and text insertion permissions. The [local testing guide](docs/product/local-testing.md) covers the complete workflow.

## Build the Apple silicon meeting engines

A fresh checkout contains the app and model catalog. Debug builds can use locally built workers directly. The direct distribution bundles MeetingCore and fetches optional workers with their models. Allow room for Python environments, Rust and Swift builds, packaged workers and downloaded weights.

```sh
# Smallest Hindi–English speech path, with speaker separation
bash scripts/local-models/package-hinglish.sh flex

# Add a local notes worker for summaries, questions and recipes
uv run --no-project --python 3.13 scripts/local-models/package-runtime.py --kind notes
```

Alternatively, run `bun run local:runtime` for all six components, including the alternative speech engines and vision. Use `bun run tauri dev` again with your chosen identifier. Under **Record meeting** or **Import audio**, choose **Hinglish · Flex** and download its dependencies. Add the 2B notes pack for a small first test. The [runtime guide](scripts/local-models/README.md) lists individual builds, download sizes and verification commands.

Calendar sign-in is optional. Configure [registered clients](docs/calendar-release.md) before compiling Rust to test Google or Microsoft consent. A local calendar file works without provider credentials.

## Verify a change

```sh
bun run lint
bun run build
bun run check:translations
bun run test:unit
bun run test:workspace-worker
bun run test:build-cli
bunx playwright install chromium
bunx playwright test --workers=1
```

Worker tests use Python 3. The following POSIX shell block skips copying bundled resources for Rust checks only. The binding export test regenerates `src/bindings.ts`. Inspect the diff and include expected changes with the Rust API.

```sh
(
  cd src-tauri || exit 1
  export CMAKE_POLICY_VERSION_MINIMUM=3.5
  export TAURI_CONFIG='{"bundle":{"resources":[]}}'
  cargo fmt -- --check
  cargo clippy --lib -- -D warnings
  cargo test --lib
)
git diff -- src/bindings.ts
```

For the website, use `bun run site:dev` during development. Run `bun run build:site` and then `bun run test:site` to test the prerendered pages in a dedicated browser preview. Use `bun run preview:site` for manual checks.

## Package a local Mac app

```sh
bun run app:build -- doctor --mode adhoc --arch host
bun run app:build -- build --mode adhoc --arch host --bundles app --yes
```

The CLI collects the app under `artifacts/`. An ad-hoc build is for local testing. Before distribution, follow the [direct release](docs/direct-download-release.md) or [Mac App Store](docs/mac-app-store.md) instructions for the intended channel.

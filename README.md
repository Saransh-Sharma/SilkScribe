# SilkScribe

**Personal meeting notes you can check against the conversation.** Capture both sides of a call, write down what matters to you and come back to a searchable transcript. Open a source beside a decision to hear what was actually said. Your library lives on your Mac.

**[Download for Apple silicon](https://github.com/Saransh-Sharma/SilkScribe/releases/download/v1.6.0/SilkScribe_1.6.0_aarch64.dmg)** · [Try the interactive demo](https://saransh-sharma.github.io/SilkScribe/#meeting) · [What’s new in 1.6.0](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.6.0)

Open the 32.09 MB DMG and drag SilkScribe into Applications. Use macOS 15 or later for the local meeting tools. Choose features in meeting setup to download their engines and models. Once set up, they run offline. SilkScribe supports Apple silicon only.

**New in 1.6.0**

In **Settings → Models**, turn on adaptive selection to use installed engines and a compatible backup. Frequently used models can stay ready within a memory budget. Two compact Whisper downloads are available for manual selection. Existing choices stay in place.

When a possible background voice is detected, **Review** keeps your cursor in place. Open the temporary take to listen, retry, copy or discard it. It expires after two minutes. A nearby conversation can still get through.

For meetings, choose Fast128 or Offline speaker separation. Review the timing behind suggested names. Screen context is optional and restricted to the chosen call window. To keep slide images on your Mac, enable the option and select the slides you want.

[Compare models and Mac test results](docs/product/model-guide.md) · [Plan your offline downloads](docs/product/engine-downloads.md)

In **Settings → Dictionary**, review a suggested spelling after two independent corrections. Suggestions work without the Mac Keychain. Checking eligible insertions in TextEdit and Mail requires a separate opt-in and Accessibility access.

[Release notes](docs/releases/1.6.0.md) · [What we tested](docs/releases/1.6.0-checks.md) · [Set up voice typing](docs/voice-typing.md)

[Try it locally](docs/product/local-testing.md) · [Explore the features](docs/product/personal-feature-map.md) · [Build from source](BUILD.md) · [Published releases](https://github.com/Saransh-Sharma/SilkScribe/releases)

![An interactive SilkScribe example showing a decision to move a launch to Monday and Mira’s original words at 04:18](docs/product/meeting-preview.png)

_Fictional meeting from the [interactive website](site/README.md). This README describes the source tree. Check the [changelog](CHANGELOG.md) for what’s included in a published build._

## Try a meeting in two minutes

1. On first launch, choose **Open Home**. Select **Paste transcript**. Paste the contents of the [sample launch review](docs/product/examples/launch-review.vtt) including the first line. Choose **Import transcript**.
2. Open **Transcript** and use **⌘F** to find “approved”. Read Dev’s exact words. The launch moved to Monday and the budget is still pending.
3. Add a private thought in **Your notes**. Close the meeting and find it again in **Library**. These steps work without a model, a calendar or a microphone.
4. With a local notes model installed, generate notes and try **Draft a follow-up email**. Check who owns Thursday’s update and preview the text before sharing.

For a real recording, get everyone’s permission first. Check the source beside **Record**. You can use just your mic or include computer audio. No bot joins the call. Use **Stop and transcribe** for the final transcript. Audio imports also support playback. Pasted text keeps supplied timestamps without creating a recording.

## One place for your work

Use the arrows in **Coming up** to skip to the next day with meetings. Open an invitation to start a private page ahead of the call. Type `/` on an empty line to add a heading, checklist item or meeting outline. **Back** takes you to the same place on Home.

Hover over a recent meeting or focus it with the keyboard to file it. Select several meetings to organize them together. In **Transcript**, copy the conversation with speaker names or choose **Edit transcript** to copy just the passages you need. Your private writing stays out of both copies.

Press **⌘J** for quick search across meetings, upcoming calls, people, companies and folders. Use the arrow keys and Return to open a result, or Escape to return to your work. **⇧⌘F** opens the full Library search. **⌘K** focuses the question bar.

Field Notes can follow your Mac’s appearance or stay in light or dark mode. Pin a meeting with the bookmark button or jump to a folder from the sidebar. When you dictate in another app, the small Signal indicator shows microphone activity. The separate meeting orb shows elapsed time and recording controls.

| Before                                                                                                                 | During                                                                                                               | After                                                                                                                               |
| ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Start a private note from an invitation. Prepare questions from previous meetings.                                     | Type your thoughts beside the live preview. Pause capture when the discussion goes off the record.                   | Check the recap against its sources. Rename a speaker, correct a passage or compare another transcription.                          |
| Connect Mac calendars, import an ICS file or subscribe to a feed. Configured builds also support Google and Microsoft. | Optionally analyze a selected Zoom, Google Meet or Teams window for visible names, speaker cues and shared material. | Search across meetings by phrase, person, company, folder or date. Ask about your sources and follow citations back to the meeting. |

- **A week at a glance.** Switch between the list and Week, see which days have calls and open a meeting from the agenda. Your reminder bell leads to the controls for when alerts appear.
- **A recorder you can read.** The light follows the measured sound level. Separate microphone and computer indicators help you catch a missing audio source. Pause from the floating controls or save the recording to transcribe later.
- **53 recipes** turn selected meetings into a follow-up, decision history, project brief or next agenda. Edit a draft, duplicate a recipe or write your own. You decide what to send. [Browse every recipe](docs/product/personal-recipes.md).
- **Private writing** has its own editor, checklists and pasted images. Review generated changes alongside your work. Ordinary exports leave private writing out by default. [Understand sharing and recovery](docs/product/personal-library-recovery.md).
- **Voice typing** is a shortcut away in other apps. Use a local speech engine, personal dictionary, replacements and snippets. Optional cleanup can adapt a message or rewrite selected text. [Set up dictation](docs/voice-typing.md).

## Speak Hindi and English in the same sentence

Choose **Hinglish · Flex** for meetings or imports. The live preview uses the voice typing engine. Once you stop, Nemotron 3 separates voices, Indic-Transcribe Flex recognizes mixed speech and a local translation pass produces English text. Generate your meeting notes in English. Try Maya Transcribe or Trelis Whisper Hinglish on the same recording when a passage needs a second listen.

“Budget abhi approve nahi hua hai. I’ll send the estimate on Thursday.” A useful recap keeps both facts intact. Approval is pending, and the estimate is due Thursday. Check names, numbers, conditions and speaker labels before relying on an answer. A review flag helps catch some errors. It cannot catch every misheard word.

## Choose a build

| Goal                                                                   | Setup                                                                                                                                                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Explore the interface                                                  | Use the [fictional browser fixture](BUILD.md#preview-without-a-microphone). It simulates desktop commands.                                                               |
| Write notes and try the library                                        | Run the desktop app. Connecting a calendar is optional.                                                                                                                  |
| Record, transcribe Hinglish, analyze shared screens and generate notes | Use the direct desktop build on an Apple silicon Mac with macOS 15 or later. Choose the [downloads you need](docs/product/engine-downloads.md) in meeting setup. |
| Dictate on another desktop                                             | See the source build instructions for Windows and Linux. Shortcuts and text insertion depend on the platform.                                                           |

The full meeting workflow and Mac App Store edition have different capabilities. Start with a private note for **zero extra downloads**. Flex with the cached decoder, speaker separation and English translation downloads **1.94 GB**. Add 2B notes for **3.88 GB total**. These amounts include the optional engines and weights. [Plan disk space and try working offline](docs/product/engine-downloads.md). The [model guide](docs/product/meeting-inference.md) explains the tradeoffs.

### Run the source build

Install the [platform prerequisites](BUILD.md), then run these commands from the checkout.

```sh
bun install --frozen-lockfile
bun run tauri dev --config '{"identifier":"com.silkscribe.qa.local"}'
```

This identifier gives the app a separate local library. To run meeting AI from a fresh checkout, [build the meeting engines](BUILD.md#build-the-apple-silicon-meeting-engines) and restart the desktop build. Download weights from meeting setup. Use the [local testing guide](docs/product/local-testing.md) for a bilingual script, a private-note test and expected results.

## What runs where

- **Front end** — React, TypeScript and Tauri provide Home, the meeting editor, search, recipes, voice typing and recording controls.
- **Capture** — Swift uses AVAudioEngine and ScreenCaptureKit on supported Macs. Rust coordinates jobs, recovery and local SQLite storage. Optional window analysis uses Vision for text and the small SmolVLM model for visual context. Captured frames are discarded after analysis. Timestamped observations may remain.
- **Inference** — Core ML and isolated workers run speech, speaker and translation stages. Local Qwen models use MLX for notes and questions. Model files remain on disk. The app checks memory headroom, shows loading progress and releases idle workers when memory is tight.
- **Trust** — Speaker identities belong to each meeting. Repeated visual cues must agree with audio before automatic naming. You can correct names, inspect cited passages, review uncertain wording and choose what to export.

No SilkScribe account is needed. After installation the local meeting tools can run offline. Model downloads, software updates, calendar connections and optional remote dictation cleanup use the network. Optional meeting engines come from GitHub Releases and model weights from Hugging Face. SilkScribe verifies each download. Only connect trusted clients to the optional read-only MCP server. They can read private notes. See [privacy details](site/src/privacy-page.tsx) and the [export schema](docs/product/transcript-export-schema.md).

## Explore the project

[Design system](SilkDesign.md) · [Illustrated screen guide](docs/product/field-notes.md) · [Motion and portraits](docs/product/motion-and-avatars.md) · [Writing guide](docs/copy-style-guide.md)

[First meeting](docs/product/silkscribe-meeting-experience.md) · [Calendar setup](docs/product/calendar-onboarding.md) · [Architecture and feature availability](docs/product/workspace-implementation-status.md) · [End-to-end checks](docs/product/manual-end-to-end-checklist.md) · [Website](site/README.md) · [Build CLI](docs/build-cli.md) · [Contributing](CONTRIBUTING.md)

SilkScribe is [MIT licensed](LICENSE). The interface includes adaptations of [Rare UI](https://rareui.com) by Swami Malode under its [separate license and attribution terms](src/ui/rare/LICENSE). Downloaded models have their own licenses. Thanks to the contributors behind Tauri, FluidAudio, transcribe-rs, Silero, Whisper, Parakeet, [Botijo](https://zamarrowski.github.io/botijo/) speaker avatars and [Ruido](https://ruido.ana.sh) sound cues.

For help, open a [reproducible issue](https://github.com/Saransh-Sharma/SilkScribe/issues) with sample data or email [contact@silkscribe.app](mailto:contact@silkscribe.app). Leave personal recordings, private calendar links and credentials out of reports.

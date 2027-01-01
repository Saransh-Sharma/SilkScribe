# What downloads on your Mac

[Download the Apple silicon app](https://github.com/Saransh-Sharma/SilkScribe/releases/download/v1.6.0/SilkScribe_1.6.0_aarch64.dmg) · [Try a fictional meeting](local-testing.md) · [How transcription works](meeting-inference.md)

On an Apple silicon Mac with macOS 15 or later, download just the **DMG**. Open it, drag SilkScribe to Applications, eject the image and launch the copy in Applications. The other files on GitHub are for the updater and meeting setup. You can leave them there. No Python installation, developer tools or model hosting account is required.

[Compare models and Mac test results](model-guide.md)

## Start with the smallest setup that does the job

- **Private notebook or an existing transcript.** Write a line on Welcome and press Return. For a transcript, choose **Open Home → Paste transcript** and import the [sample](examples/launch-review.vtt). You can search, edit and reopen it offline without downloading meeting AI.
- **Turn an existing transcript into a recap.** Choose the 2B notes model in meeting settings. Download it, then generate notes. This path skips speech recognition. Check that the budget in the sample remains pending.
- **Transcribe a Hindi–English call.** Under **Record meeting → Recording options** or **Import audio**, choose **Hinglish · Flex**. Complete the downloads for Flex, its cached decoder, Nemotron 3 and Indic translation. Add a notes model only if you want a recap, recipes or questions. Check the selection for recordings and imports independently.
- **See words while recording.** Configure [voice typing](../voice-typing.md) separately for live preview. The final transcription uses the meeting selection. Sampling a call window and interpreting shared material are optional.

## Voice typing downloads

For the models below, SilkScribe downloads public files directly from Hugging Face. The app pins revisions, checks each file’s size and SHA-256 and activates the model after verification. [Inspect the download manifest](../../src-tauri/resources/dictation-models.json). These are decimal transfer sizes. Resident memory also includes runtime and decoding buffers.

| Dictation model | New download | When to choose it |
| --- | ---: | --- |
| [Whisper Small](https://huggingface.co/ggerganov/whisper.cpp) | 487.6 MB | Automatic or Hindi input with English output |
| [Parakeet v3 INT8](https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx) | 660.2 MB | Recovered English speech |
| Whisper Turbo | 1.62 GB | Clear English |
| Whisper Large v3 Q5_0 | 1.08 GB | More capacity for mixed input |
| Whisper Medium Q5_0 | 539.2 MB | An alternative translator. Existing Medium Q4_1 files stay in place |
| Whisper Small Q5_1 | 190.1 MB | Manual compact option |
| Whisper Base Q5_1 | 59.7 MB | Manual option for short, clear speech |

## First download by feature

An engine is the program that runs a model. Weights are the files it reads. The app includes the native MeetingCore program for Flex and speaker separation. Additional engines are shared between compatible models. Figures use decimal MB and GB, rounded after summing the files for version 1.2.0. They exclude the app, voice typing and your own recordings.

| Selection | Model files | Extra engine if missing | Transfer |
| --- | ---: | ---: | ---: |
| Flex including cached decoder, speaker separation and English translation | 1.897 GB | Translation 38.9 MB | **1.94 GB** |
| Already have standard Flex? Add only the cached decoder | 224.3 MB | None | 224 MB |
| Notes 2B | 1.749 GB | Notes 195.1 MB | **1.94 GB** |
| Notes 9B or 27B | 5.977 or 16.081 GB | Same notes engine | 6.17 or 16.28 GB |
| Maya, after Flex | 1.576 GB | Hinglish 406.9 MB | 1.98 GB |
| Trelis, after Flex | 6.176 GB | Same Hinglish engine | 6.58 GB |
| Shared-screen interpretation | 150.4 MB | Vision 266.5 MB | 417 MB |
| Qwen3 ASR and aligner | 6.543 GB | Speech 462.9 MB | 7.01 GB |

Each row assumes its engine is missing. For example, after installing Maya, adding Trelis downloads about 6.18 GB. Starting with either alternative without Flex also needs the speaker and translation dependencies. The Qwen row excludes optional speaker labels and any Whisper large-v3 model required for your language setting.

**Flex plus 2B notes** downloads 3,880,240,856 bytes in total. That is about 3.65 GB of weights and 234 MB of engine archives. Once unpacked, those files use about **4.33 GB** before filesystem overhead, caches and recordings. Allow extra space during setup. The installer checks for the remaining download, any archive expansion and a 512 MiB reserve at each stage. Actual working memory depends on the selected model, other apps and meeting length.

## Before going offline

1. While online, finish every download for the features you intend to use. Wait for verification to finish. With an engine followed by weights, the progress indicator can start a second time.
2. Try a short audio file and a recap. For a call, also check the microphone, computer audio and live preview separately. Confirm you can play a timestamp and reopen the transcript.
3. Quit the app, disconnect, reopen and repeat the same actions on another short example. A saved result alone does not exercise the engine. Keep the original recording until you have checked the transcript.
4. Reconnect to install another feature, refresh connected calendars or check for app updates. Optional remote dictation cleanup also needs a connection. Local meeting inference can run offline.

The app gets meeting engines from GitHub Releases and model files from Hugging Face. Those services receive connection details such as the IP address and requested file. The requests for these files do not include meeting audio, notes or transcripts. See [privacy details](https://saransh-sharma.github.io/SilkScribe/privacy/).

## If setup stops

| Symptom | What to do |
| --- | --- |
| A transfer paused or the Mac went to sleep | Reopen the same pack and resume online. A server that returns the whole file can cause that file to restart. Keep partial files in place. |
| The weights are present but setup still offers a download | Check the engine and other required packs. A missing engine can be fetched on its own. A successful model verification covers the weights. Run a real example to check execution. |
| A download was damaged | Retry on a stable connection. SilkScribe discards a file that fails its size or SHA-256 check. If the problem repeats, report the pack, version, macOS version and exact error. |
| The signature or engine is invalid | Stop and check for a signed app update. Report the error through [support](https://saransh-sharma.github.io/SilkScribe/support/). Leave macOS security checks enabled. |
| There is too little disk space | Make room for both the compressed archive and extracted files. Resume the pack. Removing model weights can leave a shared engine or partial engine download on disk. |
| The model will not load after verification | Save the recording, close memory-heavy apps, retry the failed step or try a smaller model. A completed transcript remains useful if notes generation fails. |

Use a fictional example for support. Leave recordings, account information, private text and raw inference logs out of public issues.

## What stays across updates

Compatible app updates reuse installed engines and weights. A changed engine identity can require another download. Removing a model does not automatically uninstall an engine used by other models. There is no separate engine removal control in 1.2.0. Keep the application data folder intact because it also holds your library.

For exact inputs, see the [model file list](../../src-tauri/resources/local-models.json), [engine archives](../../src-tauri/engines.json) and [dependency mapping](../../src-tauri/src/workspace/engines.rs). The [release guide](../direct-download-release.md) explains how maintainers verify them.

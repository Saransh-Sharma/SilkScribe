# Audio import fixtures

Each file contains one second of a synthetic 440 Hz stereo tone at 44.1 kHz. FFmpeg generated these files locally. SilkScribe decodes them with its bundled codecs. The fixtures contain no speech or third-party audio.

| File        | Container and codec |
| ----------- | ------------------- |
| `tone.wav`  | PCM WAV             |
| `tone.flac` | FLAC                |
| `tone.mp3`  | MP3                 |
| `tone.m4a`  | AAC in M4A          |
| `tone.ogg`  | Vorbis in Ogg       |

From the repository root, after [installing build dependencies](../../../BUILD.md), run the native decoder tests.

```sh
cd src-tauri
TAURI_CONFIG='{"bundle":{"resources":[]}}' CMAKE_POLICY_VERSION_MINIMUM=3.5 \
  cargo test --lib workspace::decode::tests
```

Use these files to check format detection, import, resampling and playback. A tone cannot validate words, speakers or notes. Use the [synthetic speech fixture](../../../scripts/local-models/QUALIFICATION.md) for repeatable worker tests and [the app walkthrough](../../../docs/product/local-testing.md) for end-to-end checks.

# Choosing SilkScribe models on a Mac

**Public download · [SilkScribe 1.6.0](https://github.com/Saransh-Sharma/SilkScribe/releases/tag/v1.6.0)**

Start with the row that matches your task. Recording, importing a file and voice typing have separate choices. Download the files you need while online. You can then run the installed models offline.

**New in 1.6.0.** Adaptive voice typing can choose an installed model for each take. Meeting setup checks available models and offers **Use once** when your manual choice needs a backup. Recording and import settings remain separate. This release also adds the Offline speaker option, a review of the cues behind a name and optional saved slide snapshots. Each test below names the app version or the isolated engine it measured.

[Download sizes and setup](engine-downloads.md) · [How to test a recording](local-testing.md) · [Public release checks](../releases/1.6.0-checks.md)

## Primary and backup choices

| Task | Start with | Backup | What to check |
| --- | --- | --- | --- |
| English voice typing, quiet room | [Whisper Turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | [Whisper Small](https://huggingface.co/openai/whisper-small) | Review unusual terms. Small uses about 488 MB for the model. |
| Voice typing around other voices | [Parakeet v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) with bundled Silero v4 | Turbo with careful review | Bring the microphone closer. Nearby speech can still reach the cursor. Open **Review** within two minutes to check an uncertain take. It stays out of history. |
| Hinglish voice typing in English | Whisper Small | [Whisper Large v3](https://huggingface.co/openai/whisper-large-v3) | Select Hindi input and translation to English. Large is useful for a second pass over difficult conversations. Turbo and Parakeet cannot translate in SilkScribe. |
| English meeting | Parakeet v3 | [Qwen3 ASR](https://huggingface.co/Qwen/Qwen3-ASR-1.7B) and [its aligner](https://huggingface.co/Qwen/Qwen3-ForcedAligner-0.6B) | Use Qwen for detailed word timing. It needs about 6.54 GB of model files. The live preview uses your dictation engine. |
| Hinglish meeting or import, English notes | [Trelis Whisper Hinglish](https://huggingface.co/Trelis/whisper-hinglish-preview) | [Maya Transcribe](https://huggingface.co/maya-research/maya-transcribe), then [Indic Transcribe Flex](https://huggingface.co/simple-voice/indic-transcribe-flex-coreml) | Try Maya for noisy speech. Use Flex when storage is tight. In the public version, choose the engine manually in recording or import options. All three require speaker separation and local translation. |
| Speaker labels | [Nemotron 3 Fast128](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml) | Nemotron 3 Offline | Speaker separation assigns anonymous labels. Check the audio before attaching a name or assigning work. |
| English translation for meetings | [Indic Chat MT Small](https://huggingface.co/altslate/indic-chat-mt-small) | Review the source at its timestamp | We validated one translation engine. Verify dates, names, amounts, negation and conditions. |
| Quick notes | [Qwen3.5 2B](https://huggingface.co/mlx-community/Qwen3.5-2B-4bit) | [Qwen3.5 9B](https://huggingface.co/mlx-community/Qwen3.5-9B-4bit) for detailed follow-ups | Both cited six actions in three fictional meetings. The 9B run filled all six owner and due-date pairs. Review before sharing. |
| Muting | Leave audio audible for calls | Mute Mac output during dictation if you hear your own speakers | Muting uses macOS directly. It has no model and cannot silence a nearby television. |
| Screen context | Leave off for audio-only notes | [SmolVLM](https://huggingface.co/mlx-community/SmolVLM-256M-Instruct-4bit) for a deliberately selected window | Treat visual descriptions as cues. These tests did not score visual accuracy. |
| Spelling | Local dictionary and approved suggestions | Correct the text manually | Suggestions need no model or Keychain access. Two independent corrections can trigger a suggestion. Review it before saving. Cross-app learning is optional. |

## What changed in 1.6

For adaptive voice typing, SilkScribe selects an installed model at the start of a take and checks again after capture. English prefers Turbo, Small and then Parakeet. For recovered English it prefers Parakeet, Turbo and then Small. Automatic and Hindi input use Small, Large and then Medium with English translation. At most one backup runs after an error. A quiet result alone never starts another recognition pass.

The Mac keeps a short record of recent model use, load times and capture lengths in memory. One take earns about 90 seconds of warm time. Repeated use raises this to five or fifteen minutes. Switching twice can retain an extra model if the total fits within one eighth of physical memory, capped at 8 GiB. The 48 GB test Mac can retain at most two voice engines, subject to pressure and available memory. Explicit immediate unload takes priority. These are upper limits, not startup allocations.

- **Busy rooms.** In [48 paired file replays](../../scripts/benchmarks/cafe-whispers.md) covering 109.53 minutes per version, 4 of 22 background files were previously eligible for insertion and none were eligible after the change. Intended takes stayed at 25 of 26. Word error on ten café mixes went from 70.09% to 69.78%. This leaves considerable uncertainty.
- **Smaller downloads.** [Whisper Small Q5_1 and Base Q5_1](https://huggingface.co/ggerganov/whisper.cpp/tree/5359861c739e955e79d9a303bcbc70fb988958b1) use 190 MB and 60 MB on disk. Peak worker RSS on the ten café mixes was 508 and 268 MiB respectively. Small won every comparison, with 43.03% word error versus 90.40%. These raw worker tests skipped the app’s detection and review rules. Both produced words from background audio.
- **Next English trials.** [Handy 0.10.3 file tests](../../scripts/benchmarks/handy.md) put Parakeet 110M first for speed and Canary 180M Flash first for accuracy on one fictional English café mix. Both used GGUF through Handy. Neither is available in SilkScribe 1.6. The experiment cannot establish Hinglish quality or microphone latency.

## January 2, 2027 · What we measured

The tests ran on one M4 Pro with 48 GB of memory. The microphone, speech recognition, translation and speaker studies use different inputs and measures. The model links above describe upstream models. Local file sizes can differ across formats.

### Signed app and built-in microphone

**Ten accepted takes, 18 minutes 29 seconds.** SilkScribe 1.5.10 recorded acoustic replays from the same Mac’s built-in speakers. The signed app used history-only mode with live preview off. Two takes affected by a volume change were discarded and repeated in full. Two startup timeouts before playback were excluded. Times below run from the stop signal to the app’s delivery decision. They exclude physical shortcut presses and text insertion. Each condition ran once per engine under varying load.

- **Real whisper over café, office and simulated TV sound.** Parakeet produced 119 edits against 205 reference words over 115 seconds, or 58.05% word error. The decision took 14.39 seconds. In a separate background-only run, it recognized 123 words and held them for review. A hold prevented automatic delivery. The microphone still captured the competing voices.
- **Hinglish to English.** Whisper Small retained 30 of 35 target terms from a 96-second synthetic script. Its decision took 1.95 seconds. Five targets also occurred in the background news bulletin. Excluding them gave 26 of 30. Matching a word cannot tell us whether the sentence means the right thing.
- **Reliability limit.** [Distil v3.5](https://huggingface.co/distil-whisper/distil-large-v3.5-ggml) triggered a Metal assertion during a normal quit while loaded. A retry after unloading the engine succeeded. Keep Distil experimental until shutdown is verified on the build you use.

The [whisper recordings](https://huggingface.co/datasets/hey-lemon/streaming-dictation-asr) and [DEMAND room recordings](https://zenodo.org/records/1227121) were replayed through speakers. The TV bulletin was fictional. These takes do not establish a typical latency or a false-positive rate.

### Hinglish recognition and translation

We sampled 20 recordings from [CoSHE-500](https://huggingface.co/datasets/Trelis/CoSHE-500) and added 12 quieter room mixes. These 32 clips totaled 13 minutes 16 seconds. Eleven mixed-language originals and seven noisy copies supplied 1,553 words for the mixed-language scores. Components ran on windows up to 15 seconds long. This test excluded speaker separation, the final meeting review and voice typing.

| Engine | Mixed originals · word error | Noisy copies · word error | English terms after translation across both | Local speech model files |
| --- | ---: | ---: | ---: | ---: |
| Trelis | 13.00% | 21.70% | 308 of 416 | 6.18 GB |
| Maya | 14.29% | 17.85% | 280 of 416 | 1.58 GB |
| Flex | 19.01% | 29.58% | 287 of 416 | 0.70 GB plus decoder cache |

The noisy copies reuse the original speech. Word error counts insertions, omissions and substitutions. The term check counts English words of four or more letters up to their frequency in the reference. It misses synonyms. A bilingual review remains necessary. File sizes exclude shared workers, translation and speaker files.

### Quiet speech in a busy room

An isolated detector test used five whispered takes of 112–144 seconds from one voice. At −60 dBFS the bundled Silero v4 detector and Parakeet produced 92.42% word error on two café mixes. In two café mixes at −76 dBFS, the error reached 98.52%. A TV-only control produced 409 raw words. These levels describe digital files. The test bypassed desktop recovery and delivery review. The result is a reason to try a closer microphone and test the room before relying on a whisper.

### Speaker separation

We processed 16 [AMI meetings](https://huggingface.co/datasets/diarizers-community/ami), totaling 543.74 minutes, once with a headset mix and once with a distant microphone. Fast128 counted the speakers correctly in all 16 headset recordings and 14 distant recordings. The corresponding diarization error rates were **9.53%** and **11.56%**. The metric pools missed, extra and wrongly assigned speaker time, including overlapping speech. It does not measure name recognition. The Offline preset also ran in the native worker. The public 1.5.10 interface exposes Fast128.

## Earlier file tests

### Five English engines on one Mac

We used an M4 Pro with 48 GB of memory. Each engine received the same 14 speech files with 3,587 reference words and five background files through the 1.5.8 detector. Eleven speech files were whispered or mixed from whispers. A higher word error rate means more substitutions, insertions and omissions. File sizes refer to the files used here. Hugging Face links describe the upstream models, which can use different formats.

| Local file | Size | All word error | Whisper word error | Decode seconds per audio minute | Peak process memory |
| --- | ---: | ---: | ---: | ---: | ---: |
| Turbo, GGML | 1.62 GB | 35.32% | 41.39% | 5.93 | 2.01 GB |
| Small, GGML | 488 MB | 41.34% | 48.36% | 2.61 | 1.00 GB |
| [Medium](https://huggingface.co/openai/whisper-medium), Q4_1 | 492 MB | 43.07% | 52.06% | 5.89 | 1.26 GB |
| Large v3, Q5_0 | 1.08 GB | 49.48% | 57.39% | 14.07 | 2.07 GB |
| Parakeet TDT v3, INT8 | 671 MB | 52.13% | 58.65% | 6.42 | 3.16 GB |

Other work ran concurrently. Decode time excludes loading, listening, cleanup and insertion. These figures cannot tell you how long you will wait after releasing a shortcut. The [release evaluation](../releases/1.5.10-checks.md) also records what reached the insertion check on a larger background set.

On eight additional readers at −70 dBFS, Turbo and Parakeet scored 4.94% and 4.99% in quiet. In four room mixes they scored 4.55% and 12.80%. TV-like dialogue accounted for most of that gap. Parakeet made two fewer errors across the two office takes. These were readings at low volume. Actual whispers were harder.

On 166 background-only recordings, Parakeet left **0** results eligible for insertion and Turbo left **5** in the revised test. Turbo had previously left 19. The room mixes above contain intentional speech. These controls have none. The results answer different questions.

### Hindi and English together

On three conversations with translation enabled, Large v3 retained **114 of 131** selected English terms. Small retained 103 and Medium retained 101. They spent 98, 29 and 40 seconds decoding the same files, respectively. Exact matches can miss synonyms, and they do not measure the meaning of Hindi passages.

The meeting path was tested separately on ten longer files. Raw mixed-script word error stayed at 27.08%. The revised review checks held 15 additional passages, all very short fragments with unexpectedly long translations. A timestamp lets you check a disputed passage before relying on the English version.

## Check a choice before relying on it

1. Use a fictional paragraph with a name, number, negative statement and a condition. Repeat it at your normal level and quietly. Include pauses.
2. Compare the same two-minute recording across models. Check lost words, invented words, names and timing separately. Include a background-only take and check whether the field stayed empty.
3. If you use both meetings and voice typing, verify each selection separately. Keep the backup downloaded before going offline. You can change the selection without changing your dictionary.

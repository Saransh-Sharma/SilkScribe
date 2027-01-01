# Choosing SilkScribe models on a Mac

Pick a model for the work you do. For English dictation, start with **Whisper Turbo** if you can review the text. For direct insertion around other sounds, **Parakeet** let fewer unwanted words through in our tests. For Hindi with English words mixed in, choose **Whisper Large** and enable translation to English. For a Hindi–English meeting, choose **Hinglish · Flex** in recording or import options. These are manual choices. Setting up one feature does not require downloading the rest.

[Download sizes and setup](engine-downloads.md) · [How to test a recording](local-testing.md) · [Full test record](../releases/1.5.10-checks.md)

## Primary and backup choices

| Task | Start with | Alternative | Reason to switch |
| --- | --- | --- | --- |
| English voice typing | [Whisper Turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | [Whisper Small](https://huggingface.co/openai/whisper-small) | Turbo had the lowest word error on our difficult English set. Small decoded faster in that comparison and uses about 488 MB of storage. |
| Hinglish voice typing in English | [Whisper Large v3](https://huggingface.co/openai/whisper-large-v3) | Whisper Small | For mixed Hindi and English, choose Hindi input with translation to English. Turbo and Parakeet cannot translate in SilkScribe. |
| Quiet voices and noisy rooms | Parakeet with bundled Silero v4 | Turbo if you can review the result | Both use local recovery with the same detector. Move closer to the microphone when you can. Check **Voice typing → All dictations** if history is enabled. |
| Muting | Leave output audible for calls | Mute Mac output during dictation if the speakers are feeding the microphone | This setting uses macOS directly. It has no model and does not filter an external TV or other people. |
| English meeting | Fast transcript with [Parakeet v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) | Detailed transcription with Qwen3 ASR and its aligner | Try the detailed path for word timing. It uses roughly 6.54 GB of model files and needs a separate worker. The final transcript uses the meeting selection. |
| Hinglish meeting or import | [Indic Transcribe Flex](https://huggingface.co/simple-voice/indic-transcribe-flex-coreml) with its cached decoder | Try Maya on a copy | Flex ran in our comparison. Maya and Trelis need their own evaluation with different speakers. |
| Speaker labels | [Nemotron 3](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml) Fast | Compare the offline preset | Listen before assigning an action. We did not score speaker identification on labeled meetings. A word aligner provides timing. |
| English translation for meetings | [Indic Chat MT Small](https://huggingface.co/altslate/indic-chat-mt-small) | Review the source at the timestamp | No second translation model was validated. Confirm dates, names, amounts and conditions before sharing notes. |
| Follow-ups with owners and dates | [Qwen3.5 9B](https://huggingface.co/mlx-community/Qwen3.5-9B-4bit) with sufficient memory | [Qwen3.5 2B](https://huggingface.co/mlx-community/Qwen3.5-2B-4bit) for a quick draft | Both cited six actions in three fictional meetings. Only 9B filled all six pairs of owner and due-date fields. Always review drafts. |
| Screen context | Leave off for audio-only notes | SmolVLM for a deliberately chosen window | Enable it when the shared material matters. Visual accuracy was outside these tests. |
| Spelling | Local dictionary and approved suggestions | Edit the text yourself | No model or Keychain access is needed for suggestions. Two independent edits can produce a suggestion. Review it before saving. Cross-app learning is optional. |

## Five English engines on one Mac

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

## Hindi and English together

On three conversations with translation enabled, Large v3 retained **114 of 131** selected English terms. Small retained 103 and Medium retained 101. They spent 98, 29 and 40 seconds decoding the same files, respectively. Exact matches can miss synonyms, and they do not measure the meaning of Hindi passages.

The meeting path was tested separately on ten longer files. Raw mixed-script word error stayed at 27.08%. The revised review checks held 15 additional passages, all very short fragments with unexpectedly long translations. A timestamp lets you check a disputed passage before relying on the English version.

## Check a choice before relying on it

1. Use a fictional paragraph with a name, number, negative statement and a condition. Repeat it at your normal level and quietly. Include pauses.
2. Compare the same two-minute recording across models. Check lost words, invented words, names and timing separately. Include a background-only take and check whether the field stayed empty.
3. If you use both meetings and voice typing, verify each selection separately. Keep the backup downloaded before going offline. You can change the selection without changing your dictionary.

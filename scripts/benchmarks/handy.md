# Handy 0.10.3 file benchmark on Apple silicon

**For the next English trial, start with [Parakeet TDT-CTC 110M](https://huggingface.co/nvidia/parakeet-tdt_ctc-110m) for speed and [Canary 180M Flash](https://huggingface.co/nvidia/canary-180m-flash) for accuracy.** They tied on the clean and quiet passage. Canary made one fewer word error on the café mix. Keep SilkScribe’s background checks in place. Two other models returned words with no intended speaker and one failed to decode the control.

These measurements apply to [Handy 0.10.3](https://github.com/cjpais/Handy/releases/tag/v0.10.3) in file mode. A quieter copy of synthesized English speech cannot establish performance on human whispers, Hinglish or live microphone input. This experiment also excluded speaker identification, insertion and SilkScribe’s capture and review logic. See [SilkScribe’s separate room replay](cafe-whispers.md) for those background checks.

## Accuracy on five files

The first three scores show word edits and word error rate (WER) against the same 169-word reference. The control measures output words on the matching café background alone. The short sample has 15 reference words. Model names link to Handy’s model cards and file sizes link to exact Hugging Face revisions.

| Q8_0 GGUF | MiB | Clean | Quiet | Café mix | Control words | Sample edits |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Parakeet TDT-CTC 110M](https://huggingface.co/handy-computer/parakeet-tdt_ctc-110m-gguf) | [129.1](https://huggingface.co/handy-computer/parakeet-tdt_ctc-110m-gguf/tree/9d66d34f9e1594075c5dd72c90c0f4c321b29f21) | 4 (2.37%) | 4 (2.37%) | 8 (4.73%) | 0 | 0 |
| [Canary 180M Flash](https://huggingface.co/handy-computer/canary-180m-flash-gguf) | [208.3](https://huggingface.co/handy-computer/canary-180m-flash-gguf/tree/46b86384d1db59108d6e060a0fc00924cb58499f) | 4 (2.37%) | 4 (2.37%) | 7 (4.14%) | 0 | 0 |
| [Parakeet Unified 0.6B](https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf) | [697.5](https://huggingface.co/handy-computer/parakeet-unified-en-0.6b-gguf/tree/7e948f21b7bdbac698d3318db9d350f1096f3b6c) | 9 (5.33%) | 9 (5.33%) | 10 (5.92%) | 0 | 0 |
| [Parakeet TDT 0.6B v3](https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf) | [705.3](https://huggingface.co/handy-computer/parakeet-tdt-0.6b-v3-gguf/tree/85ac09ea12fc4b1112fa76810059364bc6adc9de) | 8 (4.73%) | 8 (4.73%) | 10 (5.92%) | 22 | 0 |
| [Whisper Base](https://huggingface.co/handy-computer/whisper-base-gguf) | [81.0](https://huggingface.co/handy-computer/whisper-base-gguf/tree/e0f69524f648720eca44c024d1d0dbb7027d1fa0) | 12 (7.10%) | 13 (7.69%) | 16 (9.47%) | 0 | 1 |
| [Whisper Base.en](https://huggingface.co/handy-computer/whisper-base.en-gguf) | [81.0](https://huggingface.co/handy-computer/whisper-base.en-gguf/tree/cf0804db15fb341d00c9274b90da9cbb4fe2e5c6) | 9 (5.33%) | 11 (6.51%) | 13 (7.69%) | 28 | 1 |
| [Moonshine Streaming Tiny](https://huggingface.co/handy-computer/moonshine-streaming-tiny-gguf) | [48.1](https://huggingface.co/handy-computer/moonshine-streaming-tiny-gguf/tree/85ddff612fa3a2cf40b2f745abcfa90ef82f293b) | 69 (40.83%) | 67 (39.64%) | Failed | Failed | 1 |
| [Moonshine Streaming Small](https://huggingface.co/handy-computer/moonshine-streaming-small-gguf) | [189.3](https://huggingface.co/handy-computer/moonshine-streaming-small-gguf/tree/41444173ed8210852a883e046fadcfba3e7bfbae) | 64 (37.87%) | 64 (37.87%) | 67 (39.64%) | 0 | 1 |
| [Moonshine Streaming Medium](https://huggingface.co/handy-computer/moonshine-streaming-medium-gguf) | [282.1](https://huggingface.co/handy-computer/moonshine-streaming-medium-gguf/tree/c722a9455a40a1844c3d25267dc84eff61d8dd84) | 64 (37.87%) | 64 (37.87%) | 66 (39.05%) | 0 | 0 |

Moonshine Streaming Tiny stopped on repeated output twice (status 19). Both failed runs are unscored. Small and Medium each returned just 111 words on the clean passage. Long-file handling in this runtime needs investigation before evaluating those models for meetings.

## First pass on this Mac

All times are milliseconds. Load and decode come from Handy’s JSON output. Wall time includes fresh process launch, model load, decoding and exit. Peak RSS is the largest maximum resident set size from `/usr/bin/time -l` across the five attempts per model. This process metric alone cannot predict how many models can stay resident together.

| Model | Café load | Café decode | Café wall | Sample decode | Sample wall | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Parakeet 110M | 82 | 355 | 660 | 481 | 774 | 169 |
| Canary 180M | 89 | 778 | 1,091 | 509 | 851 | 169 |
| Parakeet Unified | 88 | 947 | 1,296 | 229 | 570 | 241 |
| Parakeet v3 | 149 | 1,308 | 1,777 | 303 | 658 | 276 |
| Whisper Base | 91 | 591 | 900 | 408 | 700 | 153 |
| Whisper Base.en | 93 | 776 | 1,114 | 138 | 440 | 152 |
| Moonshine Tiny | — | — | 1,220¹ | 224 | 551 | 300 |
| Moonshine Small | 93 | 2,226 | 2,560 | 415 | 686 | 528 |
| Moonshine Medium | 83 | 2,878 | 3,178 | 207 | 501 | 796 |

¹ Time to failure, rounded to the nearest 10 ms by `/usr/bin/time`. The failed process returned no JSON timing data.

## Repeating the café pair

Two more runs in different model orders brought the total to 61 attempts. Each of the four models below produced the same mix error count and the same number of control words on all three attempts. Repetition measures consistency on one pair of files. It cannot estimate a false-positive rate on new rooms.

| Model | Median mix decode, ms | Median mix wall, ms | Mix wall range, ms | Words per control |
| --- | ---: | ---: | ---: | ---: |
| Parakeet 110M | 323 | 617 | 508–660 | 0 |
| Canary 180M | 821 | 1,091 | 1,088–1,213 | 0 |
| Parakeet Unified | 756 | 1,047 | 1,045–1,296 | 0 |
| Parakeet v3 | 892 | 1,777 | 1,199–4,782 | 22 |

The slowest control loads took 7,206 ms for v3 and 7,699 ms for Unified on the external drive. Before setting a warm-model policy, measure release-to-insertion time with the actual app, local storage and realistic memory pressure.

## Method

- **Host** — Apple M4 Pro, 48 GiB unified memory, macOS 26.7.3. Successful runs reported the Metal backend `MTL0`. The weights were on an external drive. System load, file caching and storage latency varied. Results describe this run only.
- **Inputs** — The first four files each lasted 58.028 s. The quiet file scaled the clean passage to −60 dBFS RMS. The mix added café sound at −66 dBFS RMS (+6 dB signal-to-noise ratio). The control used that same noise at the same level. A separate short sample lasted 5.458 s. FFmpeg 8.0.1 converted mono 48 kHz float32 audio to 16 kHz PCM16 WAV. The short input was already at 16 kHz.
- **Model integrity** — Each file came directly from its catalog revision on Hugging Face. File length and SHA-256 matched the repository’s LFS metadata before use. The isolated test profile used local links to the verified files. Language was English, post-processing was disabled and no microphone, clipboard, user history or playback was involved.
- **Scoring** — Case-fold text, extract `[a-z0-9]+` tokens and compute word-level Levenshtein distance divided by reference length. No conversion between numerals and spelled numbers. The runner timed each subprocess with a monotonic clock. The first pass used the short sample, clean, mix, quiet and control in sequence.

After setting an isolated home and model cache, run once per model and file. Use the full model identifier `handy-computer/<repository>/<filename>.gguf` from Handy’s catalog.

```sh
/usr/bin/time -l /Applications/Handy.app/Contents/MacOS/handy \
  --transcribe-file "$wav" --model "$model" --json
```

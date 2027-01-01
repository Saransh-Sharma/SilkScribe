# Whisper and room replay on Apple silicon

The strongest change was in the background controls. Four simulated TV broadcasts previously produced text eligible for insertion. The candidate held all four for review. Café word error fell by 0.31 percentage points. Recognition was still poor, particularly with a second voice in the room.

## What ran

The Mac replay compared the detector from `795120b` with the candidate on the same 48 mono 16 kHz float files, 109.53 minutes per revision. A standalone Rust harness used the app’s capture retention, bundled Silero v4, Parakeet TDT 0.6B v3 INT8 with the same passage decoder, retry checks and review rules. It checked retained source ranges and sample accounting on every file. The timing includes concurrent work, so it cannot establish latency. The run excluded the microphone, keyboard shortcut, model switching, spelling corrections and insertion into another app.

The candidate can restore up to 750 ms of a gap between confirmed phrases. It checks the original upper-frequency signal against the room floor and requires sustained activity. Recovery cannot start a new phrase this way. A separate check holds long, quiet, treble-attenuated speech with a relatively steady bass level for review. The check cannot identify a speaker. Spectral suppression and broad high-pass filtering performed inconsistently in preliminary runs and were left out.

## Results

Word error rate (WER) is total token edits divided by total reference words. A missing result counts as all words omitted. The raw score includes held text. Eligibility means nonempty text with neither a review nor a retry signal. Retention measures duration including pauses and background, so it is only a proxy for speech coverage.

| Matched measure | Baseline | Candidate |
| --- | ---: | ---: |
| Background-only takes eligible | 4/22 | 0/22 |
| Raw decoder words on background | 1,645 | 1,645 |
| Eligible words on background | 1,628 | 0 |
| Intended takes eligible | 25/26 | 25/26 |
| WER, all intended takes, 6,912 words | 70.49% | 70.37% |
| Café duration retained, 10 takes | 95.65% | 95.98% |
| Café WER, 2,584 words | 70.09% | 69.78% |
| Café at −60 dBFS, edits / 1,292 words | 937 | 929 |
| Café at −76 dBFS, edits / 1,292 words | 874 | 874 |
| Restaurant WER, 4 takes | 93.90% | 93.90% |
| Office WER, 4 takes | 39.65% | 39.65% |
| Quiet WER, 4 takes | 32.72% | 32.72% |
| Whisper over TV WER, 4 takes | 116.64% | 116.64% |

One café take worsened by one edit. A restaurant take was held on both revisions. In the independent script and room segment used for validation, café retention at −60 dBFS rose from 94.15% to 96.39% with unchanged word errors. At −76 dBFS no café transcript improved. When the broadcast and the whisper overlapped, the decoder still picked up words from the broadcast. Insertions can drive WER over 100%. A zero in the control column does not establish immunity to background speech.

## Reproduction

Use [the paired replay script](../test-cafe-whispers.py) with NumPy. The script reads only the specified directory. Keep fixtures and raw results outside the repository.

- Put the 16 original WAVs and `transcripts.tsv` from [Hey Lemon’s English whisper set](https://huggingface.co/datasets/hey-lemon/streaming-dictation-asr/tree/1aa347ee84acd5f8c83e8d0e23532c2e170062b6/data/en-dictation-whisper) (CC BY 4.0) under `SOURCE/corpus/`.
- Use [DEMAND](https://zenodo.org/records/1227121) by Joachim Thiemann, Nobutaka Ito and Emmanuel Vincent (CC BY-SA 3.0). From each 16 kHz archive copy channel 08 for PCAFETER, PRESTO and OOFFICE, and channel 03 for DLIVING. Name the files after the room, e.g. `SOURCE/corpus/PCAFETER.wav`.
- For TV, use the fictional bulletin from the paired noise study as `SOURCE/news.wav`. The Mac voice was Samantha at 149 words per minute, converted to 16 kHz PCM16 mono. The tested file’s SHA-256 was `3a361adbc7db6f08da9ef3eee8e16e28b46f90c66eef72b1f9dfd4f745a425f4`. Choose `--rooms cafe restaurant office clean` to run without TV.

To generate that bulletin in a fresh source directory on macOS, run these commands from inside the directory. The installed voice and FFmpeg versions may change the waveform.

```sh
line='Welcome to the afternoon edition of this fictional community bulletin. The new bus route is opening next week. City volunteers are bringing spare supplies to the youth centre just before the next shift. The library upstairs is offering free workshops on gardening for anyone interested in joining. The neighbourhood fair will begin early on Sunday unless there is heavy rain. And a quick update on the weather before we return to our headlines. Clouds will move in from the south this evening. Fog is likely on local roads near the river. Expect some sunshine by lunchtime tomorrow, followed by a warm afternoon. Stay with us for a special story on the town museum and the history of the market square.'
for i in 1 2 3 4 5 6 7
do
  printf '%s ' "$line"
done > news.txt
say -v Samantha -r 149 -o news.aiff -f news.txt
ffmpeg -nostdin -i news.aiff -ar 16000 -ac 1 news.wav
```

Run `prepare` with the default groups 0 and 3 for the first 36 files. Run it separately with `--groups 1 2 4 --rooms cafe` for the remaining 12. Each group joins one or more source files to make 112–144 seconds of speech. Group 0 used the start of each room recording for development. Group 3 used a separate script and the room segment beginning at 145 seconds. The extra groups reuse room material. All groups share one speaker. The paired differences are descriptive, with no claim about other people, microphones or environments.

Each original script is scaled to −60 and −76 dBFS RMS. Each room mixture uses a +6 dB ratio of foreground to background. The matching negative control uses exactly the same background samples at the same level. Follow the script header to run `replay_long_recordings` on each revision with fresh output paths. Run `compare` for each set. The scorer also counts held speech as omitted in a separate measure and fails on missing takes, new unwanted words, eligible background text, lost eligible speech or worse pooled word error.

## Whisper Small and Base on the same café material

This separate comparison feeds each entire file directly into the [native Whisper child](whisper_worker.py), requesting GPU inference, English transcription, no translation and no prompt. The SHA-256 digests of the [Small Q5_1 and Base Q5_1 weights](../../src-tauri/resources/dictation-models.json) matched the pinned files. The child starts afresh for each decode. These results exclude SilkScribe’s gain, voice detector, review checks, routing and insertion. Raw control words indicate susceptibility to background sounds. They cannot predict pastes. The Parakeet results above use a different processing path.

**Prefer Small over Base for confirmed quiet speech in a café.** Small made fewer errors in all ten matched foreground pairs. Across both source levels its WER was 43.03% (1,112 edits in 2,584 words), compared with 90.40% for Base (2,336 edits). On one 256-word script at −76 dBFS, Base emitted 778 words and made 749 edits. Even with that pair excluded, Small made fewer errors in each remaining pair.

| Input | Model | Edits / 1,292 words | WER | Controls with words | Raw control words | Median decode |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| −60 dBFS | Small | 525 | 40.63% | 5/5 | 60 | 2,309 ms |
| −60 dBFS | Base | 869 | 67.26% | 5/5 | 10 | 1,551 ms |
| −76 dBFS | Small | 587 | 45.43% | 5/5 | 56 | 2,780 ms |
| −76 dBFS | Base | 1,467 | 113.54% | 3/5 | 6 | 1,975 ms |
| −60 dBFS with +30 dB gain | Small | 447 | 34.60% | 5/5 | 1,236 | 3,069 ms |
| −60 dBFS with +30 dB gain | Base | 725 | 56.11% | 5/5 | 200 | 1,799 ms |

On unamplified café noise alone, Small produced 116 words on ten controls. Base produced 16 on eight of the ten. Keep the independent acoustic and review checks. Never use a nonempty decoder result alone to decide whether someone dictated.

**Avoid unconditional gain.** Raising the −60 dBFS input improved foreground recognition for both models, yet raised the number of background words from 60 to 1,236 for Small and from 10 to 200 for Base on the same five controls. No amplified sample clipped. One 112-second amplified control produced 615 words on Small. These are decoder outputs, which can include repetitions and distant conversation. This test does not establish how much text would reach a cursor.

On the ten unamplified foreground takes per model, median load and decode were 135 ms and 2,469 ms for Small, 92 ms and 1,800 ms for Base. The longest decode took 2,911 ms for Small and 3,238 ms for Base. Peak child process RSS reached 508 MiB and 268 MiB respectively. Each model processed 1,332 seconds of speech mixtures, taking 1.84% and 1.37% of the audio duration for decoding. These timings include local RPC and exclude file preparation and shutdown. System file caches may have been warm. Process RSS does not establish total GPU or app memory. A full-take benchmark cannot establish stop-to-paste latency or short-command responsiveness.

The 60 worker runs covered 133.21 minutes of audio including repeats. To reproduce the model inputs, use fresh directories and pass absolute paths for the worker and model. The optional gain condition applies the same fixed 30 dB increase to the entire −60 dBFS mix and its matched control, preserving the +6 dB ratio. The filenames refer to the level before gain.

```sh
python3 scripts/test-cafe-whispers.py prepare SOURCE raw \
  --groups 0 1 2 3 4 --rooms cafe --levels -60 -76 --worker-gain-db 0
python3 scripts/test-cafe-whispers.py prepare SOURCE raised \
  --groups 0 1 2 3 4 --rooms cafe --levels -60 --worker-gain-db 30
for audio in raw/*.raw raised/*.raw
do
  python3 scripts/benchmarks/whisper_worker.py "$WORKER" "$MODEL" "$audio" \
    --reference "${audio%.raw}.txt"
done
```

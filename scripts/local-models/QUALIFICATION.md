# Paired Hindi–English worker qualification

This checks the signed local workers against a scripted meeting with known decisions and negations. It exercises the path from mixed audio to English notes. It does not measure human conversations, overlap, room acoustics, live capture or speaker naming.

## Reproduce on Apple silicon

Use packaged workers in `src-tauri/resources/local-runtime`, Python 3.9+, macOS voices Lekha and Rishi, ffmpeg, and about 12 GB for model files. Review the pack licences first. The optional download step fetches immutable Hugging Face revisions from the app manifest and verifies byte lengths and SHA-256 values. Omit it on subsequent runs. The worker processes run one at a time in a network-denied macOS sandbox, with Hugging Face offline mode enabled.

```sh
python3 -B scripts/local-models/qualification.py --download --synthesize
uv venv --python 3.13 .build/qualification/scorer
uv pip install --python .build/qualification/scorer/bin/python -r scripts/local-models/requirements-evaluation.txt
.build/qualification/scorer/bin/python -B scripts/local-models/score_qualification.py
.build/qualification/scorer/bin/python -B -m unittest discover -s scripts/local-models -p test_qualification.py
```

Run `python3 -B scripts/local-models/qualification.py --resume` after an interruption. Matching completed stages are reused. To isolate budget negation, pass `--diagnostic` to both the runner and scorer. This processes the full diarization and four selected 15-second slots, reported separately. Audio, model files, predictions, logs, provenance and `report.json` stay under the ignored `.build/qualification/` directory.

## Fixture and scoring

[Twenty paired lines](qualification-fixture.tsv) describe a fictional customer pilot. Alternate Lekha and Rishi for five minutes of Hindi with English terms, then repeat the same scenario entirely in English with the same voices. The Hindi written in two scripts is synthesis input. Only English is wanted in the notes. Each turn is centered in a 15-second slot with a target speech duration of 13.6 seconds. Voice and ffmpeg versions can affect the rendered speech.

Nemotron 3 fast128 supplies the shared clips. The same speech is scored for all three ASR workers. Flex uses the app's forced Hindi mixed prompt throughout the English half too. Clip midpoints determine the half. JiWER 4.0.0 compares the entire half after NFC, case folding, apostrophe normalization and replacing other punctuation with spaces. Script, numbers and negations are preserved. Different spellings and scripts raise raw mixed WER. After sentence translation the same calculation against the paired English script measures lexical difference, which penalizes valid paraphrases. Inspect errors directly before drawing conclusions about meaning.

## Run on Apple M4, 24 GiB, macOS 26.5.1

The 600-second 16 kHz mono PCM16 fixture used ffmpeg 9.1. Its SHA-256 was `6a070d46908142e305b54a7284230f5ab484d31d0ed113c8c7376cfa43faf049`. The 148 shared clips totaled 506.28 seconds and ranged from 0.32 to 6.96 seconds. None required a 15-second split or a search for a nearby pause.

Nemotron found two voices. The recording-wide optimal mapping gave **6.90% DER** with pyannote.metrics 4.1, zero collar and overlap included. Against 543.08 seconds of synthesized turn spans, 37.14 seconds were missed, 0.34 seconds were false alarms and no time was attributed to the wrong voice. Reference spans include pauses inside each turn, so some measured misses may be silence.

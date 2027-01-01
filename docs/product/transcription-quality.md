# Transcription in SilkScribe 1.5

[Set up voice typing](../voice-typing.md) · [See spelling review](field-notes.md#review-a-spelling) · [Check a meeting](meeting-inference.md) · [Compare speech models](../../scripts/local-models/QUALIFICATION.md#compare-speech-paths-before-changing-the-mac-recommendation)

## What to expect

| Task | Behavior | Limits |
| --- | --- | --- |
| Dictate twice in quick succession | A second take can record while the first is processed. Delivery stays in order. The mic closes or detaches from each take before starting another. | A third outstanding take gets a busy signal. Commands that replace text run alone. Changed apps and detectable changes of field block insertion. A cursor move within the same field can still change the insertion point. |
| Dictate a correction | “Let’s ship on Monday, sorry, Tuesday” becomes “Let’s ship on Tuesday”. Quotes, alternatives, negations and ambiguous repairs stay intact. | Routine optional formatting gets up to 300 ms after recognition. Explicit AI cleanup can take up to 30 seconds. The configured provider may receive text. Check settings before using it with sensitive material. |
| Review a meeting or audio import | Approved spellings apply to timed English passages. A spoken revision stays in the transcript. Uncertain turns stay out of answers and generated notes until confirmed. | Correct an unclear translation and confirm the passage separately. Check names, amounts, negation and speaker attribution against the original audio. |
| Add a word | Add it directly in Settings → Dictionary. Suggestions require opt-in, two matching edits to different passages, then approval. Editing a suggestion leaves it pending. | A spelling cue is different from an explicit replacement. For example, an approved May → Mae hint can apply after “call” while “in May” stays unchanged. |
| Learn from another app | A second opt-in allows a brief check following an eligible SilkScribe insertion. An edit and its Library copy count once. | Direct Mac build only. Empty native text areas in TextEdit and Mail can qualify. Requires Accessibility. No browser editors, password fields, ongoing typing history or clipboard monitoring. |

From 1.5.1 the fingerprint key lives in a separate owner-only file in the local profile on Mac. No spelling operation needs the Keychain. Access to both the file and database could allow someone to check guessed spellings.

A first correction leaves a keyed fingerprint, an opaque passage reference, revision, source flag and expiry. The two spellings appear in the review queue after the second independent match. Pending observations expire after 30 days. Undo, deletion and redaction can withdraw evidence earlier. Dismissal suppresses a pair until reset. Only saved words enter the vocabulary. Turning suggestions off clears pending evidence and keeps approved words.

## Mac defaults and offline use

On a new Mac profile the default output is English. For automatic or Hindi input, setup screens multilingual Whisper candidates for translation support and memory headroom. Small is the starting download. Installed compatible Small, Medium and Large models can be reused. English-only input can use Parakeet v3. A manual selection takes priority, including when the files need repair. Estimated model size and observed process memory growth inform eligibility. They do not establish accuracy or GPU peak use.

Meetings and imports keep separate preferences. A prepared Flex stack can serve mixed speech. A compatible native translator can avoid another download. Each final job keeps its own transcript baseline. The app checks translated facts, skips clear English and translates repeated turns once per request. Uncertain translations can still escape detection.

The signed Mac app uses the existing verified MeetingCore and optional engine downloads. The host checks also work with those pinned workers. The new Python implementation in this checkout requires a newly packaged worker to execute. Qwen weight reuse stays disabled in release builds pending [the separate worker trial](../../scripts/local-models/QUALIFICATION.md). No installed packs need replacing for the app update.

## Quiet voices in busy rooms in 1.5.8

Voice typing checks only the microphone audio captured during a take. It samples the room level before applying gain. A separate Silero state can revisit up to six seconds of rejected audio. Overlapping 30 ms windows estimate the noise floor across frequencies. Movement in several speech bands and sustained model confidence must agree. Spectral attenuation and the extra detector gain stay out of the recognized recording. Brief machine noise at onset and isolated clicks have additional checks.

Long quiet Parakeet dictations can split near low-energy pauses. The app rejoins timestamps and applies vocabulary to the whole result. This can reduce omissions when the level changes during a paragraph. A cut can still interrupt a word. Ordinary speech up to two minutes and short replies keep their existing decoder path. Longer Parakeet dictations use bounded passages even when the level rises.

To allow for the way a microphone changes a distant loudspeaker’s sound, the check compares treble with the speech band at both low and high levels. It applies to the whole take after capture. If the app hears a sustained, faint, band-limited voice over room noise, or a few disconnected bursts in a long noisy take, the warning points to **Voice typing → All dictations**. The text follows the normal history policy. Review and copy it there. The app skips paste, snippets and remote cleanup for this result. In takes over a minute, SilkScribe also checks for isolated or unusually sparse words when at least four fifths of the retained audio came from the second detector. It compares the word count with retained audio, so pauses alone do not make a result suspect. The check cannot identify who spoke. A speakerphone or a distant person can sound like a TV. A clear TV voice, a person nearby or speech overlapping your own can still reach the cursor.

Meeting previews revisit only missed microphone intervals, leaving room for the primary detector’s pre-roll. The final meeting and import pass levels very quiet, confirmed intervals on a temporary recognition copy, resetting at recording breaks and skipping blocks with detected echo. These paths keep the original audio and timeline. They allow distant speakers. The extra check uses the installed models. It needs neither voice enrollment nor always-on listening.

The app also checks automatic recognition against the available time and looks for runaway repetitions. Voice typing offers the existing retry path. Affected meeting clips retain their speaker and timing with an audio review marker. Mixed-language turns are checked before translation and again afterward, so a loop cannot become evidence just because a translation looks fluent. User edits and approved snippets are outside these checks.

### Repeat the longer tests

On a Mac with Samantha, Whisper and Daniel, use [the long replay script](../../scripts/test-long-speech.py). It synthesizes twelve fictional lines, quiet replies, pauses, a varying fan and keyboard impulses. It uses an offline Rust build. Python needs NumPy, SciPy and SoundFile. Omit the model argument to exercise retention alone. With a model, the test fails if a negative recording could insert text or a foreground take produces no usable text. It reports edit distance to the script separately.

```sh
python3 scripts/test-long-speech.py --model "$HOME/Library/Application Support/com.silkscribe.app/models/parakeet-tdt-0.6b-v3-int8"
```

For additional tests pass `--rooms path/to/rooms`. Use 16 kHz mono WAVs from [DEMAND by Thiemann, Ito and Vincent](https://zenodo.org/records/1227121) under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Name channel 8 of PCAFETER, PRESTO and OOFFICE and channel 3 of DLIVING after their location codes, for example `PCAFETER.wav`. Use at least 120 seconds from the start. The script mixes speech into the room recordings and adds a fictional filtered bulletin with short reflections to the living room. Generated audio and transcripts stay in a temporary directory. The optional scenario runs do not download or redistribute recordings.

For other local test files, set `SILKSCRIBE_REPLAY_DIR` to a folder of 16 kHz mono float or PCM16 WAVs and `SILKSCRIBE_REPLAY_OUTPUT` to a new private JSONL file. Set `SILKSCRIBE_TEST_PARAKEET` to a local INT8 directory to record raw recognition. Run `cargo test --lib replay_long_recordings -- --ignored` from `src-tauri`. This output includes recognized text. Delete it after scoring. Use only consented test audio.

### Repeat the extended room test

This separate run checks one 9 minute 44 second take and four long background controls. The voice changes eight times between ordinary speech, whispers and speech recorded near a fan. The room changes with it. The detector gets no reset between sections. The test checks whether a background result could reach the cursor. It reports word error separately because a nonempty foreground result can still be inaccurate.

1. Use the full five-minute DEMAND channels named above. Put a mono 16 kHz speech-only recording named `broadcast.wav` in the same directory. The reference run used 290 seconds starting two minutes into [this archived televised speech](https://commons.wikimedia.org/wiki/File:Nixon_resignation_audio_with_buzz_removed.ogg). The script applies the TV filter, room reflections and background level.
2. Use the `data` directory from [Hey Lemon streaming dictation ASR](https://huggingface.co/datasets/hey-lemon/streaming-dictation-asr) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Keep `metadata.csv` and the original relative paths for recordings 022, 031, 040, 042, 051, 070, 073 and 119. These clips come from the same speaker. The script adjusts levels, adds two seconds before each clip and three seconds after, and mixes the room audio at a different offset for each section.
3. Run the following command with the local speech model. Use the same inputs across builds. The generated mixtures and decoded text are temporary.

```sh
python3 scripts/test-long-speech.py --endurance path/to/data --rooms path/to/rooms \
  --model "$HOME/Library/Application Support/com.silkscribe.app/models/parakeet-tdt-0.6b-v3-int8"
```

## Quiet audio and Hinglish in 1.5.2

[See 1.5.2 results for live dictation, a mic-only meeting and offline replays](../releases/1.5.2-checks.md)

Voice typing keeps the ordinary 2× gain limit while you speak. A rejected interval of up to six seconds can get a second look. The detector checks sustained energy, zero crossings and changes in frequency content. It can use up to 96× gain for very faint, changing sound. This is a ceiling, and a separate Silero pass still has to detect speech. The app removes high detector gain before matching levels across a wholly quiet take. A loud sound immediately limits gain. Silence used to initialize the detector never enters the recording.

Meetings use a rolling 480 ms estimate per channel on the recognition copy. Pauses reset the estimate. Capture and playback keep the original levels. For Flex, up to 100 ms of verified quiet lead-in can help preserve an initial consonant. It cannot overlap an existing turn or cross a known edit or pause. Saved timestamps stay unchanged.

The English translator sees complete clauses and normalized spellings of common meeting terms. The app checks days, time, conditional actions, names and negations for each clause. Flex can recheck an ambiguous weekday before a second dated decision, or the actor in an explicit Hindi condition. Up to eight passages get two alternate alignments in one extra worker request. Both readings must agree on the correction and preserve the surrounding words. A disagreement leaves the passage marked for review. Uncertainty in one clause keeps the whole timed passage out of generated notes until confirmed. Local speech and translation stages can retry once on malformed worker output. Cancelling stops the retry.

Neither extra gain nor agreement between runs guarantees accuracy. Check proper names, short answers and deadlines against the audio. A whisper mixed with loud background noise may contain too little information for the model.

## Earlier measurements through 1.5.1

On Apple silicon, the [fixture replay](../../scripts/test-quiet-speech.sh) used synthesized Mac speech, the bundled Silero detector and local Parakeet v3 INT8. Each row compares the same PCM input through the earlier retention logic and the revised logic. Negative dB values are digital attenuation relative to the source file.

| Synthetic input | Earlier result | Revised result |
| --- | --- | --- |
| 389 ms “No”, −36 dB | Missed | 389 ms retained, “No.” |
| Same reply, −42 dB | Missed | Missed |
| Delayed “Friday. No.”, −54 dB | Lost both words | Kept both words |
| “No, the budget was not approved”, −54 dB | Stopped after “No” | Kept the full clause |
| Silence, simulated typing, white noise and a modulated test tone | Some clicks reached the decoder | No retained speech or text across the tested levels |

In 1.5.1 the normal gain cap was 2×. A single recheck of eligible rejected speech could use up to 4×. No detector-only padding becomes recorded speech. The meeting path can adjust separate microphone and call channels on a temporary processing copy. It avoids extra gain on strongly correlated call bleed. Dictation history stores the decoder input for retries. The meeting recording remains available for playback.

An isolated optimized Rust comparison used the matcher from commit `c5bcff1` and the new matcher. Both produced “send the SilkScribe build to Robin on Tuesday and ask for approval” from “Silk Scribe” in that sentence. The test used 999 numbered Product terms and SilkScribe, threshold 0.18, one cold call and 21 warm calls. On two runs the median warm lookup was 15–29 ms before and 7–8 µs after. The new cold lookup took 0.5–0.7 ms. This measures dictionary matching alone. It excludes model startup, inference, alias-heavy lists, other cleanup and insertion.

## Reproduce and qualify

Run from the repository root on a Mac with the Rust dependencies already cached. For recognition, set `SILKSCRIBE_TEST_PARAKEET` to the absolute path to an installed Parakeet v3 INT8 directory. Without that variable the replay checks the detector only. The opt-in harness prints its invented phrases.

```sh
bash scripts/test-quiet-speech.sh
# With ffmpeg, the installed app and its Flex, Nemotron and translation packs
bash scripts/test-hinglish.sh
bash scripts/test-meeting-capture.sh
work=$(mktemp -d)
xcrun swiftc src-tauri/swift/edit_observation.swift tests/native/spelling_ranges.swift -o "$work/ranges"
"$work/ranges"
bunx playwright test tests/dictionaryReview.spec.ts tests/workspace.spec.ts
python3 -B -m unittest discover -s scripts/local-models -p test_score_speech.py
```

Use `bun scripts/dictation-latency.ts path/to/fixture.log --json` for per-stage timings. A successful dispatch means that the app issued the paste. Verify the actual editor contents separately. Compare failures, cancellations, withheld text and missed turns alongside successful timings. The report separates old cumulative milestones from new durations.

For local comparisons start a fresh process with one of `SILKSCRIBE_DISABLE_SPEECH_GAIN`, `SILKSCRIBE_DISABLE_SPEECH_RESCUE`, `SILKSCRIBE_DISABLE_PREVIEW_REUSE` or `SILKSCRIBE_DISABLE_RESTART_CORRECTION` set to 1. Set both audio variables to disable both gain passes. Unset them for normal operation. Switch off in-app or external suggestions in Dictionary.

The [screenshot](field-notes/dictionary-review.png) and [short recording](field-notes/dictionary-review.mp4) use fictional browser fixtures. Swift writer and range tests use controlled samples. These tests do not establish real whisper recall, bilingual accuracy, end-to-end latency or compatibility with a particular editor. Follow the [hardware walkthrough](local-testing.md#check-recording-and-push-to-talk-separately) for physical Fn, headset, room acoustics, simultaneous call audio, pause, insertion and permission changes. Test offline relaunch in an isolated signed profile.

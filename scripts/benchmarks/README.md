# Paired meeting scorecard

Compare two local runs of the same recordings against independent reference transcripts, speaker turns and optional human reviews. The Python 3.9+ scorer uses only the standard library. It reads a single JSON manifest, follows no paths or links in the data and writes only aggregate JSON to standard output. It does not access a notebook, microphone, model, network service or audio file.

Try the [two fictional meetings](example.json) from the repository root.

```sh
python3 -B scripts/benchmarks/meeting_scorecard.py scripts/benchmarks/example.json
python3 -B -m unittest discover -s scripts/benchmarks
```

For a real evaluation, keep the source and manifest outside the repository on a private local volume. Use a recording only with everyone's permission. Remove personal writing, names, titles, URLs and any unrelated fields before scoring. Use opaque speaker and meeting identifiers. Exclude redacted or private intervals consistently in all three timelines before constructing the manifest. The scorer rejects flagged segments. Avoid sharing small-sample aggregates that could identify participants.

```sh
python3 -B scripts/benchmarks/meeting_scorecard.py - < "$PRIVATE_MEETING_MANIFEST"
```

## Prepare one pair per independent meeting

Set `schema` to `1`. Each entry in `meetings` has one unique opaque `id`, the common recording `duration` in seconds, and three objects called `reference`, `baseline` and `candidate`. Use the same recording and recording timeline in all three. Any embedded `meeting_id` and `duration` must agree with the pair. The scorer cannot establish that two exports came from the same audio, so verify the input separately. Never compare two different recordings of a similar script. Keep alternate runs, model versions, conditions and execution order in a separate local log. Score each configuration pair separately.

- Use timed `segments` with `start`, `end`, `speaker` and `text`, plus `turns` or SilkScribe’s JSON export field `overlapping_turns` with `start`, `end` and `speaker`. Use seconds on the recording timeline. Reference speakers must be identified in both arrays. Candidate speakers can be unknown. Use explicit empty lists when a completed run returns nothing. Use `{"failed":true}` for a failed arm. A missing pair is an error. A failed arm counts as missing speech, turns and reviewed items.
- For Hinglish translated to English, use an independently reviewed English reference. Score raw mixed-language ASR separately against a verbatim mixed-language reference. Word error rate penalizes valid paraphrases. Include reviews of omissions, negations, amounts, named owners, conditions and substitutions.
- To measure actions, provide `reference.actions` and annotate one row in each arm’s `review.actions` for every generated action, including duplicates and unsupported claims. Use a blinded reviewer’s canonical task `id`, or `null` for an invented task. Set `owner` to a canonical person identifier, or `null` if no owner was asserted. An incorrect owner still needs its own identifier. Do not use a model's speaker cluster as the reviewed owner. If `notes` is included, the number of reviewed actions must match all AI-origin actions. Exclude manually added actions. Empty lists mean a reviewed absence.
- To measure factual omissions, list `reference.facts` with a unique `id` and a Boolean `critical` field. Review every gold fact exactly once per completed arm in `review.facts`. Allowed statuses are `preserved`, `omitted` and `contradicted`. Have independent reviewers reconcile disagreements before scoring. Omit a reference dimension entirely if unreviewed. Its scores then have no denominator.
- `example.json` illustrates the complete contract. It deliberately includes one failed baseline. Its numbers demonstrate the scorer and provide no model benchmark.

## Read the results

- **Aligned WER** groups overlapping timed segments into shared comparison windows across all three timelines. This tolerates different transcript splits without inventing word timestamps. Disjoint extra speech adds insertions. Missing speech adds deletions. A reference segment with no overlapping, nonempty output also counts as a segment omission. An unclear translation placeholder provides no words. Scores use NFC, case folding, Unicode letters and marks, apostrophes and numeric punctuation.
- **Diarization error rate** uses a recording-wide one-to-one assignment maximizing overlap. It scores on the 16 kHz timeline with zero collar and overlapping voices included. Missed, false alarm and confused speaker seconds sum to the error numerator. Speaker time can exceed recording duration.
- **Speaker-attributed WER** compares the words of each speaker within each comparison window using that same temporal assignment. Unmapped speech counts as insertions, missing words as deletions. A correct phrase assigned to the wrong speaker can count twice. A tied temporal assignment can affect this score. Neither WER is capped at 100%.
- **Action and owner F1** use micro-averaged counts. Action matching uses reviewed task IDs. Owner matching uses task and owner jointly. A duplicate or an invented assignment costs precision. A missing task or owner costs recall. Missing denominators yield `null`.
- **Uncertainty** reports candidate minus baseline and a 95% percentile interval from 2,000 deterministic paired bootstrap draws. Each draw resamples whole meetings with replacement and recomputes pooled ratios. Choose 100–20,000 draws with `--draws`. No interval is shown for a single pair or when fewer than 95% of draws have both denominators. Small or correlated samples cannot establish general performance. The report grants no release approval.

# SilkScribe 1.6.1 experiment — reviewing long, faint English whispers

**Prefer a low-cost acoustic check for likely overlapping speech over a routine second decode.** In this offline simulation it sent five more takes to review. All five combined an actual whisper and a simulated television broadcast. Each had more than 120% word error. The rule missed one café whisper at 57.03%. It achieved no additional background-only rejections because the prior decisions already excluded all 36 controls.

Use this as a candidate for a separate signed-build trial. Release code and settings have not changed. No microphone, real user notes or private speech were used.

## Decision and user experience

Preserve every current review, retry, no-speech and failed-inference decision. Only consider **adding** a review to an otherwise eligible Small Q5_1 English dictation. Never deliver an alternative automatically, search for a nonempty answer in silence or rerun a rejected background recording. Leave meetings, translation and other model routes alone until separately measured.

Use the original room observations from before gain. The middle band is 200 Hz to about 5.5 kHz and the high band is about 5.5–7.9 kHz. All percentiles below are in dBFS, taken over a whole capture. Define M20, M95, H20 and H95 as the 20th and 95th percentiles of each band.

```text
faint = source_seconds >= 60 AND M95 < -41 AND M95 - M20 <= 16
overlap_risk = faint
           AND retained_samples >= 0.98 * source_samples
           AND recovered_samples <= 0.10 * retained_samples
           AND M20 - H20 >= 24
           AND H95 - H20 >= 20
review = existing_review OR overlap_risk
```

The added condition is for nearly continuous audio that the primary detector already accepts. It uses duration and the existing room histograms. It requires no new weights, capture buffer or decoder call. The separate recovery-heavy branch in the harness was redundant because Adaptive Small already holds takes with at least one third of their retained samples recovered.

Present the ordinary review affordance with a brief cue such as “Another voice may be in this recording. Check the text before inserting.” Preserve the draft and the existing target and consent checks. A person can still choose to copy, edit or retry. Do not label the sound as TV or claim to detect the speaker's identity.

## Paired findings

Across 78 files totaling 176.16 minutes of repeated and remixed source audio, 36 were background controls and 42 contained intended speech. The conservative simulation held 24 of the 42 intended takes before testing any new rule. One was already marked by the original replay, 22 more met the Adaptive Small recovery guard and one further Small result tripped the decoder loop check. This high review burden matters. An added hold can be costly even when it catches inaccurate text.

Of the 18 remaining intended takes, six had at least 50% word error rate (WER). This descriptive split indicates error magnitude only. Even a result below 50% may be unusable. The references were used for scoring only.

| Additional policy | Extra holds | Of six higher-error takes caught | Of twelve lower-error takes held | Intended takes left unheld / 42 |
| --- | ---: | ---: | ---: | ---: |
| Existing checks only | 0 | 0 | 0 | 18 |
| Acoustic rule | 5 | 5 | 0 | 13 |
| Acoustic plus a requirement of more than 3 decoded words per retained second | 4 | 4 | 0 | 14 |
| Second pass, disagreement above 25% or invalid challenger | 9 | 6 | 3 | 9 |
| Second pass, 35% sensitivity check | 7 | 6 | 1 | 11 |
| Second pass, 50% sensitivity check | 4 | 4 | 0 | 14 |

The three-words-per-second confirmation missed a 121.54% WER mixture. Adding the acoustic rule to the 25% disagreement policy caught nothing beyond that policy on these files. The 35% and 50% settings were checked after looking at the results. They require independent validation.

| Cohort | Files | Controls excluded before policy | Intended takes left before policy | Extra acoustic holds | Extra 25% disagreement holds |
| --- | ---: | ---: | ---: | ---: | ---: |
| Development group 0, +6 dB | 18 | 8/8 | 5/10 | 2 | 3 |
| Earlier validation group 3, +6 dB | 18 | 8/8 | 2/10 | 1 | 1 |
| Additional café groups 1, 2, 4, +6 dB | 12 | 6/6 | 3/6 | 0 | 2 |
| Fresh groups 1 and 2, +3 dB | 18 | 8/8 | 2/10 | 2 | 2 |
| Stronger target, groups 0, 2, 4, +15 dB | 12 | 6/6 | 6/6 | 0 | 1 |

The earlier validation and café groups had already been used in 1.6.0 research. The +3 and +15 dB mixtures were generated after choosing the rule. The +15 dB cohort tested whether an easier signal with real background speech would be withheld unnecessarily. All six intended takes survived the acoustic rule, including three with a TV bed. The 25% disagreement test additionally held one of those TV mixes at 32.03% WER. The earlier validation group had just two remaining intended examples, so this is a small test of selectivity.

## Cost and value of the second pass

For each remaining faint take, compare the primary transcript with a second Small decode after scaling the retained source slices by the lesser of 31.6228× and 0.85 divided by the absolute sample peak. Use the English token rules in `scripts/replay_score.py`. Disagreement is token Levenshtein distance between hypotheses divided by the larger hypothesis length. An empty, sparse or implausible challenger always implies review. A challenger can add a hold only. In a real implementation a failed or timed-out challenger would also require review if the check were mandatory.

- Ten takes qualified. Median extra decode was **2.962 s**, maximum **4.781 s**. Median fresh-worker load, decode and shutdown combined was **3.336 s**. These are local child-process measurements under concurrent load, without a measured warm-worker comparison.
- On the five high-risk overlaps, raw edits fell from 2,230 to 1,722 out of 1,333 reference words. Even the amplified output was unusable in aggregate, and one challenger failed the loop check.
- On the four qualifying café takes, edits fell from 402 to 369 out of 1,007 words. The 25% test would hold three of the four, including two below the descriptive 50% split. The only additional high-error café case caught beyond the acoustic rule dropped from 146 to 129 edits in 256 words with gain. It still needed review.
- In the separate untrimmed model-only comparison, adding 30 dB raised Small’s output on five café-only controls from 60 to 1,236 words. That earlier test intentionally omitted the app guards. This experiment did not retry any held control. No gain path should unlock or replace a prior rejection.

## Limits and next decision

This simulates Small as the chosen adaptive English worker. Actual routing can select another engine. The input comprises the exact source ranges retained by the 1.6.0 Rust replay, concatenated in order at their original pre-gain level. That reconstructs a detection mask but omits the app's varying recognition gain and live prefix reuse. The prior replay used Parakeet to compute its text-dependent decisions. Those decisions remained sticky and may be stricter than Small alone. The experiment reapplied Small's own loop and sparse rules to the raw output and challenger. No dictionary, correction, UI or insertion ran.

The original 48 files and 30 fresh mixtures share one real whispering speaker, related noise segments and a synthetic Mac broadcast. These are correlated observations. The validation and sensitivity checks cannot establish false-positive rates, desktop latency or how well the rule separates a nearby second speaker, a headset, real television, Hinglish or a fast ordinary speaker. Both 0/36 control outcomes come from the frozen earlier checks. The new rule does not establish a reduction in control errors.

Before enabling this in production, repeat on the signed adaptive path using the actual post-gain buffer. Include independent voices, naturally quiet ordinary speech, sustained fast reading, real overlapping speech and multiple microphones. Report newly held correct dictation, newly exposed unwanted text, and the frequency and time cost of review separately. Keep the second decode off the automatic path until it demonstrates a worthwhile gain against the added wait.

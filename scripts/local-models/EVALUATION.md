# Reproducible local evaluation

The scorer evaluates saved worker responses and annotations. It runs offline and uses no inference. Install its dependencies in a development environment separate from the shipped workers. For packaged macOS workers with generated audio, see [Paired Hindi–English qualification](QUALIFICATION.md).

```sh
uv venv --python 3.13 .build/qualification/scorer
uv pip install --python .build/qualification/scorer/bin/python -r scripts/local-models/requirements-evaluation.txt
scorer=.build/qualification/scorer/bin/python
"$scorer" -B -m unittest discover -s scripts/local-models -p test_evaluation.py
"$scorer" -B scripts/local-models/evaluate.py /absolute/manifest.json \
  --review-templates .build/reviews --output .build/evaluation-report.json
```

## Manifest

Use paths relative to the manifest and actual SHA-256 values for each file. Preserve the manifest with the results. Version 2 rejects incomplete annotated manifests. Use `smoke` or `scorer-test` for plumbing checks without full provenance.

```json
{
  "kind": "annotated-benchmark",
  "hardware": {
    "machine": "machine and OS build",
    "memory_bytes": 51539607552
  },
  "cases": [
    {
      "id": "meeting-01",
      "scenario": "hinglish-rapid-switch",
      "model_revision": "immutable revision",
      "acceleration": "actual device and precision",
      "annotation_method": "independent bilingual transcripts with adjudication",
      "consent": "local consent record ID",
      "duration_seconds": 3600,
      "reference": "reference.json",
      "reference_sha256": "digest",
      "prediction": "worker-output.json",
      "prediction_sha256": "digest",
      "artifacts": [
        { "role": "audio", "path": "meeting.wav", "sha256": "digest" },
        { "role": "model", "path": "model.safetensors", "sha256": "digest" },
        { "role": "runtime", "path": "worker", "sha256": "digest" },
        { "role": "configuration", "path": "settings.json", "sha256": "digest" }
      ]
    }
  ]
}
```

Use one unique case ID per run. Include one audio and configuration file, and as many distinct runtime and model files as needed. The scorer verifies the listed bytes. A digest cannot establish consent, a complete artifact inventory, or the accuracy of the declared settings. Exclude edited transcript lines from raw inference measurements. Record model and planner settings, operating conditions, backend, and annotation provenance locally. Do not commit recordings, reviewer identities, note contents or score reports.

## Reference and prediction

Each case may combine tasks. Supply a worker envelope with `result` or its result object. Errors, fallback responses, missing task outputs, non-finite metrics, invalid recording bounds and duplicate speaker spans fail validation. All times are seconds on the original timeline.

| Reference                                                                                                | Prediction                                    | Measurement                                                                                                                                                                  |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `text`                                                                                                   | `segments` with text                          | [JiWER](https://jitsi.github.io/jiwer/cli/) WER and CER with whitespace normalization, retaining case and punctuation                                                        |
| `words` with single-token text, start and end                                                            | Timed segments                                | MAE and p95 for matched word boundaries only. Phrases do not get invented timestamps                                                                                         |
| `turns` with start, end, speaker                                                                         | `turns`                                       | [pyannote.metrics](https://pyannote.github.io/pyannote-metrics/reference.html?highlight=precision) DER with zero collar, overlap included and optimal recording-wide mapping |
| `turns` and `speaker_words` with text, start, end and speaker                                            | `turns` and timed, speaker-labeled `segments` | Concatenate by speaker using the same global DER mapping. Count unmapped words as insertions and missing reference words as deletions                                        |
| `segments` with unique id, text and optional private flag, optional `private_notes` string list, `facts` | `notes` or the complete notes object          | Source validity, private content warnings, script checks, reviewed support and fact recall                                                                                   |

For Nemotron, the worker envelope already has `result.turns`. A Flex smoke response contains `result.lines`. For text scoring, pair each line with its corresponding original clip and build a `segments` array. Preserve the raw response and request, including empty or truncated lines. Never infer word times from clip edges. Use the [paired runner](QUALIFICATION.md) for scripted recordings where the timeline, speaker labels, translation, English notes and evidence must stay aligned.

Numeric diagnostics compare ordered literal quantities and multiset changes separately from WER. They include signs, decimals, common units, currency symbols, percentages, dates and times. Spelled-out numbers, semantic equivalents, locale-specific formatting and changed referents still require human review.

## Bilingual review

1. Before inference, write a `facts` array of objects like `{"id":"pilot","text":"Pilot on Monday only after security approval","critical":true}`. Include retractions and conditions, amount and units, owners, dates and negative decisions. Preserve evidence spans and meeting timezone in the reference. Keep withheld scenarios separate from tuning by meeting and speaker.
2. Generate blank review templates with the command above. Copy each template to a separate review file. The canonical notes and reference hashes bind judgments to exact content. Review all core and custom sections, including user-origin points. Check claims against spoken evidence and the actual cited lines. A valid ID alone establishes no support.
3. Label each claim's `judgments.text` and every present `owner` and `due` as `supported`, `unsupported`, `contradicted` or `abstained`. For multi-part points require support for every assertion. Check English phrasing, names, numbers, negations, relative dates, conditional language and private content. The script and private-string warnings cannot detect every language or paraphrased disclosure.
4. Mark every gold fact `covered`, `contradicted`, `omitted` or `abstained`. Link covered facts to supported `claim_ids`. Link contradictions to a claim with a contradicted judgment. Leave omitted and abstained links empty. Use independent bilingual review for representative recordings and adjudicate disagreements before supplying the final review.
5. Add `human_review` and `human_review_sha256` to the case, then rerun. The field `review_checks_passed` requires nonempty review and gold facts, all claims supported, all critical facts covered, no contradictions or unresolved fact judgments, and no automatic warnings. Report recall over **all** gold facts, including omissions. No review means support is unmeasured.

Include long English stretches, fast switches within turns, whispered speech, overlapping interruptions, room microphones, short backchannels, unknown speakers, changed amounts, reversed decisions, silence, and screen text contradicted by speech. Compare on identical source recordings, reporting by scenario and across meetings. Record quality separately from resource metrics. Every report sets `release_approval` to false. Offline packaging, capture behavior, consent and human acceptance remain independent checks.

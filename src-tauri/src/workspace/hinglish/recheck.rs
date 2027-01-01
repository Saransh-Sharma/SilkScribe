//! Check ambiguous scheduling contrasts and the actor in an explicit
//! condition. Re-decode only bounded high-impact phrases at two different
//! encoder offsets. Never infer a missing date from the other date alone.
use super::{review_flags, SpeakerTurn};
use crate::workspace::translation::{clauses, conditional_ordinal, prepare, weekday};
use anyhow::{ensure, Result};
use serde_json::Value;
use std::{
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

const MAX_RECHECKS: usize = 8;
const RATE: usize = 16_000;

fn suspect(line: &str) -> Option<&str> {
    let parts = clauses(line);
    let [first, second] = parts.as_slice() else {
        return None;
    };
    let mut words = first.split_whitespace();
    let word = words.next()?;
    let mut next = second.split_whitespace();
    if weekday(word).is_some()
        || !word.chars().all(char::is_alphabetic)
        || words.next()? != "को"
        || weekday(next.next()?).is_none()
        || next.next()? != "को"
        || !first.contains("नहीं")
        || !first.ends_with("करेंगे")
        || !second.ends_with("करेंगे")
    {
        return None;
    }
    Some(first)
}

// Require a clear internal gap, leaving real audio on both sides. Never
// borrow a sample from a neighboring speaker or across a pause/edit.
fn first_phrase(samples: &[f32]) -> Option<&[f32]> {
    const STEP: usize = RATE / 100;
    let (blocks, _) = samples.as_chunks::<STEP>();
    let powers = blocks
        .iter()
        .map(|s| s.iter().map(|v| v * v).sum::<f32>())
        .collect::<Vec<_>>();
    let threshold = powers.iter().copied().fold(0., f32::max) * 0.001;
    let mut quiet = 0;
    for (i, &power) in powers.iter().enumerate() {
        if power < threshold {
            quiet += 1;
        } else {
            if quiet >= 18 && i - quiet >= 60 && powers.len() - i >= 60 {
                return Some(&samples[..(i - quiet / 2) * STEP]);
            }
            quiet = 0;
        }
    }
    None
}

fn confirmed_day(first: &str, alternatives: &[Value]) -> Option<&'static str> {
    let text = prepare(first);
    let (_, rest) = text.split_once(' ')?;
    let vote = |line: &Value| {
        let normalized = prepare(line.as_str()?);
        let (start, tail) = normalized.split_once(' ')?;
        (tail == rest).then(|| weekday(start)).flatten()
    };
    let day = vote(&alternatives[0])?;
    (vote(&alternatives[1]) == Some(day)).then_some(day)
}

fn conditional_actor(line: &str) -> Option<&str> {
    let mut words = line.split_whitespace();
    if !matches!(words.next()?, "अगर" | "यदि") {
        return None;
    }
    let actor = words.next()?;
    (actor.chars().all(|c| c.is_ascii_alphabetic())
        && words.next()? == "ने"
        && words.any(|w| w == "तभी"))
    .then_some(actor)
}

fn reconcile(line: &str, votes: &[Value]) -> Option<String> {
    if let Some(first) = suspect(line) {
        let day = confirmed_day(first, votes)?;
        let (_, rest) = line.trim().split_once(' ')?;
        return Some(format!("{day} {rest}"));
    }
    if conditional_ordinal(line) {
        // A direction and an ordinal can sound alike. Preserve a digit
        // only when both independent offsets agree on the entire clause.
        let normalized = prepare(line).to_lowercase();
        return votes
            .iter()
            .all(|v| {
                v.as_str()
                    .is_some_and(|s| prepare(s).to_lowercase() == normalized)
            })
            .then(|| line.to_owned());
    }
    let actor = conditional_actor(line)?;
    let first = votes[0].as_str()?;
    let replacement = conditional_actor(first)?;
    // Agree on the entire clause after loanword normalization. Require
    // everything other than the disputed actor to match the original too.
    let revised = line.replacen(actor, replacement, 1);
    let normalized = prepare(&revised);
    (normalized == prepare(first) && normalized == prepare(votes[1].as_str()?)).then_some(revised)
}

pub(super) fn check(
    audio: &Path,
    clips: &[SpeakerTurn],
    decoded: &mut Value,
    cancelled: &AtomicBool,
    recognize: impl FnOnce(&Path, &[SpeakerTurn]) -> Result<Value>,
) -> Result<()> {
    let flags = review_flags(decoded, clips.len())?;
    let Some(lines) = decoded["lines"]
        .as_array()
        .filter(|a| a.len() == clips.len())
    else {
        anyhow::bail!("Incomplete transcription")
    };
    let mut pending = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        if !flags[i]
            && line.as_str().is_some_and(|s| {
                suspect(s).is_some() || conditional_actor(s).is_some() || conditional_ordinal(s)
            })
        {
            pending.push(i);
        }
    }
    if pending.is_empty() {
        return Ok(());
    }

    // The original is uncertain even if there is no quiet gap, insufficient
    // disk, or the optional second pass cannot complete. Keep the timestamp.
    let mut unsure = pending.clone();
    let retry = || -> Result<()> {
        let mut input = hound::WavReader::open(audio)?;
        let tmp = tempfile::Builder::new()
            .prefix("recheck.wav.speech-")
            .suffix(".partial.wav")
            .tempfile_in(audio.parent().unwrap_or(Path::new(".")))?;
        let mut output =
            hound::WavWriter::new(std::io::BufWriter::new(tmp.as_file()), input.spec())?;
        let mut spans = Vec::new();
        let mut indices = Vec::new();
        for &i in pending.iter().take(MAX_RECHECKS) {
            ensure!(!cancelled.load(Ordering::Relaxed), "Cancelled");
            let start = (clips[i].start * RATE as f64).round() as u32;
            let end = (clips[i].end * RATE as f64).round() as u32;
            if end <= start || end - start > 15 * RATE as u32 {
                continue;
            }
            input.seek(start)?;
            let samples = input
                .samples::<f32>()
                .take((end - start) as usize)
                .collect::<Result<Vec<_>, _>>()?;
            ensure!(
                samples.len() == (end - start) as usize,
                "Incomplete recording"
            );
            let (phrase, padding) = if decoded["lines"][i]
                .as_str()
                .is_some_and(|s| conditional_actor(s).is_some() || conditional_ordinal(s))
            {
                (samples.as_slice(), [320, 960])
            } else if let Some(phrase) = first_phrase(&samples) {
                (phrase, [1280, 2560])
            } else {
                continue;
            };
            if phrase.len() + padding[1] > RATE * 15 {
                continue;
            }
            // Only this short-lived inference file contains padding.
            indices.push(i);
            for pad in padding {
                let start = output.duration() as f64 / RATE as f64;
                for _ in 0..pad {
                    output.write_sample(0f32)?;
                }
                for &x in phrase {
                    output.write_sample(x)?;
                }
                spans.push(SpeakerTurn {
                    start,
                    end: output.duration() as f64 / RATE as f64,
                    speaker: String::new(),
                });
            }
        }
        output.finalize()?;
        if spans.is_empty() {
            return Ok(());
        }
        let answer = recognize(tmp.path(), &spans)?;
        let disputed = review_flags(&answer, spans.len())?;
        let votes = answer["lines"]
            .as_array()
            .filter(|v| v.len() == spans.len())
            .ok_or_else(|| anyhow::anyhow!("Incomplete recheck"))?;
        for (j, i) in indices.into_iter().enumerate() {
            if disputed[j * 2] || disputed[j * 2 + 1] {
                continue;
            }
            let line = decoded["lines"][i].as_str().unwrap_or_default();
            if let Some(revised) = reconcile(line, &votes[j * 2..j * 2 + 2]) {
                decoded["lines"][i] = Value::String(revised);
                unsure.retain(|&u| u != i);
            }
        }
        Ok(())
    };
    if retry().is_err() {
        log::debug!("Optional speech recheck unavailable");
    }
    ensure!(!cancelled.load(Ordering::Relaxed), "Cancelled");
    if !unsure.is_empty() {
        if decoded.get("unclear_indices").is_none() {
            decoded["unclear_indices"] = serde_json::json!([]);
        }
        if let Some(flags) = decoded["unclear_indices"].as_array_mut() {
            flags.extend(unsure.into_iter().map(Value::from));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hearing_the_same_actor_twice_never_licenses_a_different_verb_or_polarity() {
        let source = "अगर team ने confirm किया तभी release करेंगे";
        let fixed = "अगर client ने confirm किया तभी release करेंगे";
        let vote = json!(fixed);
        assert_eq!(
            reconcile(
                source,
                &[
                    vote.clone(),
                    json!("अगर client ने कन्फर्म किया तभी release करेंगे")
                ]
            )
            .as_deref(),
            Some(fixed)
        );
        for other in [
            source,
            "अगर client ने confirm किया तभी release नहीं करेंगे",
            "अगर client ने cancel किया तभी release करेंगे",
        ] {
            assert!(reconcile(source, &[vote.clone(), json!(other)]).is_none());
        }
        assert!(reconcile(
            source,
            &[
                json!("अगर client ने cancel किया तभी release करेंगे"),
                json!("अगर client ने cancel किया तभी release करेंगे")
            ]
        )
        .is_none());
    }

    #[test]
    fn weekday_needs_two_matching_reads_including_the_rest_of_the_decision() {
        let text = "Dev को deploy नहीं करेंगे";
        let vote = json!("Thursday को deploy नहीं करेंगे");
        assert_eq!(
            confirmed_day(text, &[vote.clone(), json!("गुरुवार को डिप्लॉय नहीं करेंगे")]),
            Some("Thursday")
        );
        for mismatch in [
            json!("Thursday को deploy करेंगे"),
            json!("Tuesday को deploy नहीं करेंगे"),
            json!("Thursday को launch नहीं करेंगे"),
            Value::Null,
        ] {
            assert_eq!(confirmed_day(text, &[vote.clone(), mismatch]), None);
        }
        for line in [
            "Tuesday को deploy नहीं करेंगे Saturday को करेंगे",
            "Dev को report नहीं भेजेंगे",
            "Dev को deploy नहीं करेंगे Monday को करेंगे अगर बारिश हुई",
            "12 को deploy नहीं करेंगे Friday को करेंगे",
        ] {
            assert!(suspect(line).is_none());
        }
    }

    #[test]
    fn ordinal_in_a_condition_needs_two_matching_full_reads() {
        let first = "अगर permission मिली तो 3rd gate खोलेंगे";
        let confirmed = json!(first);
        assert!(conditional_ordinal(first));
        assert!(!conditional_ordinal("Meet at the 3rd gate."));
        assert_eq!(
            reconcile(first, &[confirmed.clone(), confirmed.clone()]).as_deref(),
            Some(first)
        );
        assert!(reconcile(
            first,
            &[
                confirmed.clone(),
                json!("अगर permission मिली तो east gate खोलेंगे")
            ]
        )
        .is_none());
        assert!(reconcile(
            first,
            &[confirmed, json!("अगर permission मिली तो 3rd gate नहीं खोलेंगे")]
        )
        .is_none());
    }

    #[test]
    fn ambiguous_day_keeps_review_and_timing_on_failure_disagreement_or_missing_gap() -> Result<()>
    {
        let dir = tempfile::tempdir()?;
        let audio = dir.path().join("audio.wav");
        let spec = hound::WavSpec {
            channels: 1,
            sample_rate: RATE as u32,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        };
        let mut writer = hound::WavWriter::create(&audio, spec)?;
        for i in 0..(RATE * 4) {
            writer.write_sample(if (16000..20000).contains(&i) {
                0f32
            } else {
                0.05
            })?;
        }
        writer.finalize()?;
        let original = std::fs::read(&audio)?;
        let clips = [
            SpeakerTurn {
                start: 0.,
                end: 2.5,
                speaker: "A".into(),
            },
            SpeakerTurn {
                start: 2.5,
                end: 4.,
                speaker: "B".into(),
            },
        ];
        let line = "Dev को deploy नहीं करेंगे Tuesday को करेंगे";
        let agree = json!("Thursday को deploy नहीं करेंगे");
        for mode in 0..4 {
            let mut data = json!({"lines":[line,line]});
            check(
                &audio,
                &clips,
                &mut data,
                &AtomicBool::new(false),
                |path, spans| {
                    assert_eq!(spans.len(), 2);
                    assert_eq!(spans[0].end, spans[1].start);
                    assert!(path.is_file());
                    match mode {
                        0 => anyhow::bail!("Model stopped"),
                        1 => Ok(json!({"lines":[agree,agree],"truncated_indices":[0]})),
                        2 => Ok(json!({"lines":[agree,"Tuesday को deploy नहीं करेंगे"]})),
                        _ => Ok(json!({"lines":[agree,agree]})),
                    }
                },
            )?;
            assert_eq!(review_flags(&data, 2)?, [mode != 3, true]);
            assert_eq!(data["lines"][1], line);
            assert_eq!(
                data["lines"][0],
                if mode == 3 {
                    "Thursday को deploy नहीं करेंगे Tuesday को करेंगे"
                } else {
                    line
                }
            );
            assert_eq!(std::fs::read_dir(dir.path())?.count(), 1);
            assert_eq!(std::fs::read(&audio)?, original);
        }
        Ok(())
    }
}

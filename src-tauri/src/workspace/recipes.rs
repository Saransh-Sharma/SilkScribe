//! The gallery and the worker use the same reviewed English instructions.
//! Only approved speech and explicitly supplied inputs may reach a draft.
use super::types::{AskSource, Document, Source};
use anyhow::{bail, Result};
use std::{
    process::Child,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex, OnceLock,
    },
};

#[derive(Default)]
enum Owner {
    #[default]
    Idle,
    Chat,
    Rewrite(String),
}

/// Questions, recipes and inline rewrites share one local generation slot.
/// Only successful acquisition registers a Stop target.
#[derive(Default)]
pub(super) struct AskWorker {
    owner: Mutex<Owner>,
    pub(super) child: Arc<Mutex<Option<Child>>>,
    pub(super) cancelled: AtomicBool,
}

pub(super) struct Generation<'a>(&'a AskWorker);

impl Drop for Generation<'_> {
    fn drop(&mut self) {
        *self.0.owner.lock().unwrap() = Owner::Idle;
    }
}

impl AskWorker {
    pub(super) fn acquire(&self, rewrite_id: Option<&str>) -> Result<Generation<'_>> {
        let mut owner = self.owner.lock().unwrap();
        if !matches!(*owner, Owner::Idle) {
            bail!("{}", super::ASK_BUSY);
        }
        self.cancelled.store(false, Ordering::SeqCst);
        *owner = match rewrite_id {
            Some(id) => Owner::Rewrite(id.to_owned()),
            None => Owner::Chat,
        };
        Ok(Generation(self))
    }

    pub(super) fn cancel(&self, request_id: Option<&str>) {
        // Hold ownership through kill. A delayed Stop must never observe one
        // generation's ID and then kill its successor's process.
        let owner = self.owner.lock().unwrap();
        match (&*owner, request_id) {
            (Owner::Chat, None) => {}
            (Owner::Rewrite(active), Some(id)) if active == id => {}
            _ => return,
        }
        self.cancelled.store(true, Ordering::SeqCst);
        if let Some(child) = self.child.lock().unwrap().as_mut() {
            let _ = child.kill();
        }
    }
}

pub const WEEKLY: &str = "weekly_recap";
pub const WEEK: i64 = 7 * 24 * 3600;
pub const CUSTOM_LIMIT: usize = 1000;
pub const SAMPLE: &str = "fictional_test";

#[derive(serde::Deserialize)]
struct Recipe {
    id: String,
    prompt: String,
    audience: String,
    input: String,
    scope: String,
}

fn catalog() -> &'static [Recipe] {
    static CATALOG: OnceLock<Vec<Recipe>> = OnceLock::new();
    CATALOG.get_or_init(|| {
        serde_json::from_str(include_str!(
            "../../../src/components/workspace/recipeCatalog.json"
        ))
        .expect("invalid bundled recipe catalog")
    })
}

pub fn instruction(recipe: &str, supplied: Option<&str>, count: usize) -> Result<String> {
    let extra = supplied.unwrap_or_default().trim();
    if extra.chars().count() > CUSTOM_LIMIT {
        bail!("Keep your instructions under 1,001 characters.");
    }
    let base = match recipe {
        "custom" | SAMPLE if !extra.is_empty() => return Ok(extra.to_owned()),
        "scoped_question" if !extra.is_empty() => "Answer the question concisely. Say when the selected transcripts contain no answer.",
        "action_items" => "List every agreed action as a checklist with owner and due date when specified.",
        "customer_notes" => "Write account notes covering participants, situation, goals, objections, agreements and next steps.",
        "interview_summary" => "Describe relevant experience, strengths, concerns and notable answers. Do not make a hiring decision.",
        _ => {
            let Some(entry) = catalog().iter().find(|item| item.id == recipe) else {
                bail!("Choose a recipe and provide its instructions.");
            };
            if entry.scope == "single" && count != 1 {
                bail!("Choose exactly one meeting.");
            }
            if !entry.input.is_empty() && extra.is_empty() {
                bail!("{}", entry.input);
            }
            return Ok(format!("{}\nAudience: {}\n{} {}", entry.prompt, entry.audience, entry.input, extra));
        }
    };
    Ok(format!("{base}\n{extra}"))
}

pub fn sample() -> Vec<AskSource> {
    vec![AskSource {
        id: "p1".into(),
        document_id: SAMPLE.into(),
        title: "Fictional pilot review".into(),
        created_at: 1767225600,
        start: Some(0.0),
        text: "Asha: We approved Friday's pilot. Sam: I'll bring the revised screens. Asha: Pricing is still undecided.".into(),
    }]
}

/// Split on UTF-8 boundaries, preferring whitespace. Never send one giant
/// pasted turn to the tokenizer. All pieces keep the original timestamp.
fn fragments(mut text: &str, mut emit: impl FnMut(&str) -> Result<()>) -> Result<()> {
    while text.len() > 2_000 {
        let mut end = 2_000;
        while !text.is_char_boundary(end) {
            end -= 1;
        }
        let cut = text[..end]
            .rfind(char::is_whitespace)
            .filter(|n| *n > 1000)
            .unwrap_or(end);
        emit(&text[..cut])?;
        text = &text[cut..];
    }
    if !text.is_empty() {
        emit(text)?;
    }
    Ok(())
}

/// Invoke the consumer as each passage becomes ready. Even for a long
/// imported transcript we keep only one open turn and one bounded worker job.
pub fn visit(
    doc: &Document,
    notes: Option<&str>,
    mut send: impl FnMut(AskSource, f64) -> Result<()>,
) -> Result<()> {
    if matches!(doc.source, Source::Dictation) {
        bail!("Choose a meeting or import.");
    }
    let mut text = String::new();
    let mut start = 0.0;
    let mut found = false;
    let mut push = |text: &mut String, start: Option<f64>, fraction: f64| -> Result<()> {
        fragments(text, |fragment| {
            found = true;
            send(
                AskSource {
                    id: String::new(),
                    document_id: doc.id.clone(),
                    title: if start.is_some() {
                        "Meeting"
                    } else {
                        "Private personal note"
                    }
                    .into(),
                    created_at: doc.meeting_date.unwrap_or(doc.created_at),
                    start,
                    text: fragment.to_string(),
                },
                fraction,
            )
        })?;
        text.clear();
        Ok(())
    };
    for (i, segment) in doc.segments.iter().enumerate() {
        if segment.text.trim().is_empty()
            || doc.review_sources.contains(&segment.id)
            || segment.original_text == "[Redacted]"
            || segment.text.contains(super::hinglish::REVIEW)
        {
            continue;
        }
        if text.len() >= 600 {
            push(&mut text, Some(start), i as f64 / doc.segments.len() as f64)?;
        }
        if text.is_empty() {
            start = segment.start;
        } else {
            text.push('\n');
        }
        if let Some(speaker) = doc
            .speakers
            .iter()
            .find(|s| Some(&s.id) == segment.speaker.as_ref())
        {
            text.push_str(&speaker.name);
            text.push_str(": ");
        }
        text.push_str(segment.text.trim());
    }
    push(&mut text, Some(start), 1.0)?;
    if let Some(notes) = notes {
        push(&mut notes.trim().to_owned(), None, 1.0)?;
    } else if !found {
        bail!("{}", super::RECIPE_EMPTY);
    }
    Ok(())
}

use super::types::{AskAnswer, LiveSource, LiveTranscript};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

const PAGE_BYTES: usize = 32 * 1024;
const PAGE_ITEMS: usize = 96;
const FAN_IN: usize = 6;

pub fn passage(p: &AskSource) -> Value {
    json!({"id": p.id, "title": p.title, "date": super::passage_date(p.created_at), "text": p.text})
}

/// Every step resolves references against *only* its own inputs. The host
/// keeps the actual text and timestamps, never a model-generated substitute.
pub fn resolve(result: Value, inputs: impl IntoIterator<Item = AskSource>) -> AskAnswer {
    let mut sources: HashMap<_, _> = inputs.into_iter().map(|s| (s.id.clone(), s)).collect();
    let cited: Vec<_> = result["citations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|id| sources.remove(id.as_str()?))
        .collect();
    AskAnswer {
        answer: if cited.is_empty() {
            String::new()
        } else {
            result["answer"].as_str().unwrap_or_default().to_owned()
        },
        sources: cited,
        truncated: result["truncated"].as_bool().unwrap_or(false),
    }
}

/// The host streams text pages through the same warm worker. Each level
/// holds at most FAN_IN cited summaries before rolling up to the next.
/// Memory for partials grows logarithmically, without a meeting-count cap.
pub struct Reduction<F> {
    run: F,
    raw: Vec<AskSource>,
    bytes: usize,
    count: usize,
    levels: Vec<Vec<AskAnswer>>,
    partial: bool,
    progress: f64,
}

impl<F: FnMut(Vec<Value>, bool, f64, f64) -> Result<Value>> Reduction<F> {
    pub fn new(run: F) -> Self {
        Self {
            run,
            raw: vec![],
            bytes: 0,
            count: 0,
            levels: vec![],
            partial: false,
            progress: 0.,
        }
    }

    pub fn add(&mut self, mut p: AskSource, fraction: f64) -> Result<()> {
        if self.raw.len() >= PAGE_ITEMS || self.bytes + p.text.len() > PAGE_BYTES {
            let part = self.read(true, 0.85 * fraction)?;
            self.carry(part)?;
        }
        self.count += 1;
        self.bytes += p.text.len();
        p.id = format!("p{}", self.count);
        self.raw.push(p);
        Ok(())
    }

    fn read(&mut self, partial: bool, end: f64) -> Result<AskAnswer> {
        let raw = std::mem::take(&mut self.raw);
        self.bytes = 0;
        let result = (self.run)(
            raw.iter().map(passage).collect(),
            partial,
            self.progress,
            end,
        )?;
        self.progress = end;
        Ok(resolve(result, raw))
    }

    fn merge(&mut self, parts: Vec<AskAnswer>, partial: bool) -> Result<AskAnswer> {
        let passages = parts
            .iter()
            .map(|p| {
                json!({
                    "id": "summary", "text": p.answer,
                    "source_ids": p.sources.iter().map(|s| &s.id).collect::<Vec<_>>()
                })
            })
            .collect();
        let end = if partial { self.progress } else { 1. };
        let result = (self.run)(passages, partial, self.progress, end)?;
        Ok(resolve(result, parts.into_iter().flat_map(|p| p.sources)))
    }

    fn carry(&mut self, mut part: AskAnswer) -> Result<()> {
        let mut level = 0;
        loop {
            self.partial |= part.truncated;
            if part.sources.is_empty() || part.answer.is_empty() {
                self.partial = true;
                return Ok(());
            }
            if level == self.levels.len() {
                self.levels.push(vec![]);
            }
            self.levels[level].push(part);
            if self.levels[level].len() < FAN_IN {
                return Ok(());
            }
            let group = std::mem::take(&mut self.levels[level]);
            part = self.merge(group, true)?;
            level += 1;
        }
    }

    pub fn finish(mut self) -> Result<AskAnswer> {
        if self.count == 0 {
            bail!("{}", super::RECIPE_EMPTY);
        }
        if self.levels.is_empty() && !self.partial {
            return self.read(false, 1.);
        }
        let last = self.read(true, 0.85)?;
        self.carry(last)?;
        // Lower levels contain the newest evidence. Fold them into older
        // groups in order, without materializing a final unbounded prompt.
        let mut tail = vec![];
        for mut earlier in std::mem::take(&mut self.levels) {
            if earlier.is_empty() {
                continue;
            }
            if tail.len() > 1 {
                let merged = self.merge(tail, true)?;
                self.partial |= merged.truncated || merged.sources.is_empty();
                tail = if merged.sources.is_empty() {
                    vec![]
                } else {
                    vec![merged]
                };
            }
            earlier.extend(tail);
            tail = earlier;
        }
        if tail.is_empty() {
            return Ok(AskAnswer {
                answer: String::new(),
                sources: vec![],
                truncated: true,
            });
        }
        let mut result = self.merge(tail, false)?;
        result.truncated |= self.partial;
        Ok(result)
    }
}

/// Prefer explicit matches, then the most recent captions. Match whole words
/// (including short names and acronyms) and keep ties in timeline order in
/// the final prompt. Never infer a speaker's name from microphone routing.
pub fn live_passages(live: &LiveTranscript, question: &str) -> Vec<AskSource> {
    let normalized = question.to_lowercase();
    let words: HashSet<_> = normalized
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| {
            w.chars().count() > 1
                && !matches!(
                    *w,
                    "the"
                        | "what"
                        | "how"
                        | "did"
                        | "and"
                        | "was"
                        | "for"
                        | "that"
                        | "are"
                        | "who"
                        | "when"
                )
        })
        .collect();
    let mut ranked = Vec::new();
    for (i, s) in live.segments.iter().enumerate() {
        if s.text.trim().is_empty() {
            continue;
        }
        let line = s.text.to_lowercase();
        let score = line
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| words.contains(w))
            .collect::<HashSet<_>>()
            .len();
        ranked.push((score, i));
    }
    ranked.sort_unstable_by(|a, b| b.cmp(a));
    ranked.truncate(20);
    ranked.sort_unstable_by_key(|(_, i)| *i);
    let now = chrono::Utc::now().timestamp();
    ranked
        .into_iter()
        .enumerate()
        .map(|(n, (_, i))| {
            let s = &live.segments[i];
            AskSource {
                id: format!("p{}", n + 1),
                document_id: live.document_id.clone(),
                title: match s.source {
                    LiveSource::Mic => "Microphone",
                    LiveSource::System => "Call audio",
                }
                .into(),
                created_at: now,
                start: Some(s.start),
                text: s.text.chars().take(450).collect(),
            }
        })
        .collect()
}

#[cfg(test)]
fn append_speech(doc: &Document, out: &mut Vec<AskSource>) -> Result<()> {
    visit(doc, None, |p, _| {
        out.push(p);
        Ok(())
    })
}
#[cfg(test)]
fn append_private(doc: &Document, notes: &str, out: &mut Vec<AskSource>) -> Result<()> {
    visit(doc, Some(notes), |p, _| {
        out.push(p);
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{
        store::tests_support::document,
        types::{NoteItem, Notes, Speaker},
    };

    #[test]
    fn stop_cannot_cancel_another_generation() -> Result<()> {
        let worker = AskWorker::default();
        let cancelled = || worker.cancelled.load(Ordering::SeqCst);
        let chat = worker.acquire(None)?;
        assert!(worker.acquire(Some("busy")).is_err());
        worker.cancel(Some("busy"));
        assert!(!cancelled());
        worker.cancel(None);
        assert!(cancelled());
        drop(chat);

        let first = worker.acquire(Some("first"))?;
        assert!(!cancelled());
        assert!(worker.acquire(Some("other")).is_err());
        worker.cancel(Some("other"));
        worker.cancel(None);
        assert!(!cancelled());
        worker.cancel(Some("first"));
        assert!(cancelled());
        drop(first);

        let second = worker.acquire(Some("second"))?;
        worker.cancel(Some("first"));
        assert!(!cancelled());
        drop(second);
        let _next_chat = worker.acquire(None)?;
        worker.cancel(Some("second"));
        assert!(!cancelled());
        Ok(())
    }

    #[test]
    fn all_recipes_support_evidence_and_missing_input() {
        assert_eq!(catalog().len(), 53);
        for recipe in catalog() {
            assert!(instruction(&recipe.id, Some("pilot"), 1)
                .unwrap()
                .contains(&recipe.prompt));
            assert_eq!(
                instruction(&recipe.id, None, 1).is_err(),
                !recipe.input.is_empty()
            );
            assert_eq!(
                instruction(&recipe.id, Some("pilot"), 2).is_err(),
                recipe.scope == "single"
            );
        }
        assert!(instruction("custom", Some(&"a".repeat(CUSTOM_LIMIT + 1)), 1).is_err());
        assert!(instruction("custom", Some(" "), 1).is_err());
        assert!(instruction("unknown", None, 1).is_err());
    }

    #[test]
    fn typed_notes_require_private_question_even_with_no_transcript() {
        let mut doc = document();
        doc.segments.clear();
        let mut passages = vec![];
        assert!(append_speech(&doc, &mut passages).is_err());
        append_private(&doc, "Friday feels risky", &mut passages).unwrap();
        assert_eq!(passages[0].start, None);
        assert_eq!(passages[0].text, "Friday feels risky");
        doc.source = Source::Dictation;
        assert!(append_private(&doc, "private", &mut passages).is_err());
    }

    #[test]
    fn uncertain_translations_do_not_become_draft_evidence() {
        let mut doc = document();
        doc.segments.truncate(1);
        doc.segments[0].text = crate::workspace::hinglish::REVIEW.to_string();
        let mut passages = vec![];
        assert!(append_speech(&doc, &mut passages).is_err());
        assert!(passages.is_empty());
        doc.segments[0].text = "We cannot launch yet.".into();
        append_speech(&doc, &mut passages).unwrap();
        assert!(passages[0].text.contains("cannot launch"));
    }

    #[test]
    fn drafts_exclude_private_inferences_even_across_meetings() {
        let mut doc = document();
        doc.title = "Private objection".into();
        doc.speakers = vec![Speaker {
            id: "s".into(),
            name: "Asha".into(),
        }];
        doc.segments[0].speaker = Some("s".into());
        doc.segments[0].text = "Ship Friday".into();
        doc.notes = Some(Notes {
            summary: vec![NoteItem {
                text: "Private doubt".into(),
                sources: vec![doc.segments[0].id.clone()],
                evidence: vec![],
                origin: Default::default(),
            }],
            ..Default::default()
        });
        let mut output = vec![];
        for n in 0..25 {
            doc.id = format!("m{n}");
            append_speech(&doc, &mut output).unwrap();
            assert!(output
                .iter()
                .any(|p| p.document_id == doc.id && p.text.contains("Asha: Ship Friday")));
        }
        assert!(output
            .iter()
            .all(|p| !p.title.contains("Private") && !p.text.contains("Private")));
        doc.source = Source::Dictation;
        assert!(append_speech(&doc, &mut output).is_err());
        doc.source = Source::Meeting;
        doc.segments.clear();
        assert!(append_speech(&doc, &mut output).is_err());
    }
    #[test]
    fn large_selection_reduces_bounded_pages_and_keeps_original_sources() {
        let mut progress = 0.;
        let mut pages = 0;
        let mut seen = 0;
        let mut final_count = 0;
        let mut stream = Reduction::new(|input: Vec<Value>, partial, offset, end| {
            assert_eq!(offset, progress);
            assert!(end >= offset && end <= 1.);
            progress = end;
            if !partial {
                final_count += 1;
            }
            let mut ids = vec![];
            if input[0]["source_ids"].is_array() {
                assert!(input.len() <= FAN_IN);
                for line in &input {
                    ids.extend(line["source_ids"].as_array().unwrap().iter().cloned());
                }
            } else {
                assert!(input.len() <= PAGE_ITEMS);
                assert!(
                    input
                        .iter()
                        .map(|p| p["text"].as_str().unwrap().len())
                        .sum::<usize>()
                        <= PAGE_BYTES
                );
                pages += 1;
                seen += input.len();
                ids.extend(input.iter().map(|line| line["id"].clone()));
            }
            Ok(json!({"answer":"Facts", "citations":[ids.first(),ids.last(),"p999999"]}))
        });
        let mut doc = document();
        doc.segments.truncate(1);
        doc.segments[0].text = "Pilot ".repeat(200);
        for i in 0..2500 {
            doc.id = format!("m{i}");
            visit(&doc, None, |p, _| stream.add(p, (i + 1) as f64 / 2500.)).unwrap();
        }
        let answer = stream.finish().unwrap();
        assert_eq!(progress, 1.);
        assert_eq!(seen, 2500);
        assert!(pages > 64);
        assert_eq!(final_count, 1);
        assert_eq!(answer.sources.len(), 2);
        assert_eq!(answer.sources[0].document_id, "m0");
        assert_eq!(answer.sources[1].document_id, "m2499");
        assert_eq!(answer.sources[1].id, "p2500");
        assert!(!answer.truncated);
    }

    #[test]
    fn large_pasted_turn_and_private_note_split_without_losing_unicode_or_timing() {
        let mut doc = document();
        doc.segments.truncate(1);
        doc.segments[0].speaker = None;
        doc.segments[0].text = "🎤foo".repeat(4100);
        let notes = "Équipe".repeat(2000);
        let mut output = vec![];
        append_private(&doc, &notes, &mut output).unwrap();
        assert!(output.iter().all(|p| p.text.len() <= 2000));
        let collect = |timed| {
            output
                .iter()
                .filter(|p| p.start.is_some() == timed)
                .map(|p| p.text.as_str())
                .collect::<String>()
        };
        assert_eq!(collect(true), doc.segments[0].text);
        assert_eq!(collect(false), notes);
        assert!(output
            .iter()
            .filter_map(|p| p.start)
            .all(|s| s == doc.segments[0].start));
    }

    #[test]
    fn live_retrieval_keeps_recent_lines_and_an_earlier_exact_match() {
        let live = LiveTranscript {
            document_id: "recording".into(),
            unavailable: false,
            behind: false,
            segments: (0..100)
                .map(|i| super::super::types::LiveSegment {
                    id: format!("{i}"),
                    source: LiveSource::Mic,
                    start: i as f64,
                    end: i as f64 + 1.,
                    text: if i == 1 {
                        "Launch in June".into()
                    } else {
                        "Unrelated".into()
                    },
                })
                .collect(),
        };
        let passages = live_passages(&live, "When is launch?");
        assert_eq!(passages.len(), 20);
        assert_eq!(passages[0].start, Some(1.));
        assert_eq!(passages.last().unwrap().start, Some(99.));
        assert!(passages
            .iter()
            .all(|p| p.document_id == "recording" && p.title == "Microphone"));
    }

    #[test]
    fn omitted_group_is_reported_and_cancel_stops_additional_jobs() {
        let mut calls = 0;
        let mut stream = Reduction::new(|_, _, _, _| {
            calls += 1;
            if calls == 1 {
                return Ok(json!({"answer":"Unsupported","citations":[]}));
            }
            bail!("Cancelled")
        });
        let mut source = sample().pop().unwrap();
        source.text = "x".repeat(2000);
        for i in 0..32 {
            stream.add(source.clone(), i as f64 / 32.).unwrap();
        }
        assert_eq!(stream.finish().unwrap_err().to_string(), "Cancelled");
        assert_eq!(calls, 2);
    }
}

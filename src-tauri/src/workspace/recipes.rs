//! The gallery and the worker use the same reviewed English instructions.
//! Only approved speech and explicitly supplied inputs may reach a draft.
use super::types::{AskSource, Document, Source};
use anyhow::{bail, Result};
use std::sync::OnceLock;

/// Both commands share one cancellation flag and child process slot.
pub fn acquire() -> Option<std::sync::MutexGuard<'static, ()>> {
    static GENERATION: std::sync::Mutex<()> = std::sync::Mutex::new(());
    GENERATION.try_lock().ok()
}

pub const WEEKLY: &str = "weekly_recap";
pub const WEEK: i64 = 7 * 24 * 3600;
pub const WEEKLY_LIMIT: usize = 100;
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

/// Build passages one meeting at a time, without loading a library of document
/// bodies into memory. Reject oversized jobs explicitly instead of truncating
/// their earliest or latest evidence.
pub fn append_speech(doc: &Document, out: &mut Vec<AskSource>) -> Result<()> {
    if matches!(doc.source, Source::Dictation) {
        bail!("Choose a meeting or import.");
    }
    let mut text = String::new();
    let mut start = 0.0;
    let before = out.len();
    let mut push = |text: &mut String, start: f64| -> Result<()> {
        if text.is_empty() {
            return Ok(());
        }
        if out.len() >= 2000 || text.len() > 12_000 {
            bail!("Too much speech for one request. Choose fewer meetings or shorten an oversized turn.");
        }
        out.push(AskSource {
            id: format!("p{}", out.len() + 1),
            document_id: doc.id.clone(),
            title: "Meeting".into(),
            created_at: doc.created_at,
            start: Some(start),
            text: std::mem::take(text),
        });
        Ok(())
    };
    for segment in &doc.segments {
        if segment.text.trim().is_empty() {
            continue;
        }
        if text.len() >= 600 {
            push(&mut text, start)?;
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
    push(&mut text, start)?;
    if out.len() == before {
        bail!("{}", super::RECIPE_EMPTY);
    }
    Ok(())
}

pub fn append_private(doc: &Document, notes: &str, out: &mut Vec<AskSource>) -> Result<()> {
    if matches!(doc.source, Source::Dictation) {
        bail!("Select meeting notes, not dictations.");
    }
    if !doc.segments.is_empty() {
        append_speech(doc, out)?;
    }
    let mut remaining = notes.trim().chars().peekable();
    while remaining.peek().is_some() {
        if out.len() >= 2000 {
            bail!("Too much material. Choose fewer meetings.");
        }
        out.push(AskSource {
            id: format!("p{}", out.len() + 1),
            document_id: doc.id.clone(),
            title: doc.title.clone(),
            created_at: doc.created_at,
            start: None,
            text: remaining.by_ref().take(1000).collect(),
        });
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::{
        store::tests_support::document,
        types::{NoteItem, Notes, Speaker},
    };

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
}

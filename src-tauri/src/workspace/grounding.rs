//! Conservative checks on consequential details before a generated item can
//! become part of a note. Rejected prose never enters the saved document.
use super::types::*;
use regex::Regex;
use std::{
    collections::{BTreeSet, HashMap},
    sync::LazyLock,
};

static NUMBER: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"[-+−]?[$₹€£]?[-+−]?[0-9]+(?:[.,:/-][0-9]+)*(?:%|\s*(?:lakhs?|crores?|million|billion|thousand|inr|usd|pm|am|kg|km|hours?|minutes?)\b)?"
).unwrap()
});
static DATE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|yesterday|january|february|march|april|may|june|july|august|september|october|november|december)\b"
).unwrap()
});
static NEGATIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"\b(?:cannot|never|no|not|pending|unapproved|unconfirmed|denied|rejected|prohibited)\b|n't\b"
).unwrap()
});
static CONDITIONAL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"\b(?:if|unless|conditional|only after|depends on|subject to|provided that|contingent|pending|requires?|without)\b"
).unwrap()
});
static COMMITMENT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"\b(?:agreed|decided|approved|will|committed|confirmed|signed|finalized|scheduled|accepted|authorized|completed)\b"
).unwrap()
});
static TENTATIVE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r"\b(?:suggest|suggested|suggestion|maybe|could|might|propose|proposed|consider|possibly)\b"
).unwrap()
});

fn clean(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .replace('’', "'")
        .replace('−', "-")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn exact_line(s: &str) -> String {
    clean(s)
        .trim_start_matches(['-', '*', '•', ' '])
        .trim_end_matches(['.', '!', ' '])
        .to_owned()
}

fn supported(text: &str, source: &str, decision: bool) -> bool {
    if text.trim().is_empty() || source.trim().is_empty() {
        return false;
    }
    for pattern in [&*NUMBER, &*DATE] {
        if pattern.find_iter(text).any(|detail| {
            !pattern
                .find_iter(source)
                .any(|d| d.as_str() == detail.as_str())
        }) {
            return false;
        }
    }
    // A plain summary can reverse a fact without using a commitment verb.
    if NEGATIVE.is_match(source) != NEGATIVE.is_match(text) {
        return false;
    }
    if decision || COMMITMENT.is_match(text) {
        if CONDITIONAL.is_match(source) && !CONDITIONAL.is_match(text) && !NEGATIVE.is_match(text) {
            return false;
        }
        if TENTATIVE.is_match(source) && !COMMITMENT.is_match(source) && !TENTATIVE.is_match(text) {
            return false;
        }
    }
    true
}

pub(super) fn screen(doc: &Document, notes: &mut Notes, writing: &str) -> BTreeSet<String> {
    let mut review = BTreeSet::new();
    let lines: HashMap<_, _> = doc.segments.iter().map(|s| (s.id.as_str(), s)).collect();
    let private = writing
        .lines()
        .map(exact_line)
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>();
    let mut accept = |text: &str,
                      sources: &[String],
                      origin: NoteOrigin,
                      decision: bool,
                      owner: Option<&str>,
                      due: Option<&str>| {
        let mut source = String::new();
        let mut eligible = true;
        for id in sources {
            let Some(line) = lines.get(id.as_str()) else {
                return false;
            };
            if line.text.contains(super::hinglish::REVIEW) || line.original_text == "[Redacted]" {
                eligible = false;
                continue;
            }
            source.push(' ');
            source.push_str(&line.text);
            if let Some(speaker) = doc
                .speakers
                .iter()
                .find(|s| Some(&s.id) == line.speaker.as_ref())
            {
                source.push(' ');
                source.push_str(&speaker.name);
            }
        }
        let validated = if origin == NoteOrigin::User {
            if !private.contains(&exact_line(text)) {
                false
            } else {
                // A private bullet cannot acquire an uncited owner or deadline.
                [owner, due]
                    .into_iter()
                    .flatten()
                    .all(|v| clean(text).contains(&clean(v)))
            }
        } else {
            let source = clean(&source);
            let claim = clean(text);
            supported(&claim, &source, decision)
                && [owner, due].into_iter().flatten().all(|v| {
                    let v = clean(v);
                    !v.is_empty()
                        && source.match_indices(&v).any(|(i, _)| {
                            !source[..i].ends_with(char::is_alphanumeric)
                                && !source[i + v.len()..].starts_with(char::is_alphanumeric)
                        })
                        && supported(&v, &source, false)
                })
        };
        if !validated && eligible {
            for id in sources {
                review.insert(id.clone());
            }
        }
        eligible && validated
    };
    notes
        .summary
        .retain(|i| accept(&i.text, &i.sources, i.origin, false, None, None));
    notes
        .decisions
        .retain(|i| accept(&i.text, &i.sources, i.origin, true, None, None));
    for section in &mut notes.sections {
        section
            .items
            .retain(|i| accept(&i.text, &i.sources, i.origin, false, None, None));
    }
    notes.actions.retain(|i| {
        accept(
            &i.text,
            &i.sources,
            i.origin,
            true,
            i.owner.as_deref(),
            i.due.as_deref(),
        )
    });
    review
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn summaries_cannot_reverse_negation() {
        let positive = "the budget is final";
        let negative = "the budget is not final";
        assert!(!supported(positive, negative, false));
        assert!(!supported(negative, positive, false));
        assert!(supported(negative, negative, false));
    }

    #[test]
    fn signed_amounts_conditions_and_commitments_are_not_interchangeable() {
        for (claim, source) in [
            ("budget 300", "budget -300"),
            ("at 5:12", "on 5/12"),
            ("pay 5 lakh", "pay 5 crore"),
            ("budget approved", "budget not approved"),
            (
                "pilot confirmed monday",
                "pilot monday if security approves",
            ),
            ("ship friday", "we could ship friday"),
            ("launch friday", "launch monday"),
        ] {
            assert!(!supported(claim, source, true), "{claim}");
        }
        assert!(supported(
            "pilot monday pending approval",
            "pilot monday pending approval",
            true
        ));
        assert!(supported(
            "budget not approved",
            "it hasn't been approved",
            true
        ));
    }
    #[test]
    fn isolate_only_suspect_items_and_require_real_private_writing() {
        let doc = super::super::store::tests_support::document();
        let mut notes: Notes = serde_json::from_value(serde_json::json!({
            "transcript_revision":0,"summary":[
               {"text":"Ship Friday","sources":["s0"]},
               {"text":"I made this up","sources":[],"origin":"user"},
               {"text":"Ask finance","sources":[],"origin":"user"}],
            "decisions":[{"text":"Ship Monday","sources":["s0"]}],
            "actions":[{"text":"Ship","owner":"Alice","due":"Friday","sources":["s0"],"done":false}]
        }))
        .unwrap();
        let review = screen(&doc, &mut notes, "- Ask finance");
        assert_eq!(review.len(), 1);
        assert_eq!(notes.summary.len(), 2);
        assert!(notes.actions.is_empty() && notes.decisions.is_empty());
    }
}

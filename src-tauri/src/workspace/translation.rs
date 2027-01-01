//! Independent checks on the output of any installed translation worker.
//! Keep source strings in memory and release them before persisting the job.
use super::grounding::NUMBER;
use regex::Regex;
use std::sync::LazyLock;

static NEGATION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(?:no|never|not|cannot|nahi|nahin|नहीं|नही|मत|नॉट|pending|unable|unapproved|unconfirmed|unavailable|denied|rejected|prohibited|forbidden)\b|n't\b").unwrap()
});
static CONDITION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(?:if|unless|only after|provided that|subject to|depends on|conditional|contingent|requires?|agar|tabhi|अगर|यदि|तभी|बशर्ते)\b").unwrap()
});
static FUTURE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\b(?:will|won't|shall|going to|karenge|karunga|karungi|bhejunga|bhejungi|bhejenge|करेंगे|करूंगा|करूँगा|करूंगी|करूँगी|भेजेंगे|भेजूंगा|भेजूँगा|भेजूंगी|भेजूँगी|विल)\b|'ll\b").unwrap()
});
static ANCHOR: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\b[A-Z][a-zA-Z'-]+\b").unwrap());
static LATIN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9'’,.?!:()$₹%/+& -]+$").unwrap());
static ROMAN_HINDI: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i)\b(?:hai|hain|nahi|nahin|kya|aur|lekin|kar|karo|kal|karenge|hum|woh|ko|ka|ke|ki|se|par",
        r"|bina|karna|hoga|tha|thi|mat|abhi|tak|bhi|agar|tabhi|bhejna|bhejo|bhejunga|bhejungi|bhejenge",
        r"|mujhe|chahiye|hua|hogi|theek|aaj|humein|karunga|karungi|ji)\b",
    )).unwrap()
});
static ENGLISH: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(concat!(
        r"(?i)^(?:yes|no|okay|thanks|thank you|agreed)[.?!]?$",
        r"|^(?:[a-z][a-z0-9'’.-]* +){1,7}(?:can(?:not|['’]t)?|will|won['’]t|must|should|have|has|are|was",
        r"|were|is|do|did|don['’]t|would|needs?) +[a-z0-9$₹]",
    )).unwrap()
});

/// Avoid a translation round trip for clear English. Any mixed-script or
/// ambiguous input still goes to the installed translator for the full turn.
pub(super) fn clear_english(line: &str) -> bool {
    LATIN.is_match(line) && ENGLISH.is_match(line) && !ROMAN_HINDI.is_match(line)
}

pub(super) fn unresolved(line: &str) -> bool {
    crate::audio_toolkit::text::needs_english_review(line)
        || ROMAN_HINDI.find_iter(line).nth(1).is_some()
}

fn normalized(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '०'..='९' => (b'0' + (c as u32 - '०' as u32) as u8) as char,
            '’' => '\'',
            '−' => '-',
            _ => c,
        })
        .collect::<String>()
        .to_lowercase()
        .replace("not only", "only")
}

fn quantities(text: &str) -> Vec<String> {
    NUMBER
        .find_iter(text)
        .map(|m| m.as_str().split_whitespace().collect())
        .collect()
}

/// Check Latin owner anchors relative to ordered amounts. This cannot establish
/// ownership in all grammar or transliterations, so independent review remains
/// necessary when qualifying a new model.
fn anchored_names(names: &[String], text: &str) -> Vec<(usize, String)> {
    let mut anchors = Vec::new();
    for (index, span) in NUMBER.split(text).enumerate() {
        for word in span.split(|c: char| !c.is_ascii_alphabetic() && c != '-' && c != '\'') {
            if names.iter().any(|name| name == word) {
                anchors.push((index, word.to_owned()));
            }
        }
    }
    anchors
}

// Compare ordered weekdays only where the recognizer supplied an explicit
// day. Relative Hindi dates such as "kal" require context.
fn weekdays(line: &str) -> Vec<u8> {
    line.split(|c: char| !c.is_alphabetic() && !matches!(c, '\u{0900}'..='\u{0963}'))
        .filter_map(|word| {
            Some(match word {
                "monday" | "सोमवार" | "मंडे" => 1,
                "tuesday" | "मंगलवार" | "ट्यूजडे" => 2,
                "wednesday" | "बुधवार" => 3,
                "thursday" | "गुरुवार" | "बृहस्पतिवार" => 4,
                "friday" | "शुक्रवार" | "फ्राइडे" | "फ्राईडे" => {
                    5
                }
                "saturday" | "शनिवार" => 6,
                "sunday" | "रविवार" | "संडे" => 7,
                _ => return None,
            })
        })
        .collect()
}

pub(super) fn consistent(original: &str, english: &str) -> bool {
    let source = normalized(original);
    let target = normalized(english);
    if source.trim().is_empty() || target.trim().is_empty() {
        return false;
    }
    if source == target {
        return true;
    }
    let days = weekdays(&source);
    // A negative decision followed by a future commitment can collapse
    // into one negative clause while still preserving all the keywords.
    if (!days.is_empty() && days != weekdays(&target))
        || (NEGATION.is_match(&source)
            && FUTURE.find_iter(&source).count() > FUTURE.find_iter(&target).count())
        || NEGATION.find_iter(&source).count() != NEGATION.find_iter(&target).count()
        || (CONDITION.is_match(&source) && !CONDITION.is_match(&target))
        || (FUTURE.is_match(&source) && !FUTURE.is_match(&target))
    {
        return false;
    }
    let amounts = quantities(&source);
    if amounts != quantities(&target) {
        return false;
    }
    if amounts.len() >= 2 {
        let names: Vec<_> = ANCHOR
            .find_iter(original)
            .map(|m| m.as_str().to_ascii_lowercase())
            .filter(|name| {
                !matches!(
                    name.as_str(),
                    "the" | "inr" | "usd" | "on" | "to" | "and" | "at" | "for"
                )
            })
            .collect();
        if names.len() >= 2 && anchored_names(&names, &source) != anchored_names(&names, &target) {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_unambiguous_english_turns_can_skip_translation() {
        for text in [
            "Budget review is on Friday.",
            "No.",
            "Mira will send ₹300.",
            "We can’t sign.",
        ] {
            assert!(clear_english(text), "{text}");
        }
        for text in [
            "We will launch kal",
            "We will wait. योजना",
            "We will sign agar approved.",
            "आई विल send it.",
            "Launch",
            "",
        ] {
            assert!(!clear_english(text), "{text}");
        }
        assert!(unresolved("Agar approved, tabhi start."));
        assert!(!unresolved("Check with Kal."));
    }

    #[test]
    fn keep_weekdays_and_distinct_negative_and_positive_commitments() {
        assert!(!consistent(
            "Tribe को launch नहीं करेंगे Monday को testing के बाद करेंगे",
            "Tribe will not be launched after testing on Monday."
        ));
        assert!(!consistent(
            "Friday को नहीं Monday को",
            "Not on Monday, on Friday."
        ));
        assert!(!consistent("शुक्रवार को भेजेंगे", "We will send it on Thursday."));
        assert!(consistent(
            "शुक्रवार को launch नहीं करेंगे Monday को करेंगे",
            "We won’t launch on Friday. We’ll do it on Monday."
        ));
        assert!(consistent(
            "मीरा कल report भेजेगी",
            "Mira will send the report tomorrow"
        ));
    }

    #[test]
    fn local_guard_rejects_swaps_negations_and_promises_even_on_older_workers() {
        let amounts = "Mira को ₹३०० और Dev को ₹१००";
        assert!(consistent(amounts, "Mira gets ₹300 and Dev gets ₹100"));
        assert!(consistent(
            "Budget approve नहीं हुआ",
            "The budget is pending."
        ));
        assert!(consistent("मैं भेजूँगी", "I am going to send it."));
        for (original, translated) in [
            (amounts, "Dev gets ₹300 and Mira gets ₹100"),
            (amounts, "Mira gets ₹100 and Dev gets ₹300"),
            ("Meet on 5/12", "Meet at 5:12"),
            ("Total 3 lakh", "Total 3 crore"),
            ("Approval मिला", "Approval was not received."),
            ("Approved nahi hua", "Approved"),
            ("अगर approved, pilot शुरू करेंगे", "We will start the pilot."),
            ("मैं भेजूँगी", "I sent it."),
            ("", "Invented"),
        ] {
            assert!(!consistent(original, translated), "{translated}");
        }
    }
}

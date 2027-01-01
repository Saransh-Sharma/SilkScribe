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
    Regex::new(r"\b(?:will|won't|shall|going to|karenge|karunga|karungi|bhejunga|bhejungi|bhejenge|करेंगे|करेगी|करेगा|करेंगी|होगी|होगा|भेजेगा|भेजेगी|भेजेंगी|करूंगा|करूँगा|करूंगी|करूँगी|भेजेंगे|भेजूंगा|भेजूँगा|भेजूंगी|भेजूँगी|विल)\b|'ll\b").unwrap()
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
    LATIN.is_match(line)
        && !ROMAN_HINDI.is_match(line)
        && (ENGLISH.is_match(line) || english_phrase(line))
}

// A turn boundary can leave a short English phrase without a finite verb.
// Translating it as Hindi commonly rewrites the name or invents a predicate.
// Restrict this shortcut to clear English function-word pairs.
fn english_phrase(line: &str) -> bool {
    static FRAME: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)\b(?:in the|on the|of the|for the|to the|from the|with the|going to|have to|this is|that is|there is|there are|thank you|i think|i mean|we need|you know|because of)\b"
    ).unwrap()
    });
    line.split_whitespace().count() <= 12
        && FRAME.is_match(line)
        && !line.split_whitespace().any(|word| {
            matches!(
                word.trim_end_matches(['.', ',', '?', '!'])
                    .to_ascii_lowercase()
                    .as_str(),
                "na" | "ho"
                    | "toh"
                    | "jo"
                    | "kaise"
                    | "mein"
                    | "main"
                    | "mai"
                    | "ye"
                    | "yeh"
                    | "tha"
                    | "mujhe"
                    | "bhi"
                    | "vo"
                    | "liye"
                    | "kaha"
                    | "kyun"
                    | "kuch"
                    | "bolo"
                    | "de"
                    | "haan"
                    | "karo"
                    | "tum"
                    | "aap"
            )
        })
}

// Correct whole phonetic function words only inside otherwise English
// sentences. A Hindi token, case ending or a mixed-script word vetoes it.
pub(super) fn english_sentence(line: &str) -> Option<String> {
    if line.is_ascii() || line.split_whitespace().count() < 5 {
        return None;
    }
    let mut latin = 0;
    let mut out = Vec::new();
    for word in line.split_whitespace() {
        out.push(match word {
            "द" => "the",
            "विल" => "will",
            "दैट" => "that",
            "वी" => "we",
            s if s.is_ascii() => {
                latin += 1;
                s
            }
            _ => return None,
        });
    }
    if latin * 4 < out.len() * 3 {
        return None;
    }
    let mut result = out.join(" ");
    if !clear_english(&result) {
        return None;
    }
    result[0..1].make_ascii_uppercase();
    Some(result)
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

// Compare ordered weekdays across English, Hindi and phonetic spellings.
const DAYS: [&str; 7] = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
    "Sunday",
];

pub(super) fn weekday(word: &str) -> Option<&'static str> {
    let word = word.trim_matches(['.', ',', '?', '!', '।']);
    let index = match word {
        "सोमवार" | "मंडे" => 0,
        "मंगलवार" | "ट्यूजडे" | "ट्यूसडे" => 1,
        "बुधवार" | "वेडनसडे" | "वेंसडे" => 2,
        "गुरुवार" | "बृहस्पतिवार" | "थर्सडे" => 3,
        "शुक्रवार" | "फ्राइडे" | "फ्राईडे" => 4,
        "शनिवार" | "सैटरडे" => 5,
        "रविवार" | "संडे" => 6,
        _ => return DAYS.into_iter().find(|d| d.eq_ignore_ascii_case(word)),
    };
    Some(DAYS[index])
}

fn weekdays(line: &str) -> Vec<&'static str> {
    line.split(|c: char| !c.is_alphabetic() && !matches!(c, '\u{0900}'..='\u{0963}'))
        .filter_map(weekday)
        .collect()
}

// Flex usually emits unpunctuated text. Keep conditions and subordinate
// phrases together. Require a finite predicate and a new time anchor before
// separating adjacent decisions. This is independent of speaker timing.
fn finite_verb(word: &str) -> bool {
    matches!(
        word,
        "करेंगे"
            | "करेंगी"
            | "करेगा"
            | "करेगी"
            | "है"
            | "हैं"
            | "होगा"
            | "होगी"
            | "भेजेंगे"
            | "भेजेगी"
            | "भेजेगा"
            | "था"
            | "थी"
            | "करो"
            | "करूँगी"
            | "करूँगा"
            | "करूंगा"
            | "करूंगी"
    )
}

pub(super) fn clauses(line: &str) -> Vec<&str> {
    let mut result = Vec::new();
    let mut start = 0;
    let mut previous = "";
    let mut remaining = line;
    let conditional = CONDITION.is_match(line);
    for word in line.split_whitespace() {
        remaining = remaining.trim_start();
        let at = line.len() - remaining.len();
        if previous.ends_with('।')
            || (!conditional
                && finite_verb(previous.trim_end_matches(['.', '?', '!']))
                && (weekday(word).is_some() || matches!(word, "आज" | "कल" | "अभी")))
        {
            result.push(line[start..at].trim());
            start = at;
        }
        previous = word;
        remaining = &remaining[word.len()..];
    }
    result.push(line[start..].trim());
    result
}

// Mark the exact Latin subject only where a Hindi verb or case marker
// identifies the role. Quoting helps MT distinguish a name from a pronoun.
fn subject(line: &str) -> Option<&str> {
    let mut words = line.split_whitespace();
    let name = words.next()?;
    if !name.starts_with(|c: char| c.is_ascii_uppercase())
        || !name.chars().all(|c| c.is_ascii_alphabetic())
        || name.len() < 2
        || weekday(name).is_some()
        || line.contains('"')
    {
        return None;
    }
    let next = words.next()?;
    if matches!(next, "को" | "का" | "के" | "की") {
        return None;
    }
    let predicate = line
        .split_whitespace()
        .next_back()?
        .trim_end_matches(['।', '.']);
    (next == "ने" || matches!(predicate, "करेगी" | "करेगा" | "भेजेगी" | "भेजेगा")).then_some(name)
}

// Normalize only complete tokens. Keep source names, units, tense and word
// order. A danda helps the installed translator distinguish a finished
// Hindi sentence from a fragment, especially for negative future clauses.
pub(super) fn prepare(line: &str) -> String {
    if !line.contains(|c| ('\u{0900}'..='\u{097f}').contains(&c)) {
        return line.to_owned();
    }
    let subject = subject(line);
    let mut words = line.split_whitespace().peekable();
    let mut out = String::new();
    while let Some(word) = words.next() {
        if !out.is_empty() {
            out.push(' ');
        } else if subject == Some(word) {
            out.push('"');
            out.push_str(word);
            out.push('"');
            continue;
        }
        let bare = word.trim_end_matches(['।', '.', ',', '?', '!']);
        let normal = if let Some(day) = weekday(bare) {
            day
        } else if matches!(words.peek(), Some(&"बजे" | &"बजे।")) {
            match bare {
                "एक" => "1",
                "दो" => "2",
                "तीन" => "3",
                "चार" => "4",
                "पाँच" | "पांच" => "5",
                "छह" | "छः" => "6",
                "सात" => "7",
                "आठ" => "8",
                "नौ" => "9",
                "दस" => "10",
                "ग्यारह" => "11",
                "बारह" => "12",
                _ => bare,
            }
        } else {
            match bare {
                "अप्रूव" | "अप्रुव" => "approve",
                "अप्रूवल" => "approval",
                "अप्रूव्ड" => "approved",
                "कन्फर्म" | "कंफर्म" => "confirm",
                "लॉन्च" | "लांच" => "launch",
                "टेस्टिंग" => "testing",
                "डिप्लॉय" | "डिप्लोय" => "deploy",
                "रिव्यू" => "review",
                "इनवॉइस" | "इनवॉइस़" => "invoice",
                "पेमेंट" => "payment",
                "रिपोर्ट" => "report",
                "बजट" => "budget",
                _ => bare,
            }
        };
        out.push_str(normal);
        out.push_str(&word[bare.len()..]);
    }
    if out.split_whitespace().next_back().is_some_and(finite_verb) {
        out.push('।');
    }
    out
}

// Strip only a quote pair we supplied. An actor moved into an object
// position or omitted altogether is not an acceptable translation.
pub(super) fn restore_subject(original: &str, translated: &str) -> Option<String> {
    // A simple singular third-person promise carries an explicit gender
    // ending. Correct a swapped pronoun only for this unambiguous pattern.
    if original.starts_with("वह ")
        && original
            .split_whitespace()
            .filter(|w| finite_verb(w.trim_end_matches(['।', '.'])))
            .count()
            == 1
        && !original.contains(" और ")
        && !original.contains(" कि ")
    {
        let verb = original
            .trim_end_matches(['।', '.'])
            .split_whitespace()
            .next_back()?;
        let correction = match verb {
            "करेगी" | "भेजेगी" => translated
                .strip_prefix("He will ")
                .map(|rest| format!("She will {rest}")),
            "करेगा" | "भेजेगा" => translated
                .strip_prefix("She will ")
                .map(|rest| format!("He will {rest}")),
            _ => None,
        };
        if correction.is_some() {
            return correction;
        }
    }
    let Some(name) = subject(original) else {
        return Some(translated.to_string());
    };
    let result = translated
        .strip_prefix(&format!("\"{name}\""))
        .or_else(|| translated.strip_prefix(name))?;
    if !result.starts_with([' ', '\'', '’']) {
        return None;
    }
    Some(format!("{name}{result}"))
}

fn condition_actor_kept(source: &[&str], target: &str) -> bool {
    // In "agar X ne ... tabhi ...", X is the actor of the condition.
    // Refuse translations that instead put X in charge of the outcome.
    if let ["अगर" | "यदि", actor, "ने", ..] = source {
        if actor.chars().all(|c| c.is_ascii_alphabetic()) {
            let words = target
                .split(|c: char| !c.is_alphabetic())
                .filter(|w| !w.is_empty())
                .collect::<Vec<_>>();
            let Some(index) = words.iter().position(|w| *w == "if") else {
                return false;
            };
            return words[index + 1..].iter().take(3).any(|w| w == actor);
        }
    }
    true
}

static APPROVAL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(?:approv(?:e[ds]?|al|ing)|unapproved|मंजू[रऱ]|मंज़ूर)\b").unwrap());
static ORDINAL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b[0-9]+(?:st|nd|rd|th)\b").unwrap());

pub(super) fn conditional_ordinal(line: &str) -> bool {
    CONDITION.is_match(line)
        && ORDINAL.is_match(line)
        && line.chars().any(|c| ('\u{0900}'..='\u{097f}').contains(&c))
}

static TIMING: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(?:before|after|पहले|बाद)\b").unwrap());

pub(super) fn consistent(original: &str, english: &str) -> bool {
    let source = normalized(original);
    let target = normalized(english);
    if source.trim().is_empty() || target.trim().is_empty() {
        return false;
    }
    if source == target {
        return true;
    }
    let src = |word: &str| {
        source
            .split_whitespace()
            .any(|w| w.trim_end_matches(['।', '.', '?', '!', ',']) == word)
    };
    let dst = |word: &str| {
        target
            .split(|c: char| !c.is_alphabetic())
            .any(|w| w == word)
    };
    let future = FUTURE.is_match(&source);
    let source_words: Vec<_> = source.split_whitespace().collect();
    // A weekday followed immediately by an ambiguous relative date can
    // also be a misheard person's name. Do not infer an owner from it.
    if source_words
        .windows(2)
        .any(|p| weekday(p[0]).is_some() && matches!(p[1], "कल" | "आज"))
    {
        return false;
    }
    if let Some(name) = original.split_whitespace().next() {
        let name = name.trim_matches('"');
        if matches!(source_words.get(1), Some(&"ने" | &"कल" | &"को" | &"आज"))
            && ANCHOR.is_match(name)
            && weekday(name).is_none()
            && !dst(&name.to_ascii_lowercase())
        {
            return false;
        }
    }
    // A negative decision followed by a future commitment can collapse
    // into one negative clause while still preserving all the keywords.
    if !condition_actor_kept(&source_words, &target)
        || weekdays(&source) != weekdays(&target)
        || ORDINAL
            .find_iter(&source)
            .map(|m| m.as_str())
            .ne(ORDINAL.find_iter(&target).map(|m| m.as_str()))
        || (src("तभी") && !(dst("only") || dst("unless")))
        || (APPROVAL.is_match(&source) && !APPROVAL.is_match(&target) && !dst("pending"))
        || TIMING
            .find_iter(&source)
            .map(|m| matches!(m.as_str(), "after" | "बाद"))
            .ne(TIMING.find_iter(&target).map(|m| m.as_str() == "after"))
        || (src("आज") && !dst("today"))
        || (src("कल") && future && !dst("tomorrow"))
        || (src("हम") && future && !dst("we"))
        || (src("मेरा") && (src("करेगी") || src("भेजेगी")) && dst("my"))
        || (NEGATION.is_match(&source)
            && FUTURE.find_iter(&source).count() > FUTURE.find_iter(&target).count())
        || NEGATION.find_iter(&source).count() != NEGATION.find_iter(&target).count()
        || (CONDITION.is_match(&source) && !CONDITION.is_match(&target))
        || (future && !FUTURE.is_match(&target))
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
    fn prepare_does_not_invent_dates_names_or_change_substrings() {
        assert_eq!(
            prepare("बुधवार को हम deploy नहीं करेंगे"),
            "Wednesday को हम deploy नहीं करेंगे।"
        );
        assert_eq!(
            prepare("बजट अभी अप्रूव नहीं हुआ है"),
            "budget अभी approve नहीं हुआ है।"
        );
        assert_eq!(prepare("आज तीन बजे रिव्यू करेंगे"), "आज 3 बजे review करेंगे।");
        assert_eq!(prepare("तीन reports और अप्रूवल्स"), "तीन reports और अप्रूवल्स");
        assert_eq!(
            prepare("Neha invoice अप्रूव नहीं करेगी"),
            "\"Neha\" invoice approve नहीं करेगी।"
        );
        assert_eq!(
            restore_subject("Neha ने कहा", "\"Neha\" said").as_deref(),
            Some("Neha said")
        );
        assert!(restore_subject("Neha ने कहा", "I said").is_none());
        assert!(restore_subject("Neha ने कहा", "Nehal said").is_none());
        assert_eq!(clauses("अगर बारिश है Monday को नहीं करेंगे").len(), 1);
        assert_eq!(
            clauses("सोमवार को करेंगे   Tuesday को नहीं करेंगे"),
            ["सोमवार को करेंगे", "Tuesday को नहीं करेंगे"]
        );
    }

    #[test]
    fn preserve_today_owners_conditions_and_ordering() {
        let conditional = "अगर client ने confirm किया तभी release करेंगे।";
        assert!(consistent(
            conditional,
            "We will release only if the client confirms."
        ));
        assert!(!consistent(
            conditional,
            "The client will release only if confirmed."
        ));
        for (source, target) in [
            ("आज 3 बजे review करेंगे।", "We will review at 3 tomorrow."),
            (
                "budget अभी approve नहीं हुआ है।",
                "The budget isn't unfavourable yet.",
            ),
            ("हम Tuesday को deploy करेंगे।", "They will deploy on Tuesday."),
            (
                "Testing के बाद launch करेंगे।",
                "We will launch before testing.",
            ),
            ("कल report भेजेगी।", "She will send the report today."),
            ("Neha कल report भेजेगी।", "My report will be sent tomorrow."),
            (
                "Sunday कल report भेजेगा।",
                "He will send it tomorrow on Sunday.",
            ),
            ("केवल report भेजेगा।", "He will send the report on Friday."),
        ] {
            assert!(!consistent(source, target), "{target}");
        }
        assert!(consistent(
            "विकल्प पर काम करेंगे।",
            "We will work on the option."
        ));
    }
    #[test]
    fn phonetic_articles_do_not_rewrite_a_whole_english_sentence() {
        assert_eq!(
            english_sentence("द team will meet in the office tomorrow").as_deref(),
            Some("The team will meet in the office tomorrow")
        );
        assert!(english_sentence("द team will meet in the office कल").is_none());
        assert!(english_sentence("द team will meet kal in the office").is_none());
        assert!(english_sentence("वी विल join").is_none());
        assert!(!clear_english("in the park mein"));
        assert!(!clear_english("in the park है"));
        assert!(clear_english("at the back of the park"));
    }

    #[test]
    fn a_schedule_preserves_the_actor_date_order_and_conditional_force() {
        assert!(!consistent(
            "Sunday आज client को email भेजेगा।",
            "I will email the client today on Sunday."
        ));
        assert!(consistent("आज Friday है", "Today is Friday."));
        assert!(consistent("हम 3rd floor पर हैं", "We are on the 3rd floor."));
        assert!(!consistent("हम 3rd floor पर हैं", "We are on 3 floors."));
        assert!(!consistent(
            "अगर client ने confirm किया तभी भेजेंगे।",
            "We will send if the client confirms."
        ));
        assert_eq!(
            restore_subject("वह कल design भेजेगी", "He will send the design tomorrow.").as_deref(),
            Some("She will send the design tomorrow.")
        );
        assert_eq!(
            restore_subject(
                "वह माया को design भेजेगा",
                "She will send the design to Maya."
            )
            .as_deref(),
            Some("He will send the design to Maya.")
        );
        assert_eq!(
            restore_subject("वह कहती है कि वह भेजेगा", "She will ask him.").as_deref(),
            Some("She will ask him.")
        );
    }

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

use crate::dictionary::word_key;
use once_cell::sync::Lazy;
use regex::Regex;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use strsim::levenshtein;

// Match by UTF-8 byte ranges. Whitespace between spans can be part of a
// phrase, but punctuation between sentences can never join two phrases.
static TOKEN: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"[#@]?[\w]+(?:['’.&/-][\w]+)*(?:\+\+|#|\+)?").unwrap());

fn spans(text: &str) -> Vec<regex::Match<'_>> {
    TOKEN.find_iter(text).collect()
}

/// Some decoders fill their entire token budget on a fragment of room
/// noise. Check *model output* only, before spellings, snippets and edits.
/// Allow a short burst, abbreviations and imprecise timestamp boundaries.
pub(crate) fn implausible_speech(text: &str, seconds: f64) -> bool {
    let duration = seconds.max(0.);
    if text.chars().count() as f64 > 120. + (duration * 60.).ceil() {
        return true;
    }
    let lower = text.to_lowercase();
    let words = spans(&lower);
    if words.len() as f64 > 8. + (duration * 8.).ceil() {
        return true;
    }
    // Compare adjacent runs, ignoring differences in case and punctuation.
    // This catches a single repeated word and cycles of several words while
    // preserving ordinary hesitations, repeated names and short corrections.
    for period in 1..=12.min(words.len() / 5) {
        let mut matched = 0;
        for (a, b) in words.iter().zip(&words[period..]) {
            if a.as_str() != b.as_str() {
                matched = 0;
                continue;
            }
            matched += 1;
            let run = matched + period;
            // A decoder may recover and finish a plausible sentence on
            // either side of a loop. Require eight cycles and a large share
            // of the passage before interrupting that surrounding speech.
            let embedded_loop = period > 1 && run >= 8 * period && run * 3 >= words.len();
            if matched >= (4 * period).max(9)
                && (run >= 24 || run * 2 >= words.len() || embedded_loop)
            {
                return true;
            }
        }
    }
    false
}

#[test]
fn reject_decoder_cycles_but_keep_replies_numbers_and_spoken_revisions() {
    assert!(implausible_speech(&"Wind. WIND, ".repeat(55), 0.27));
    assert!(implausible_speech(&"कल हम बात करेंगे। ".repeat(10), 14.));
    assert!(implausible_speech(&"tick ".repeat(15), 10.));
    let sentence = |count| {
        format!(
        "We need a map of the site and the schedule before we plan the trip. {} Please call the team at the office when you have a minute to discuss it.",
        "Next week, ".repeat(count)
    )
    };
    assert!(implausible_speech(&sentence(9), 13.));
    assert!(!implausible_speech(&sentence(3), 13.));
    assert!(implausible_speech(
        "one two three four five six seven eight nine ten eleven twelve",
        0.25
    ));
    for text in [
        "No, no, no.",
        "Monday, sorry, Tuesday.",
        "We won't launch on Friday.",
        "हाँ हाँ ठीक है",
        "one two one two one two",
    ] {
        assert!(!implausible_speech(text, 0.5));
    }
}

fn can_join(text: &str, from: usize, to: usize) -> bool {
    text[from..to].chars().all(|c| c == ' ' || c == '\t')
}

#[derive(Default)]
struct Vocabulary {
    words: Vec<String>,
    aliases: Vec<(String, String)>,
    heard: HashMap<String, Option<usize>>,
    // None marks a collision. There is no safe spelling to guess.
    compact: HashMap<String, Option<usize>>,
    exact: HashMap<String, usize>,
    near: HashMap<(u8, usize), Vec<usize>>,
    keys: Vec<String>,
    longest: usize,
}

fn reserved(word: &str) -> bool {
    matches!(
        word,
        "no" | "not"
            | "never"
            | "without"
            | "unless"
            | "until"
            | "don't"
            | "cannot"
            | "nahi"
            | "nahin"
            | "monday"
            | "tuesday"
            | "wednesday"
            | "thursday"
            | "friday"
            | "saturday"
            | "sunday"
            | "january"
            | "february"
            | "march"
            | "april"
            | "may"
            | "june"
            | "july"
            | "august"
            | "september"
            | "october"
            | "november"
            | "december"
    )
}

impl Vocabulary {
    fn new(words: &[String], aliases: &[(String, String)]) -> Self {
        let mut vocab = Self {
            words: words.to_vec(),
            aliases: aliases.to_vec(),
            ..Default::default()
        };
        for (id, word) in words.iter().enumerate() {
            let key = word_key(word);
            let compact = key.replace(' ', "");
            vocab.longest = vocab.longest.max(compact.len());
            vocab.exact.entry(key).or_insert(id);
            vocab
                .compact
                .entry(compact.clone())
                .and_modify(|v| *v = None)
                .or_insert(Some(id));
            if compact.len() >= 4
                && compact.bytes().all(|c| c.is_ascii_alphabetic())
                && !reserved(&compact)
            {
                vocab
                    .near
                    .entry((compact.as_bytes()[0], compact.len()))
                    .or_default()
                    .push(id);
            }
            vocab.keys.push(compact);
        }
        for (heard, written) in aliases {
            let key = word_key(heard);
            let target = word_key(written);
            let Some(&id) = vocab.exact.get(&target) else {
                continue;
            };
            // A confirmed spelling cannot override an exact active word.
            if vocab.exact.contains_key(&key)
                || target.split_whitespace().any(reserved)
                || (key != "may" && key.split_whitespace().any(reserved))
                || !key
                    .chars()
                    .chain(target.chars())
                    .all(|c| c.is_alphabetic() || c == ' ')
            {
                continue;
            }
            let source = key.replace(' ', "");
            let dest = target.replace(' ', "");
            let min = source.chars().count().min(dest.chars().count());
            if min < 3 || levenshtein(&source, &dest) > (min / 4).clamp(1, 2) {
                continue;
            }
            vocab.longest = vocab.longest.max(source.len());
            vocab
                .heard
                .entry(key)
                .and_modify(|v| *v = None)
                .or_insert(Some(id));
        }
        vocab
    }

    // A small bounded shortlist keeps fuzzy work independent of the number
    // of imported words. Never guess on a common prefix with too many hits.
    fn approximate(&self, key: &str, threshold: f64) -> Option<usize> {
        if !(4..=48).contains(&key.len())
            || !key.bytes().all(|c| c.is_ascii_alphabetic())
            || !threshold.is_finite()
            || threshold <= 0.0
            || reserved(key)
            || (threshold <= 0.25 && key.len() < 6)
        {
            return None;
        }
        let mut winner = None;
        let mut best = threshold.min(0.5);
        let mut next = f64::INFINITY;
        let mut candidates = 0;
        for n in key.len() - 2..=key.len() + 2 {
            let Some(list) = self.near.get(&(key.as_bytes()[0], n)) else {
                continue;
            };
            candidates += list.len();
            if candidates > 64 {
                return None;
            }
            for &id in list {
                let target = &self.keys[id];
                let distance = levenshtein(key, target);
                if distance > 2 {
                    continue;
                }
                let score = distance as f64 / n.max(key.len()) as f64;
                if score < best {
                    if winner.is_some() {
                        next = best;
                    }
                    winner = Some(id);
                    best = score;
                } else {
                    next = next.min(score);
                }
            }
        }
        if next - best < 0.06 {
            None
        } else {
            winner
        }
    }

    fn apply(&self, text: &str, threshold: f64, aliases: bool) -> String {
        let parts = spans(text);
        let keys: Vec<_> = parts.iter().map(|p| word_key(p.as_str())).collect();
        let mut out = String::with_capacity(text.len());
        let (mut pos, mut i) = (0, 0);
        while i < parts.len() {
            let mut exact = None;
            let mut approx = None;
            let mut compact = String::new();
            let mut phrase = String::new();
            for j in i..parts.len() {
                if j > i {
                    if !can_join(text, parts[j - 1].end(), parts[j].start())
                        || reserved(&keys[j])
                        || reserved(&keys[i])
                    {
                        break;
                    }
                    phrase.push(' ');
                }
                phrase.push_str(&keys[j]);
                compact.push_str(&keys[j]);
                if compact.len() > self.longest + 2 {
                    break;
                }
                if let Some(id) = self
                    .exact
                    .get(&phrase)
                    .copied()
                    .or_else(|| self.compact.get(&compact).copied().flatten())
                    .or_else(|| {
                        if !aliases || self.heard.is_empty() {
                            return None;
                        }
                        let id = self.heard.get(&phrase).copied().flatten()?;
                        // Short names and month homophones need a person cue,
                        // e.g. “email May”, never a date or a modal verb.
                        if compact.chars().count() < 5
                            && (i == 0
                                || !can_join(text, parts[i - 1].end(), parts[i].start())
                                || !matches!(
                                    keys[i - 1].as_str(),
                                    "email"
                                        | "call"
                                        | "ask"
                                        | "tell"
                                        | "contact"
                                        | "message"
                                        | "notify"
                                        | "cc"
                                )
                                || text[parts[j].end()..]
                                    .trim_start()
                                    .starts_with(char::is_numeric))
                        {
                            return None;
                        }
                        Some(id)
                    })
                {
                    exact = Some((j, id));
                } else if exact.is_none() && j - i < 3 && (j == i || keys[j].len() == 1) {
                    // Only allow a fuzzy join for a spelled letter (Charge B).
                    if let Some(id) = self.approximate(&compact, threshold) {
                        approx = Some((j, id));
                    }
                }
            }
            if let Some((j, id)) = exact.or(approx) {
                out.push_str(&text[pos..parts[i].start()]);
                let output = &self.words[id];
                // Preserve an explicitly spelled, all-caps multiword acronym.
                if exact.is_none() && j > i && parts[i].as_str().chars().all(char::is_uppercase) {
                    out.push_str(&output.to_uppercase());
                } else {
                    out.push_str(output);
                }
                pos = parts[j].end();
                i = j + 1;
            } else {
                i += 1;
            }
        }
        out.push_str(&text[pos..]);
        out
    }
}

static VOCABULARY: Lazy<Mutex<Option<Arc<Vocabulary>>>> = Lazy::new(|| Mutex::new(None));

/// The cache is immutable while a take uses it. Build outside the lock and
/// compare the actual snapshot to avoid ever applying stale words.
pub(crate) fn prepare_vocabulary(words: &[String], aliases: &[(String, String)]) {
    if !words.is_empty() {
        let _ = vocabulary(words, Some(aliases));
    }
}
fn vocabulary(words: &[String], aliases: Option<&[(String, String)]>) -> Arc<Vocabulary> {
    if let Some(v) = VOCABULARY
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .filter(|v| v.words == words && aliases.is_none_or(|a| v.aliases == a))
    {
        return Arc::clone(v);
    }
    let index = Arc::new(Vocabulary::new(words, aliases.unwrap_or_default()));
    *VOCABULARY.lock().unwrap_or_else(|e| e.into_inner()) = Some(index.clone());
    index
}

pub fn apply_custom_words(text: &str, words: &[String], threshold: f64) -> String {
    if words.is_empty() || text.is_empty() {
        return text.to_owned();
    }
    vocabulary(words, None).apply(text, threshold, false)
}

/// The same immutable index handles preferred spellings and approved
/// variants. Replacements are based only on the original input spans.
pub fn apply_spellings(text: &str, settings: &crate::settings::AppSettings) -> String {
    let words = &settings.custom_words;
    if words.is_empty() || text.is_empty() {
        return text.to_owned();
    }
    vocabulary(words, Some(&settings.word_aliases)).apply(
        text,
        settings.word_correction_threshold,
        true,
    )
}

pub fn needs_english_review(text: &str) -> bool {
    if text.contains("[Translation unclear. Check audio.]")
        || text
            .chars()
            .any(|c| ('\u{0900}'..='\u{097F}').contains(&c) && c.is_alphabetic())
    {
        return true;
    }
    let mut cues = 0;
    for part in spans(text) {
        match part.as_str().to_ascii_lowercase().as_str() {
            "nahi" | "nahin" => return true,
            "ka" | "ki" | "ko" | "aaj" | "kal" | "hai" | "hua" | "karna" | "karo" | "bhejo"
            | "bhejna" | "mat" | "hain" | "tha" | "hoga" | "kya" | "hum" | "mujhe" => cues += 1,
            _ => {}
        }
    }
    cues >= 2
}

/// Returns filler words appropriate for the given language code.
///
/// Some words like "um" and "ha" are real words in certain languages
/// (e.g., Portuguese "um" = "a/an", Spanish "ha" = "has"), so we only
/// include them as fillers for languages where they are truly fillers.
fn get_filler_words_for_language(lang: &str) -> &'static [&'static str] {
    let base_lang = lang.split(&['-', '_'][..]).next().unwrap_or(lang);

    match base_lang {
        "en" => &[
            "uh", "um", "uhm", "umm", "uhh", "uhhh", "hmm", "hm", "mmm", "ehh",
        ],
        "es" => &["ehm", "mmm", "hmm", "hm"],
        "pt" => &["ahm", "hmm", "mmm", "hm"],
        "fr" => &["euh", "hmm", "hm", "mmm"],
        "de" => &["äh", "ähm", "hmm", "hm", "mmm"],
        "it" => &["ehm", "hmm", "mmm", "hm"],
        "cs" => &["ehm", "hmm", "mmm", "hm"],
        "pl" => &["hmm", "mmm", "hm"],
        "tr" => &["hmm", "mmm", "hm"],
        "ru" => &["хм", "ммм", "hmm", "mmm"],
        "uk" => &["хм", "ммм", "hmm", "mmm"],
        "ar" => &["hmm", "mmm"],
        "ja" => &["hmm", "mmm"],
        "ko" => &["hmm", "mmm"],
        "vi" => &["hmm", "mmm", "hm"],
        "zh" => &["hmm", "mmm"],
        // Conservative universal fallback (no "um", "eh", "ha")
        _ => &[
            "uh", "uhm", "umm", "uhh", "uhhh", "ah", "hmm", "hm", "mmm", "mm", "mh", "ehh",
        ],
    }
}

/// Apostrophes inside contractions and names do not start a quotation.
pub(crate) fn has_quotation(text: &str) -> bool {
    text.char_indices().any(|(i, c)| match c {
        '"' | '“' | '”' | '‘' | '`' => true,
        '\'' | '’' => {
            !(text[..i].ends_with(char::is_alphabetic)
                && text[i + c.len_utf8()..].starts_with(char::is_alphabetic))
        }
        _ => false,
    })
}

fn filler_pattern(lang: &str, custom: Option<&[String]>) -> Option<Regex> {
    fn compile<'a>(terms: impl Iterator<Item = &'a str>) -> Option<Regex> {
        let alternatives = terms
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(regex::escape)
            .collect::<Vec<_>>()
            .join("|");
        if alternatives.is_empty() {
            return None;
        }
        Regex::new(&format!(r"(?i)\b(?:{alternatives})\b[,.]?")).ok()
    }
    if let Some(words) = custom {
        return compile(words.iter().map(String::as_str));
    }
    // The key comes from the static, finite set above. Never cache typed text.
    type Defaults = HashMap<&'static [&'static str], Regex>;
    static PATTERNS: Lazy<Mutex<Defaults>> = Lazy::new(Default::default);
    let words = get_filler_words_for_language(lang);
    let mut map = PATTERNS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(found) = map.get(words) {
        return Some(found.clone());
    }
    let pattern = compile(words.iter().copied())?;
    map.insert(words, pattern.clone());
    Some(pattern)
}

/// Collapses repeated words (3+ repetitions) to a single instance.
/// E.g., "wh wh wh wh" -> "wh", "I I I I" -> "I"
fn collapse_stutters(text: &str) -> String {
    let words: Vec<&str> = text.split_whitespace().collect();
    if words.is_empty() {
        return text.to_string();
    }

    let mut result: Vec<&str> = Vec::new();
    let mut i = 0;

    while i < words.len() {
        let word = words[i];
        let word_lower = word.to_lowercase();

        if word_lower.chars().all(|c| c.is_alphabetic()) {
            // Count consecutive repetitions (case-insensitive)
            let mut count = 1;
            while i + count < words.len() && words[i + count].to_lowercase() == word_lower {
                count += 1;
            }

            // If 3+ repetitions, collapse to single instance
            if count >= 3 {
                result.push(word);
                i += count;
            } else {
                result.push(word);
                i += 1;
            }
        } else {
            result.push(word);
            i += 1;
        }
    }

    result.join(" ")
}

/// Filters transcription output by removing filler words and stutter artifacts.
///
/// This function cleans up raw transcription text by:
/// 1. Removing filler words based on the app language (or custom list)
/// 2. Collapsing repeated word stutters (e.g., "wh wh wh" -> "wh")
/// 3. Cleaning up excess whitespace
///
/// # Arguments
/// * `text` - The raw transcription text to filter
/// * `lang` - The app language code (e.g., "en", "pt-BR") used to select filler words
/// * `custom_filler_words` - Optional user-provided filler word list. `Some(vec)` overrides
///   language defaults; `Some(empty vec)` disables filtering; `None` uses language defaults.
///
/// # Returns
/// The filtered text with filler words and stutters removed
pub fn filter_transcription_output(
    text: &str,
    lang: &str,
    custom_filler_words: &Option<Vec<String>>,
) -> String {
    if has_quotation(text) {
        return text.trim().to_owned();
    }
    let pattern = filler_pattern(lang, custom_filler_words.as_deref());
    let mut filtered = text
        .lines()
        .map(|line| {
            let Some(pattern) = &pattern else {
                return collapse_stutters(line);
            };
            collapse_stutters(&pattern.replace_all(line, ""))
        })
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_owned();
    if custom_filler_words.is_none()
        && lang.starts_with("en")
        && text.trim_start().starts_with("Um, ")
        && filtered
            .split_whitespace()
            .next()
            .is_some_and(|s| s.chars().all(|c| !c.is_uppercase()))
    {
        if let Some(first) = filtered.get_mut(..1) {
            first.make_ascii_uppercase();
        }
    }
    filtered
}

/// Compiled once per list. No giant regex or per-rule capturing groups.
#[derive(Default)]
pub struct PhraseMatcher {
    outputs: HashMap<String, String>,
    longest: usize,
}
impl PhraseMatcher {
    pub fn new<'a>(pairs: impl IntoIterator<Item = (&'a str, &'a str)>) -> Self {
        let mut matcher = Self::default();
        for (from, to) in pairs {
            let key = word_key(from);
            if !key.is_empty() {
                matcher.longest = matcher.longest.max(key.len());
                matcher.outputs.insert(key, to.to_string());
            }
        }
        matcher
    }
    pub fn is_empty(&self) -> bool {
        self.outputs.is_empty()
    }

    fn matches(&self, text: &str) -> Vec<(usize, usize, &str)> {
        if self.is_empty() {
            return vec![];
        }
        let parts = spans(text);
        let mut found = Vec::new();
        let mut i = 0;
        while i < parts.len() {
            let mut longest = None;
            let mut key = String::new();
            for j in i..parts.len() {
                if j > i {
                    if !can_join(text, parts[j - 1].end(), parts[j].start()) {
                        break;
                    }
                    key.push(' ');
                }
                key.push_str(&word_key(parts[j].as_str()));
                if key.len() > self.longest {
                    break;
                }
                if let Some(to) = self.outputs.get(&key) {
                    longest = Some((j, to));
                }
            }
            if let Some((j, to)) = longest {
                found.push((parts[i].start(), parts[j].end(), to.as_str()));
                i = j + 1;
            } else {
                i += 1;
            }
        }
        found
    }

    pub fn same_triggers(&self, source: &str, result: &str) -> bool {
        let triggers = |s: &str| {
            self.matches(s)
                .into_iter()
                .map(|(from, to, _)| word_key(&s[from..to]))
                .collect::<Vec<_>>()
        };
        triggers(source) == triggers(result)
    }

    pub fn replace(&self, text: &str) -> String {
        let mut output = String::with_capacity(text.len());
        let mut pos = 0;
        for (start, end, to) in self.matches(text) {
            output.push_str(&text[pos..start]);
            let mut chars = to.chars();
            match (text[start..end].chars().next(), chars.next()) {
                (Some(said), Some(first))
                    if said.is_uppercase()
                        && first.is_lowercase()
                        && !chars.clone().any(char::is_uppercase) =>
                {
                    output.extend(first.to_uppercase().chain(chars))
                }
                _ => output.push_str(to),
            }
            pos = end;
        }
        output.push_str(&text[pos..]);
        output
    }
}

pub fn normalize_phrase(text: &str) -> String {
    spans(text)
        .iter()
        .map(|m| m.as_str().to_lowercase().replace('-', " "))
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phrases_match_whole_words_ignoring_case() {
        let matcher = PhraseMatcher::new([("ai", "AI"), ("gonna", "going to")]);
        assert_eq!(
            matcher.replace("I said ai is gonna help."),
            "I said AI is going to help."
        );
        assert_eq!(matcher.replace("Gonna try."), "Going to try.");
        assert_eq!(matcher.replace("Maine, paint"), "Maine, paint");
    }

    #[test]
    fn longer_phrases_win_and_replacements_are_not_replaced_again() {
        let matcher = PhraseMatcher::new([
            ("silk", "Silk"),
            ("silk scribe", "SilkScribe"),
            ("SilkScribe", "never"),
        ]);
        assert_eq!(matcher.replace("open silk  scribe"), "open SilkScribe");
        let chain = PhraseMatcher::new([("a", "b"), ("b", "c")]);
        assert_eq!(chain.replace("a b"), "b c");
    }

    #[test]
    fn phrases_with_symbols_still_match() {
        let matcher = PhraseMatcher::new([("c plus plus", "C++"), ("#team", "#design-team")]);
        assert_eq!(
            matcher.replace("ask #team about c plus plus"),
            "ask #design-team about C++"
        );
        assert!(PhraseMatcher::new([("  ", "x")]).is_empty());
    }

    #[test]
    fn normalized_phrases_ignore_punctuation_and_case() {
        assert_eq!(normalize_phrase("My address."), "my address");
        assert_eq!(normalize_phrase("  Sign-off,  please! "), "sign off please");
        assert_eq!(normalize_phrase("Don’t forget"), "don’t forget");
    }

    #[test]
    fn test_apply_custom_words_exact_match() {
        let text = "hello world";
        let custom_words = vec!["Hello".to_string(), "World".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert_eq!(result, "Hello World");
    }

    #[test]
    fn test_apply_custom_words_fuzzy_match() {
        let text = "helo wrold";
        let custom_words = vec!["hello".to_string(), "world".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert_eq!(result, "hello world");
    }

    #[test]
    fn vocabulary_keeps_unicode_technical_terms_and_context() {
        let entries = [
            "OpenFGA",
            "SilkScribe",
            "Mae",
            "C",
            "C++",
            "C#",
            "iPhone",
            "O’Neil",
            "Café",
        ]
        .map(String::from);
        let original = "“silk scribe”  in May, open fga!\nc c++ c# Iphone O'Neil cafe\u{301}";
        assert_eq!(
            apply_custom_words(original, &entries, 0.18),
            "“SilkScribe”  in May, OpenFGA!\nC C++ C# iPhone O’Neil Café"
        );
        assert_eq!(
            apply_custom_words("Silk. Scribe!", &entries, 0.18),
            "Silk. Scribe!"
        );
        assert_eq!(
            apply_custom_words("ChargeBe", &["ChargeBee".into(), "ChargeBen".into()], 0.18),
            "ChargeBe"
        );
        assert!(needs_english_review("budget approve nahi hua"));
        assert!(needs_english_review("आज"));
        assert!(!needs_english_review("Send it to Mae in May."));
    }

    #[test]
    fn explicit_rules_preserve_technical_words() {
        let rules = PhraseMatcher::new([
            ("C", "cee"),
            ("team", "Crew"),
            ("silk scribe", "SilkScribe"),
        ]);
        assert_eq!(
            rules.replace("C++ C# #team team silk scribe"),
            "C++ C# #team Crew SilkScribe"
        );
        assert_ne!(normalize_phrase("c#"), normalize_phrase("c++"));
        assert!(!rules.same_triggers("team", "team team"));
    }

    #[test]
    fn a_saved_short_alias_requires_context_and_cannot_survive_deletion() {
        let mut settings = crate::settings::get_default_settings();
        settings.custom_words = vec!["Mae".into()];
        settings.word_aliases = vec![("May".into(), "Mae".into())];
        let text = "Call May in May. Call May 15. May I ask?";
        assert_eq!(
            apply_spellings(text, &settings),
            "Call Mae in May. Call May 15. May I ask?"
        );
        assert_eq!(apply_custom_words(text, &settings.custom_words, 0.), text);
        settings.word_aliases.clear();
        assert_eq!(apply_spellings(text, &settings), text);
    }

    #[test]
    fn test_empty_custom_words() {
        let text = "hello world";
        let custom_words = vec![];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert_eq!(result, "hello world");
    }

    #[test]
    fn test_filter_filler_words() {
        let text = "So uhm I was thinking uh about this";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "So I was thinking about this");
    }

    #[test]
    fn test_filter_filler_words_case_insensitive() {
        let text = "UHM this is UH a test";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "this is a test");
    }

    #[test]
    fn test_filter_filler_words_with_punctuation() {
        let text = "Well, uhm, I think, uh. that's right";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "Well, I think, that's right");
    }

    #[test]
    fn test_filter_cleans_whitespace() {
        let text = "Hello    world   test";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "Hello world test");
    }

    #[test]
    fn test_filter_trims() {
        let text = "  Hello world  ";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "Hello world");
    }

    #[test]
    fn test_filter_combined() {
        let text = "  Uhm, so I was, uh, thinking about this  ";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "so I was, thinking about this");
    }

    #[test]
    fn test_filter_preserves_valid_text() {
        let text = "This is a completely normal sentence.";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "This is a completely normal sentence.");
    }

    #[test]
    fn test_filter_stutter_collapse() {
        let text = "w wh wh wh wh wh wh wh wh wh why";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "w wh why");
    }

    #[test]
    fn test_filter_stutter_short_words() {
        let text = "I I I I think so so so so";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "I think so");
    }

    #[test]
    fn test_filter_stutter_longer_words() {
        let text = "Check data doc doc doc doc documentation.";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "Check data doc documentation.");
    }

    #[test]
    fn test_filter_stutter_mixed_case() {
        let text = "No NO no NO no";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "No");
    }

    #[test]
    fn test_filter_stutter_preserves_two_repetitions() {
        let text = "no no is fine";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "no no is fine");
    }

    #[test]
    fn test_filter_english_removes_um() {
        let text = "um I think um this is good";
        let result = filter_transcription_output(text, "en", &None);
        assert_eq!(result, "I think this is good");
    }

    #[test]
    fn test_filter_portuguese_preserves_um() {
        // "um" means "a/an" in Portuguese
        let text = "um gato bonito";
        let result = filter_transcription_output(text, "pt", &None);
        assert_eq!(result, "um gato bonito");
    }

    #[test]
    fn test_filter_spanish_preserves_ha() {
        // "ha" means "has" in Spanish
        let text = "ha sido un buen día";
        let result = filter_transcription_output(text, "es", &None);
        assert_eq!(result, "ha sido un buen día");
    }

    #[test]
    fn test_filter_language_code_with_region() {
        // "pt-BR" should normalize to "pt"
        let text = "um gato bonito";
        let result = filter_transcription_output(text, "pt-BR", &None);
        assert_eq!(result, "um gato bonito");
    }

    #[test]
    fn test_filter_custom_filler_words_override() {
        let custom = Some(vec!["okay".to_string(), "right".to_string()]);
        let text = "okay so I think right this works";
        let result = filter_transcription_output(text, "en", &custom);
        assert_eq!(result, "so I think this works");
    }

    #[test]
    fn test_filter_custom_filler_words_empty_disables() {
        let custom = Some(vec![]);
        let text = "So uhm I was thinking uh about this";
        let result = filter_transcription_output(text, "en", &custom);
        // No filler words removed since custom list is empty
        assert_eq!(result, "So uhm I was thinking uh about this");
    }

    #[test]
    fn test_filter_unknown_language_uses_fallback() {
        let text = "uh I think uhm this works";
        let result = filter_transcription_output(text, "xx", &None);
        assert_eq!(result, "I think this works");
    }

    #[test]
    fn test_filter_fallback_does_not_remove_um() {
        // Fallback (unknown language) should not remove "um" since it's a real word in some languages
        let text = "um I think this works";
        let result = filter_transcription_output(text, "xx", &None);
        assert_eq!(result, "um I think this works");
    }

    #[test]
    fn test_apply_custom_words_ngram_two_words() {
        let text = "il cui nome è Charge B, che permette";
        let custom_words = vec!["ChargeBee".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert!(result.contains("ChargeBee,"));
        assert!(!result.contains("Charge B"));
    }

    #[test]
    fn test_apply_custom_words_ngram_three_words() {
        let text = "use Chat G P T for this";
        let custom_words = vec!["ChatGPT".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert!(result.contains("ChatGPT"));
    }

    #[test]
    fn test_apply_custom_words_prefers_longer_ngram() {
        let text = "Open AI GPT model";
        let custom_words = vec!["OpenAI".to_string(), "GPT".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert_eq!(result, "OpenAI GPT model");
    }

    #[test]
    fn test_apply_custom_words_ngram_preserves_case() {
        let text = "CHARGE B is great";
        let custom_words = vec!["ChargeBee".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert!(result.contains("CHARGEBEE"));
    }

    #[test]
    fn test_apply_custom_words_ngram_with_spaces_in_custom() {
        // Custom word with space should also match against split words
        let text = "using Mac Book Pro";
        let custom_words = vec!["MacBook Pro".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        assert!(result.contains("MacBook"));
    }

    #[test]
    fn test_apply_custom_words_trailing_number_not_doubled() {
        // Verify that trailing non-alpha chars (like numbers) aren't double-counted
        // between build_ngram stripping them and extract_punctuation capturing them
        let text = "use GPT4 for this";
        let custom_words = vec!["GPT-4".to_string()];
        let result = apply_custom_words(text, &custom_words, 0.5);
        // Should NOT produce "GPT-44" (double-counting the trailing 4)
        assert!(
            !result.contains("GPT-44"),
            "got double-counted result: {}",
            result
        );
    }
}

//! A spelling suggestion is much narrower than a text edit. Compare a single
//! changed run of words and keep the original spelling, including its case.
use crate::dictionary::word_key;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;
use unicode_segmentation::UnicodeSegmentation;

fn term(s: &str) -> &str {
    s.trim_matches([
        '.', ',', '!', '?', ';', ':', '"', '“', '”', '(', ')', '[', ']',
    ])
}

fn protected(word: &str) -> bool {
    matches!(
        word,
        "no" | "yes"
            | "not"
            | "never"
            | "don't"
            | "won't"
            | "didn't"
            | "cannot"
            | "can't"
            | "must"
            | "until"
            | "unless"
            | "before"
            | "after"
            | "nahi"
            | "nahin"
            | "mat"
            | "today"
            | "tomorrow"
            | "yesterday"
            | "sunday"
            | "monday"
            | "tuesday"
            | "wednesday"
            | "thursday"
            | "friday"
            | "saturday"
            | "january"
            | "february"
            | "march"
            | "april"
            | "june"
            | "july"
            | "august"
            | "september"
            | "october"
            | "november"
            | "december"
            | "one"
            | "two"
            | "three"
            | "four"
            | "five"
            | "six"
            | "seven"
            | "eight"
            | "nine"
            | "ten"
            | "hundred"
            | "thousand"
            | "million"
            | "billion"
    )
}

pub(super) fn candidate(before: &str, after: &str) -> Option<(String, String)> {
    if before.len().max(after.len()) > 8192
        || before == after
        || before.contains(['\n', '\r'])
        || after.contains(['\n', '\r'])
    {
        return None;
    }
    let a: Vec<_> = before.split_whitespace().collect();
    let b: Vec<_> = after.split_whitespace().collect();
    let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a[head..]
        .iter()
        .rev()
        .zip(b[head..].iter().rev())
        .take_while(|(x, y)| x == y)
        .count();
    let from = &a[head..a.len() - tail];
    let to = &b[head..b.len() - tail];
    let sensitive = a[head.saturating_sub(3)..head]
        .iter()
        .chain(a[a.len() - tail..].iter().take(3))
        .any(|w| {
            w.contains('@')
                || w.contains("://")
                || w.chars().any(char::is_numeric)
                || matches!(
                    term(w).to_ascii_lowercase().as_str(),
                    "password"
                        | "token"
                        | "secret"
                        | "passcode"
                        | "pin"
                        | "key"
                        | "bearer"
                        | "login"
                        | "email"
                        | "phone"
                        | "otp"
                )
        });
    if sensitive || from.is_empty() || to.is_empty() || from.len().max(to.len()) > 3 {
        return None;
    }
    let clean = |words: &[&str]| -> Option<String> {
        let joined = words.join(" ").nfc().collect::<String>();
        let value = term(&joined);
        let length = value.graphemes(true).count();
        if !(2..=48).contains(&length)
            || value
                .split_whitespace()
                .any(|w| protected(&word_key(w)) || w.len() > 32)
            || !value.chars().all(|c| {
                c.is_alphabetic()
                    || is_combining_mark(c)
                    || matches!(c, ' ' | '-' | '\'' | '’' | '&' | '+' | '#')
            })
            || !value.chars().any(|c| c.is_alphabetic())
        {
            return None;
        }
        Some(value.to_string())
    };
    let heard = clean(from)?;
    let write = clean(to)?;
    let compact = |s: &str| word_key(s).replace(' ', "");
    let x = compact(&heard);
    let y = compact(&write);
    if x.is_empty() || y.is_empty() || heard == write {
        return None;
    }
    let distance = strsim::levenshtein(&x, &y);
    let min = x.chars().count().min(y.chars().count());
    // Avoid vocabulary suggestions for ordinary rewrites like "did" -> "didn't".
    // A case or spacing fix is strong evidence. Otherwise require a nearby
    // proper name or technical term, and the same starting letter.
    if distance != 0
        && (x.chars().next() != y.chars().next()
            || min < 3
            || distance > (min / 4).clamp(1, 2)
            || !write.chars().any(char::is_uppercase)
            || heard.contains(' ') && write.contains(' '))
    {
        return None;
    }
    // Skip sentence-start capitalisation, e.g. "Hello" after auto-formatting.
    if head == 0
        && x == y
        && heard.to_lowercase() == write.to_lowercase()
        && heard.chars().skip(1).eq(write.chars().skip(1))
    {
        return None;
    }
    Some((heard, write))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_have_to_look_like_spellings() {
        assert_eq!(
            candidate("Open “Silk Scribe”", "Open “SilkScribe”"),
            Some(("Silk Scribe".into(), "SilkScribe".into()))
        );
        assert_eq!(
            candidate("Send May the file", "Send Mae the file"),
            Some(("May".into(), "Mae".into()))
        );
        assert_eq!(
            candidate("Go to उदय पुर", "Go to उदयपुर"),
            Some(("उदय पुर".into(), "उदयपुर".into()))
        );
        for (a, b) in [
            ("Meet May 15", "Meet Mae 15"),
            ("Open Foo @ example.com", "Open Fuu @ example.com"),
            ("Send Foo as the password", "Send Fuu as the password"),
            ("send Monday", "send Tuesday"),
            ("sum 15", "sum 50"),
            ("phone 123", "phone 1234"),
            ("token MyToken", "token MyTaken"),
            ("copied my@org.com", "copied My@org.com"),
            ("try example.net", "try example.com"),
            ("send the file", "do not send the file"),
            ("day", "Day"),
            ("I can ship", "I can't ship"),
            ("One", "None"),
            ("send to this person", "send to another person next week"),
            ("Open SilkScribe", "Open SilkScribe!"),
        ] {
            assert_eq!(candidate(a, b), None, "{a} -> {b}");
        }
    }
}

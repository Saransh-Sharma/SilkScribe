//! Calendar snapshots and authenticated-by-URL subscriptions. No attachment,
//! alarm, script or link in an event is dereferenced.
use super::*;
use ical::property::Property;
use reqwest::{blocking::Client, header, Url};
use rrule::RRuleSet;
use std::{
    collections::BTreeMap,
    io::Read,
    net::{IpAddr, ToSocketAddrs},
    path::Path,
    time::Instant,
};

const INVALID: &str = "This isn’t a complete iCalendar file.";
const LIMIT: &str = "This calendar is too large or complex. Try a smaller export (up to 4 MB).";
const FEED_ERROR: &str = "Couldn’t read this feed. Check the address or try again later.";
const FEED_POLICY: &str = "Use a public HTTPS or webcal address without a username or redirects.";

fn public_address(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            let [a, b, c, _] = ip.octets();
            !(ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_documentation()
                || a == 0
                || a >= 224
                || a == 100 && (64..128).contains(&b)
                || a == 198 && (b == 18 || b == 19)
                || a == 192 && ((b == 0 && c == 0) || (b == 88 && c == 99)))
        }
        IpAddr::V6(ip) => {
            // Only global unicast. Do not allow tunneling, IPv4-mapped,
            // deprecated 6to4 or special-use networks.
            let [a, b, ..] = ip.segments();
            (0x2000..0x4000).contains(&a)
                && a != 0x2002
                && !(a == 0x2001 && (b < 0x200 || b == 0xdb8))
        }
    }
}

fn feed_url(input: &str) -> Result<Url, String> {
    let input = input.trim();
    if input.len() > 8192 {
        return Err(FEED_POLICY.into());
    }
    let upgraded = input
        .strip_prefix("webcal://")
        .map(|s| format!("https://{s}"));
    let url = Url::parse(upgraded.as_deref().unwrap_or(input)).map_err(|_| FEED_POLICY)?;
    if url.scheme() != "https"
        || url.port().is_some()
        || url.password().is_some()
        || !url.username().is_empty()
        || url.domain().is_none()
        || url.fragment().is_some()
    {
        return Err(FEED_POLICY.into());
    }
    let host = url.domain().unwrap().trim_end_matches('.');
    if !host.contains('.') || host.ends_with(".local") || host.ends_with(".localhost") {
        return Err(FEED_POLICY.into());
    }
    Ok(url)
}

fn fetch(url: &Url, source: &mut Source) -> Result<Option<Vec<u8>>, String> {
    let host = url.domain().ok_or(FEED_POLICY)?;
    let addrs = (host, 443)
        .to_socket_addrs()
        .map_err(|_| FEED_ERROR)?
        .collect::<Vec<_>>();
    if addrs.is_empty() || !addrs.iter().all(|a| public_address(a.ip())) {
        return Err(FEED_POLICY.into());
    }
    // Pin the vetted IPs and disallow redirects, including those back to loopback.
    let client = Client::builder()
        .no_proxy()
        .https_only(true)
        .resolve_to_addrs(host, &addrs)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|_| FEED_ERROR)?;
    let mut req = client.get(url.clone());
    if let Some(tag) = &source.etag {
        req = req.header(header::IF_NONE_MATCH, tag)
    }
    if let Some(date) = &source.modified {
        req = req.header(header::IF_MODIFIED_SINCE, date)
    }
    let res = req.send().map_err(|_| FEED_ERROR)?;
    match res.status().as_u16() {
        200 => {}
        304 if source.etag.is_some() || source.modified.is_some() => return Ok(None),
        301..=399 => return Err(FEED_POLICY.into()),
        401 | 403 | 410 => return Err(providers::REVOKED.into()),
        429 | 503 => return Err(providers::throttle(&res)),
        _ => return Err(FEED_ERROR.into()),
    }
    let header = |k| {
        res.headers()
            .get(k)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
    };
    source.etag = header(header::ETAG);
    source.modified = header(header::LAST_MODIFIED);
    Ok(Some(providers::body(res)?))
}

fn property<'a>(p: &'a [Property], name: &str) -> Option<&'a Property> {
    p.iter().find(|v| v.name == name)
}
fn value<'a>(p: &'a [Property], name: &str) -> Option<&'a str> {
    property(p, name)?.value.as_deref()
}

fn line(name: &str, p: &Property) -> Option<String> {
    let v = p.value.as_deref()?;
    if v.contains(['\r', '\n']) {
        return None;
    }
    let tz = p
        .params
        .as_ref()
        .and_then(|params| params.iter().find(|(key, _)| key == "TZID"))
        .and_then(|(_, v)| v.first());
    Some(if let Some(z) = tz {
        if z.contains(['\r', '\n', ';', ':']) {
            return None;
        }
        format!("{name};TZID={z}:{v}")
    } else {
        format!("{name}:{v}")
    })
}
fn time(p: &Property) -> Option<i64> {
    Some(
        (line("DTSTART", p)? + "\nRRULE:FREQ=DAILY;COUNT=1")
            .parse::<RRuleSet>()
            .ok()?
            .get_dt_start()
            .timestamp(),
    )
}
fn duration(v: &str) -> Option<i64> {
    let duration =
        regex::Regex::new(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$").ok()?;
    let m = duration.captures(v)?;
    let mut n = 0i64;
    for (i, f) in [86400, 3600, 60, 1].into_iter().enumerate() {
        if let Some(val) = m.get(i + 1) {
            n = n.checked_add(val.as_str().parse::<i64>().ok()?.checked_mul(f)?)?;
        }
    }
    Some(n)
}

fn expand(
    p: &[Property],
    from: f64,
    to: f64,
    deadline: Instant,
    budget: &mut usize,
) -> Option<Vec<RawEvent>> {
    let uid = value(p, "UID")?.trim();
    if uid.is_empty() || uid.len() > 1024 {
        return None;
    }
    let start = property(p, "DTSTART")?;
    if !start.value.as_deref()?.contains('T')
        || matches!(value(p, "CLASS"), Some("PRIVATE" | "CONFIDENTIAL"))
        || value(p, "X-MICROSOFT-CDO-BUSYSTATUS") == Some("OOF")
    {
        return None;
    }
    let mut spec = line("DTSTART", start)?;
    let mut recurring = false;
    let mut rule_count = 0;
    for r in p
        .iter()
        .filter(|r| matches!(r.name.as_str(), "RRULE" | "RDATE" | "EXDATE"))
    {
        let v = r.value.as_deref()?;
        if r.name == "RRULE" {
            rule_count += 1;
            if rule_count > 1 {
                return None;
            }
            // Avoid unbounded combinatorial expansions even on malicious files.
            if v.len() > 512
                || !v.split(';').any(|s| {
                    matches!(
                        s,
                        "FREQ=DAILY" | "FREQ=WEEKLY" | "FREQ=MONTHLY" | "FREQ=YEARLY"
                    )
                })
                || v.split(';').any(|s| {
                    s.starts_with("BYSECOND")
                        || s.starts_with("BYMINUTE")
                        || s.starts_with("BYHOUR")
                        || s.len() > 128
                })
            {
                return None;
            }
        }
        if spec.len() + v.len() > 16384 {
            return None;
        }
        spec.push('\n');
        spec.push_str(&line(&r.name, r)?);
        recurring = true;
    }
    // RRuleSet requires a generator even when used only to parse a date.
    if !spec.contains("\nRRULE:") {
        spec.push_str("\nRRULE:FREQ=DAILY;COUNT=1");
    }
    let rules = spec.parse::<RRuleSet>().ok()?;
    let dt = rules.get_dt_start().timestamp();
    let len = if let Some(end) = property(p, "DTEND") {
        time(end)? - dt
    } else if let Some(d) = value(p, "DURATION") {
        duration(d)?
    } else {
        0
    };
    if !(1..=86400 * 31).contains(&len) {
        return None;
    }
    let original = if let Some(exception) = property(p, "RECURRENCE-ID") {
        Some(time(exception)?)
    } else {
        None
    };
    let link = p
        .iter()
        .filter(|v| {
            matches!(
                v.name.as_str(),
                "URL" | "CONFERENCE" | "LOCATION" | "DESCRIPTION" | "X-GOOGLE-CONFERENCE"
            )
        })
        .filter_map(|v| v.value.as_deref())
        .find_map(find_link);
    let organizer = value(p, "ORGANIZER");
    let guests = p
        .iter()
        .filter(|v| v.name == "ATTENDEE" && v.value.as_deref() != organizer)
        .count();
    let title = value(p, "SUMMARY")
        .unwrap_or("Meeting")
        .chars()
        .take(512)
        .collect::<String>()
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\n", " ");
    let mut rows = Vec::new();
    let add = |start: i64, rows: &mut Vec<RawEvent>| {
        if ((start + len) as f64) > from && (start as f64) < to {
            rows.push(RawEvent {
                uid: uid.into(),
                title: title.clone(),
                start: start as f64,
                end: (start + len) as f64,
                original: original.or_else(|| recurring.then_some(start)),
                calendar_id: "default".into(),
                attendees: guests as u32,
                link: link.clone(),
                series: None,
            });
        }
    };
    if !recurring {
        add(dt, &mut rows)
    } else {
        let limited = rules.limit();
        for date in &limited {
            *budget = budget.checked_sub(1)?;
            if Instant::now() > deadline {
                return None;
            }
            if date.timestamp() as f64 >= to {
                break;
            }
            add(date.timestamp(), &mut rows);
            if rows.len() > 1000 {
                return None;
            }
        }
    }
    Some(rows)
}

fn parse(data: &[u8], source: &mut Source, from: f64, to: f64) -> Result<Stats, String> {
    let deadline = Instant::now() + Duration::from_secs(3);
    if data.len() as u64 > MAX_BYTES || data.split(|b| *b == b'\n').take(100001).count() > 100000 {
        return Err(LIMIT.into());
    }
    let mut rows = BTreeMap::new();
    let mut stats = Stats::default();
    let mut budget = 100_000;
    let mut exceptions = Vec::new();
    let mut seen = false;
    for cal in ical::IcalParser::new(data.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(data)) {
        let cal = cal.map_err(|_| INVALID)?;
        seen = true;
        let cancel = value(&cal.properties, "METHOD") == Some("CANCEL");
        for event in cal.events {
            if Instant::now() > deadline || budget == 0 || rows.len() > 10000 {
                return Err(LIMIT.into());
            }
            let p = &event.properties;
            let cancelled = cancel || value(p, "STATUS") == Some("CANCELLED");
            if let Some(exception) = property(p, "RECURRENCE-ID") {
                let Some(original) = time(exception) else {
                    stats.skipped += 1;
                    continue;
                };
                let Some(uid) = value(p, "UID") else {
                    stats.skipped += 1;
                    continue;
                };
                let id = identity(uid, Some(original));
                let replacement = (!cancelled)
                    .then(|| expand(p, from, to, deadline, &mut budget))
                    .flatten()
                    .and_then(|r| r.into_iter().next())
                    .and_then(|raw| raw.normalize(&source.account));
                exceptions.push((id, replacement));
                continue;
            }
            if cancelled {
                stats.skipped += 1;
                continue;
            }
            let Some(events) = expand(p, from, to, deadline, &mut budget) else {
                stats.skipped += 1;
                continue;
            };
            for raw in events {
                if let Some(e) = raw.normalize(&source.account) {
                    if rows.insert(e.id.clone(), e).is_some() {
                        stats.duplicates += 1;
                    }
                }
            }
        }
    }
    if !seen {
        return Err(INVALID.into());
    }
    if Instant::now() > deadline || budget == 0 || rows.len() + exceptions.len() > 10000 {
        return Err(LIMIT.into());
    }
    for (id, event) in exceptions {
        if let Some(e) = event {
            rows.insert(id, e);
        } else {
            rows.remove(&id);
        }
    }
    source.rows = rows.into_values().collect();
    source.rows.sort_by(|a, b| a.start.total_cmp(&b.start));
    stats.count = source.rows.len();
    stats.first = source.rows.first().map(|e| e.start);
    stats.last = source.rows.last().map(|e| e.start);
    Ok(stats)
}

pub fn preview(provider: &str, input: &str) -> Result<Pending, String> {
    let mut source = Source::default();
    let (bytes, label, id, secret) = if provider == "feed" {
        if !cfg!(target_os = "macos") {
            return Err("Subscriptions need Mac Keychain.".into());
        }
        let url = feed_url(input)?;
        let bytes = fetch(&url, &mut source)?.ok_or(INVALID)?;
        (
            bytes,
            url.domain().unwrap().to_owned(),
            digest(url.as_str()),
            Some(url.to_string()),
        )
    } else {
        let path = Path::new(input);
        if !path
            .extension()
            .is_some_and(|v| v.eq_ignore_ascii_case("ics"))
            || !path.is_file()
        {
            return Err("Choose an .ics calendar file.".into());
        }
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .and_then(|f| f.take(MAX_BYTES + 1).read_to_end(&mut bytes))
            .map_err(|_| "Couldn’t read the calendar file.")?;
        (
            bytes,
            path.file_name().unwrap().to_string_lossy().to_string(),
            digest(&format!("file:{input}")),
            None,
        )
    };
    source.account = Account {
        id,
        provider: provider.into(),
        label: label.clone(),
        calendars: vec![Choice {
            id: "default".into(),
            name: label,
            selected: true,
            primary: true,
            color: "#7d8460".into(),
            ..Default::default()
        }],
        ..Default::default()
    };
    let (from, to) = window();
    // Keep a longer horizon for snapshots, which have no automatic refresh.
    let stats = parse(
        &bytes,
        &mut source,
        from - 365. * 86400.,
        to + 365. * 86400.,
    )?;
    Ok(Pending {
        source,
        secret,
        stats: Some(stats),
        ..Default::default()
    })
}

pub fn refresh(source: &mut Source) -> Result<(), String> {
    let url = feed_url(&providers::credential(&source.account.id)?)?;
    if let Some(bytes) = fetch(&url, source)? {
        let (from, to) = window();
        parse(&bytes, source, from, to + 365. * 86400.)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn feed_rejects_unsafe_targets() {
        assert_eq!(
            feed_url("webcal://example.com/a").unwrap().scheme(),
            "https"
        );
        for address in [
            "file:///etc/hosts",
            "https://user:pass@example.com/a",
            "https://localhost/a",
            "https://127.0.0.1/a",
            "http://example.com",
            "https://example.com:5000",
        ] {
            assert!(feed_url(address).is_err())
        }
        for ip in [
            "127.0.0.1",
            "192.168.0.1",
            "169.254.169.254",
            "::ffff:127.0.0.1",
            "::1",
            "fd00::1",
            "100.64.0.1",
        ] {
            assert!(!public_address(ip.parse().unwrap()))
        }
    }
    #[test]
    fn ignores_alarms_private_records_and_unbounded_rules() {
        let mut source = Source::default();
        source.account.calendars.push(Choice {
            id: "default".into(),
            selected: true,
            ..Default::default()
        });
        let mut data = "BEGIN:VCALENDAR\nVERSION:2.0\n".to_owned();
        for (id,fields) in [("normal","LOCATION:https://meet.google.com/abc-defg-hij\nBEGIN:VALARM\nACTION:DISPLAY\nEND:VALARM"),("private","CLASS:PRIVATE"),("cancel","STATUS:CANCELLED"),("infinite","RRULE:FREQ=SECONDLY")]{
            data+=&format!("BEGIN:VEVENT\nUID:{id}\nDTSTART:20260301T090000Z\nDTEND:20260301T100000Z\n{fields}\nEND:VEVENT\n")
        }
        data += "END:VCALENDAR\n";
        let stats = parse(data.as_bytes(), &mut source, 0., 2e9).unwrap();
        assert_eq!((stats.count, stats.skipped), (1, 3));
        assert_eq!(
            source.rows[0].join_url.as_deref(),
            Some("https://meet.google.com/abc-defg-hij")
        );
    }
    #[test]
    fn moved_occurrence_keeps_original_identity_across_dst() {
        let data=b"BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nUID:series\nDTSTART;TZID=America/New_York:20260301T090000\nDTEND;TZID=America/New_York:20260301T100000\nRRULE:FREQ=WEEKLY;COUNT=4\nEXDATE;TZID=America/New_York:20260322T090000\nSUMMARY:Recurring\nEND:VEVENT\nBEGIN:VEVENT\nUID:series\nRECURRENCE-ID;TZID=America/New_York:20260308T090000\nDTSTART;TZID=America/New_York:20260309T090000\nDURATION:PT1H\nSUMMARY:Moved\nEND:VEVENT\nBEGIN:VEVENT\nUID:series\nRECURRENCE-ID;TZID=America/New_York:20260315T090000\nSTATUS:CANCELLED\nEND:VEVENT\nEND:VCALENDAR\n";
        let mut source = Source::default();
        source.account.calendars.push(Choice {
            id: "default".into(),
            selected: true,
            ..Default::default()
        });
        let stats = parse(data, &mut source, 0., 2e9).unwrap();
        assert_eq!(stats.count, 2);
        assert_eq!(source.rows[1].title, "Moved");
        assert_eq!(
            source.rows[1].start - source.rows[0].start,
            8. * 86400. - 3600.
        );
        assert_eq!(
            source.rows[1].id,
            identity("series", Some(source.rows[1].start as i64 - 86400))
        );
    }
}

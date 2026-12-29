//! Native OAuth. The browser only gets a one-time challenge. Tokens and the
//! callback never go through the app webview, window events or log messages.
use super::*;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{DateTime, NaiveDateTime, Utc};
use reqwest::{
    blocking::{Client, RequestBuilder, Response},
    Url,
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    net::TcpListener,
    time::Instant,
};
use tauri_plugin_opener::OpenerExt;

pub const REVOKED: &str = "Access expired or was revoked. Reconnect to restore this calendar.";
const OFFLINE: &str = "Couldn’t contact the provider. Check your network and retry.";
const INVALID: &str = "Incomplete response from the calendar service. Retry later.";
const DENIED: &str = "Calendar access was denied. Check your account or ask your administrator.";
const LIMITED: &str = "Calendar response is too large. Try fewer calendars.";
const GOOGLE_LIST: &str = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";
const GOOGLE_EVENTS: &str = "https://www.googleapis.com/auth/calendar.events.readonly";
const GRAPH: &str = "https://graph.microsoft.com/v1.0/me";
const GAPI: &str = "https://www.googleapis.com/calendar/v3";
#[cfg(target_os = "macos")]
const KEYCHAIN: &str = "app.silkscribe.calendar.v1";
const LOCKED: &str = "Can’t access the Mac Keychain. Unlock it and try again.";

pub fn credential(id: &str) -> Result<String, String> {
    stored_credential(id)?.ok_or_else(|| REVOKED.to_owned())
}

/// A missing Keychain entry differs from a locked or unreadable one. Never
/// replace an entry if we cannot recover its value after a cache write fails.
pub(super) fn stored_credential(id: &str) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    {
        match security_framework::passwords::get_generic_password(KEYCHAIN, id) {
            Ok(bytes) => String::from_utf8(bytes)
                .map(Some)
                .map_err(|_| LOCKED.to_owned()),
            Err(error) if error.code() == -25300 => Ok(None),
            Err(_) => Err(LOCKED.to_owned()),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = id;
        Err(LOCKED.into())
    }
}

pub fn save_credential(id: &str, value: Option<&str>) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use security_framework::passwords::{delete_generic_password, set_generic_password};
        match value {
            Some(value) => set_generic_password(KEYCHAIN, id, value.as_bytes()),
            None => delete_generic_password(KEYCHAIN, id),
        }
        .or_else(|e| {
            if e.code() == -25300 && value.is_none() {
                Ok(())
            } else {
                Err(LOCKED.into())
            }
        })
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (id, value);
        Err(LOCKED.into())
    }
}

pub fn configured(provider: &str) -> Option<&'static str> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    match provider {
        "google" => option_env!("SILKSCRIBE_GOOGLE_CALENDAR_CLIENT_ID"),
        "microsoft" => option_env!("SILKSCRIBE_MICROSOFT_CALENDAR_CLIENT_ID"),
        _ => None,
    }
    .filter(|s| !s.trim().is_empty())
}

fn scopes(google: bool) -> String {
    if google {
        format!("{GOOGLE_LIST} {GOOGLE_EVENTS}")
    } else {
        "offline_access https://graph.microsoft.com/Calendars.ReadBasic".into()
    }
}

pub fn random() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| "Couldn’t start secure sign-in.")?;
    Ok(URL_SAFE_NO_PAD.encode(bytes))
}

fn callback(line: &str, redirect: &Url, state: &str) -> Option<Result<String, String>> {
    let path = line.strip_prefix("GET ")?.split_whitespace().next()?;
    if !path.starts_with("/calendar/callback?") {
        return None;
    }
    let url = redirect.join(path).ok()?;
    if url.origin() != redirect.origin()
        || url.path() != redirect.path()
        || url.fragment().is_some()
    {
        return None;
    }
    let one = |k: &str| {
        let mut params = url.query_pairs().filter(|p| p.0 == k);
        let value = params.next()?.1.into_owned();
        (params.next().is_none() && !value.is_empty()).then_some(value)
    };
    if one("state")?.as_str() != state {
        return None;
    }
    if one("error").is_some() {
        return Some(Err(DENIED.into()));
    }
    Some(Ok(one("code")?))
}

fn browse(
    app: &AppHandle,
    google: bool,
    client: &str,
    attempt: &str,
) -> Result<Vec<(&'static str, String)>, String> {
    let verifier = random()?;
    let state = random()?;
    let listener = TcpListener::bind(("127.0.0.1", 0))
        .map_err(|_| "Can’t open the local sign-in callback.")?;
    listener.set_nonblocking(true).map_err(|_| OFFLINE)?;
    let port = listener.local_addr().map_err(|_| OFFLINE)?.port();
    let redirect = Url::parse(&format!("http://127.0.0.1:{port}/calendar/callback")).unwrap();
    let mut url = Url::parse(if google {
        "https://accounts.google.com/o/oauth2/v2/auth"
    } else {
        "https://login.microsoftonline.com/common/oauth2/v2.0/authorize"
    })
    .unwrap();
    url.query_pairs_mut().extend_pairs([
        ("client_id", client),
        ("redirect_uri", redirect.as_str()),
        ("response_type", "code"),
        ("scope", &scopes(google)),
        ("state", &state),
        ("code_challenge_method", "S256"),
        (
            "code_challenge",
            &URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())),
        ),
        (
            "prompt",
            if google {
                "select_account consent"
            } else {
                "select_account"
            },
        ),
    ]);
    if google {
        url.query_pairs_mut().append_pair("access_type", "offline");
    }
    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|_| "Couldn’t open your browser.")?;
    let deadline = Instant::now() + Duration::from_secs(180);
    while Instant::now() < deadline {
        if lock(app).attempt != attempt {
            return Err("Sign-in cancelled.".into());
        }
        let Ok((mut stream, _)) = listener.accept() else {
            std::thread::sleep(Duration::from_millis(100));
            continue;
        };
        let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
        let mut req = [0u8; 16384];
        let mut pos = 0;
        let until = Instant::now() + Duration::from_secs(2);
        while pos < req.len() && Instant::now() < until {
            let Ok(n) = stream.read(&mut req[pos..]) else {
                break;
            };
            pos += n;
            if n == 0 || req[..pos].windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        let Ok(req) = std::str::from_utf8(&req[..pos]) else {
            continue;
        };
        if !req
            .lines()
            .any(|line| line.eq_ignore_ascii_case(&format!("Host: 127.0.0.1:{port}")))
        {
            continue;
        }
        if let Some(code) = callback(req.lines().next().unwrap_or_default(), &redirect, &state) {
            let _=stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\nReturn to SilkScribe to continue setup. You can close this tab.");
            if lock(app).attempt != attempt {
                return Err("Sign-in cancelled.".into());
            }
            crate::show_main_window(app);
            return Ok(vec![
                ("grant_type", "authorization_code".into()),
                ("code", code?),
                ("code_verifier", verifier),
                ("redirect_uri", redirect.to_string()),
            ]);
        }
    }
    Err("Sign-in timed out. Try again to get a fresh link.".into())
}

pub fn body(response: Response) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    response
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| OFFLINE)?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(LIMITED.into());
    }
    Ok(bytes)
}
pub fn throttle(response: &Response) -> String {
    let delay = response
        .headers()
        .get("retry-after")
        .and_then(|s| s.to_str().ok())
        .and_then(|s| {
            s.parse::<u64>().ok().or_else(|| {
                DateTime::parse_from_rfc2822(s)
                    .ok()
                    .map(|d| (d.timestamp() - Utc::now().timestamp()).max(0) as u64)
            })
        })
        .unwrap_or(300);
    format!("Rate limited. Retry after {} seconds.", delay.max(30))
}
fn request(req: RequestBuilder) -> Result<Value, String> {
    let response = req.send().map_err(|_| OFFLINE)?;
    let status = response.status().as_u16();
    if matches!(status, 429 | 503) {
        return Err(throttle(&response));
    }
    if status == 401 {
        return Err(REVOKED.into());
    }
    if status == 403 {
        return Err(DENIED.into());
    }
    if status == 404 {
        return Err(
            "Calendar or mailbox unavailable. Check your account and selected calendars.".into(),
        );
    }
    let value: Value = serde_json::from_slice(&body(response)?).map_err(|_| INVALID)?;
    if !(200..300).contains(&status) {
        return Err(match value["error"].as_str() {
            Some("invalid_grant") => REVOKED,
            Some("invalid_client" | "unauthorized_client") => {
                "Sign-in is unavailable for this build or organization."
            }
            Some("access_denied" | "interaction_required" | "consent_required") => DENIED,
            _ => INVALID,
        }
        .into());
    }
    Ok(value)
}

struct Session {
    client: Client,
    google: bool,
    access: String,
    refresh: Option<String>,
}
impl Session {
    fn token(
        google: bool,
        client_id: &str,
        mut params: Vec<(&str, String)>,
    ) -> Result<Self, String> {
        let client = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|_| OFFLINE)?;
        params.push(("client_id", client_id.into()));
        if google {
            if let Some(secret) = option_env!("SILKSCRIBE_GOOGLE_CALENDAR_CLIENT_SECRET")
                .filter(|s| !s.trim().is_empty())
            {
                params.push(("client_secret", secret.to_string()));
            }
        } else {
            params.push(("scope", scopes(false)))
        }
        let endpoint = if google {
            "https://oauth2.googleapis.com/token"
        } else {
            "https://login.microsoftonline.com/common/oauth2/v2.0/token"
        };
        let result = request(client.post(endpoint).form(&params))?;
        Self::from_token(client, google, result)
    }

    fn from_token(client: Client, google: bool, result: Value) -> Result<Self, String> {
        if let Some(granted) = result["scope"].as_str() {
            if google
                && ![GOOGLE_LIST, GOOGLE_EVENTS]
                    .iter()
                    .all(|need| granted.split_whitespace().any(|scope| scope == *need))
            {
                return Err("Allow both the calendar list and reading events. Or use Calendars on this Mac.".into());
            }
            if !google
                && !granted.split_whitespace().any(|s| {
                    let scope = s.strip_prefix("https://graph.microsoft.com/").unwrap_or(s);
                    [
                        "Calendars.ReadBasic",
                        "Calendars.Read",
                        "Calendars.ReadWrite",
                    ]
                    .iter()
                    .any(|allowed| scope.eq_ignore_ascii_case(allowed))
                })
            {
                return Err(DENIED.into());
            }
        }
        let token = |name: &str| {
            result[name]
                .as_str()
                .filter(|s| !s.trim().is_empty() && !s.chars().any(char::is_control))
        };
        Ok(Self {
            client,
            google,
            access: token("access_token").ok_or(INVALID)?.into(),
            refresh: token("refresh_token").map(str::to_owned),
        })
    }

    fn pages(
        &self,
        base: Url,
        mut receive: impl FnMut(&Value) -> Result<(), String>,
    ) -> Result<(), String> {
        let mut url = base.clone();
        for _ in 0..50 {
            let mut req = self.client.get(url.clone()).bearer_auth(&self.access);
            if !self.google {
                req = req.header("Prefer", "outlook.timezone=\"UTC\", IdType=\"ImmutableId\"")
            }
            let page = request(req)?;
            for item in page[if self.google { "items" } else { "value" }]
                .as_array()
                .ok_or(INVALID)?
            {
                receive(item)?
            }
            if self.google {
                let Some(token) = page["nextPageToken"].as_str() else {
                    return Ok(());
                };
                url = base.clone();
                url.query_pairs_mut().append_pair("pageToken", token);
            } else {
                let Some(next) = page["@odata.nextLink"].as_str() else {
                    return Ok(());
                };
                url = Url::parse(next).map_err(|_| INVALID)?;
                if url.origin() != base.origin()
                    || !url.username().is_empty()
                    || url.password().is_some()
                {
                    return Err(INVALID.into());
                }
            }
        }
        Err(LIMITED.into())
    }
    fn discover(&self) -> Result<Source, String> {
        let provider = if self.google { "google" } else { "microsoft" };
        let mut account = Account {
            provider: provider.into(),
            ..Default::default()
        };
        let url = if self.google {
            format!("{GAPI}/users/me/calendarList?minAccessRole=reader&maxResults=250")
        } else {
            format!("{GRAPH}/calendars?$select=id,name,hexColor,isDefaultCalendar,owner")
        };
        let mut owners = Vec::new();
        self.pages(Url::parse(&url).unwrap(), |c| {
            let id = c["id"].as_str().ok_or(INVALID)?;
            let primary = c[if self.google {
                "primary"
            } else {
                "isDefaultCalendar"
            }]
            .as_bool()
            .unwrap_or(false);
            if primary {
                account.id = digest(&format!("{provider}:{id}"));
                account.label = c["owner"]["address"]
                    .as_str()
                    .unwrap_or(if self.google { id } else { "Microsoft Outlook" })
                    .to_owned();
            }
            owners.push(
                c["owner"]["address"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned(),
            );
            account.calendars.push(Choice {
                id: id.into(),
                name: c[if self.google { "summary" } else { "name" }]
                    .as_str()
                    .unwrap_or("Calendar")
                    .to_string(),
                color: c[if self.google {
                    "backgroundColor"
                } else {
                    "hexColor"
                }]
                .as_str()
                .unwrap_or_default()
                .into(),
                primary,
                selected: primary,
                shared: self.google && c["accessRole"] != "owner",
                muted: false,
            });
            Ok(())
        })?;
        // Outlook may paginate the default calendar after the other calendars.
        if !self.google {
            for (choice, owner) in account.calendars.iter_mut().zip(owners) {
                choice.shared = !choice.primary
                    && !owner.is_empty()
                    && !owner.eq_ignore_ascii_case(&account.label);
            }
        }
        if account.id.is_empty() {
            return Err(
                "No primary calendar found. Check your account, guest status or mailbox.".into(),
            );
        }
        Ok(Source {
            account,
            ..Default::default()
        })
    }

    fn sync(&self, source: &mut Source) -> Result<(), String> {
        let mut fresh = self.discover()?;
        if source.account.id != fresh.account.id {
            return Err(REVOKED.into());
        }
        fresh.reuse_selection(source);
        let (from, to) = window();
        let iso = |v: f64| {
            DateTime::<Utc>::from_timestamp(v as i64, 0)
                .unwrap()
                .to_rfc3339()
        };
        if !fresh.account.calendars.iter().any(|c| c.selected) {
            return Err("No selected calendars remain. Choose calendars again.".into());
        }
        for calendar in fresh.account.calendars.iter().filter(|c| c.selected) {
            let mut url = Url::parse(if self.google { GAPI } else { GRAPH }).unwrap();
            url.path_segments_mut().unwrap().extend([
                "calendars",
                &calendar.id,
                if self.google {
                    "events"
                } else {
                    "calendarView"
                },
            ]);
            if self.google {
                url.query_pairs_mut().extend_pairs([
                    ("timeMin", iso(from)),
                    ("timeMax", iso(to)),
                    ("singleEvents", "true".into()),
                    ("maxResults", "250".into()),
                    ("eventTypes", "default".into()),
                ]);
            } else {
                url.query_pairs_mut().extend_pairs([("startDateTime",iso(from)),("endDateTime",iso(to)),("$top","250".into()),("$select","id,iCalUId,subject,start,end,isCancelled,isAllDay,sensitivity,showAs,responseStatus,onlineMeeting,onlineMeetingUrl,location,attendees,originalStart,type,seriesMasterId".into())]);
            }
            self.pages(url, |e| {
                if let Some(event) = parse_event(e, self.google, &calendar.id, &fresh.account.label)
                    .and_then(|e| e.normalize(&fresh.account))
                {
                    fresh.rows.push(event)
                }
                if fresh.rows.len() > 10000 {
                    return Err(LIMITED.into());
                }
                Ok(())
            })?;
        }
        source.account = fresh.account;
        source.rows = fresh.rows;
        Ok(())
    }
}

fn date(s: &str) -> Option<i64> {
    DateTime::parse_from_rfc3339(s)
        .map(|dt| dt.timestamp())
        .ok()
        .or_else(|| {
            NaiveDateTime::parse_from_str(s, "%Y-%m-%dT%H:%M:%S%.f")
                .ok()
                .map(|dt| dt.and_utc().timestamp())
        })
}

fn parse_event(e: &Value, google: bool, calendar: &str, owner: &str) -> Option<RawEvent> {
    if e["status"] == "cancelled"
        || e["visibility"] == "private"
        || e["visibility"] == "confidential"
        || e["isCancelled"] == true
        || e["isAllDay"] == true
        || e["showAs"] == "oof"
        || matches!(
            e["sensitivity"].as_str(),
            Some("private" | "confidential" | "personal")
        )
        || e["responseStatus"]["response"] == "declined"
        || matches!(
            e["eventType"].as_str(),
            Some("focusTime" | "outOfOffice" | "workingLocation")
        )
    {
        return None;
    }
    let attendees = e["attendees"]
        .as_array()
        .into_iter()
        .flatten()
        .collect::<Vec<_>>();
    if attendees
        .iter()
        .any(|a| a["self"] == true && a["responseStatus"] == "declined")
    {
        return None;
    }
    let count = attendees
        .iter()
        .filter(|a| {
            a["self"] != true
                && a["resource"] != true
                && a["type"] != "resource"
                && !a["emailAddress"]["address"]
                    .as_str()
                    .is_some_and(|s| s.eq_ignore_ascii_case(owner))
        })
        .count();
    let link = [
        &e["hangoutLink"],
        &e["onlineMeeting"]["joinUrl"],
        &e["onlineMeetingUrl"],
        &e["location"]["displayName"],
        &e["location"],
        &e["description"],
    ]
    .into_iter()
    .filter_map(Value::as_str)
    .find_map(find_link);
    let original = if google {
        e["originalStartTime"]["dateTime"].as_str().and_then(date)
    } else if matches!(e["type"].as_str(), Some("exception" | "occurrence")) {
        e["originalStart"].as_str().and_then(date)
    } else {
        None
    };
    Some(RawEvent {
        uid: e[if google { "iCalUID" } else { "iCalUId" }]
            .as_str()
            .or_else(|| e["id"].as_str())?
            .into(),
        title: e[if google { "summary" } else { "subject" }]
            .as_str()
            .unwrap_or("Meeting")
            .into(),
        start: date(e["start"]["dateTime"].as_str()?)? as f64,
        end: date(e["end"]["dateTime"].as_str()?)? as f64,
        original,
        calendar_id: calendar.into(),
        attendees: count as u32,
        link,
        series: e["seriesMasterId"].as_str().map(String::from),
    })
}

pub fn connect(app: &AppHandle, provider: &str, attempt: &str) -> Result<Pending, String> {
    let client = configured(provider).ok_or("Direct sign-in isn’t configured in this build.")?;
    let google = provider == "google";
    let params = browse(app, google, client, attempt)?;
    let session = Session::token(google, client, params)?;
    let source = session.discover()?;
    let secret = session
        .refresh
        .ok_or("No ongoing access granted. Choose another method or sign in again.")?;
    Ok(Pending {
        source,
        secret: Some(secret),
        ..Default::default()
    })
}

pub fn sync(app: &AppHandle, source: &mut Source) -> Result<(), String> {
    let account = &source.account;
    let client =
        configured(&account.provider).ok_or("Direct sign-in is unavailable in this build.")?;
    let session = Session::token(
        account.provider == "google",
        client,
        vec![
            ("grant_type", "refresh_token".to_owned()),
            ("refresh_token", credential(&account.id)?),
        ],
    )?;
    if let Some(refresh) = session.refresh.as_deref() {
        let state = lock(app);
        if !state
            .db
            .sources
            .get(&account.id)
            .is_some_and(|s| s.revision == source.revision)
        {
            return Err("Refresh cancelled.".into());
        }
        save_credential(&account.id, Some(refresh))?;
    }
    session.sync(source)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn scoped_tokens_and_refresh_rotation_are_provider_specific() {
        let client = Client::new();
        for (google, scope, ok) in [
            (true, scopes(true), true),
            (true, GOOGLE_EVENTS.into(), false),
            (false, scopes(false), true),
            (false, "Calendars.ReadBasic".into(), true),
            (false, "User.Read".into(), false),
        ] {
            let result = Session::from_token(
                client.clone(),
                google,
                serde_json::json!({"scope": scope, "access_token":"access","refresh_token":"new-refresh"}),
            );
            assert_eq!(result.is_ok(), ok);
            if let Ok(s) = result {
                assert_eq!(s.refresh.as_deref(), Some("new-refresh"));
            }
        }
        let renewed = Session::from_token(
            client.clone(),
            true,
            serde_json::json!({"access_token":"access","refresh_token":""}),
        )
        .unwrap();
        assert!(renewed.refresh.is_none());
        assert!(
            Session::from_token(client, false, serde_json::json!({"access_token":""})).is_err()
        );
    }

    fn fixture(status: u16, body: String) -> Url {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = Url::parse(&format!(
            "http://{}/calendars",
            listener.local_addr().unwrap()
        ))
        .unwrap();
        std::thread::spawn(move || {
            let (mut peer, _) = listener.accept().unwrap();
            peer.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let mut buf = [0; 4096];
            let _ = peer.read(&mut buf).unwrap();
            write!(peer,"HTTP/1.1 {status} fixture\r\nConnection: close\r\nRetry-After: 180\r\nContent-Length: {}\r\n\r\n{body}",body.len()).unwrap();
        });
        url
    }

    #[test]
    fn token_errors_and_untrusted_pagination_never_expose_a_secret() {
        let client = Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .unwrap();
        for (status, expected) in [
            (400, REVOKED),
            (401, REVOKED),
            (403, DENIED),
            (429, "Rate limited. Retry after 180 seconds."),
        ] {
            let url = fixture(
                status,
                r#"{"error":"invalid_grant","error_description":"private token"}"#.into(),
            );
            assert_eq!(request(client.post(url)).unwrap_err(), expected);
        }
        let session = Session {
            access: "fixture".into(),
            refresh: None,
            client,
            google: false,
        };
        let url = fixture(
            200,
            r#"{"value":[{"id":"one"}],"@odata.nextLink":"https://example.invalid/never"}"#.into(),
        );
        let mut count = 0;
        assert_eq!(
            session
                .pages(url, |_| {
                    count += 1;
                    Ok(())
                })
                .unwrap_err(),
            INVALID
        );
        assert_eq!(count, 1);
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "Explicit local test using a fresh, random Keychain account"]
    fn temporary_calendar_credential_can_rotate_and_disconnect() {
        let account = format!("qa-{}", random().unwrap());
        assert_eq!(credential(&account).unwrap_err(), REVOKED);
        save_credential(&account, Some("https://example.invalid/first.ics")).unwrap();
        let first = credential(&account);
        let rotation = save_credential(&account, Some("fixture-refresh"));
        let second = credential(&account);
        save_credential(&account, None).unwrap();
        assert_eq!(first.unwrap(), "https://example.invalid/first.ics");
        rotation.unwrap();
        assert_eq!(second.unwrap(), "fixture-refresh");
        assert_eq!(credential(&account).unwrap_err(), REVOKED);
    }

    #[test]
    fn teams_and_google_normalize_the_same_single_invitation() {
        let mut ms = serde_json::json!({"iCalUId":"uid","subject":"Sync","start":{"dateTime":"2026-01-15T12:00:00.0000000"},"end":{"dateTime":"2026-01-15T12:30:00.0000000"},"onlineMeeting":{"joinUrl":"https://teams.microsoft.com/l/meetup-join/demo"}});
        let mut g = serde_json::json!({"iCalUID":"uid","summary":"Sync","start":{"dateTime":"2026-01-15T17:30:00+05:30"},"end":{"dateTime":"2026-01-15T18:00:00+05:30"},"attendees":[{"self":true},{"email":"another@example.test"}]});
        let account = Account {
            calendars: vec![Choice {
                id: "c".into(),
                selected: true,
                ..Default::default()
            }],
            ..Default::default()
        };
        let a = parse_event(&ms, false, "c", "me")
            .unwrap()
            .normalize(&account)
            .unwrap();
        let b = parse_event(&g, true, "c", "me")
            .unwrap()
            .normalize(&account)
            .unwrap();
        assert_eq!((a.start, a.id), (b.start, b.id));
        assert!(a.join_url.is_some());
        assert_eq!(b.attendees, 1);
        ms["sensitivity"] = "private".into();
        g["attendees"][0]["responseStatus"] = "declined".into();
        assert!(parse_event(&ms, false, "c", "me").is_none());
        assert!(parse_event(&g, true, "c", "me").is_none());
    }
    #[test]
    fn callback_is_bound_to_path_and_unique_state() {
        let url = Url::parse("http://127.0.0.1:4444/calendar/callback").unwrap();
        let parse = |p: &str| callback(&format!("GET {p} HTTP/1.1"), &url, "valid");
        assert_eq!(
            parse("/calendar/callback?state=valid&code=abcd"),
            Some(Ok("abcd".into()))
        );
        assert!(parse("/calendar/callback?state=old&code=abcd").is_none());
        assert!(parse("/calendar/callback?state=valid&state=old&code=abcd").is_none());
        assert!(parse("/other?state=valid&code=abcd").is_none());
    }
}

//! A local agenda shared by Home, reminders, call detection and meeting setup.
//! Provider reads are bounded and only publish complete, still-current results.
mod import;
mod mac;
#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
mod notifications;
mod providers;
mod store;
use reqwest::Url;
use sha2::{Digest, Sha256};
use std::sync::atomic::Ordering;
use store::*;
use tauri::Emitter;
const MAX_BYTES: u64 = 4 * 1024 * 1024;

use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::HashSet;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// One calendar event. Times are Unix seconds.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
pub struct CalendarEvent {
    pub id: String,
    pub title: String,
    pub start: f64,
    pub end: f64,
    #[serde(default)]
    pub all_day: bool,
    #[serde(default)]
    pub calendar: String,
    /// How many people are invited.
    #[serde(default)]
    pub attendees: u32,
    /// A Zoom, Meet, Teams or similar link in the event.
    #[serde(default)]
    pub join_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sources: Option<Vec<String>>,
    #[serde(default)]
    pub calendar_id: String,
    #[serde(default)]
    pub series: String,
    #[serde(default)]
    pub recurring: bool,
}

impl CalendarEvent {
    /// A timed event with other people or a call link, rather than a
    /// reminder to oneself like "Focus time".
    pub fn is_meeting(&self) -> bool {
        !self.all_day && (self.attendees > 0 || self.join_url.is_some())
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum CalendarAccess {
    /// macOS hasn't asked yet.
    NotDetermined,
    /// Turned off in System Settings.
    Denied,
    Granted,
    /// Only allowed to add events, which isn't enough to read them.
    WriteOnly,
    /// This build or platform can't read calendars.
    #[cfg_attr(
        all(target_os = "macos", not(feature = "mac-app-store")),
        allow(dead_code)
    )]
    Unavailable,
}

#[derive(Clone, Copy, Debug, Serialize, Type)]
pub struct CalendarStatus {
    pub access: CalendarAccess,
    /// The person connected it and macOS allows it.
    pub connected: bool,
}

#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
unsafe extern "C" {
    fn ss_calendar_access() -> i32;
    fn ss_calendar_request_access() -> i32;
    fn ss_calendar_free(json: *mut std::ffi::c_char);
}

#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
fn access_from(code: i32) -> CalendarAccess {
    match code {
        0 => CalendarAccess::NotDetermined,
        2 => CalendarAccess::Granted,
        3 => CalendarAccess::WriteOnly,
        _ => CalendarAccess::Denied,
    }
}

fn access() -> CalendarAccess {
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        access_from(unsafe { ss_calendar_access() })
    }
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    {
        CalendarAccess::Unavailable
    }
}

/// Shows macOS's prompt if it hasn't been answered. Blocks until it is.
fn request_access() -> CalendarAccess {
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        access_from(unsafe { ss_calendar_request_access() })
    }
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    {
        CalendarAccess::Unavailable
    }
}

fn now() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs_f64())
        .unwrap_or_default()
}

/// The agenda is already filtered. Never guess which simultaneous call the
/// person is joining. The meeting setup offers a chooser instead.
fn current_in(events: Vec<CalendarEvent>, now: f64) -> Option<CalendarEvent> {
    let mut active = events
        .into_iter()
        .filter(|e| e.start - 300. <= now && e.end > now);
    let event = active.next()?;
    active.next().is_none().then_some(event)
}

pub fn current_meeting(app: &AppHandle) -> Option<CalendarEvent> {
    current_in(lock(app).db.agenda(false, false), now())
}

#[tauri::command]
#[specta::specta]
pub fn calendar_status(app: AppHandle) -> CalendarStatus {
    CalendarStatus {
        access: access(),
        connected: lock(&app).db.sources.values().any(Source::enabled),
    }
}

/// Kept for older clients. Permission alone never selects every calendar.
#[tauri::command]
#[specta::specta]
pub async fn connect_calendar(app: AppHandle) -> Result<CalendarStatus, String> {
    tauri::async_runtime::spawn_blocking(request_access)
        .await
        .map_err(|_| "Permission request interrupted.")?;
    Ok(calendar_status(app))
}

#[tauri::command]
#[specta::specta]
pub fn disconnect_calendar(app: AppHandle) -> CalendarStatus {
    let mut state = lock(&app);
    let mut db = state.db.clone();
    db.sources.remove("mac");
    db.migrated = true;
    let _ = state.save(&app, db);
    drop(state);
    calendar_status(app)
}

#[tauri::command]
#[specta::specta]
pub fn change_calendar_reminders_setting(app: AppHandle, enabled: bool) -> Result<(), String> {
    let mut settings = crate::settings::get_settings(&app);
    settings.calendar_reminders = enabled;
    crate::settings::write_settings(&app, settings);
    Ok(())
}

pub(crate) fn event_by_id(app: &AppHandle, id: &str) -> Option<CalendarEvent> {
    lock(app)
        .db
        .filtered(true, false, |event| event.id == id)
        .into_iter()
        .next()
}

#[tauri::command]
#[specta::specta]
pub async fn calendar_agenda(app: AppHandle, include_hidden: bool) -> Vec<CalendarEvent> {
    let (from, to) = window();
    lock(&app)
        .db
        .filtered(include_hidden, false, |e| e.end > from && e.start < to)
}

#[tauri::command]
#[specta::specta]
pub async fn upcoming_meetings(app: AppHandle) -> Vec<CalendarEvent> {
    let now = now();
    calendar_agenda(app, false)
        .await
        .into_iter()
        .filter(|e| e.end > now)
        .collect()
}

/// The meeting happening now, to name a new recording after.
#[tauri::command]
#[specta::specta]
pub async fn current_calendar_meeting(app: AppHandle) -> Option<CalendarEvent> {
    tauri::async_runtime::spawn_blocking(move || current_meeting(&app))
        .await
        .ok()
        .flatten()
}

/// Opens Privacy & Security → Calendars, to turn access back on.
#[tauri::command]
#[specta::specta]
pub fn open_calendar_privacy(app: AppHandle) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars",
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn calendar_notifications(app: AppHandle, action: String) -> Result<String, String> {
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        if action == "settings" {
            use tauri_plugin_opener::OpenerExt;
            app.opener().open_url("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=com.silkscribe.app",None::<&str>).map_err(|e|e.to_string())?;
            return Ok("denied".into());
        }
        if !matches!(action.as_str(), "check" | "request") {
            return Err("Invalid notification action".into());
        }
        tauri::async_runtime::spawn_blocking(move || {
            notifications::access(action == "request").to_owned()
        })
        .await
        .map_err(|_| "Could not check notifications".into())
    }
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    {
        let _ = (app, action);
        Ok("unavailable".into())
    }
}

/// Remind from this long before a meeting starts…
const REMIND_BEFORE: f64 = 70.0;
/// …until this long after.
const REMIND_AFTER: f64 = 120.0;

/// Meetings to remind about now: starting within a minute or just started,
/// not reminded about before.
fn due_reminders(
    events: Vec<CalendarEvent>,
    now: f64,
    reminded: &HashSet<String>,
) -> Vec<CalendarEvent> {
    events
        .into_iter()
        .filter(|event| {
            event.end > now
                && !event.all_day
                && event.start - now <= REMIND_BEFORE
                && now - event.start <= REMIND_AFTER
                && !reminded.contains(&event.id)
        })
        .collect()
}

fn window() -> (f64, f64) {
    let now = now();
    (now - 7. * 86400., now + 30. * 86400.)
}
fn digest(s: &str) -> String {
    format!("{:x}", Sha256::digest(s.as_bytes()))
}
fn identity(uid: &str, original: Option<i64>) -> String {
    digest(&format!(
        "{}:{}",
        uid.trim(),
        original.map(|v| v.to_string()).unwrap_or_default()
    ))
}

fn is_teams(url: &Url) -> bool {
    url.domain().is_some_and(|host| {
        [
            "teams.microsoft.com",
            "teams.live.com",
            "teams.cloud.microsoft",
        ]
        .iter()
        .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")))
    }) && ["/l/meetup-join/", "/meet/"].iter().any(|prefix| {
        url.path()
            .strip_prefix(prefix)
            .is_some_and(|rest| !rest.trim_matches('/').is_empty())
    })
}
fn find_link(text: &str) -> Option<String> {
    static URL: once_cell::sync::Lazy<regex::Regex> =
        once_cell::sync::Lazy::new(|| regex::Regex::new(r#"https://[^\s<>"']+"#).unwrap());
    URL.find_iter(text).take(50).find_map(|s| {
        if s.as_str().len() > 4096 {
            return None;
        }
        let url = Url::parse(s.as_str().trim_end_matches([')', ',', '.', ';'])).ok()?;
        if url.scheme() != "https"
            || url.password().is_some()
            || !url.username().is_empty()
            || url.port().is_some()
        {
            return None;
        }
        let host = url.domain()?;
        let path = url.path();
        let domain = |d: &str| host == d || host.ends_with(&format!(".{d}"));
        let supported = if domain("zoom.us") || domain("zoom.com") {
            ["/j/", "/my/", "/w/", "/s/", "/wc/"].iter().any(|prefix| {
                path.strip_prefix(prefix)
                    .is_some_and(|rest| !rest.trim_matches('/').is_empty())
            })
        } else if host == "meet.google.com" {
            {
                static MEET: once_cell::sync::Lazy<regex::Regex> =
                    once_cell::sync::Lazy::new(|| {
                        regex::Regex::new(
                            r"^/(?:[a-z]{3}-[a-z]{4}-[a-z]{3}|lookup/[A-Za-z0-9_-]+)/?$",
                        )
                        .unwrap()
                    });
                MEET.is_match(path)
            }
        } else if is_teams(&url) {
            true
        } else {
            (domain("webex.com") || domain("whereby.com") || domain("around.co")) && path.len() > 1
        };
        supported.then(|| url.into())
    })
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct RawEvent {
    uid: String,
    series: Option<String>,
    original: Option<i64>,
    calendar_id: String,
    title: String,
    start: f64,
    end: f64,
    attendees: u32,
    link: Option<String>,
}
impl RawEvent {
    fn normalize(self, account: &Account) -> Option<CalendarEvent> {
        if self.uid.trim().is_empty() || self.end <= self.start {
            return None;
        }
        let cal = account
            .calendars
            .iter()
            .find(|c| c.selected && c.id == self.calendar_id)?;
        let color = cal
            .color
            .strip_prefix('#')
            .filter(|s| s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit()))
            .map(|_| cal.color.clone());
        let title: String = self
            .title
            .chars()
            .filter(|c| !c.is_control())
            .take(512)
            .collect();
        Some(CalendarEvent {
            id: identity(&self.uid, self.original),
            series: digest(self.series.as_deref().unwrap_or(&self.uid)),
            recurring: self.original.is_some() || self.series.is_some(),
            calendar_id: self.calendar_id,
            calendar: cal.name.clone(),
            provider: Some(account.provider.clone()),
            color,
            title: if title.trim().is_empty() {
                "Meeting".into()
            } else {
                title
            },
            start: self.start,
            end: self.end,
            attendees: self.attendees,
            join_url: self.link.as_deref().and_then(find_link),
            ..Default::default()
        })
    }
}

#[derive(Deserialize, Type, Default)]
#[serde(default)]
pub struct CalendarAction {
    action: String,
    attempt: String,
    provider: String,
    id: String,
    input: String,
    selected: Vec<String>,
    muted: Vec<String>,
    enabled: bool,
}
#[derive(Serialize, Type)]
pub struct CalendarPanel {
    accounts: Vec<Account>,
    google: bool,
    microsoft: bool,
    feeds: bool,
    access: CalendarAccess,
    show_titles: bool,
    include_solo: bool,
    muted_series: Vec<String>,
    preview: Option<Account>,
    stats: Option<Stats>,
    syncing: Vec<String>,
}
fn panel(app: &AppHandle, attempt: &str) -> Result<CalendarPanel, String> {
    let state = lock(app);
    if state.unavailable {
        return Err("Calendar storage unavailable. Check free space and restart.".into());
    }
    let pending = state.pending.as_ref().filter(|p| p.attempt == attempt);
    Ok(CalendarPanel {
        accounts: state
            .db
            .sources
            .values()
            .map(|s| s.account.clone())
            .collect(),
        preview: pending.map(|p| p.source.account.clone()),
        stats: pending.and_then(|p| p.stats.clone()),
        access: access(),
        google: providers::configured("google").is_some(),
        microsoft: providers::configured("microsoft").is_some(),
        feeds: cfg!(target_os = "macos"),
        show_titles: state.db.show_titles,
        include_solo: state.db.include_solo,
        muted_series: state.db.muted_series.iter().cloned().collect(),
        syncing: state.syncing.iter().cloned().collect(),
    })
}
fn choose(source: &mut Source, req: &CalendarAction) -> Result<(), String> {
    for c in &mut source.account.calendars {
        c.selected = req.selected.contains(&c.id);
        c.muted = req.muted.contains(&c.id);
    }
    if !source.account.calendars.iter().any(|c| c.selected) {
        return Err("Select at least one calendar or disconnect this account.".into());
    }
    source.rows.retain(|e| {
        source
            .account
            .calendars
            .iter()
            .any(|c| c.selected && c.id == e.calendar_id)
    });
    Ok(())
}
fn discover(app: &AppHandle, req: &CalendarAction) -> Result<(), String> {
    if req.attempt.is_empty() {
        return Err("Missing setup attempt.".into());
    }
    {
        let mut state = lock(app);
        state.pending = None;
        state.attempt = req.attempt.clone();
    }
    let mut pending = match req.provider.as_str() {
        "mac" => Pending {
            source: mac::discover(true)?,
            ..Default::default()
        },
        "google" | "microsoft" => providers::connect(app, &req.provider, &req.attempt)?,
        "feed" | "file" => import::preview(&req.provider, &req.input)?,
        _ => return Err("Unknown provider.".into()),
    };
    pending.attempt = req.attempt.clone();
    let mut state = lock(app);
    if state.attempt != req.attempt {
        return Err("Cancelled.".into());
    }
    let id = &pending.source.account.id;
    if !req.id.is_empty() && req.id != *id {
        if req.provider == "feed"
            && state
                .db
                .sources
                .get(&req.id)
                .is_some_and(|s| s.account.provider == "feed")
        {
            pending.source.account.id = req.id.clone();
        } else {
            return Err(
                "That’s a different account. Choose Add account to connect it separately.".into(),
            );
        }
    }
    if let Some(old) = state.db.sources.get(&pending.source.account.id) {
        pending.source.reuse_selection(old);
    }
    if let Some(stats) = &mut pending.stats {
        let existing = state
            .db
            .agenda(true, false)
            .into_iter()
            .map(|e| e.id)
            .collect::<HashSet<_>>();
        stats.duplicates += pending
            .source
            .rows
            .iter()
            .filter(|e| existing.contains(&e.id))
            .count();
    }
    state.pending = Some(pending);
    Ok(())
}

// Keep the calendar mutex across this operation. Rotation during a background
// refresh cannot interleave with confirmation, disconnect or compensation.
fn persist_connection(
    previous: Option<&str>,
    next: Option<&str>,
    mut write: impl FnMut(Option<&str>) -> Result<(), String>,
    persist: impl FnOnce() -> Result<(), String>,
) -> Result<(), String> {
    if previous == next {
        return persist();
    }
    write(next)?;
    if let Err(error) = persist() {
        write(previous).map_err(|_| {
            "Calendar storage failed and the Keychain change could not be reversed. Check your Keychain and reconnect this calendar.".to_owned()
        })?;
        return Err(error);
    }
    Ok(())
}

#[cfg(test)]
mod connection_tests {
    use super::persist_connection;

    #[test]
    fn failed_cache_write_rolls_back_connect_reconnect_and_disconnect() {
        for (prior, replacement) in [
            (None, Some("first")),
            (Some("first"), Some("rotated")),
            (Some("first"), None),
        ] {
            let mut saved = prior.map(str::to_owned);
            let mut writes = Vec::new();
            let result = persist_connection(
                prior,
                replacement,
                |value| {
                    saved = value.map(str::to_owned);
                    writes.push(saved.clone());
                    Ok(())
                },
                || Err("disk full".into()),
            );
            assert_eq!(result.unwrap_err(), "disk full");
            assert_eq!(saved.as_deref(), prior);
            assert_eq!(
                writes,
                vec![replacement.map(str::to_owned), prior.map(str::to_owned)]
            );
        }
    }

    #[test]
    fn credentials_and_cache_commit_together_or_report_a_rollback_failure() {
        let failed = persist_connection(
            None,
            Some("test"),
            |_| Err("locked".into()),
            || panic!("cache should stay intact"),
        );
        assert_eq!(failed.unwrap_err(), "locked");
        let mut calls = 0;
        persist_connection(
            Some("test"),
            None,
            |_| {
                calls += 1;
                Ok(())
            },
            || Ok(()),
        )
        .unwrap();
        assert_eq!(calls, 1);
        let error = persist_connection(
            None,
            Some("new secret"),
            |next| {
                if next.is_some() {
                    Ok(())
                } else {
                    Err("locked".into())
                }
            },
            || Err("disk full".into()),
        )
        .unwrap_err();
        assert!(error.contains("could not be reversed"));
        assert!(!error.contains("new secret"));
    }
}

fn update(app: &AppHandle, req: CalendarAction) -> Result<CalendarPanel, String> {
    if req.action != "cancel" && lock(app).unavailable {
        return Err("Calendar storage unavailable. Check free space and restart.".into());
    }
    match req.action.as_str() {
        "list" => return panel(app, &req.attempt),
        "cancel" => {
            let mut s = lock(app);
            if s.attempt == req.attempt {
                s.pending = None;
                s.attempt.clear()
            }
            drop(s);
            return panel(app, "");
        }
        "discover" => {
            discover(app, &req)?;
            return panel(app, &req.attempt);
        }
        "refresh" => {
            sync(app, &req.id, true);
            return panel(app, "");
        }
        _ => {}
    }
    let mut state = lock(app);
    let mut db = state.db.clone();
    let mut sync_id = None;
    let mut credential_change: Option<(String, Option<String>)> = None;
    match req.action.as_str() {
        "confirm" => {
            let pending = state
                .pending
                .as_ref()
                .filter(|p| p.attempt == req.attempt)
                .ok_or("This preview expired. Reconnect to try again.")?;
            let mut source = pending.source.clone();
            choose(&mut source, &req)?;
            let id = source.account.id.clone();
            source.revision = db.sources.get(&id).map_or(1, |s| s.revision + 1);
            if let Some(secret) = &pending.secret {
                credential_change = Some((id.clone(), Some(secret.clone())));
            }
            if matches!(source.account.provider.as_str(), "file" | "feed") {
                source.account.last_sync = now();
                source.retry = now() + 900.;
            } else {
                sync_id = Some(id.clone());
            }
            db.sources.insert(id, source);
            db.migrated = true;
        }
        "disconnect" => {
            if let Some(source) = db.sources.remove(&req.id) {
                if matches!(
                    source.account.provider.as_str(),
                    "feed" | "google" | "microsoft"
                ) {
                    credential_change = Some((req.id.clone(), None));
                }
            }
        }
        "pause" | "select" => {
            let source = db
                .sources
                .get_mut(&req.id)
                .ok_or("This account was removed.")?;
            if req.action == "select" {
                choose(source, &req)?
            } else {
                source.account.paused = req.enabled
            }
            source.revision += 1;
            if !source.account.paused && source.account.provider != "file" {
                source.retry = 0.;
                sync_id = Some(req.id.clone())
            }
        }
        "titles" => db.show_titles = req.enabled,
        "solo" => db.include_solo = req.enabled,
        "mute_series" => {
            if req.enabled {
                db.muted_series.insert(req.id.clone());
            } else {
                db.muted_series.remove(&req.id);
            }
        }
        _ => return Err("Unknown calendar action.".into()),
    }
    let left = db.agenda(true, false);
    db.prompted.retain(|k, _| left.iter().any(|e| e.id == *k));
    db.snoozed.retain(|k, _| left.iter().any(|e| e.id == *k));
    if let Some((id, replacement)) = credential_change {
        let previous = providers::stored_credential(&id)?;
        persist_connection(
            previous.as_deref(),
            replacement.as_deref(),
            |value| providers::save_credential(&id, value),
            || state.save(app, db),
        )?;
    } else {
        state.save(app, db)?;
    }
    if matches!(req.action.as_str(), "confirm" | "disconnect") {
        state.pending = None;
        state.attempt.clear()
    }
    drop(state);
    expire_prompt(app);
    if let Some(id) = sync_id {
        sync(app, &id, true)
    }
    panel(app, "")
}

#[tauri::command]
#[specta::specta]
pub async fn calendar_manage(
    app: AppHandle,
    request: CalendarAction,
) -> Result<CalendarPanel, String> {
    tauri::async_runtime::spawn_blocking(move || update(&app, request))
        .await
        .map_err(|_| "Calendar setup interrupted.")?
}

fn sync(app: &AppHandle, id: &str, force: bool) {
    let mut source = {
        let mut state = lock(app);
        let Some(source) = state.db.sources.get(id) else {
            return;
        };
        if source.account.paused
            || source.account.provider == "file"
            || (source.retry > now()
                && source
                    .account
                    .error
                    .as_ref()
                    .is_some_and(|s| s.starts_with("Rate limited.")))
            || (!force && (source.retry > now() || source.account.revoked))
        {
            return;
        }
        let source = source.clone();
        if !state.syncing.insert(id.to_owned()) {
            return;
        }
        source
    };
    let result = match source.account.provider.as_str() {
        "mac" => mac::read(&mut source),
        "feed" => import::refresh(&mut source),
        _ => providers::sync(app, &mut source),
    };
    let mut state = lock(app);
    state.syncing.remove(id);
    let mut db = state.db.clone();
    let Some(old) = db
        .sources
        .get_mut(id)
        .filter(|s| s.revision == source.revision)
    else {
        return;
    };
    match result {
        Ok(()) => {
            source.account.last_sync = now();
            source.account.error = None;
            source.account.revoked = false;
            source.failures = 0;
            source.retry = now()
                + match source.account.provider.as_str() {
                    "mac" => 120.,
                    "feed" => 900.,
                    _ => 300.,
                };
            *old = source
        }
        Err(error) => {
            old.failures = old.failures.saturating_add(1);
            let retry = error
                .strip_prefix("Rate limited. Retry after ")
                .and_then(|s| s.split_whitespace().next()?.parse::<f64>().ok());
            old.retry = now() + retry.unwrap_or(30. * 2f64.powi(old.failures.min(7) as i32));
            if error == providers::REVOKED
                || error.contains("access was denied")
                || old.account.provider == "mac" && access() != CalendarAccess::Granted
                || error.starts_with("No selected calendars remain")
            {
                old.account.revoked = true;
                old.rows.clear();
            }
            old.account.error = Some(error)
        }
    }
    if state.save(app, db).is_err() {
        log::warn!("Calendar cache could not be saved")
    }
    drop(state);
    expire_prompt(app)
}

fn recording(app: &AppHandle) -> bool {
    app.try_state::<std::sync::Arc<crate::workspace::Workspace>>()
        .is_some_and(|ws| ws.meeting_active.load(Ordering::SeqCst))
}
fn refresh_loop(app: AppHandle) {
    let mut last = 0.;
    loop {
        let mut state = lock(&app);
        if !state.db.migrated {
            let mut db = state.db.clone();
            if crate::settings::get_settings(&app).calendar_connected
                && access() == CalendarAccess::Granted
            {
                drop(state);
                let migrated = mac::discover(false);
                state = lock(&app);
                db = state.db.clone();
                if let Ok(mut source) = migrated {
                    for c in &mut source.account.calendars {
                        c.selected = true
                    }
                    db.sources.entry("mac".into()).or_insert(source);
                }
            }
            db.migrated = true;
            let _ = state.save(&app, db);
        }
        let wake = now() - last > 80.;
        last = now();
        let due = state
            .db
            .sources
            .values()
            .filter(|s| {
                !s.account.paused
                    && s.account.provider != "file"
                    && !s.account.revoked
                    && (s.retry <= last || wake && s.failures == 0)
            })
            .map(|s| s.account.id.clone())
            .collect::<Vec<_>>();
        drop(state);
        for id in due {
            if recording(&app) {
                break;
            }
            sync(&app, &id, wake)
        }
        std::thread::sleep(Duration::from_secs(30));
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct PromptChoice {
    id: String,
    start: f64,
    title: Option<String>,
    join: bool,
}

fn expire_prompt(app: &AppHandle) {
    let Some(p) = crate::meeting_orb::meeting_orb_snapshot(app.clone()).prompt else {
        return;
    };
    if p.choices.is_empty() {
        return;
    }
    let state = lock(app);
    let active = state.db.agenda(false, true);
    if p.choices.iter().any(|c| {
        !active
            .iter()
            .any(|e| e.id == c.id && e.start == c.start && e.end > now())
    }) {
        drop(state);
        crate::meeting_orb::dismiss_prompt(app)
    }
}

pub fn offer(app: &AppHandle, call: Option<crate::app_context::FocusedApp>) {
    use crate::meeting_orb::{self, MeetingPrompt};
    if recording(app) {
        return;
    }
    if meeting_orb::is_prompting(app) {
        if let Some(call) = call {
            meeting_orb::attach_call(app, call)
        }
        return;
    }
    let mut state = lock(app);
    let db = &state.db;
    let now = now();
    let events = db.filtered(false, true, |e| e.end > now && e.start <= now + 300.);
    let shown = db
        .prompted
        .iter()
        .filter_map(|(id, start)| {
            events
                .iter()
                .any(|e| e.id == *id && e.start == *start && e.end > now)
                .then_some(id.clone())
        })
        .collect::<HashSet<_>>();
    let mut due = if call.is_some() {
        events
            .into_iter()
            .filter(|e| e.start <= now + 300. && e.end > now)
            .collect::<Vec<_>>()
    } else {
        let snooze = events
            .iter()
            .filter(|e| e.end > now && db.snoozed.get(&e.id).is_some_and(|t| *t <= now))
            .cloned()
            .collect::<Vec<_>>();
        let mut due = due_reminders(events, now, &shown);
        due.extend(snooze);
        if due.is_empty() {
            return;
        }
        due
    };
    let matched = !due.is_empty();
    due.retain(|e| !shown.contains(&e.id) || db.snoozed.get(&e.id).is_some_and(|t| *t <= now));
    if matched && due.is_empty() {
        return;
    }
    let mut seen = HashSet::new();
    due.retain(|e| seen.insert(e.id.clone()));
    let choices = due
        .iter()
        .map(|e| PromptChoice {
            id: e.id.clone(),
            start: e.start,
            title: db.show_titles.then(|| e.title.clone()),
            join: e.join_url.is_some(),
        })
        .collect::<Vec<_>>();
    let single = (due.len() == 1).then(|| &due[0]);
    let title = single.and_then(|e| db.show_titles.then(|| e.title.clone()));
    let prompt = MeetingPrompt {
        app: call,
        title,
        event_id: single.map(|e| e.id.clone()),
        choices,
    };
    if !meeting_orb::show_prompt(app, prompt) {
        return;
    }
    if !due.is_empty() {
        let mut next = db.clone();
        next.prompted.retain(|_, t| *t > now - 86400.);
        next.snoozed.retain(|_, t| *t > now - 86400.);
        for event in due {
            next.snoozed.remove(&event.id);
            next.prompted.insert(event.id, event.start);
        }
        let _ = state.save(app, next);
    }
}

// Resolve the occurrence from the current calendar, never a URL provided
// by a webview. Apply the time check after merging provider copies so an
// out-of-date export cannot override a moved or ended direct invitation.
fn join_target(
    db: &Store,
    id: &str,
    reminder_start: Option<f64>,
    at: f64,
) -> Result<(CalendarEvent, String), String> {
    let event = db
        .filtered(false, reminder_start.is_some(), |e| e.id == id)
        .into_iter()
        .find(|e| e.end > at && reminder_start.is_none_or(|start| start == e.start))
        .ok_or("This meeting has changed. Open the agenda.")?;
    let url = event
        .join_url
        .as_deref()
        .and_then(|link| find_link(link).filter(|valid| valid == link))
        .ok_or("No supported meeting link.")?;
    Ok((event, url))
}

fn note_opened(payload: &str, expected: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(payload)
        .is_ok_and(|reply| reply["id"] == expected && reply["opened"] == true)
}

/// A delivered event only says that IPC succeeded. The main editor still has
/// to save any dirty note, load this document and commit navigation. Give each
/// attempt a fresh response channel so late replies cannot authorize a retry.
async fn open_join_note(app: &AppHandle, id: &str, prepare_capture: bool) -> Result<(), String> {
    use tauri::Listener;

    const WAIT: Duration = Duration::from_secs(15);
    let token = providers::random().map_err(|_| "Couldn’t prepare Join. Try again.")?;
    let ack = format!("calendar-note-ack-{token}");
    let expected = id.to_owned();
    let (send, mut receive) = tauri::async_runtime::channel(1);
    let listener = app.once(ack.clone(), move |event| {
        let _ = send.try_send(note_opened(event.payload(), &expected));
    });
    let request = serde_json::json!({
        "id": id, "ack": ack, "prepare_capture":prepare_capture, "expires_at": ((now() + WAIT.as_secs_f64()) * 1000.) as i64,
    });
    // Cold launch can deliver the notification before React installs its listener.
    // Send again only on a new workspace mount, with the same one-use acknowledgement.
    let main = app.clone();
    let resend = request.clone();
    let ready = app.listen("workspace-join-ready", move |_| {
        let _ = main.emit_to("main", "workspace-join-note", &resend);
    });
    let result = match app.emit_to("main", "workspace-join-note", request) {
        Err(_) => Err("Couldn’t open the note. Try Join again."),
        Ok(()) => match tokio::time::timeout(WAIT, receive.recv()).await {
            Ok(Some(true)) => Ok(()),
            Ok(_) => Err("Couldn’t open the note. Check your unsaved changes and try Join again."),
            Err(_) => Err("The note didn’t open in time. Try Join again."),
        },
    };
    app.unlisten(ready);
    app.unlisten(listener);
    result.map_err(str::to_owned)
}

async fn join_meeting(
    app: &AppHandle,
    id: &str,
    reminder_start: Option<f64>,
    notification: Option<&str>,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let resolve = || {
        let db = &lock(app).db;
        let target = join_target(db, id, reminder_start, now())?;
        #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
        if let Some(token) = notification {
            if notifications::key(&target.0).as_deref() != Some(token) {
                return Err("The invitation changed. Check Home before joining.".into());
            }
        }
        let _ = notification;
        Ok::<_, String>(target)
    };
    let (event, url) = resolve()?;
    // Preparing is idempotent on the occurrence ID, including moved meetings.
    // Never start capture from Join, even when the alert detected a call app.
    let note = crate::workspace::personal::workspace_prepare(
        app.clone(),
        event.title,
        Some(event.id),
        None,
        None,
    )
    .await?;
    crate::show_main_window(app);
    open_join_note(app, &note.id, notification.is_some()).await?;
    // Sync or disconnect may have completed while the note was being saved.
    let (current, link) = resolve()?;
    if current.start != event.start || link != url {
        return Err("This meeting has changed. Open the agenda.".into());
    }
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| "Your note is ready, but the meeting link couldn’t open. Try Join again.")?;
    // Leave a failed Join retryable and never dismiss a different reminder.
    if crate::meeting_orb::meeting_orb_snapshot(app.clone())
        .prompt
        .is_some_and(|p| {
            p.choices
                .iter()
                .any(|choice| choice.id == id && choice.start == current.start)
        })
    {
        crate::meeting_orb::dismiss_prompt(app);
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn calendar_prompt(app: AppHandle, action: String, id: String) -> Result<(), String> {
    use crate::meeting_orb;
    if action == "join-home" {
        return join_meeting(&app, &id, None, None).await;
    }
    let mut prompt = meeting_orb::meeting_orb_snapshot(app.clone())
        .prompt
        .ok_or("This prompt expired.")?;
    let choice = prompt.choices.iter().find(|c| c.id == id);
    if action == "join" {
        let selected = choice
            .filter(|c| c.join)
            .ok_or("Choose a meeting with a call link.")?;
        return join_meeting(&app, &id, Some(selected.start), None).await;
    }
    let event = if id == "new" {
        None
    } else {
        let c = choice.ok_or("Choose a meeting.")?;
        Some(
            lock(&app)
                .db
                .agenda(false, true)
                .into_iter()
                .find(|e| e.id == c.id && e.start == c.start && e.end > now())
                .ok_or("This meeting has changed. Open the agenda.")?,
        )
    };
    match action.as_str() {
        "snooze" | "mute" => {
            let mut state = lock(&app);
            let mut db = state.db.clone();
            let e = event.ok_or("Choose a calendar meeting.")?;
            if action == "snooze" {
                db.snoozed.insert(e.id, now() + 300.);
            } else {
                db.muted_series.insert(e.series);
            }
            state.save(&app, db)?;
        }
        "open" => {
            crate::show_main_window(&app);
            app.emit("calendar-open-note", id)
                .map_err(|_| "Couldn’t open the note.")?;
        }
        "start" => {
            if recording(&app) {
                return Err("Already recording.".into());
            }
            prompt.event_id = event.as_ref().map(|e| e.id.clone());
            prompt.title = event.map(|e| e.title);
            crate::show_main_window(&app);
            app.emit("meeting-call-start", prompt)
                .map_err(|_| "Couldn’t start recording.")?;
        }
        _ => return Err("Unknown reminder action.".into()),
    }
    meeting_orb::dismiss_prompt(&app);
    Ok(())
}

pub fn start(app: AppHandle) {
    app.manage(State(std::sync::Mutex::new(Runtime::load(&app))));
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    notifications::start(&app);
    let handle = app.clone();
    std::thread::spawn(move || refresh_loop(handle));
    #[cfg(target_os = "macos")]
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(12));
        let settings = crate::settings::get_settings(&app);
        if !settings.has_completed_onboarding || !settings.calendar_reminders || recording(&app) {
            continue;
        }
        if crate::meeting_orb::is_prompting(&app) {
            expire_prompt(&app);
            continue;
        }
        #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
        notifications::offer_meetings(&app);
        offer(&app, None)
    });
}
#[cfg(test)]
mod tests {
    use super::*;

    fn event(id: &str, start: f64, minutes: f64) -> CalendarEvent {
        CalendarEvent {
            id: id.into(),
            title: id.into(),
            start,
            end: start + minutes * 60.0,
            all_day: false,
            calendar: "Work".into(),
            attendees: 3,
            join_url: None,
            ..Default::default()
        }
    }

    #[test]
    fn only_meetings_with_people_or_a_call_count() {
        let mut solo = event("Focus time", 0.0, 60.0);
        solo.attendees = 0;
        assert!(!solo.is_meeting());
        solo.join_url = Some("https://zoom.us/j/1".into());
        assert!(solo.is_meeting());
        let mut day = event("Offsite", 0.0, 60.0);
        day.all_day = true;
        assert!(!day.is_meeting());
    }

    #[test]
    fn upcoming_skips_meetings_that_ended() {
        let now = 10_000.0;
        let upcoming = vec![
            event("Ended", now - 3600.0, 30.0),
            event("Now", now - 600.0, 30.0),
            event("Later", now + 3600.0, 30.0),
        ]
        .into_iter()
        .filter(|e| e.end > now);
        let titles: Vec<_> = upcoming.map(|e| e.title).collect();
        assert_eq!(titles, ["Now", "Later"]);
    }

    #[test]
    fn simultaneous_meetings_require_a_choice() {
        let now = 10_000.0;
        let current = current_in(
            vec![
                event("Long workshop", now - 3600.0, 180.0),
                event("Standup", now - 60.0, 15.0),
                event("Tomorrow", now + 86_400.0, 30.0),
            ],
            now,
        );
        assert!(current.is_none());
        // A meeting about to start counts too.
        let soon = current_in(vec![event("Soon", now + 120.0, 30.0)], now);
        assert_eq!(soon.unwrap().title, "Soon");
        assert!(current_in(vec![event("Later", now + 900.0, 30.0)], now).is_none());
    }

    #[test]
    fn each_meeting_is_reminded_about_once_around_its_start() {
        let now = 10_000.0;
        let mut reminded = HashSet::new();
        let events = vec![
            event("Starting", now + 50.0, 30.0),
            event("Started", now - 60.0, 30.0),
            event("Under way", now - 900.0, 30.0),
            event("Later", now + 600.0, 30.0),
        ];
        let due = due_reminders(events.clone(), now, &reminded);
        let titles: Vec<_> = due.iter().map(|e| e.title.as_str()).collect();
        assert_eq!(titles, ["Starting", "Started"]);
        reminded.extend(due.into_iter().map(|e| e.id));
        assert!(due_reminders(events, now, &reminded).is_empty());
    }
}
#[cfg(test)]
mod agenda_tests {
    use super::*;
    #[test]
    fn validated_calls_only() {
        assert_eq!(
            find_link("Join: https://team.zoom.us/j/123?pwd=abc."),
            Some("https://team.zoom.us/j/123?pwd=abc".into())
        );
        for invalid in [
            "https://zoom.us.example.com/j/a",
            "https://user@zoom.us/j/12",
            "http://zoom.us/j/1",
            "https://zoom.us/account",
            "https://zoom.us:4333/j/a",
        ] {
            assert!(find_link(invalid).is_none())
        }
    }
    fn source(provider: &str) -> Source {
        let cal = Choice {
            id: "work".into(),
            name: "Work".into(),
            selected: true,
            ..Default::default()
        };
        let account = Account {
            id: provider.into(),
            provider: provider.into(),
            calendars: vec![cal],
            ..Default::default()
        };
        let rows = [("a", Some(1)), ("a", Some(2)), ("b", None)]
            .into_iter()
            .map(|(uid, original)| {
                RawEvent {
                    uid: uid.to_string(),
                    title: "Same title".into(),
                    calendar_id: "work".into(),
                    original,
                    start: 100.,
                    end: 200.,
                    attendees: 1,
                    ..Default::default()
                }
                .normalize(&account)
                .unwrap()
            })
            .collect();
        Source {
            account,
            rows,
            ..Default::default()
        }
    }
    #[test]
    fn join_requires_an_explicit_success_for_the_requested_note() {
        assert!(note_opened(r#"{"id":"one","opened":true}"#, "one"));
        for reply in [
            r#"{"id":"two","opened":true}"#,
            r#"{"id":"one","opened":false}"#,
            r#"{"id":"one","opened":"true"}"#,
            r#"{"id":"one"}"#,
            "invalid",
        ] {
            assert!(!note_opened(reply, "one"));
        }
    }

    #[test]
    fn join_resolves_the_selected_occurrence_even_when_the_series_reuses_a_room() {
        let mut db = Store::default();
        let mut account = source("google");
        let room = "https://meet.google.com/abc-defg-hij";
        for row in &mut account.rows {
            row.join_url = Some(room.into());
        }
        let first = account.rows[0].id.clone();
        let second = account.rows[1].id.clone();
        let series = account.rows[0].series.clone();
        db.sources.insert("google".into(), account);
        assert_ne!(first, second);
        for start in [None, Some(100.)] {
            let (event, link) = join_target(&db, &second, start, 150.).unwrap();
            assert_eq!(event.id, second);
            assert_eq!(link, room);
        }
        assert!(join_target(&db, "new", None, 150.).is_err());
        assert!(join_target(&db, &second, None, 200.).is_err());
        db.muted_series.insert(series);
        assert!(join_target(&db, &first, Some(100.), 150.).is_err());
        assert!(join_target(&db, &first, None, 150.).is_ok());
        db.sources.get_mut("google").unwrap().account.paused = true;
        assert!(join_target(&db, &first, None, 150.).is_err());
    }

    #[test]
    fn filtered_direct_occurrence_never_revives_an_exported_call_link() {
        let mut db = Store::default();
        let mut file = source("file");
        let id = file.rows[0].id.clone();
        file.rows[0].join_url = Some("https://zoom.us/j/1".into());
        db.sources.insert("file".into(), file);
        let mut direct = source("google");
        direct.rows[0].attendees = 0;
        direct.rows[0].join_url = None;
        db.sources.insert("google".into(), direct);
        // The organizer removed the call. The updated solo event is hidden.
        assert!(db.agenda(false, false).iter().all(|event| event.id != id));
        assert!(join_target(&db, &id, None, 150.).is_err());
        assert!(join_target(&db, &id, Some(100.), 150.).is_err());

        let direct = db.sources.get_mut("google").unwrap();
        direct.rows[0].join_url = Some("https://zoom.us/j/2".into());
        direct.account.calendars[0].muted = true;
        assert!(join_target(&db, &id, Some(100.), 150.).is_err());
        assert_eq!(
            join_target(&db, &id, None, 150.).unwrap().1,
            "https://zoom.us/j/2"
        );

        // A moved direct event outside the reminder window also wins.
        let direct = db.sources.get_mut("google").unwrap();
        direct.account.calendars[0].muted = false;
        direct.rows[0].start = 500.;
        direct.rows[0].end = 600.;
        assert!(db
            .filtered(false, true, |event| event.start < 300.)
            .iter()
            .all(|event| event.id != id));
        db.sources.get_mut("google").unwrap().account.calendars[0].selected = false;
        assert_eq!(
            join_target(&db, &id, Some(100.), 150.).unwrap().1,
            "https://zoom.us/j/1"
        );
    }

    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    #[test]
    fn teams_action_is_bound_to_one_current_unmuted_invitation() {
        let mut db = Store::default();
        let mut calendar = source("file");
        let event = &mut calendar.rows[0];
        event.join_url = Some("https://teams.microsoft.com/meet/123".into());
        let token = notifications::key(event).unwrap();
        db.prompted.insert(event.id.clone(), event.start);
        db.sources.insert("file".into(), calendar);
        assert!(notifications::target(&db, &token, 150.).is_some());
        assert!(notifications::target(&db, &token, 201.).is_none());
        db.sources.get_mut("file").unwrap().account.calendars[0].muted = true;
        assert!(notifications::target(&db, &token, 150.).is_none());
        let src = db.sources.get_mut("file").unwrap();
        src.account.calendars[0].muted = false;
        src.rows[0].join_url = Some("https://teams.microsoft.com/meet/456".into());
        assert!(notifications::target(&db, &token, 150.).is_none());
        db.sources.clear();
        assert!(notifications::target(&db, &token, 150.).is_none());
    }

    #[test]
    fn join_rejects_stale_reminders_and_invalid_stored_links() {
        let mut db = Store::default();
        let mut snapshot = source("file");
        let id = snapshot.rows[0].id.clone();
        snapshot.rows[0].join_url = Some("https://zoom.us/j/1".into());
        db.sources.insert("file".into(), snapshot);
        let mut fresh = source("google");
        fresh.rows[0].start = 120.;
        fresh.rows[0].join_url = Some("https://zoom.us/j/2".into());
        db.sources.insert("google".into(), fresh);
        assert!(join_target(&db, &id, Some(100.), 150.).is_err());
        let (moved, link) = join_target(&db, &id, Some(120.), 150.).unwrap();
        assert_eq!(moved.id, id);
        assert_eq!(link, "https://zoom.us/j/2");
        for invalid in [
            None,
            Some("https://zoom.us.example.com/j/2"),
            Some("file:///tmp/demo"),
            Some("prefix https://zoom.us/j/2"),
            Some("https://user@zoom.us/j/2"),
            Some("https://zoom.us/j/1 https://zoom.us/j/2"),
        ] {
            db.sources.get_mut("google").unwrap().rows[0].join_url = invalid.map(String::from);
            assert!(join_target(&db, &id, None, 150.).is_err());
            assert!(join_target(&db, &id, Some(120.), 150.).is_err());
        }
    }

    #[test]
    fn duplicates_reconcile_without_merging_other_occurrences() {
        let mut db = Store::default();
        db.sources.insert("file".into(), source("file"));
        db.sources.insert("google".into(), source("google"));
        let events = db.agenda(false, false);
        assert_eq!(events.len(), 3);
        assert!(events
            .iter()
            .all(|e| e.sources.as_ref().unwrap().len() == 2));
        db.sources.remove("google");
        assert_eq!(db.agenda(false, false).len(), 3);
        db.sources.get_mut("file").unwrap().account.calendars[0].muted = true;
        assert!(db.agenda(false, true).is_empty());
        assert_eq!(db.agenda(false, false).len(), 3);
        db.sources.get_mut("file").unwrap().account.paused = true;
        assert!(db.agenda(false, false).is_empty());
    }
    #[test]
    fn newly_seen_calendars_always_require_confirmation() {
        let old = source("google");
        let mut new = old.clone();
        new.account.calendars.push(Choice {
            id: "personal".into(),
            selected: true,
            ..Default::default()
        });
        new.reuse_selection(&old);
        assert!(new.account.calendars[0].selected);
        assert!(!new.account.calendars[1].selected);
    }
}

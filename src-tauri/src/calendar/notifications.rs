use super::*;
use std::ffi::{c_char, CStr, CString};
use std::sync::OnceLock;

unsafe extern "C" {
    fn ss_reminders_start(callback: extern "C" fn(*const c_char, i32));
    fn ss_reminders_access(request: i32) -> i32;
    fn ss_meeting_alert(
        key: *const c_char,
        title: *const c_char,
        start: f64,
        end: f64,
        zoom: i32,
    ) -> i32;
}
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn start(app: &AppHandle) {
    if APP.set(app.clone()).is_ok() {
        unsafe { ss_reminders_start(response) };
    }
}

pub fn access(request: bool) -> &'static str {
    match unsafe { ss_reminders_access(i32::from(request)) } {
        0 => "ask",
        1 => "denied",
        2 => "granted",
        _ => "unavailable",
    }
}

fn zoom_provider(event: &CalendarEvent) -> Option<bool> {
    let link = event.join_url.as_ref()?;
    let canonical = find_link(link)?;
    if canonical != *link {
        return None;
    }
    let url = Url::parse(link).ok()?;
    if is_teams(&url) {
        return Some(false);
    }
    let host = url.domain()?;
    ["zoom.us", "zoom.com"]
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
        .then_some(true)
}

pub(super) fn key(event: &CalendarEvent) -> Option<String> {
    zoom_provider(event)?;
    let link = event.join_url.as_ref()?;
    Some(digest(&format!(
        "{}:{}:{}:{}",
        event.id, event.start, event.end, link
    )))
}

pub(super) fn target(db: &Store, token: &str, at: f64) -> Option<CalendarEvent> {
    db.filtered(false, true, |e| {
        e.end > at && e.start <= at + REMIND_BEFORE && db.prompted.get(&e.id) == Some(&e.start)
    })
    .into_iter()
    .find(|event| key(event).as_deref() == Some(token))
}

extern "C" fn response(identifier: *const c_char, join: i32) {
    let Some(app) = APP.get().cloned() else {
        return;
    };
    if identifier.is_null() {
        return;
    }
    let token = unsafe { CStr::from_ptr(identifier) }
        .to_string_lossy()
        .into_owned();
    static RECENT: std::sync::Mutex<Vec<(String, std::time::Instant)>> =
        std::sync::Mutex::new(Vec::new());
    if join == 1 {
        let mut recent = RECENT.lock().unwrap_or_else(|e| e.into_inner());
        recent.retain(|(_, start)| start.elapsed() < Duration::from_secs(30));
        if recent.iter().any(|(id, _)| id == &token) {
            return;
        }
        recent.push((token.clone(), std::time::Instant::now()));
    }
    tauri::async_runtime::spawn(async move {
        crate::show_main_window(&app);
        if join != 1 {
            return;
        }
        let occurrence = target(&lock(&app).db, &token, now());
        let result = match occurrence {
            Some(e)
                if crate::settings::get_settings(&app).calendar_reminders && !recording(&app) =>
            {
                join_meeting(&app, &e.id, Some(e.start), Some(&token)).await
            }
            _ => Err("Check the current meeting in Home before joining.".into()),
        };
        if let Err(message) = result {
            RECENT
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .retain(|(id, _)| id != &token);
            let _ = app.emit_to("main", "workspace-join-error", message);
        }
    });
}

// The ordinary reminder pass immediately follows this one. Only mark events
// accepted by Notification Center, so denied access and failures use the orb.
pub fn offer_meetings(app: &AppHandle) {
    let at = now();
    let due = {
        let state = lock(app);
        let db = &state.db;
        db.filtered(false, true, |e| {
            e.end > at
                && e.start - at <= REMIND_BEFORE
                && at - e.start <= REMIND_AFTER
                && db.prompted.get(&e.id) != Some(&e.start)
        })
        .into_iter()
        .filter_map(|e| Some((key(&e)?, e)))
        .collect::<Vec<_>>()
    };
    if due.is_empty() || access(false) != "granted" {
        return;
    }
    for (token, event) in due {
        let Some(is_zoom) = zoom_provider(&event) else {
            continue;
        };
        let title = {
            let state = lock(app);
            if state.db.prompted.get(&event.id) == Some(&event.start)
                || !state
                    .db
                    .filtered(false, true, |e| e.id == event.id)
                    .iter()
                    .any(|e| key(e).as_ref() == Some(&token))
            {
                continue;
            }
            if state.db.show_titles && !event.title.trim().is_empty() {
                event.title.as_str()
            } else {
                "Your meeting is starting"
            }
        };
        let (Ok(title), Ok(key)) = (CString::new(title), CString::new(token)) else {
            continue;
        };
        if recording(app) || !crate::settings::get_settings(app).calendar_reminders {
            return;
        }
        if unsafe {
            ss_meeting_alert(
                key.as_ptr(),
                title.as_ptr(),
                event.start,
                event.end,
                i32::from(is_zoom),
            )
        } == 1
        {
            let mut state = lock(app);
            let mut db = state.db.clone();
            db.prompted.retain(|_, t| *t > at - 86400.);
            db.prompted.insert(event.id, event.start);
            let _ = state.save(app, db);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_real_teams_and_zoom_occurrences_have_actions() {
        let mut event = CalendarEvent::default();
        for url in [
            "https://teams.microsoft.com/l/meetup-join/19%3ameeting/0?context=abc",
            "https://teams.live.com/meet/123",
            "https://teams.cloud.microsoft/meet/123",
        ] {
            event.join_url = Some(url.into());
            assert_eq!(zoom_provider(&event), Some(false));
            assert!(key(&event).is_some());
        }
        for url in ["https://zoom.us/j/123", "https://team.zoom.com/my/abc"] {
            event.join_url = Some(url.into());
            assert_eq!(zoom_provider(&event), Some(true));
            assert!(key(&event).is_some());
        }
        for url in [
            "https://teams.microsoft.com.evil.invalid/meet/123",
            "https://teams.microsoft.com/meet/",
            "https://teams.live.com/help",
            "https://zoom.us/j/",
            "https://zoom.us.invalid/j/123",
            "https://meet.google.com/abc-defg-abc",
            "https://teams.live.com@bad.org/meet/123",
            "http://teams.microsoft.com/meet/123",
        ] {
            event.join_url = Some(url.into());
            assert_eq!(key(&event), None);
        }
    }
}

use super::*;
use std::ffi::{c_char, CStr, CString};
use std::sync::OnceLock;

unsafe extern "C" {
    fn ss_reminders_start(callback: extern "C" fn(*const c_char, i32));
    fn ss_reminders_access(request: i32) -> i32;
    fn ss_teams_alert(key: *const c_char, title: *const c_char, start: f64, end: f64) -> i32;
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

pub(super) fn key(event: &CalendarEvent) -> Option<String> {
    let link = event.join_url.as_ref()?;
    let canonical = find_link(link)?;
    if canonical != *link || !is_teams(&Url::parse(link).ok()?) {
        return None;
    }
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
            let _ = app.emit_to("main", "workspace-join-error", message);
        }
    });
}

// The ordinary reminder pass immediately follows this one. Only mark events
// accepted by Notification Center, so denied access and failures use the orb.
pub fn offer_teams(app: &AppHandle) {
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
        if unsafe { ss_teams_alert(key.as_ptr(), title.as_ptr(), event.start, event.end) } == 1 {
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
    fn only_real_teams_occurrences_have_actions() {
        let mut event = CalendarEvent::default();
        for url in [
            "https://teams.microsoft.com/l/meetup-join/19%3ameeting/0?context=abc",
            "https://teams.live.com/meet/123",
            "https://teams.cloud.microsoft/meet/123",
        ] {
            event.join_url = Some(url.into());
            assert!(key(&event).is_some());
        }
        for url in [
            "https://teams.microsoft.com.evil.invalid/meet/123",
            "https://teams.microsoft.com/meet/",
            "https://teams.live.com/help",
            "https://zoom.us/j/123",
            "https://teams.live.com@bad.org/meet/123",
            "http://teams.microsoft.com/meet/123",
        ] {
            event.join_url = Some(url.into());
            assert_eq!(key(&event), None);
        }
    }
}

use super::*;

#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
unsafe extern "C" {
    fn ss_calendar_list() -> *mut std::ffi::c_char;
    fn ss_calendar_events(
        from: f64,
        to: f64,
        ids: *const std::ffi::c_char,
    ) -> *mut std::ffi::c_char;
}
#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
fn decode<T: serde::de::DeserializeOwned>(ptr: *mut std::ffi::c_char) -> Result<T, String> {
    if ptr.is_null() {
        return Err("Check calendar access in System Settings.".into());
    }
    unsafe {
        let data = serde_json::from_slice(std::ffi::CStr::from_ptr(ptr).to_bytes());
        ss_calendar_free(ptr);
        data.map_err(|_| "Could not read Mac calendars.".into())
    }
}
pub fn discover(ask: bool) -> Result<Source, String> {
    if access() != CalendarAccess::Granted
        && (!ask
            || access() != CalendarAccess::NotDetermined
            || request_access() != CalendarAccess::Granted)
    {
        return Err("Reading Mac calendars requires Full Access. Check System Settings.".into());
    }
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        let calendars = decode(unsafe { ss_calendar_list() })?;
        Ok(Source {
            account: Account {
                id: "mac".into(),
                provider: "mac".into(),
                label: "On this Mac".into(),
                calendars,
                ..Default::default()
            },
            ..Default::default()
        })
    }
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    Err("Mac calendars are unavailable in this build.".into())
}

pub fn read(source: &mut Source) -> Result<(), String> {
    #[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
    {
        let mut fresh = discover(false)?;
        fresh.reuse_selection(source);
        let ids: Vec<_> = fresh
            .account
            .calendars
            .iter()
            .filter(|c| c.selected)
            .map(|c| &c.id)
            .collect();
        if ids.is_empty() {
            return Err("No selected calendars remain. Choose calendars again.".into());
        }
        let ids = std::ffi::CString::new(serde_json::to_vec(&ids).unwrap()).unwrap();
        let (from, to) = window();
        let rows: Vec<RawEvent> = decode(unsafe { ss_calendar_events(from, to, ids.as_ptr()) })?;
        source.rows = rows
            .into_iter()
            .filter_map(|raw| raw.normalize(&fresh.account))
            .collect();
        source.account.calendars = fresh.account.calendars;
        Ok(())
    }
    #[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
    {
        let _ = source;
        Err("Mac calendars unavailable.".into())
    }
}

//! Opaque AX references never escape to the webview. Permission to insert
//! text is separate from permission to observe a small edit after insertion.
use super::*;
use crate::app_context::FocusedApp;
use std::sync::atomic::{AtomicU64, Ordering};
static GENERATION: AtomicU64 = AtomicU64::new(1);

pub(crate) fn cancel_external() {
    GENERATION.fetch_add(1, Ordering::AcqRel);
}
#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
pub(super) fn cancelled(generation: u64) -> bool {
    GENERATION.load(Ordering::Acquire) != generation
}

#[cfg(all(target_os = "macos", not(feature = "mac-app-store")))]
mod bridge {
    use super::*;
    use std::ffi::{c_char, c_void, CStr, CString};

    unsafe extern "C" {
        fn ss_edit_focus() -> *mut c_void;
        fn ss_edit_release(field: *mut c_void);
        fn ss_edit_same(field: *mut c_void) -> bool;
        fn ss_edit_empty(field: *mut c_void, bundle: *const c_char) -> bool;
        fn ss_edit_observe(
            field: *mut c_void,
            expected: *const c_char,
            generation: u64,
            is_cancelled: extern "C" fn(u64) -> bool,
        ) -> *mut c_char;
        fn ss_context_free(json: *mut c_char);
    }

    // Retained immutable Swift object. Calls only compare AX identity or read
    // attributes. Each reference is released once, after the final borrow.
    pub(crate) struct FieldIdentity(pub(crate) usize);
    impl Drop for FieldIdentity {
        fn drop(&mut self) {
            unsafe { ss_edit_release(self.0 as *mut c_void) }
        }
    }

    pub(crate) fn focused_field() -> Option<FieldIdentity> {
        let raw = unsafe { ss_edit_focus() };
        (!raw.is_null()).then(|| FieldIdentity(raw as usize))
    }
    pub(crate) fn still_focused(field: &FieldIdentity) -> bool {
        unsafe { ss_edit_same(field.0 as *mut c_void) }
    }

    pub(crate) struct Watch {
        field: FieldIdentity,
        expected: CString,
        text: String,
        generation: u64,
    }

    pub(crate) fn before_paste(
        app: &AppHandle,
        text: &str,
        target: Option<&FocusedApp>,
    ) -> Option<Watch> {
        if !app
            .try_state::<Learning>()?
            .external
            .load(Ordering::Acquire)
            || text.is_empty()
            || text.len() > 1024
            || text.contains(['\n', '\r'])
        {
            return None;
        }
        let generation = GENERATION.load(Ordering::Acquire);
        let bundle = target?.bundle_id.as_str();
        if !matches!(bundle, "com.apple.TextEdit" | "com.apple.mail") {
            return None;
        }
        let settings = get_settings(app);
        if settings.auto_submit
            || !matches!(
                settings.paste_method,
                crate::settings::PasteMethod::Direct | crate::settings::PasteMethod::CtrlV
            )
        {
            return None;
        }
        let field = focused_field()?;
        let bundle = CString::new(bundle).ok()?;
        if !unsafe { ss_edit_empty(field.0 as *mut c_void, bundle.as_ptr()) } {
            return None;
        }
        let suffix = if settings.append_trailing_space {
            " "
        } else {
            ""
        };
        Some(Watch {
            field,
            expected: CString::new(format!("{text}{suffix}")).ok()?,
            text: text.to_string(),
            generation,
        })
    }

    extern "C" fn is_cancelled(generation: u64) -> bool {
        cancelled(generation)
    }

    impl Watch {
        // Borrow the entire owner across the FFI call. Capturing just the
        // integer pointer can release the retained Swift target before the
        // blocking task begins.
        fn edited_text(&self) -> Option<String> {
            let raw = unsafe {
                ss_edit_observe(
                    self.field.0 as *mut c_void,
                    self.expected.as_ptr(),
                    self.generation,
                    is_cancelled,
                )
            };
            if raw.is_null() {
                return None;
            }
            let edited = unsafe { CStr::from_ptr(raw).to_str().ok().map(str::to_owned) };
            unsafe { ss_context_free(raw) };
            edited
        }
    }

    pub(crate) fn after_paste(app: AppHandle, watch: Option<Watch>, take: String) {
        let Some(watch) = watch else { return };
        tauri::async_runtime::spawn_blocking(move || {
            if cancelled(watch.generation) {
                return;
            }
            if let Some(edited) = watch.edited_text() {
                let _ = record_external(
                    &app,
                    &take,
                    &watch.text,
                    edited.trim_end(),
                    watch.generation,
                );
            }
        });
    }
}

#[cfg(not(all(target_os = "macos", not(feature = "mac-app-store"))))]
mod bridge {
    use super::*;
    pub(crate) struct FieldIdentity;
    pub(crate) fn focused_field() -> Option<FieldIdentity> {
        None
    }
    pub(crate) fn still_focused(_: &FieldIdentity) -> bool {
        false
    }
    pub(crate) fn before_paste(_: &AppHandle, _: &str, _: Option<&FocusedApp>) -> Option<()> {
        None
    }
    pub(crate) fn after_paste(_: AppHandle, _: Option<()>, _: String) {}
}
pub(crate) use bridge::*;

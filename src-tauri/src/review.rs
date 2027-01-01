//! A held take is deliberately absent from dictation history, the workspace,
//! MCP, learning and clipboard delivery. One short-lived local review per app.
use crate::{
    learning::FieldIdentity,
    managers::transcription::TranscriptionManager,
    settings::{AppSettings, OverlayPosition},
};
use std::{
    ffi::{c_char, c_void, CString},
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
};
use tauri::{AppHandle, Manager};

unsafe extern "C" {
    fn ss_review_hide();
    fn ss_review_result(id: u64, result: *const c_char);
    fn ss_review_show(
        id: u64,
        text: *const c_char,
        field: *mut c_void,
        top: bool,
        wav: *const u8,
        count: usize,
        action: extern "C" fn(u64, bool),
    );
}

struct Held {
    id: u64,
    app: AppHandle,
    samples: Arc<Vec<f32>>,
    model: String,
    language: String,
    translate: bool,
}
static HELD: Mutex<Option<Held>> = Mutex::new(None);
static NEXT: AtomicU64 = AtomicU64::new(1);

pub(crate) fn hide() {
    HELD.lock().unwrap_or_else(|e| e.into_inner()).take();
    unsafe { ss_review_hide() }
}

extern "C" fn action(id: u64, retry: bool) {
    let mut slot = HELD.lock().unwrap_or_else(|e| e.into_inner());
    let Some(held) = slot.as_ref().filter(|h| h.id == id) else {
        return;
    };
    if !retry {
        slot.take();
        return;
    }
    let app = held.app.clone();
    let samples = held.samples.clone();
    let model = held.model.clone();
    let language = held.language.clone();
    let translate = held.translate;
    drop(slot);
    tauri::async_runtime::spawn_blocking(move || {
        let mut settings = crate::settings::get_settings(&app);
        settings.selected_model = model;
        settings.selected_language = language;
        settings.translate_to_english = translate;
        let tm = app.state::<Arc<TranscriptionManager>>();
        let result = tm
            .transcribe_take(samples.as_ref().clone(), &settings)
            .ok()
            .and_then(|s| CString::new(s).ok())
            .unwrap_or_default();
        // Native copies the result before returning and matches the take ID.
        unsafe { ss_review_result(id, result.as_ptr()) };
    });
}

fn wav(samples: &[f32]) -> Option<Vec<u8>> {
    let mut data = std::io::Cursor::new(Vec::with_capacity(samples.len() * 2 + 48));
    let mut out = hound::WavWriter::new(
        &mut data,
        hound::WavSpec {
            channels: 1,
            sample_rate: 16000,
            bits_per_sample: 16,
            sample_format: hound::SampleFormat::Int,
        },
    )
    .ok()?;
    for s in samples {
        out.write_sample((s.clamp(-1., 1.) * 32767.) as i16).ok()?;
    }
    out.finalize().ok()?;
    Some(data.into_inner())
}

pub(crate) fn offer(
    app: &AppHandle,
    settings: &AppSettings,
    text: String,
    samples: Vec<f32>,
    field: Option<&FieldIdentity>,
) {
    let id = NEXT.fetch_add(1, Ordering::Relaxed);
    let text = CString::new(text.replace('\0', "")).unwrap_or_default();
    // Bound live memory independently of the user's on-disk history limit.
    let audio = if samples.len() <= 16000 * 60 * 20 {
        wav(&samples).unwrap_or_default()
    } else {
        Vec::new()
    };
    let mut slot = HELD.lock().unwrap_or_else(|e| e.into_inner());
    *slot = Some(Held {
        id,
        app: app.clone(),
        samples: Arc::new(if audio.is_empty() { vec![] } else { samples }),
        model: settings.selected_model.clone(),
        language: settings.selected_language.clone(),
        translate: settings.translate_to_english,
    });
    unsafe {
        ss_review_show(
            id,
            text.as_ptr(),
            field.map_or(std::ptr::null_mut(), |f| f.0 as *mut c_void),
            settings.overlay_position == OverlayPosition::Top,
            audio.as_ptr(),
            audio.len(),
            action,
        )
    }
}
#[cfg(test)]
mod tests {
    #[test]
    fn playback_is_in_memory_mono_pcm() {
        let data = super::wav(&[0., -2., 0.8, 2.]).unwrap();
        let file = hound::WavReader::new(&data[..]).unwrap();
        assert_eq!(file.duration(), 4);
        assert_eq!(file.spec().sample_rate, 16000);
        assert_eq!(file.spec().channels, 1);
    }
}

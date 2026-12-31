use super::{capture, export, packs, types::*, worker, Workspace};
use std::sync::{atomic::Ordering, Arc};
use tauri::{AppHandle, Manager};
fn ws(app: &AppHandle) -> Arc<Workspace> {
    app.state::<Arc<Workspace>>().inner().clone()
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_list(
    app: AppHandle,
    query: Option<String>,
    filter: Option<String>,
    offset: Option<u32>,
) -> Result<Vec<DocumentSummary>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app)
            .list(
                query.as_deref(),
                filter.as_deref(),
                100,
                offset.unwrap_or(0) as usize,
            )
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_get(app: AppHandle, id: String) -> Result<Document, String> {
    ws(&app).store.get(&id).map_err(|e| e.to_string())
}
// Change local metadata atomically. Keep the creation, retention and occurrence
// clocks intact. The expected override prevents an older open view undoing a
// concurrent date change without invalidating unrelated transcript evidence.
fn set_meeting_date(
    store: &super::store::Store,
    id: &str,
    expected_revision: u32,
    expected_date: Option<i64>,
    date: Option<i64>,
) -> anyhow::Result<()> {
    use chrono::{Datelike, TimeZone};
    if let Some(value) = date {
        let local = chrono::Local.timestamp_opt(value, 0).single();
        anyhow::ensure!(
            local.is_some_and(|d| (1900..=9999).contains(&d.year())),
            "Choose a valid meeting date."
        );
    }
    let changed = store.conn()?.execute(
        "UPDATE workspace_documents SET body=json_set(body,'$.meeting_date',?4)
         WHERE id=?1 AND json_extract(body,'$.source') IN ('meeting','file')
         AND json_extract(body,'$.stage')='complete'
         AND json_extract(body,'$.revision')=?2 AND json_extract(body,'$.meeting_date') IS ?3
         AND id NOT IN (SELECT document_id FROM personal_trash)
         AND id NOT IN (SELECT document_id FROM privacy_cleanup)",
        rusqlite::params![id, expected_revision, expected_date, date],
    )?;
    anyhow::ensure!(
        changed == 1,
        "The note changed or is unavailable. Reopen it to edit the date."
    );
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_set_meeting_date(
    app: AppHandle,
    id: String,
    expected_revision: u32,
    expected_date: Option<i64>,
    date: Option<i64>,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let workspace = ws(&app);
        // Retry and removal may read and replace a whole document. Serialize
        // this metadata update with both, even though it is a single UPDATE.
        let _guard = workspace
            .lock
            .lock()
            .map_err(|_| "The workspace is unavailable. Restart SilkScribe.".to_owned())?;
        set_meeting_date(
            &workspace.store,
            &id,
            expected_revision,
            expected_date,
            date,
        )
        .map_err(|e| e.to_string())?;
        workspace.emit(&app);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_import_batches(app: AppHandle) -> Result<Vec<ImportBatch>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app).store.batches().map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_discard_import_batch(
    app: AppHandle,
    request_id: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = ws(&app);
        if ws.importing.swap(true, Ordering::SeqCst) {
            return Err("Wait for the current import to finish.".into());
        }
        let result = (|| -> anyhow::Result<()> {
            if let Some(batch) = ws
                .store
                .batches()?
                .into_iter()
                .find(|batch| batch.request_id == request_id)
            {
                for path in batch.paths {
                    let partial = super::decode::partial_copy_path(
                        &ws.store.media,
                        std::path::Path::new(&path),
                    )?;
                    match std::fs::remove_file(partial) {
                        Ok(()) => {}
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                        Err(e) => return Err(e.into()),
                    }
                }
            }
            ws.store.discard_batch(&request_id)
        })();
        ws.importing.store(false, Ordering::SeqCst);
        result.map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}
/// The notes a person wrote for a document (e.g. during a meeting).
#[tauri::command]
#[specta::specta]
pub async fn workspace_user_notes(app: AppHandle, id: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app).store.user_notes(&id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
/// Saves the notes a person wrote. Works while a meeting records or processes:
/// they're stored apart from the document.
#[tauri::command]
#[specta::specta]
pub async fn workspace_record_heads_up(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app)
            .store
            .record_heads_up(&id, chrono::Utc::now().timestamp())
            .map(|_| ())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The notes a person typed for a document, saved as they type; like the
/// heads-up record, they're stored apart from what processing writes.
#[tauri::command]
#[specta::specta]
pub async fn workspace_save_user_notes(
    app: AppHandle,
    id: String,
    body: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app)
            .store
            .save_user_notes(&id, &body)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_get_draft(app: AppHandle, id: String) -> Result<Option<Document>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app).store.draft(&id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_save_draft(app: AppHandle, draft: Document) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app).store.save_draft(&draft).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_discard_draft(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        ws(&app).store.discard_draft(&id).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_import(
    app: AppHandle,
    paths: Vec<String>,
    options: JobOptions,
    request_id: String,
) -> Result<ImportResult, String> {
    if request_id.is_empty() || request_id.len() > 128 || paths.len() > 500 {
        return Err("Invalid import request".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let ws = ws(&app);
        let assessment = super::readiness::assess(&app, &options).map_err(|e| e.to_string())?;
        if !assessment.can_process {
            return Err(
                "Complete model setup or remove unavailable optional steps before importing."
                    .into(),
            );
        }
        if ws.importing.swap(true, Ordering::SeqCst) {
            return Err("Another import is already running.".into());
        }
        ws.import_cancelled.store(false, Ordering::SeqCst);
        let result = (|| {
            super::readiness::verify_runtimes(&app, &options, &ws.import_cancelled)
                .map_err(|error| format!("Engines aren't ready yet: {error}"))?;
            if ws.import_cancelled.load(Ordering::SeqCst) {
                return Err("Import cancelled before copying audio.".into());
            }
            ws.import(&app, paths, options, request_id)
                .map_err(|e| e.to_string())
        })();
        ws.importing.store(false, Ordering::SeqCst);
        let result = result?;
        ws.emit(&app);
        ws.start_queue(app);
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_edit(app: AppHandle, edit: DocumentEdit) -> Result<Document, String> {
    let ws = ws(&app);
    let doc = ws.edit(edit).map_err(|e| e.to_string())?;
    if doc.history_id.is_some() {
        let _ = tauri::Emitter::emit(&app, "history-updated", ());
    }
    ws.emit(&app);
    Ok(doc)
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_cancel(app: AppHandle, id: String) -> Result<(), String> {
    let ws = ws(&app);
    ws.cancel(&id).map_err(|e| e.to_string())?;
    ws.emit(&app);
    Ok(())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_retry(
    app: AppHandle,
    id: String,
    notes_only: bool,
    notes_model: Option<String>,
    only_stage: Option<Stage>,
    notes_section: Option<NotesSection>,
    notes_template: Option<String>,
) -> Result<(), String> {
    let ws = ws(&app);
    let doc = ws.store.get(&id).map_err(|e| e.to_string())?;
    let mut options = doc.options.clone();
    if let Some(model) = &notes_model {
        options.notes_model = Some(model.clone());
    }
    let notes_only = notes_only
        || only_stage == Some(Stage::Notes)
        || (only_stage.is_none()
            && doc.failed_stage == Some(Stage::Notes)
            && options.notes_model.is_some());
    let speakers_only = only_stage == Some(Stage::Diarizing);
    let assessment = super::readiness::assess_steps(
        &app,
        &options,
        !notes_only && doc.segments.is_empty(),
        !notes_only && options.speakers && !doc.diarized,
        !speakers_only && (notes_only || (doc.notes.is_none() && options.notes_model.is_some())),
    )
    .map_err(|e| e.to_string())?;
    if !assessment.can_process {
        return Err(if notes_only {
            "Choose an installed notes model or download one in Settings → Meetings & notes.".into()
        } else {
            "Check Settings → Engines for speech and Settings → Meetings & notes for AI notes."
                .into()
        });
    }
    ws.retry(
        &id,
        notes_only,
        notes_model,
        only_stage,
        notes_section,
        notes_template,
    )
    .map_err(|e| e.to_string())?;
    ws.start_queue(app.clone());
    ws.emit(&app);
    Ok(())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_delete(app: AppHandle, id: String, audio_only: bool) -> Result<(), String> {
    let ws = ws(&app);
    let result = ws.remove(&id, audio_only);
    // Deleting managed media can fail after the document transaction committed.
    // Invalidate derived answers even when that cleanup needs a retry.
    if !audio_only
        && (result.is_ok()
            || ws.store.conn().is_ok_and(|db| {
                db.query_row(
                    "SELECT NOT EXISTS(SELECT 1 FROM workspace_documents WHERE id=?1)",
                    [&id],
                    |r| r.get::<_, bool>(0),
                )
                .unwrap_or(false)
            }))
    {
        let _ = tauri::Emitter::emit(&app, "workspace-redaction", &id);
    }
    ws.emit(&app);
    result.map_err(|e| e.to_string())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_export(
    app: AppHandle,
    id: String,
    format: String,
    path: String,
    content: Option<export::ExportContent>,
    preview_digest: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let workspace = ws(&app);
        let store = &workspace.store;
        let doc = store.get(&id).map_err(|e| e.to_string())?;
        let notes = store.user_notes(&id).map_err(|e| e.to_string())?;
        let text =
            export::render_document(&doc, &format, content, &notes).map_err(|e| e.to_string())?;
        export::write_reviewed(&path, &text, &preview_digest).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_export_preview(
    app: AppHandle,
    id: String,
    format: String,
    content: Option<export::ExportContent>,
) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = &ws(&app).store;
        let doc = store.get(&id).map_err(|e| e.to_string())?;
        let notes = store.user_notes(&id).map_err(|e| e.to_string())?;
        export::render_document(&doc, &format, content, &notes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_packs(app: AppHandle) -> Result<Vec<packs::ModelPack>, String> {
    super::engines::downloads(&app).map_err(|e| e.to_string())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_install_pack(app: AppHandle, id: String) -> Result<(), String> {
    let ws = ws(&app);
    {
        let _guard = ws.lock.lock().unwrap();
        if ws.active.lock().unwrap().is_some() {
            return Err("Wait for processing to finish before changing engines.".into());
        }
        if ws.installing.swap(true, Ordering::SeqCst) {
            return Err("Another engine is downloading.".into());
        }
        ws.download_cancelled.store(false, Ordering::SeqCst);
    }
    let result = packs::install(app.clone(), id, &ws.download_cancelled)
        .await
        .map_err(|e| e.to_string());
    ws.installing.store(false, Ordering::SeqCst);
    ws.emit(&app);
    ws.start_queue(app.clone());
    result
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_runtime_ready(app: AppHandle) -> Result<bool, String> {
    // Individual model downloads include their own worker when needed.
    Ok(cfg!(all(
        target_os = "macos",
        target_arch = "aarch64",
        not(feature = "mac-app-store")
    )) && worker::named_binary(&app, "MeetingCore").is_ok())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_recording_status(app: AppHandle) -> Result<RecordingStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let workspace = ws(&app);
        let was_paused = workspace
            .recording
            .lock()
            .unwrap()
            .as_ref()
            .map(|r| r.last_status.paused);
        let status = capture::status(&workspace).map_err(|e| e.to_string())?;
        // Capture can pause itself (e.g. a failed write); relabel the tray item.
        if was_paused.is_some_and(|paused| paused != status.paused) {
            crate::tray::set_tray_meeting(&app, Some(status.paused));
        }
        Ok(status)
    })
    .await
    .map_err(|e| e.to_string())?
}
/// The live transcript of the meeting being recorded, if any.
#[tauri::command]
#[specta::specta]
pub fn workspace_live_transcript(app: AppHandle) -> Option<LiveTranscript> {
    ws(&app)
        .live
        .lock()
        .unwrap()
        .as_ref()
        .map(|session| session.snapshot())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_recording_start(
    app: AppHandle,
    options: RecordingOptions,
) -> Result<RecordingStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        capture::start(&app, &ws(&app), options).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_recording_control(
    app: AppHandle,
    operation: String,
) -> Result<RecordingStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        capture::control(&app, &ws(&app), &operation).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_capture_devices() -> Result<Vec<CaptureDevice>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let result =
            capture::call(serde_json::json!({"operation":"devices"})).map_err(|e| e.to_string())?;
        serde_json::from_value(result["devices"].clone()).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_assess(
    app: AppHandle,
    options: JobOptions,
) -> Result<super::readiness::WorkflowAssessment, String> {
    // File and manifest checks can block on an external model drive.
    tauri::async_runtime::spawn_blocking(move || {
        super::readiness::assess(&app, &options).map_err(|e| e.to_string())
    })
    .await
    .map_err(|_| "Unable to check the installed engines.".to_owned())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_playback(app: AppHandle, id: String) -> Result<Option<String>, String> {
    let workspace = ws(&app);
    let doc = workspace.store.get(&id).map_err(|e| e.to_string())?;
    if doc.audio_path.is_none() {
        return Ok(None);
    }
    let normalized = workspace.store.media.join(format!("{}.pcm.wav", id));
    // Meeting normalization is a temporary processing cache. Play the durable mix,
    // including any redactions, even when the player opens during transcription.
    if !matches!(doc.source, Source::Meeting) && normalized.is_file() {
        return Ok(Some(normalized.to_string_lossy().into()));
    }
    Ok(doc.audio_path.filter(|p| std::path::Path::new(p).is_file()))
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_cancel_download(app: AppHandle) -> Result<(), String> {
    ws(&app).download_cancelled.store(true, Ordering::SeqCst);
    Ok(())
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_remove_pack(app: AppHandle, id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || remove_pack(&app, id))
        .await
        .map_err(|e| e.to_string())?
}
fn remove_pack(app: &AppHandle, id: String) -> Result<(), String> {
    worker::release_idle();
    let workspace = ws(app);
    let _guard = workspace.lock.lock().unwrap();
    if workspace.active.lock().unwrap().is_some() || workspace.installing.load(Ordering::SeqCst) {
        return Err("Stop processing and downloads before removing an engine.".into());
    }
    if !packs::catalog(app)
        .map_err(|e| e.to_string())?
        .iter()
        .any(|p| p.id == id)
    {
        return Err("Unknown engine.".into());
    }
    let root = crate::portable::app_data_dir(app)
        .map_err(|e| e.to_string())?
        .join("local-models");
    packs::remove(&root, &id).map_err(|e| e.to_string())?;
    workspace.emit(app);
    Ok(())
}
#[derive(serde::Serialize, specta::Type)]
pub struct WorkspaceStorage {
    pub audio_bytes: u64,
    pub model_bytes: u64,
    pub free_bytes: u64,
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_storage(app: AppHandle) -> Result<WorkspaceStorage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fn size(path: &std::path::Path) -> u64 {
            std::fs::read_dir(path)
                .into_iter()
                .flatten()
                .flatten()
                .map(|entry| {
                    let kind = entry.file_type().ok();
                    if kind.is_some_and(|k| k.is_symlink()) {
                        0
                    } else if kind.is_some_and(|k| k.is_dir()) {
                        size(&entry.path())
                    } else {
                        entry.metadata().map(|m| m.len()).unwrap_or(0)
                    }
                })
                .sum()
        }
        let root = crate::portable::app_data_dir(&app).map_err(|e| e.to_string())?;
        Ok(WorkspaceStorage {
            audio_bytes: size(&root.join("workspace-audio")) + size(&root.join("recordings")),
            model_bytes: size(&root.join("local-engines"))
                + size(&root.join("local-models"))
                + size(&root.join("models")),
            free_bytes: fs4::available_space(root).map_err(|e| e.to_string())?,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
#[specta::specta]
pub async fn workspace_configure_job(
    app: AppHandle,
    id: String,
    options: JobOptions,
) -> Result<(), String> {
    let workspace = ws(&app);
    let _guard = workspace.lock.lock().unwrap();
    let mut doc = workspace.store.get(&id).map_err(|e| e.to_string())?;
    if workspace.active.lock().unwrap().as_deref() == Some(&id)
        || doc.stage.active()
        || matches!(doc.stage, Stage::Recording | Stage::Paused | Stage::Queued)
    {
        return Err("Stop processing before changing job options.".into());
    }
    if !doc.segments.is_empty()
        && (options.model != doc.options.model || options.language != doc.options.language)
    {
        return Err(
            "The transcript is kept. You can only change speaker and notes options.".into(),
        );
    }
    doc.options = options;
    doc.stage_errors.retain(|error| match error.stage {
        Stage::Diarizing => doc.options.speakers,
        Stage::Notes => doc.options.notes_model.is_some(),
        _ => true,
    });
    doc.error = None;
    if (doc.failed_stage == Some(Stage::Notes) && doc.options.notes_model.is_none())
        || (doc.failed_stage == Some(Stage::Diarizing) && !doc.options.speakers)
    {
        doc.failed_stage = None;
    }
    workspace.store.put(&doc).map_err(|e| e.to_string())?;
    workspace.emit(&app);
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_resolve_notes(
    app: AppHandle,
    id: String,
    accept: bool,
    expected_revision: u32,
    section: Option<String>,
) -> Result<Document, String> {
    let workspace = ws(&app);
    let _guard = workspace.lock.lock().unwrap();
    let doc = workspace
        .store
        .resolve_notes(&id, accept, expected_revision, section.as_deref())
        .map_err(|e| e.to_string())?;
    workspace.emit(&app);
    Ok(doc)
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_inspect_files(
    paths: Vec<String>,
) -> Result<Vec<super::decode::FileInspection>, String> {
    if paths.len() > 500 {
        return Err("You can import up to 500 files at a time.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .map(|path| {
                let result = super::decode::inspect(std::path::Path::new(&path));
                match result {
                    Ok((bytes, duration)) => super::decode::FileInspection {
                        path,
                        bytes,
                        duration,
                        error: None,
                    },
                    Err(error) => super::decode::FileInspection {
                        path,
                        bytes: 0,
                        duration: None,
                        error: Some(error.to_string()),
                    },
                }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_verify_pack(
    app: AppHandle,
    id: String,
) -> Result<packs::PackVerification, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let workspace = ws(&app);
        let _guard = workspace.lock.lock().unwrap();
        if workspace.installing.load(Ordering::SeqCst) || workspace.active.lock().unwrap().is_some()
        {
            return Err("Wait for processing and downloads to finish first.".into());
        }
        let pack = packs::catalog(&app)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|pack| pack.id == id)
            .ok_or("Unknown engine.")?;
        let root = crate::portable::app_data_dir(&app)
            .map_err(|e| e.to_string())?
            .join("local-models")
            .join(&id);
        packs::verify_at(&root, &pack).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_cancel_import(app: AppHandle) -> Result<(), String> {
    ws(&app).import_cancelled.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_discard_partial_import(app: AppHandle, path: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ws = ws(&app);
        if ws.importing.swap(true, Ordering::SeqCst) {
            return Err("Wait for the import to finish before removing a file.".into());
        }
        let result = (|| -> anyhow::Result<()> {
            let partial =
                super::decode::partial_copy_path(&ws.store.media, std::path::Path::new(&path))?;
            match std::fs::remove_file(partial) {
                Ok(()) => Ok(()),
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
                Err(error) => Err(error.into()),
            }
        })();
        ws.importing.store(false, Ordering::SeqCst);
        result.map_err(|error| error.to_string())
    })
    .await
    .map_err(|error| error.to_string())?
}

/// Answers a question across meetings and notes, with citations.
#[tauri::command]
#[specta::specta]
pub async fn workspace_ask(
    app: AppHandle,
    question: String,
    model: Option<String>,
) -> Result<AskAnswer, String> {
    let ws = ws(&app);
    tauri::async_runtime::spawn_blocking(move || {
        ws.ask(&app, &question, model.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Answer privately using only the explicitly selected meetings and their typed notes.
#[tauri::command]
#[specta::specta]
pub async fn workspace_private_question(
    app: AppHandle,
    question: String,
    document_ids: Vec<String>,
    model: Option<String>,
) -> Result<AskAnswer, String> {
    let ws = ws(&app);
    tauri::async_runtime::spawn_blocking(move || {
        ws.private_question(&app, &question, &document_ids, model.as_deref())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Files a document in a folder by name, or takes it out of one with none.
#[tauri::command]
#[specta::specta]
pub async fn workspace_set_folder(
    app: AppHandle,
    id: String,
    folder: Option<String>,
) -> Result<(), String> {
    let workspace = ws(&app);
    let result = tauri::async_runtime::spawn_blocking(move || {
        workspace.store.set_folder(&id, folder).map(|_| ())
    })
    .await
    .map_err(|e| e.to_string())?;
    ws(&app).emit(&app);
    result.map_err(|e| e.to_string())
}

/// Every Library folder in use, by name.
#[tauri::command]
#[specta::specta]
pub async fn workspace_folders(app: AppHandle) -> Result<Vec<String>, String> {
    let workspace = ws(&app);
    tauri::async_runtime::spawn_blocking(move || workspace.store.folders())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Writes something from meetings by a recipe in the local catalog, or
/// by the person's own instruction with `recipe` "custom". The weekly recap
/// with no meetings given reads the past week's.
#[tauri::command]
#[specta::specta]
pub async fn workspace_run_recipe(
    app: AppHandle,
    recipe: String,
    document_ids: Vec<String>,
    instruction: Option<String>,
    model: Option<String>,
) -> Result<AskAnswer, String> {
    let ws = ws(&app);
    tauri::async_runtime::spawn_blocking(move || {
        ws.run_recipe(
            &app,
            &recipe,
            &document_ids,
            instruction.as_deref(),
            model.as_deref(),
        )
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
#[specta::specta]
pub fn workspace_cancel_ask(app: AppHandle, request_id: Option<String>) {
    ws(&app).cancel_ask(request_id.as_deref());
}

#[cfg(test)]
mod meeting_date_tests {
    use super::set_meeting_date;
    use crate::workspace::{
        store::{tests_support::document, Store},
        types::{Source, Stage},
    };
    use anyhow::Result;

    #[test]
    fn local_meeting_date_preserves_calendar_and_retention_and_rejects_stale_writes() -> Result<()>
    {
        let dir = tempfile::tempdir()?;
        let db = Store::new(dir.path())?;
        let mut doc = document();
        doc.stage = Stage::Complete;
        db.put(&doc)?;
        let conn = db.conn()?;
        conn.execute("INSERT INTO personal_events VALUES('event',?1)", [&doc.id])?;
        conn.execute(
            "INSERT INTO personal_occurrences VALUES(?1,'series',123)",
            [&doc.id],
        )?;
        conn.execute("INSERT INTO privacy_audio VALUES(?1,999)", [&doc.id])?;
        let edit = |expected, next| set_meeting_date(&db, &doc.id, doc.revision, expected, next);
        let when = Some(1_767_225_600);
        edit(None, when)?;
        assert!(edit(None, Some(200)).is_err());
        assert!(edit(when, Some(i64::MAX)).is_err());
        assert!(set_meeting_date(&db, &doc.id, doc.revision + 1, when, None).is_err());
        let saved = db.get(&doc.id)?;
        assert_eq!(saved.created_at, doc.created_at);
        assert_eq!(saved.meeting_date, when);
        assert_eq!(saved.revision, doc.revision);
        assert_eq!(db.summaries(None, None, 1, 0)?[0].created_at, 1_767_225_600);
        assert!(conn.query_row("SELECT EXISTS(SELECT 1 FROM personal_events JOIN personal_occurrences USING(document_id)
            JOIN privacy_audio USING(document_id) WHERE document_id=?1 AND event='event' AND series='series' AND starts_at=123 AND expires=999)",[&doc.id],|r|r.get::<_,bool>(0))?);
        edit(when, None)?;
        assert_eq!(
            db.summaries(None, None, 1, 0)?[0].created_at,
            doc.created_at
        );
        conn.execute("INSERT INTO personal_trash VALUES(?1,100)", [&doc.id])?;
        assert!(edit(None, when).is_err());
        conn.execute("DELETE FROM personal_trash", [])?;
        db.update(&doc.id, |d| d.stage = Stage::Recording)?;
        assert!(edit(None, when).is_err());
        db.update(&doc.id, |d| {
            d.stage = Stage::Complete;
            d.source = Source::Dictation;
        })?;
        assert!(edit(None, when).is_err());
        Ok(())
    }
}

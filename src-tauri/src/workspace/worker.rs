use anyhow::{bail, Context, Result};
use serde_json::Value;
use std::{
    io::{Read, Write},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::Manager;
fn cancellable_lock<'a, T>(
    mutex: &'a Mutex<T>,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<std::sync::MutexGuard<'a, T>> {
    loop {
        if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
            bail!("Cancelled");
        }
        match mutex.try_lock() {
            Ok(guard) => return Ok(guard),
            Err(std::sync::TryLockError::Poisoned(_)) => {
                bail!("Runtime health state is unavailable")
            }
            Err(std::sync::TryLockError::WouldBlock) => thread::sleep(Duration::from_millis(50)),
        }
    }
}
pub fn health_cancellable(
    app: &tauri::AppHandle,
    kind: &str,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<()> {
    static CHECKED: std::sync::OnceLock<Mutex<std::collections::HashSet<String>>> =
        std::sync::OnceLock::new();
    let runtime = health_binary(app, kind)?;
    let key = fingerprint(&runtime)?;
    let mut checked = cancellable_lock(CHECKED.get_or_init(Default::default), cancelled)?;
    if checked.contains(&key) {
        return Ok(());
    }
    let response = run(
        app,
        serde_json::json!({"protocol":1,"task":"health","kind":kind}),
        &Arc::new(Mutex::new(None)),
        cancelled,
    )?;
    if response["ready"] != true {
        bail!("Local runtime dependency check failed");
    }
    checked.insert(key);
    Ok(())
}
fn health_binary(app: &tauri::AppHandle, kind: &str) -> Result<std::path::PathBuf> {
    match kind {
        "notes" | "speech" => binary(app, kind == "notes"),
        "translation" => named_binary(app, "translation-worker"),
        "hinglish" => named_binary(app, "hinglish-worker"),
        _ => bail!("Unknown local worker"),
    }
}
/// Runtime identity used by resumable work and successful dependency checks.
/// A packaged manifest covers worker code and every bundled dependency.
pub fn fingerprint(runtime: &std::path::Path) -> Result<String> {
    use sha2::{Digest, Sha256};
    let metadata = std::fs::metadata(runtime)?;
    let manifest = std::fs::read(
        runtime
            .parent()
            .context("Missing runtime directory")?
            .join("runtime-manifest.json"),
    )
    .unwrap_or_default();
    Ok(format!(
        "{}:{}:{:?}:{:x}",
        runtime.display(),
        metadata.len(),
        metadata.modified()?,
        Sha256::digest(manifest)
    ))
}
pub fn binary(app: &tauri::AppHandle, notes: bool) -> Result<std::path::PathBuf> {
    if !cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        bail!("These engines need a Mac with Apple silicon. Dictation still works.");
    }
    let name = if notes {
        "notes-worker"
    } else {
        "speech-worker"
    };
    named_binary(app, name)
}
pub fn named_binary(app: &tauri::AppHandle, name: &str) -> Result<std::path::PathBuf> {
    let relative = format!("resources/local-runtime/{name}/{name}");
    #[cfg(debug_assertions)]
    {
        let local = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(&relative);
        if local.is_file() {
            return Ok(local);
        }
    }
    if name != "MeetingCore" {
        return super::engines::installed(app, name);
    }
    let path = app
        .path()
        .resolve(relative, tauri::path::BaseDirectory::Resource)?;
    if !path.is_file() {
        bail!("This build doesn't include MeetingCore.");
    }
    Ok(path)
}
/// Memory below which any worker frees the dictation engine first.
const LOW_MEMORY: u64 = 2 * 1024 * 1024 * 1024;
/// Free memory a question needs to leave the dictation engine loaded: room for
/// the 9B notes model with some to spare.
const ASK_HEADROOM: u64 = 10 * 1024 * 1024 * 1024;

/// Budget for weights and generation, leaving room for live dictation.
fn chat_headroom(model: &std::path::Path) -> u64 {
    super::memory::cold_estimate(model).map_or(ASK_HEADROOM, |obs| {
        (obs.peak_bytes.saturating_mul(6) / 5).saturating_add(LOW_MEMORY)
    })
}

fn should_evict(task: Option<&str>, uses_notes_model: bool, available: u64) -> bool {
    if available < LOW_MEMORY {
        return true;
    }
    match task {
        Some("ask" | "recipe") => available < ASK_HEADROOM,
        _ => uses_notes_model,
    }
}

/// How long a task may run before it's stopped. Processing a long meeting
/// legitimately takes as long as it takes.
fn time_limit(task: Option<&str>) -> Option<Duration> {
    match task {
        Some("nemotron" | "flex" | "maya" | "trelis" | "translate" | "transcribe") => {
            Some(Duration::from_secs(4 * 3600))
        }
        Some("health") => Some(Duration::from_secs(240)),
        // Loading the model cold and answering fits well inside this.
        Some("ask") => Some(Duration::from_secs(180)),
        // Writing a recap of several meetings takes longer than an answer.
        Some("recipe") => Some(Duration::from_secs(360)),
        _ => None,
    }
}

// Only one idle engine. The app-wide inference admission lock serializes use.
// Releasing the child drops all MLX allocations, including its GPU cache.
struct Warm {
    key: String,
    child: Child,
    created: std::time::Instant,
}
static IDLE: Mutex<Option<Warm>> = Mutex::new(None);

fn terminate(mut child: Child) {
    let _ = child.kill();
    let _ = child.wait();
}
pub fn release_idle() {
    let idle = IDLE.lock().unwrap().take();
    if let Some(mut w) = idle {
        let _ = w.child.kill();
        // Starting capture should not wait on Python/MLX teardown.
        thread::spawn(move || {
            let _ = w.child.wait();
        });
    }
}
fn ttl(task: &str, available: u64) -> u64 {
    if available < 3 * 1024 * 1024 * 1024 {
        0
    } else if task == "transcribe" {
        3 // Only retain across adjacent windows in the same job.
    } else if available < 6 * 1024 * 1024 * 1024 {
        8
    } else if task == "notes" {
        45
    } else {
        60
    }
}
fn retain(child: Child, key: String, task: &str, reused: bool) {
    let retention = |available| {
        if task == "notes" && reused && available >= 8 * 1024 * 1024 * 1024 {
            180
        } else {
            ttl(task, available)
        }
    };
    let seconds = retention(super::memory::available());
    if seconds == 0 || !super::memory::optional_allowed() {
        return terminate(child);
    }
    let created = std::time::Instant::now();
    let old = IDLE.lock().unwrap().replace(Warm {
        key,
        child,
        created,
    });
    if let Some(w) = old {
        terminate(w.child)
    }
    let task = task.to_owned();
    thread::spawn(move || loop {
        thread::sleep(Duration::from_secs(2));
        let remaining = if super::memory::optional_allowed() {
            let available = super::memory::available();
            if seconds == 180 && available >= 8 * 1024 * 1024 * 1024 {
                180
            } else {
                seconds.min(ttl(&task, available))
            }
        } else {
            0
        };
        let mut slot = IDLE.lock().unwrap();
        if slot.as_ref().is_none_or(|w| w.created != created) {
            break;
        }
        if created.elapsed().as_secs() >= remaining {
            let w = slot.take().unwrap();
            drop(slot);
            terminate(w.child);
            break;
        }
    });
}

fn warm_key(runtime: &std::path::Path, model: &std::path::Path) -> Result<String> {
    Ok(format!(
        "{}:{}:{}",
        fingerprint(runtime)?,
        model.display(),
        std::fs::read_to_string(model.join("installed.json"))?
    ))
}

pub fn resident(runtime: &std::path::Path, model: &std::path::Path) -> bool {
    let Ok(key) = warm_key(runtime, model) else {
        return false;
    };
    IDLE.lock()
        .unwrap()
        .as_mut()
        .is_some_and(|w| w.key == key && matches!(w.child.try_wait(), Ok(None)))
}

fn run_reusable(
    app: &tauri::AppHandle,
    runtime: &std::path::Path,
    model: &std::path::Path,
    root: &std::path::Path,
    request: &Value,
    slot: &Arc<Mutex<Option<Child>>>,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<Value> {
    use std::io::{BufRead, BufReader};
    use std::sync::atomic::Ordering;
    let companion = request["aligner_path"].as_str().map(std::path::Path::new);
    let mut key = warm_key(runtime, model)?;
    if let Some(aligner) = companion {
        key.push_str(&warm_key(runtime, aligner)?);
        key.push_str(
            request["attempt"]
                .as_str()
                .context("Missing speech attempt")?,
        );
    }
    let mut idle = IDLE.lock().unwrap().take();
    let reusable = idle.as_mut().is_some_and(|w| {
        w.key == key
            && super::memory::available() >= LOW_MEMORY
            && matches!(w.child.try_wait(), Ok(None))
    });
    let mut child = match idle {
        Some(w) if reusable => w.child,
        other => {
            if let Some(w) = other {
                terminate(w.child)
            }
            if request["live"] == true && super::memory::available() < chat_headroom(model) {
                bail!("ask:headroom");
            }
            super::memory::admit(
                super::memory::estimate(root, model, runtime, companion).as_ref(),
                super::memory::available(),
            )?;
            Command::new(runtime)
                .env("HF_HUB_OFFLINE", "1")
                .env("TRANSFORMERS_OFFLINE", "1")
                .env("HF_HUB_DISABLE_TELEMETRY", "1")
                .env("SILKSCRIBE_KEEP_WARM", "1")
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .spawn()?
        }
    };
    let mut stdin = child.stdin.take().context("Missing model input")?;
    let stdout = child.stdout.take().context("Missing model output")?;
    *slot.lock().unwrap() = Some(child);
    let message = request.to_string();
    let handle = app.clone();
    let report = request["progress_event"]["kind"] == "chat";
    let offset = request["progress_event"]["offset"].as_f64().unwrap_or(0.);
    let scale = request["progress_event"]["scale"].as_f64().unwrap_or(1.);
    let exchange = thread::spawn(move || -> Result<_> {
        writeln!(stdin, "{message}")?;
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            reader
                .by_ref()
                .take(64 * 1024 * 1024)
                .read_line(&mut line)?;
            if !line.ends_with('\n') {
                bail!("The local engine stopped before completing the request.")
            }
            let response = serde_json::from_str::<Value>(&line)?;
            if report && response["protocol"] == 1 && response["chat_progress"].is_array() {
                use tauri::Emitter;
                let counts = &response["chat_progress"];
                if let (Some(done), Some(total)) = (counts[0].as_u64(), counts[1].as_u64()) {
                    if total > 0 && done <= total {
                        let _ = handle.emit(
                            "workspace-progress",
                            serde_json::json!({
                                "kind":"chat","progress":offset + scale * (done as f64/total as f64)
                            }),
                        );
                    }
                }
                continue;
            }
            return Ok((stdin, reader.into_inner(), response));
        }
    });
    let started = std::time::Instant::now();
    let live = request["live"] == true;
    let limit = if live {
        Duration::from_secs(45)
    } else {
        time_limit(request["task"].as_str()).unwrap_or(Duration::from_secs(3600))
    };
    let mut low_samples = 0;
    let mut memory_check = started;
    while !exchange.is_finished() {
        let pressure = memory_check.elapsed() >= Duration::from_secs(1) && {
            memory_check = std::time::Instant::now();
            let headroom = super::memory::available();
            let limit = if live { LOW_MEMORY } else { 512 * 1024 * 1024 };
            if headroom > 0 && headroom < limit {
                low_samples += 1;
            } else {
                low_samples = 0;
            }
            low_samples >= if live { 1 } else { 3 }
        };
        let stopped = live
            && !app
                .state::<Arc<super::Workspace>>()
                .meeting_active
                .load(Ordering::SeqCst);
        if cancelled.load(Ordering::Relaxed) || stopped || pressure || started.elapsed() > limit {
            if let Some(child) = slot.lock().unwrap().take() {
                terminate(child)
            }
            if cancelled.load(Ordering::Relaxed) {
                bail!("Cancelled")
            }
            if pressure && !live {
                bail!("Memory pressure interrupted generation. Close other apps and retry.");
            }
            if pressure || stopped {
                bail!("ask:busy");
            }
            if companion.is_some() {
                bail!("Transcription timed out. Retry from the saved recording.");
            }
            bail!("ask:timeout")
        }
        thread::sleep(Duration::from_millis(50));
    }
    let mut child = slot.lock().unwrap().take().context("Worker disappeared")?;
    let answer = exchange
        .join()
        .unwrap_or_else(|_| Err(anyhow::anyhow!("Model stopped")));
    let (stdin, stdout, mut response) = match answer {
        Ok(x) => x,
        Err(e) => {
            terminate(child);
            return Err(e);
        }
    };
    if cancelled.load(Ordering::Relaxed)
        || response["protocol"] != 1
        || response.get("error").is_some()
    {
        terminate(child);
        if cancelled.load(Ordering::Relaxed) {
            bail!("Cancelled")
        }
        bail!(
            "{}",
            response["error"]
                .as_str()
                .unwrap_or("Invalid model response")
        );
    }
    child.stdin = Some(stdin);
    child.stdout = Some(stdout);
    let _ = super::memory::record(root, model, runtime, companion, &response["metrics"]);
    if companion.is_some()
        && (request["last"] == true || response["result"].get("fallback").is_some())
    {
        terminate(child);
    } else {
        retain(
            child,
            key,
            request["task"].as_str().unwrap_or_default(),
            reusable,
        );
    }
    Ok(response["result"].take())
}

#[derive(Debug)]
struct InvalidWorkerOutput;

impl std::fmt::Display for InvalidWorkerOutput {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Local worker returned invalid output")
    }
}

// A stateless stage may exit before flushing its JSON. Only retry that
// protocol failure, after the first child and both pipes are gone. Never
// replay notes, chat, a checkpoint writer or a reported inference error.
fn with_output_retry(
    request: Value,
    cancelled: &std::sync::atomic::AtomicBool,
    mut execute: impl FnMut(Value) -> Result<Value>,
) -> Result<Value> {
    if !matches!(
        request["task"].as_str(),
        Some("nemotron" | "flex" | "maya" | "trelis" | "translate")
    ) {
        return execute(request);
    }
    match execute(request.clone()) {
        Err(error) if error.is::<InvalidWorkerOutput>() => {
            if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
                bail!("Cancelled");
            }
            let mut retry = request;
            // Do not rewind the document's progress or present another job.
            retry["progress_event"] = Value::Null;
            execute(retry)
        }
        other => other,
    }
}

pub fn run(
    app: &tauri::AppHandle,
    request: Value,
    child_slot: &Arc<Mutex<Option<Child>>>,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<Value> {
    with_output_retry(request, cancelled, |value| {
        run_once(app, value, child_slot, cancelled)
    })
}

fn run_once(
    app: &tauri::AppHandle,
    request: Value,
    child_slot: &Arc<Mutex<Option<Child>>>,
    cancelled: &std::sync::atomic::AtomicBool,
) -> Result<Value> {
    while app
        .state::<Arc<crate::managers::audio::AudioRecordingManager>>()
        .is_recording()
    {
        if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
            bail!("Cancelled");
        }
        thread::sleep(Duration::from_millis(100));
    }
    // Asking a question loads the same notes model.
    let uses_notes_model = matches!(request["task"].as_str(), Some("notes" | "ask" | "recipe"));
    let note_model = uses_notes_model
        .then(|| request["model_path"].as_str())
        .flatten()
        .map(std::path::Path::new);
    // Workers run out of process and don't block dictation. Only free the
    // dictation engine's memory for a large notes model or when memory is tight.
    // A question is answered while someone may be about to dictate, so it keeps
    // the dictation engine loaded unless the Mac is short of room for both.
    let headroom = super::memory::available();
    let already_loaded = headroom >= 4 * 1024 * 1024 * 1024
        && note_model
            .is_some_and(|model| binary(app, true).is_ok_and(|runtime| resident(&runtime, model)));
    let evict = !already_loaded
        && match (request["task"].as_str(), note_model) {
            (Some("ask" | "recipe"), Some(model)) => headroom < chat_headroom(model),
            _ => should_evict(request["task"].as_str(), note_model.is_some(), headroom),
        };
    if request["live"] == true && evict {
        bail!("ask:headroom");
    }
    let manager = app.state::<Arc<crate::managers::transcription::TranscriptionManager>>();
    let _job = manager.external_job(cancelled, evict)?;
    if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
        bail!("Cancelled");
    }
    let runtime = match request["task"].as_str() {
        Some("nemotron" | "flex") => named_binary(app, "MeetingCore")?,
        Some("translate") => named_binary(app, "translation-worker")?,
        Some("maya" | "trelis") => named_binary(app, "hinglish-worker")?,
        Some("health") => health_binary(app, request["kind"].as_str().unwrap_or_default())?,
        _ => binary(app, uses_notes_model)?,
    };
    let root = crate::portable::app_data_dir(app)?;
    if let Some(model) = note_model {
        return run_reusable(app, &runtime, model, &root, &request, child_slot, cancelled);
    }
    let task = request["task"].as_str().unwrap_or_default();
    // Opt-in comparison only. Retain exact 120-second requests, progress and
    // checkpoint writes. Drop the child on pressure, fallback, or a new attempt.
    if cfg!(debug_assertions)
        && task == "transcribe"
        && std::env::var("SILKSCRIBE_EXPERIMENTAL_SPEECH_REUSE").as_deref() == Ok("1")
        && headroom >= 4 * 1024 * 1024 * 1024
        && super::memory::optional_allowed()
    {
        let model = request["model_path"]
            .as_str()
            .map(std::path::Path::new)
            .context("Missing speech model")?;
        return run_reusable(app, &runtime, model, &root, &request, child_slot, cancelled);
    }
    if task != "health" {
        release_idle();
    }
    let worker_model = request["model_path"].as_str().map(std::path::PathBuf::from);
    let companion = request["decoder_path"]
        .as_str()
        .or_else(|| request["aligner_path"].as_str())
        .map(std::path::PathBuf::from);
    let meeting_stage = matches!(
        task,
        "nemotron" | "flex" | "translate" | "maya" | "trelis" | "transcribe"
    );
    if meeting_stage {
        if let Some(model) = worker_model.as_deref() {
            let estimate = super::memory::estimate(&root, model, &runtime, companion.as_deref());
            super::memory::admit(estimate.as_ref(), super::memory::available())?;
        }
    }
    let mut event = request["progress_event"].clone();
    if !event.is_null() {
        use tauri::Emitter;
        event["task"] = request["task"].clone();
        event["done"] = Value::from(0);
        event["total"] = Value::from(
            request["clips"]
                .as_array()
                .or_else(|| request["lines"].as_array())
                .map_or(1, Vec::len),
        );
        event["progress"] = event["offset"].clone();
        let _ = app.emit("workspace-progress", &event);
    }
    let mut child = Command::new(&runtime)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("HF_HUB_OFFLINE", "1")
        .env("TRANSFORMERS_OFFLINE", "1")
        .env("HF_HUB_DISABLE_TELEMETRY", "1")
        .env("PYANNOTE_METRICS_ENABLED", "0")
        .env("DO_NOT_TRACK", "1")
        .spawn()?;
    let stdout = child.stdout.take().context("Missing worker output pipe")?;
    let stderr = child.stderr.take().context("Missing worker error pipe")?;
    let mut stdin = child.stdin.take().context("Missing worker input pipe")?;
    let output = thread::spawn(move || {
        let mut s = String::new();
        stdout
            .take(64 * 1024 * 1024)
            .read_to_string(&mut s)
            .map(|_| s)
    });
    let app_handle = app.clone();
    let errors = thread::spawn(move || {
        // Only parse numeric progress. Never copy model diagnostics or speech to logs.
        use std::io::{BufRead, BufReader};
        use tauri::Emitter;
        let mut reader = BufReader::new(stderr);
        let mut bytes = vec![];
        loop {
            bytes.clear();
            if reader
                .by_ref()
                .take(4096)
                .read_until(b'\n', &mut bytes)
                .unwrap_or(0)
                == 0
            {
                break;
            }
            if event.is_null() || !bytes.starts_with(b"PROGRESS ") {
                continue;
            }
            let line = String::from_utf8_lossy(&bytes);
            let mut counts = line
                .split_whitespace()
                .skip(1)
                .filter_map(|n| n.parse::<u64>().ok());
            if let (Some(done), Some(total)) = (counts.next(), counts.next()) {
                if total > 0 && done <= total {
                    event["done"] = Value::from(done);
                    event["total"] = Value::from(total);
                    let start = event["offset"].as_f64().unwrap_or(0.);
                    let scale = event["scale"].as_f64().unwrap_or(1.);
                    event["progress"] =
                        serde_json::json!(start + scale * done as f64 / total as f64);
                    let _ = app_handle.emit("workspace-progress", &event);
                }
            }
        }
    });
    *child_slot.lock().unwrap() = Some(child);
    let started = std::time::Instant::now();
    let mut timed_out = false;
    let mut pressure_check = started;
    let mut low_samples = 0;
    let timeout = time_limit(Some(task));
    let question = matches!(task, "ask" | "recipe");
    // Loading a model can stall before the first read. Large meetings exceed
    // pipe capacity, so keep the watchdog and cancellation live while writing.
    let input = thread::spawn(move || writeln!(stdin, "{request}"));
    let status = loop {
        if meeting_stage && pressure_check.elapsed() >= Duration::from_secs(1) {
            pressure_check = std::time::Instant::now();
            let available = super::memory::available();
            if available > 0 && available < 512 * 1024 * 1024 {
                low_samples += 1;
            } else {
                low_samples = 0;
            }
        }
        let mut slot = child_slot.lock().unwrap();
        let child = slot.as_mut().context("Worker disappeared")?;
        if low_samples >= 3 {
            let _ = child.kill();
        }
        if let Some(limit) = timeout {
            if started.elapsed() > limit {
                timed_out = true;
                let _ = child.kill();
            }
        }
        if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
            let _ = child.kill();
        }
        if let Some(status) = child.try_wait()? {
            *slot = None;
            break status;
        }
        drop(slot);
        thread::sleep(Duration::from_millis(25));
    };
    let text = output
        .join()
        .map_err(|_| anyhow::anyhow!("Worker output reader failed"))??;
    let _ = errors.join();
    let written = input.join();
    if timed_out {
        if question {
            bail!("ask:timeout");
        }
        if meeting_stage {
            bail!("Meeting processing timed out. Retry from the saved recording.");
        }
        bail!("Local runtime dependency check timed out");
    }
    if cancelled.load(std::sync::atomic::Ordering::Relaxed) {
        bail!("Cancelled");
    }
    if low_samples >= 3 {
        bail!("The Mac is low on memory. Your audio is safe. Close some apps, then retry this meeting.");
    }
    written.map_err(|_| anyhow::anyhow!("Worker input writer failed"))??;
    let mut response: Value = serde_json::from_str(&text).context(InvalidWorkerOutput)?;
    if let Some(error) = response.get("error").and_then(Value::as_str) {
        bail!("{error}");
    }
    if !status.success() || response["protocol"] != 1 {
        bail!("Local worker exited unexpectedly");
    }
    if let Some(model) = worker_model {
        let _ = super::memory::record(
            &root,
            &model,
            &runtime,
            companion.as_deref(),
            &response["metrics"],
        );
    }
    Ok(response["result"].take())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn malformed_output_retries_only_stateless_stages_once_and_respects_cancellation() {
        use std::sync::atomic::{AtomicBool, Ordering};
        let cancel = AtomicBool::new(false);
        for (task, expected) in [
            ("flex", 2),
            ("translate", 2),
            ("nemotron", 2),
            ("notes", 1),
            ("ask", 1),
            ("transcribe", 1),
        ] {
            let mut attempts = 0;
            let request =
                serde_json::json!({"task":task, "progress_event":{"offset":0.5}, "protocol":1});
            let result = with_output_retry(request.clone(), &cancel, |value| {
                attempts += 1;
                if attempts == 2 {
                    assert_eq!(value["task"], task);
                    assert!(value["progress_event"].is_null());
                }
                serde_json::from_str("{").context(InvalidWorkerOutput)
            });
            assert!(result.is_err());
            assert_eq!(attempts, expected);
            let mut count = 0;
            let err = with_output_retry(request, &cancel, |_| {
                count += 1;
                bail!("Model not installed")
            });
            assert!(err.is_err());
            assert_eq!(count, 1);
        }
        let mut attempts = 0;
        let request = serde_json::json!({"task":"flex"});
        let result = with_output_retry(request, &cancel, |_| {
            attempts += 1;
            cancel.store(true, Ordering::Relaxed);
            serde_json::from_str("").context(InvalidWorkerOutput)
        });
        assert_eq!(result.unwrap_err().to_string(), "Cancelled");
        assert_eq!(attempts, 1);
    }

    #[test]
    fn reuse_never_retain_under_pressure() {
        assert_eq!(ttl("ask", LOW_MEMORY), 0);
        assert!(ttl("ask", ASK_HEADROOM) > ttl("notes", ASK_HEADROOM));
        assert!(ttl("recipe", 4 * 1024 * 1024 * 1024) < ttl("recipe", ASK_HEADROOM));
    }
    #[test]
    fn questions_keep_the_dictation_engine_when_there_is_room() {
        const GB: u64 = 1024 * 1024 * 1024;
        assert!(!should_evict(Some("ask"), true, 24 * GB));
        assert!(should_evict(Some("ask"), true, 8 * GB));
        assert!(should_evict(Some("notes"), true, 24 * GB));
        assert!(!should_evict(Some("transcribe"), false, 24 * GB));
        assert!(should_evict(Some("transcribe"), false, GB));
        assert_eq!(time_limit(Some("ask")), Some(Duration::from_secs(180)));
        assert_eq!(time_limit(Some("notes")), None);
    }
    #[test]
    fn waiting_health_check_can_cancel_without_acquiring_the_lock() {
        let mutex = Arc::new(Mutex::new(()));
        let cancelled = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let guard = mutex.lock().unwrap();
        let waiting = mutex.clone();
        let flag = cancelled.clone();
        let (send, receive) = std::sync::mpsc::channel();
        let thread = std::thread::spawn(move || {
            send.send(cancellable_lock(&waiting, &flag).is_err())
                .unwrap();
        });
        cancelled.store(true, std::sync::atomic::Ordering::Relaxed);
        assert!(receive.recv_timeout(Duration::from_secs(1)).unwrap());
        drop(guard);
        thread.join().unwrap();
    }
    #[test]
    fn checkpoint_runtime_identity_changes_with_dependency_manifest() {
        let dir = tempfile::tempdir().unwrap();
        let binary = dir.path().join("worker");
        std::fs::write(&binary, "binary").unwrap();
        let first = fingerprint(&binary).unwrap();
        assert_eq!(first, fingerprint(&binary).unwrap());
        std::fs::write(dir.path().join("runtime-manifest.json"), "dependencies-v1").unwrap();
        let second = fingerprint(&binary).unwrap();
        assert_ne!(first, second);
        std::fs::write(dir.path().join("runtime-manifest.json"), "dependencies-v2").unwrap();
        assert_ne!(second, fingerprint(&binary).unwrap());
    }
}

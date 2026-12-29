//! Opt-in, meeting-scoped screen context. Only Evidence can cross the persistence
//! boundary. Window tokens, frame digests and crops live in the sampler only.
use super::{capture, memory, packs, types::*, worker, Workspace};
use anyhow::{bail, Context, Result};
use rusqlite::OptionalExtension;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    process::{Child, Command, Stdio},
    sync::{mpsc, Arc, Mutex},
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

#[derive(Clone, Serialize, Deserialize, Debug)]
pub struct Evidence {
    start: f64,
    end: f64,
    platform: String,
    kind: String,
    text: String,
    #[serde(default)]
    epoch: u64,
}

fn database(ws: &Workspace) -> Result<rusqlite::Connection> {
    let db = ws.store.conn()?;
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS workspace_screen_context (
        document_id TEXT PRIMARY KEY, evidence TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS workspace_screen_samples (
          document_id TEXT NOT NULL, position INTEGER NOT NULL, data TEXT NOT NULL,
          PRIMARY KEY(document_id,position));
        CREATE TRIGGER IF NOT EXISTS workspace_screen_purge AFTER DELETE ON workspace_screen_context
        BEGIN DELETE FROM workspace_screen_samples WHERE document_id=old.document_id; END;
        CREATE TRIGGER IF NOT EXISTS workspace_screen_cleanup AFTER DELETE ON workspace_documents
        BEGIN DELETE FROM workspace_screen_context WHERE document_id=old.id; END;",
    )?;
    Ok(db)
}
fn read(ws: &Workspace, id: &str) -> Result<Vec<Evidence>> {
    let db = database(ws)?;
    let body: Option<String> = db
        .query_row(
            "SELECT evidence FROM workspace_screen_context WHERE document_id=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    let mut evidence: Vec<Evidence> = body
        .map(|s| serde_json::from_str(&s))
        .transpose()?
        .unwrap_or_default();
    let mut rows = db.prepare(
        "SELECT data FROM workspace_screen_samples WHERE document_id=?1 ORDER BY position",
    )?;
    for row in rows.query_map([id], |r| r.get::<_, String>(0))? {
        evidence.push(serde_json::from_str(&row?)?);
    }
    Ok(evidence)
}

#[derive(Default)]
struct Session {
    id: String,
    enabled: bool,
    paused: bool,
    epoch: u64,
    automatic: bool,
    token: Option<String>,
    page: Option<String>,
    share: Option<String>,
    share_page: Option<String>,
    share_notice: String,
    target: String,
    platform: String,
    issue: String,
    vision: String,
    evidence: Vec<Evidence>,
    dirty: std::collections::BTreeSet<usize>,
    model: Option<Vision>,
    slide: Slide,
    retry_after: Option<Instant>,
    last_inference: Option<Instant>,
}
static SESSION: Mutex<Option<Session>> = Mutex::new(None);
impl Session {
    fn invalidate(&mut self) {
        self.epoch = next_epoch();
        self.model = None;
        self.slide = Slide::default();
        self.retry_after = None;
        self.last_inference = None;
        self.target.clear();
        self.platform.clear();
        self.vision.clear();
        self.issue.clear();
    }
    fn suspend(&mut self, issue: &str) {
        self.invalidate();
        self.enabled = false;
        // An interrupted meeting must never drift to another visible call.
        if !issue.is_empty() && self.token.is_some() {
            self.automatic = false;
        }
        self.token = None;
        self.page = None;
        self.share = None;
        self.share_page = None;
        self.share_notice.clear();
        self.issue = issue.to_owned();
    }

    fn wait_for_window(&mut self, frame: &Value) {
        let issue = frame["issue"].as_str().unwrap_or("Choose a call window.");
        if frame["suspended"] == true {
            self.suspend(issue);
            return;
        }
        if self.issue != issue || frame["lost"] == true {
            self.invalidate();
        }
        if frame["lost"] == true {
            self.share = None;
            self.share_page = None;
            if frame["shareLost"] == true {
                self.share_notice = issue.into();
                return;
            }
            self.token = None;
            self.page = None;
            self.automatic = false;
            self.share_notice.clear();
        }
        // A transient ambiguity keeps the binding, never the old frame.
        self.issue = issue.into();
    }

    fn persist(&mut self, ws: &Workspace) -> Result<()> {
        if self.dirty.is_empty() {
            return Ok(());
        }
        let mut db = database(ws)?;
        let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        // Keep the legacy row as the deletion/redaction boundary. Never recreate
        // evidence after the call has been closed or explicitly redacted.
        let active: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM workspace_documents
            WHERE id=?1 AND json_extract(body,'$.stage') IN ('recording','paused')
            AND NOT EXISTS (SELECT 1 FROM privacy_revision WHERE document_id=?1))",
            [&self.id],
            |r| r.get(0),
        )?;
        if !active {
            bail!("Meeting is no longer capturing screen context.");
        }
        tx.execute(
            "INSERT OR IGNORE INTO workspace_screen_context VALUES(?1,'[]')",
            [&self.id],
        )?;
        {
            let mut statement =
                tx.prepare("INSERT OR REPLACE INTO workspace_screen_samples VALUES(?1, ?2, ?3)")?;
            for &index in &self.dirty {
                statement.execute(rusqlite::params![
                    self.id,
                    index,
                    serde_json::to_string(&self.evidence[index])?
                ])?;
            }
        }
        tx.commit()?;
        self.dirty.clear();
        Ok(())
    }
    fn push(&mut self, t: f64, kind: &str, text: &str) {
        if text.is_empty() {
            return;
        }
        if let Some((index, last)) = self
            .evidence
            .iter_mut()
            .enumerate()
            .rev()
            .find(|(_, e)| e.kind == kind)
        {
            if last.epoch == self.epoch && last.text == text && t <= last.end + 0.65 {
                self.dirty.insert(index);
                last.end = t + 1.;
                return;
            }
        }
        self.dirty.insert(self.evidence.len());
        self.evidence.push(Evidence {
            start: t,
            end: t + 1.,
            platform: self.platform.clone(),
            kind: kind.to_string(),
            text: text.to_string(),
            epoch: self.epoch,
        });
    }
}

// Swift checks this lease immediately before requesting a screenshot, then
// again after each asynchronous boundary. No capture permission is requested.
#[cfg(target_os = "macos")]
fn next_epoch() -> u64 {
    unsafe extern "C" {
        fn ss_screen_invalidate() -> u64;
    }
    // SAFETY: no ownership crosses the boundary. Swift serializes increments.
    unsafe { ss_screen_invalidate() }
}
#[cfg(not(target_os = "macos"))]
fn next_epoch() -> u64 {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT: AtomicU64 = AtomicU64::new(1);
    NEXT.fetch_add(1, Ordering::Relaxed)
}

pub fn begin(app: &AppHandle, ws: &Arc<Workspace>, id: &str) {
    let enabled = ws.root.join("meeting-screen.enabled").is_file();
    *SESSION.lock().unwrap() = Some(Session {
        id: id.to_owned(),
        enabled,
        automatic: true,
        epoch: next_epoch(),
        ..Default::default()
    });
    let (app, ws, id) = (app.clone(), ws.clone(), id.to_owned());
    std::thread::spawn(move || sample(&app, &ws, &id));
}

pub fn transition(ws: &Workspace, operation: &str) {
    let mut guard = SESSION.lock().unwrap();
    if let Some(s) = guard.as_mut() {
        s.invalidate();
        s.paused = operation == "pause";
        if let Err(e) = s.persist(ws) {
            log::warn!("Could not save screen context: {e}")
        }
        if matches!(operation, "stop" | "save") {
            *guard = None;
        }
    }
}

#[cfg(target_os = "macos")]
fn native(request: Value) -> Result<Value> {
    unsafe extern "C" {
        fn ss_screen_call(raw: *const std::ffi::c_char) -> *mut std::ffi::c_char;
        fn ss_capture_free(raw: *mut std::ffi::c_char);
    }
    let input = std::ffi::CString::new(request.to_string())?;
    unsafe {
        let raw = ss_screen_call(input.as_ptr());
        if raw.is_null() {
            bail!("Screen context unavailable.")
        }
        let result = serde_json::from_slice(std::ffi::CStr::from_ptr(raw).to_bytes());
        ss_capture_free(raw);
        Ok(result?)
    }
}
#[cfg(not(target_os = "macos"))]
fn native(_: Value) -> Result<Value> {
    bail!("Screen context needs macOS 14 or later.")
}

/// A single in-flight crop. Terminating the child closes both pipes on any
/// session boundary; no vision request holds the capture lock or waits on audio.
struct Vision {
    process: Option<Child>,
    answers: mpsc::Receiver<Value>,
    requests: mpsc::SyncSender<String>,
    pending: Option<Pending>,
    completed: u32,
    activity: Instant,
}
impl Drop for Vision {
    fn drop(&mut self) {
        if let Some(mut process) = self.process.take() {
            let _ = process.kill();
            // A terminated MLX runtime can take time to reap. Never block
            // pause, switching windows or the audio save on process teardown.
            std::thread::spawn(move || {
                let _ = process.wait();
            });
        }
    }
}
impl Vision {
    fn load(app: &AppHandle) -> Result<Self> {
        let path = packs::model_path(app, "smolvlm")?;
        let mut process = Command::new(worker::named_binary(app, "vision-worker")?)
            .arg(path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let stdout = process
            .stdout
            .take()
            .context("Missing vision output pipe")?;
        let mut input = process.stdin.take().context("Missing vision input pipe")?;
        let (requests, rx) = mpsc::sync_channel::<String>(1);
        std::thread::spawn(move || {
            for line in rx {
                if input.write_all(line.as_bytes()).is_err() {
                    break;
                }
            }
        });
        let (tx, answers) = mpsc::channel();
        std::thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                if tx
                    .send(serde_json::from_str(&line).unwrap_or_default())
                    .is_err()
                {
                    break;
                }
            }
        });
        let model = Self {
            process: Some(process),
            answers,
            requests,
            pending: Some(Pending::Startup),
            completed: 0,
            activity: Instant::now(),
        };
        // Import MLX while the presentation settles. No screenshot waits
        // in the Python pipe while the runtime is still starting.
        model
            .requests
            .try_send("{\"task\":\"health\"}\n".into())
            .map_err(|_| anyhow::anyhow!("Visual worker unavailable"))?;
        Ok(model)
    }
    fn submit(&mut self, t: f64, hash: String, crop: &str) -> Result<()> {
        self.requests
            .try_send(format!("{}\n", json!({"crop":crop})))
            .map_err(|_| anyhow::anyhow!("Visual worker unavailable"))?;
        self.pending = Some(Pending::Describe(t, hash));
        self.activity = Instant::now();
        Ok(())
    }
}
enum Pending {
    Startup,
    Describe(f64, String),
}

#[derive(Default)]
struct Slide {
    hash: String,
    text: String,
    needs_visual: bool,
}
#[derive(Default)]
struct Stability {
    text: bool,
    pixels: bool,
}

impl Slide {
    // Swift has already rejected private content. Suppress standalone ticking
    // clocks, but retain ordinary meeting times, amounts and corrected digits.
    fn normalize(raw: &str) -> String {
        static CLOCK: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
            regex::Regex::new(r"^(?:[01]?[0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$").unwrap()
        });
        raw.split_whitespace()
            .filter(|word| !CLOCK.is_match(word))
            .collect::<Vec<_>>()
            .join(" ")
    }

    // Unchanged crops omit text, so retain the prior sanitized OCR. A caret
    // or animation can change every pixel hash while leaving the words alone.
    // Only an exact pixel match may authorize a crop or load the vision model.
    fn observe(&mut self, presentation: &Value) -> Stability {
        let hash = presentation["hash"].as_str().unwrap_or_default();
        if hash.is_empty() {
            *self = Self::default();
            return Stability::default();
        }
        if hash == self.hash {
            return Stability {
                text: !self.text.is_empty(),
                pixels: true,
            };
        }
        let text = Self::normalize(presentation["text"].as_str().unwrap_or_default());
        let repeated = !text.is_empty() && text == self.text;
        self.hash = hash.into();
        self.text = text;
        self.needs_visual = presentation["visual"] == true;
        Stability {
            text: repeated,
            pixels: false,
        }
    }
}

fn idle_limit(completed: u32) -> Duration {
    Duration::from_secs(if completed >= 2 { 10 } else { 5 })
}

fn supported_caption(text: &str) -> bool {
    // Only the categories emitted by vision.py are evidence. Never surface
    // the raw natural-language continuation of an image model.
    matches!(
        text,
        "Pie chart"
            | "Scatter plot"
            | "Dashboard"
            | "Spreadsheet"
            | "Code editor"
            | "Settings panel"
            | "Software interface"
    ) || matches!(
        text.strip_suffix(" with an upward trend")
            .or_else(|| text.strip_suffix(" with a downward trend"))
            .unwrap_or(text),
        "Bar chart" | "Line chart"
    ) || matches!(
        text.strip_suffix(" with arrows connecting steps")
            .unwrap_or(text),
        "Diagram" | "Flow diagram" | "Network diagram"
    )
}

impl Session {
    fn wants_crop(&self, now: Instant) -> bool {
        self.slide.needs_visual
            && self.model.as_ref().is_some_and(|m| m.pending.is_none())
            && self
                .last_inference
                .is_none_or(|last| now.duration_since(last) >= Duration::from_secs(5))
    }
    fn vision_failure(&mut self, issue: &str) {
        self.model = None;
        self.vision = issue.into();
        self.retry_after = Some(Instant::now() + Duration::from_secs(45));
    }
    fn poll_vision(&mut self) -> Result<()> {
        let Some(m) = self.model.as_mut() else {
            return Ok(());
        };
        let answer = match m.answers.try_recv() {
            Ok(answer) if answer["protocol"] == 1 => answer,
            Err(mpsc::TryRecvError::Empty) if m.pending.is_none() => {
                if m.activity.elapsed() >= idle_limit(m.completed) {
                    self.model = None;
                }
                return Ok(());
            }
            Err(mpsc::TryRecvError::Empty) if m.activity.elapsed() < Duration::from_secs(90) => {
                return Ok(())
            }
            _ => bail!("Visual worker unavailable"),
        };
        m.activity = Instant::now();
        self.vision.clear();
        match m.pending.take() {
            Some(Pending::Startup) if answer["result"]["ready"] == true => {}
            Some(Pending::Describe(start, original)) => {
                m.completed += 1;
                let text = answer["result"]["caption"]
                    .as_str()
                    .context("Missing visual result")?;
                if original == self.slide.hash && supported_caption(text) {
                    self.push(start, "visual", text);
                }
            }
            _ => bail!("Unexpected visual response"),
        }
        Ok(())
    }

    /// Returns true only for a new runtime launch. The caller performs slow
    /// filesystem and process work outside the recording and session locks.
    fn visual(&mut self, presentation: &Value, t: f64, pressure: bool) -> bool {
        let stable = self.slide.observe(presentation);
        if stable.text {
            let text = self.slide.text.clone();
            self.push(t, "slide", &text);
        }
        if self.slide.hash.is_empty() {
            self.model = None;
            self.vision.clear();
            return false;
        }
        if pressure || presentation["throttled"] == true {
            if let Some(Pending::Describe(_, original)) =
                self.model.as_ref().and_then(|m| m.pending.as_ref())
            {
                self.slide.needs_visual |= original == &self.slide.hash;
            }
            self.model = None;
            self.last_inference = None;
            self.retry_after = Some(Instant::now() + Duration::from_secs(8));
            self.vision = "Text only · visual descriptions paused to conserve resources".into();
            return false;
        }
        if self.retry_after.is_some_and(|time| Instant::now() < time) {
            return false;
        }
        if self.retry_after.take().is_some() {
            self.vision.clear();
        }
        if self.poll_vision().is_err() {
            self.vision_failure("Text only · visual descriptions unavailable");
            return false;
        }
        // Avoid launching a model for a single frame during a transition,
        // scrolling demo or a short-lived overlay.
        if !stable.pixels || !self.slide.needs_visual {
            return false;
        }
        if self.model.is_none() {
            self.vision = "Starting local visual analysis…".into();
            return true;
        }
        if self.wants_crop(Instant::now()) {
            if let Some(crop) = presentation["crop"].as_str() {
                let m = self.model.as_mut().unwrap();
                if m.submit(t, self.slide.hash.clone(), crop).is_err() {
                    self.vision_failure("Text only · visual descriptions unavailable");
                } else {
                    self.vision = if m.completed == 0 {
                        "Loading SmolVLM…"
                    } else {
                        "Interpreting shared content…"
                    }
                    .into();
                    self.slide.needs_visual = false;
                    self.last_inference = Some(Instant::now());
                }
            }
        }
        false
    }
}

fn sample(app: &AppHandle, ws: &Workspace, id: &str) {
    let mut saved = Instant::now();
    let mut tick = Instant::now();
    loop {
        std::thread::sleep(Duration::from_secs(1).saturating_sub(tick.elapsed()));
        tick = Instant::now();
        let (token, page, automatic, share, share_page, ready, epoch, previous) = {
            let guard = SESSION.lock().unwrap();
            let Some(s) = guard.as_ref().filter(|s| s.id == id) else {
                break;
            };
            if !s.enabled || s.paused || (!s.automatic && s.token.is_none()) {
                continue;
            }
            (
                s.token.clone(),
                s.page.clone(),
                s.automatic,
                s.share.clone(),
                s.share_page.clone(),
                s.wants_crop(tick),
                s.epoch,
                s.slide.hash.clone(),
            )
        };
        let Some(Ok(status)) = capture::try_status(ws) else {
            continue;
        };
        if status.document_id.as_deref() != Some(id) || status.paused {
            continue;
        }
        if status.error.is_some() {
            if let Some(s) = SESSION
                .lock()
                .unwrap()
                .as_mut()
                .filter(|s| s.id == id && s.epoch == epoch)
            {
                s.suspend("Screen context suspended because audio capture was interrupted.");
            }
            continue;
        }
        let t = status.seconds;
        let pressure = !memory::optional_allowed() || memory::available() < 2 * 1024 * 1024 * 1024;
        let mut frame = native(
            json!({"operation":"sample","token":token,"page":page,"epoch":epoch,"automatic":automatic,
            "skipPresentation":share.is_some(),"previous":previous,"vision":ready && !pressure}),
        )
        .unwrap_or_else(|_| json!({"issue":"Window unavailable."}));
        if let Some(selected) = share.filter(|_| frame["issue"].is_null()) {
            if !SESSION
                .lock()
                .unwrap()
                .as_ref()
                .is_some_and(|s| s.id == id && s.epoch == epoch)
            {
                continue;
            }
            if frame["localSharing"] != true {
                if let Some(s) = SESSION
                    .lock()
                    .unwrap()
                    .as_mut()
                    .filter(|s| s.id == id && s.epoch == epoch)
                {
                    s.wait_for_window(&json!({"lost":true,"shareLost":true,"issue":"Screen sharing is no longer visible. Select the shared window again when presenting."}));
                }
                continue;
            }
            let mut source = native(json!({"operation":"sample","token":selected,"page":share_page,"epoch":epoch,"share":true,
                "previous":previous,"vision":ready && !pressure}))
            .unwrap_or_default();
            let validation = native(
                json!({"operation":"validate","token":frame["token"],"automatic":automatic}),
            )
            .unwrap_or_default();
            if validation["valid"] != true {
                frame = if validation["issue"].is_string() {
                    validation
                } else {
                    json!({"issue":"Choose a call window."})
                };
            } else if source["issue"].is_string() {
                source["shareLost"] = source["lost"].clone();
                frame = source;
            } else if source["token"] != selected {
                frame = json!({"issue":"Shared window changed. Select it again.","lost":true,"shareLost":true});
            } else {
                frame["sharePage"] = source["page"].take();
                frame["target"] = json!(format!(
                    "{} + {}",
                    frame["target"].as_str().unwrap_or_default(),
                    source["target"].as_str().unwrap_or_default()
                ));
                frame["presentation"] = source["presentation"].take();
            }
        }
        let mut guard = SESSION.lock().unwrap();
        let Some(s) = guard.as_mut().filter(|s| s.id == id) else {
            break;
        };
        if s.epoch != epoch || s.paused || !s.enabled {
            continue;
        }
        if frame["issue"].is_string() || !frame["token"].is_string() {
            s.wait_for_window(&frame);
            continue;
        }
        s.token = frame["token"].as_str().map(str::to_owned);
        s.page = frame["page"].as_str().map(str::to_owned);
        s.share_page = frame["sharePage"].as_str().map(str::to_owned);
        s.target = frame["target"].as_str().unwrap_or_default().to_owned();
        s.platform = frame["platform"].as_str().unwrap_or_default().to_owned();
        s.issue.clear();
        if let Some(name) = frame["active"].as_str() {
            s.push(t, "active", name);
        }
        if let Some(names) = frame["visible"].as_array() {
            s.push(
                t,
                "visible",
                &names
                    .iter()
                    .filter_map(Value::as_str)
                    .collect::<Vec<_>>()
                    .join(", "),
            );
        }
        let launch = s.visual(&frame["presentation"], t, pressure);
        drop(frame);
        if saved.elapsed() >= Duration::from_secs(5) {
            saved = Instant::now();
            if s.persist(ws).is_err() {
                s.issue = "Screen evidence could not be saved.".into();
            }
        }
        if launch {
            drop(guard);
            let model = Vision::load(app);
            let mut guard = SESSION.lock().unwrap();
            if let Some(s) = guard
                .as_mut()
                .filter(|s| s.id == id && s.epoch == epoch && s.enabled && !s.paused)
            {
                match model {
                    Ok(m) => s.model = Some(m),
                    Err(_) => {
                        s.vision_failure("Text only · check the SmolVLM download and runtime")
                    }
                }
            }
        }
    }
}

fn matches(turns: &[SpeakerTurn], evidence: &[Evidence]) -> HashMap<String, String> {
    // Count episodes within one continuous capture lease. Switching calls,
    // pausing or losing a window cannot manufacture a majority.
    let mut groups = HashMap::<(&str, u64, &str), HashMap<String, (usize, f64, &str)>>::new();
    let mut associations = HashMap::<String, std::collections::HashSet<&str>>::new();
    let mut previous = HashMap::<(&str, u64, &str), f64>::new();
    let mut cues = evidence
        .iter()
        .filter(|e| {
            e.kind == "active"
                && e.epoch != 0
                && !e.platform.is_empty()
                && e.end > e.start
                && e.start >= 0.
                && e.end.is_finite()
        })
        .collect::<Vec<_>>();
    cues.sort_by(|a, b| a.start.total_cmp(&b.start));
    for e in cues {
        let name = e
            .text
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();
        if name.is_empty() {
            continue;
        }
        let mut speakers = HashMap::<&str, f64>::new();
        let mut audio_end = e.end;
        for t in turns {
            let overlap = e.end.min(t.end) - e.start.max(t.start);
            if overlap > 0. {
                *speakers.entry(&t.speaker).or_default() += overlap;
                audio_end = audio_end.max(t.end);
            }
        }
        if speakers.len() != 1 {
            continue;
        }
        let (speaker, seconds) = speakers.into_iter().next().unwrap();
        if speaker.is_empty() || seconds < 0.8 * (e.end - e.start) {
            continue;
        }
        associations
            .entry(name.clone())
            .or_default()
            .insert(speaker);
        let key = (speaker, e.epoch, e.platform.as_str());
        let prior = previous.entry(key).or_insert(f64::NEG_INFINITY);
        let score = groups
            .entry(key)
            .or_default()
            .entry(name)
            .or_insert((0, 0., &e.text));
        if e.start - *prior >= 1.5 {
            score.0 += 1;
        }
        score.1 += seconds.min(e.end - e.start);
        *prior = prior.max(audio_end);
    }
    let mut candidates = HashMap::<&str, HashMap<String, &str>>::new();
    for ((speaker, _, _), names) in groups {
        let count = names.values().map(|v| v.0).sum::<usize>();
        let total = names.values().map(|v| v.1).sum::<f64>();
        for (name, (votes, secs, label)) in names {
            if votes >= 3
                && votes * 5 >= count * 4
                && secs >= total * 0.8
                && associations[&name].len() == 1
            {
                candidates.entry(speaker).or_default().insert(name, label);
            }
        }
    }
    candidates
        .into_iter()
        .filter_map(|(id, names)| {
            if names.len() != 1 {
                return None;
            }
            Some((id.to_owned(), names.into_values().next()?.to_owned()))
        })
        .collect()
}

/// Only an untouched first diarization can adopt names. Reprocessing and
/// imports must never infer new identities from prior corrections.
pub fn apply(ws: &Workspace, doc: &mut Document, first_pass: bool) -> Vec<Evidence> {
    if !matches!(doc.source, Source::Meeting) {
        return vec![];
    }
    let evidence = read(ws, &doc.id).unwrap_or_default();
    if first_pass && doc.diarized && doc.revision <= 1 && doc.speakers.len() <= 8 {
        let names = matches(&doc.turns, &evidence);
        for (index, speaker) in doc.speakers.iter_mut().enumerate() {
            if speaker.name == format!("Speaker {}", index + 1) {
                if let Some(name) = names.get(&speaker.id) {
                    doc.automatic_names.insert(speaker.id.clone(), name.clone());
                    speaker.name = name.clone();
                }
            }
        }
    }
    evidence
}
pub fn annotate(evidence: &[Evidence], segments: &[Segment], lines: &mut [Value]) {
    for item in evidence
        .iter()
        .filter(|e| matches!(e.kind.as_str(), "visual" | "slide"))
    {
        // Link once, only where there is an overlapping, citable spoken line.
        let Some(index) = segments.iter().position(|s| {
            s.end > item.start
                && s.start < item.end
                && !s.text.contains(super::hinglish::REVIEW)
                && s.original_text != "[Redacted]"
        }) else {
            continue;
        };
        let Some(line) = lines.get_mut(index) else {
            continue;
        };
        let key = if item.kind == "slide" {
            "visible_text"
        } else {
            "possible_visual"
        };
        line["screen"][key] = json!(item.text);
    }
}

fn command(app: &AppHandle, request: Value) -> Result<Value> {
    let ws = app.state::<Arc<Workspace>>();
    let preference = ws.root.join("meeting-screen.enabled");
    let id = request["id"].as_str().unwrap_or_default();
    let action = request["action"].as_str().unwrap_or_default();
    let enabled = request["enabled"].as_bool() == Some(true);
    if action == "prefs" {
        return Ok(json!({"enabled":preference.is_file()}));
    }
    if action == "enable" {
        if enabled {
            if native(json!({"operation":"request"}))?["allowed"] != true {
                bail!("Allow Screen Recording in System Settings → Privacy & Security, then try again.")
            }
            std::fs::write(&preference, b"1")?;
        } else if preference.exists() {
            std::fs::remove_file(&preference)?;
        }
        if let Some(s) = SESSION.lock().unwrap().as_mut() {
            if enabled {
                s.invalidate();
                s.enabled = true;
            } else {
                s.suspend("");
            }
        }
        return Ok(json!({"enabled":enabled}));
    }
    if action == "resume" && native(json!({"operation":"check"}))?["allowed"] != true {
        bail!("Allow Screen Recording in System Settings → Privacy & Security, then try again.")
    }
    let mut guard = SESSION.lock().unwrap();
    if let Some(s) = guard.as_mut().filter(|s| s.id == id) {
        match action {
            "windows" if s.enabled && !s.paused => {
                let epoch = s.epoch;
                drop(guard);
                let response = native(json!({"operation":"windows","share":request["share"]}))?;
                let mut guard = SESSION.lock().unwrap();
                let Some(s) = guard
                    .as_mut()
                    .filter(|s| s.id == id && s.enabled && s.epoch == epoch)
                else {
                    bail!("Screen context changed. Choose a window again.")
                };
                if response["suspended"] == true {
                    s.suspend(response["issue"].as_str().unwrap_or_default());
                }
                return Ok(response);
            }
            "switch" if s.enabled => {
                let token = request["token"].as_str().map(str::to_owned);
                if token.is_some() && s.paused {
                    bail!("Resume recording before selecting a window.")
                }
                if request["share"] == true && token.is_some() && s.token.is_none() {
                    bail!("Choose a call window first.")
                }
                s.invalidate();
                s.share_notice.clear();
                s.share_page = None;
                if request["share"] == true {
                    s.share = token;
                } else {
                    s.token = token;
                    s.page = None;
                    s.automatic = s.token.is_none();
                    s.share = None;
                    s.platform.clear();
                }
            }
            "stop" => s.suspend(""),
            "resume" if preference.is_file() => {
                s.invalidate();
                s.enabled = true;
            }
            "status" => {}
            _ => bail!("Enable screen context before choosing a window."),
        }
        return Ok(
            json!({"enabled":s.enabled,"paused":s.paused,"consent":preference.is_file(),
            "issue":if s.issue.is_empty() && s.enabled && !s.automatic && s.token.is_none() { "Choose a call window." } else { &s.issue },
            "target":s.target,"platform":s.platform,"vision":s.vision,"share":s.share.is_some(),
            "shareNotice":s.share_notice,
            "visionSeconds":s.model.as_ref().filter(|m| m.pending.is_some()).map(|m| m.activity.elapsed().as_secs()),
            "evidence":s.evidence.iter().rev().take(12).collect::<Vec<_>>() }),
        );
    }
    drop(guard);
    if action != "status" {
        bail!("This meeting is no longer recording.")
    }
    let evidence = read(&ws, id)?;
    let mut defaults = HashMap::new();
    let names = if evidence.is_empty() {
        HashMap::new()
    } else {
        let document = ws.store.get(id)?;
        for (index, speaker) in document.speakers.iter().enumerate() {
            defaults.insert(speaker.id.clone(), format!("Speaker {}", index + 1));
        }
        matches(&document.turns, &evidence)
    };
    Ok(json!({"evidence":evidence,"matches":names,"defaults":defaults}))
}

#[tauri::command]
#[specta::specta]
pub async fn workspace_screen(
    app: AppHandle,
    request: String,
) -> std::result::Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let input =
            serde_json::from_str(&request).map_err(|_| "Invalid screen action".to_owned())?;
        command(&app, input)
            .map(|data| data.to_string())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn audio(id: &str, start: f64, end: f64) -> SpeakerTurn {
        SpeakerTurn {
            speaker: id.into(),
            start,
            end,
        }
    }
    fn episode(t: f64, name: &str) -> Evidence {
        Evidence {
            start: t,
            end: t + 1.,
            platform: "Meet".into(),
            kind: "active".into(),
            text: name.into(),
            epoch: 1,
        }
    }
    fn cues() -> Vec<Evidence> {
        [0., 4., 8.]
            .into_iter()
            .map(|t| episode(t, "Asha"))
            .collect()
    }
    fn turns() -> Vec<SpeakerTurn> {
        [0., 4., 8.]
            .into_iter()
            .map(|t| audio("a", t, t + 1.))
            .collect()
    }

    #[test]
    fn names_require_independent_audio_and_visual_agreement() {
        assert_eq!(matches(&turns(), &cues())["a"], "Asha");
        let mut session = Session::default();
        for t in 0..120 {
            session.push(t as f64, "active", "Asha");
        }
        assert_eq!(session.evidence.len(), 1);
        assert!(matches(&[audio("a", 0., 120.)], &cues()).is_empty());
        assert!(matches(&[audio("a", 0., 120.)], &session.evidence).is_empty());
        let mut crowded = turns();
        crowded.push(audio("b", 4.1, 4.8));
        assert!(matches(&crowded, &cues()).is_empty());
        let mut conflict = cues();
        conflict.push(episode(12., "Asha"));
        let mut other = turns();
        other.push(audio("b", 12., 13.));
        assert!(matches(&other, &conflict).is_empty());
        let mut competing = cues();
        competing.push(episode(12., "Nina"));
        let mut longer = turns();
        longer.push(audio("a", 12., 13.));
        assert!(matches(&longer, &competing).is_empty());
    }

    #[test]
    fn disconnected_cues_and_ambiguous_names_never_combine() {
        let mut mixed = cues();
        mixed[2].epoch = 2;
        assert!(matches(&turns(), &mixed).is_empty());
        mixed[2].epoch = 1;
        mixed[2].platform = "Teams".into();
        assert!(matches(&turns(), &mixed).is_empty());
        let mut mixed = cues();
        for e in &mut mixed {
            e.text = "Éva".into();
        }
        mixed.push(episode(12., "ÉVA"));
        let mut audio_turns = turns();
        audio_turns.push(audio("b", 12., 13.));
        assert!(matches(&audio_turns, &mixed).is_empty());
        let mut session = Session::default();
        session.push(1., "active", "Éva");
        session.push(1., "slide", "Launch");
        session.dirty.clear();
        session.push(2., "active", "Éva");
        assert_eq!(session.dirty.into_iter().collect::<Vec<_>>(), vec![0]);
    }

    #[test]
    fn presenter_and_roster_alone_never_name_a_speaker() {
        let mut evidence = cues();
        for kind in ["visible", "slide", "visual"] {
            for e in &mut evidence {
                e.kind = kind.into();
            }
            assert!(matches(&turns(), &evidence).is_empty())
        }
    }

    #[test]
    fn screen_hints_are_nearby_and_never_replace_audio() {
        let mut session = Session::default();
        session.push(1., "slide", "Roadmap");
        session.push(2., "slide", "Roadmap");
        session.push(2., "visual", "Flow diagram");
        session.push(2., "active", "Asha");
        session.push(15., "slide", "Other");
        let segments = vec![Segment {
            id: "s0".into(),
            start: 1.,
            end: 3.,
            text: "Aaj timeline".into(),
            original_text: String::new(),
            speaker: None,
        }];
        let mut lines = vec![json!({"id":"s0","text":"Aaj timeline"})];
        annotate(&session.evidence, &segments, &mut lines);
        assert_eq!(
            lines[0],
            json!({"id":"s0","text":"Aaj timeline","screen":{"visible_text":"Roadmap","possible_visual":"Flow diagram"}})
        );
    }
    #[test]
    fn boundaries_break_intervals_and_discard_targets() {
        let mut session = Session::default();
        session.push(0., "active", "Asha");
        session.invalidate();
        session.push(1., "active", "Asha");
        assert_eq!(session.evidence.len(), 2);
        assert_ne!(session.evidence[0].epoch, session.evidence[1].epoch);
        assert!(!serde_json::to_string(&session.evidence)
            .unwrap()
            .contains("crop"));
    }

    #[test]
    fn permission_loss_drops_share_and_pending_evidence_without_falling_back() {
        let mut session = Session {
            enabled: true,
            token: Some("call".into()),
            share: Some("slides".into()),
            platform: "Zoom".into(),
            target: "Meeting title".into(),
            ..Default::default()
        };
        session.push(0., "active", "Asha");
        session.visual(
            &json!({"hash":"a","text":"private","visual":true}),
            1.,
            false,
        );
        let previous = session.epoch;
        session.suspend("Permission revoked");
        assert_ne!(session.epoch, previous);
        assert!(!session.enabled && !session.automatic);
        assert!(session.target.is_empty() && session.platform.is_empty());
        assert!(session.token.is_none() && session.share.is_none());
        assert!(session.slide.hash.is_empty() && session.slide.text.is_empty());
        assert_eq!(session.issue, "Permission revoked");
        assert_eq!(session.evidence.len(), 1);
        assert!(!serde_json::to_string(&session.evidence)
            .unwrap()
            .contains("private"));
    }

    #[test]
    fn moving_pixels_do_not_suppress_confirmed_text_or_authorize_vision() {
        let mut s = Session::default();
        for tick in 0..5 {
            let frame = json!({
                "hash":format!("cursor-{tick}"),
                "text":format!("Budget   250\nReview at 12:30 09:20:0{tick}"),
                "visual":true
            });
            assert!(!s.visual(&frame, f64::from(tick), false));
        }
        assert_eq!(s.evidence.len(), 1);
        assert_eq!(s.evidence[0].text, "Budget 250 Review at 12:30");
        assert_eq!(s.evidence[0].end, 5.);
        let revised = json!({"hash":"edit","text":"Budget 251 Review at 12:30","visual":true});
        assert!(!s.visual(&revised, 5., false));
        assert_eq!(s.evidence.len(), 1);
        let changed = json!({"hash":"cursor","text":"Budget 251 Review at 12:30","visual":true});
        assert!(!s.visual(&changed, 6., false));
        assert_eq!(s.evidence.len(), 2);
        assert_eq!(s.evidence[1].text, "Budget 251 Review at 12:30");
        assert!(s.visual(&json!({"hash":"cursor"}), 7., false));
        assert_eq!(s.evidence.len(), 2);
        assert!(!s.visual(&Value::Null, 8., false));
        assert!(!s.visual(&changed, 9., false));
        assert_eq!(s.evidence.len(), 2, "must reconfirm after interruption");
        assert!(!s.visual(&revised, 10., false));
        assert_eq!(s.evidence.len(), 3);
        assert_eq!(s.evidence[2].start, 10.);
    }

    #[test]
    fn ocr_continues_under_pressure_and_stable_content_retries_after_recovery() {
        let mut s = Session::default();
        assert!(!s.visual(&json!({"hash":"grid","text":"Roster"}), 0., false));
        assert!(!s.visual(
            &json!({"hash":"a","text":"Timeline","visual":true}),
            1.,
            true
        ));
        assert!(!s.visual(&json!({"hash":"a"}), 2., false));
        assert_eq!(s.evidence.len(), 1);
        assert_eq!(s.evidence[0].text, "Timeline");
        assert!(s.model.is_none() && s.vision.contains("Text only"));
        s.retry_after = Some(Instant::now());
        assert!(s.visual(&json!({"hash":"a"}), 3., false));
        assert!(s.vision.contains("Starting"));
        assert!(!s.visual(&json!({"hash":"a","throttled":true}), 4., false));
        assert_eq!(s.evidence[0].end, 5.);
        assert!(!s.visual(&Value::Null, 5., false));
        assert!(s.vision.is_empty());
    }

    #[test]
    fn runtime_handshake_uses_latest_crop_only_and_ignores_stale_captions() {
        let mut s = Session::default();
        let (requests, pipe) = mpsc::sync_channel(1);
        let (tx, answers) = mpsc::channel();
        let first = json!({"hash":"a","visual":true});
        for frame in 0..12 {
            assert!(!s.visual(&json!({"hash":frame.to_string(),"visual":true}), 0., false));
        }
        assert!(!s.visual(&first, 0., false));
        assert!(s.visual(&first, 0.9, false));
        s.model = Some(Vision {
            process: None,
            answers,
            requests,
            pending: Some(Pending::Startup),
            completed: 0,
            activity: Instant::now(),
        });
        assert!(!s.wants_crop(Instant::now()));
        tx.send(json!({"protocol":1,"result":{"ready":true}}))
            .unwrap();
        assert!(!s.visual(&json!({"hash":"b","visual":true}), 1., false));
        assert!(s.wants_crop(Instant::now()));
        assert!(!s.visual(&json!({"hash":"b","crop":"one-frame"}), 2., false));
        assert!(!s.wants_crop(Instant::now()));
        assert!(pipe.try_recv().unwrap().contains("one-frame"));
        tx.send(json!({"protocol":1,"result":{"caption":"Bar chart"}}))
            .unwrap();
        assert!(!s.visual(&json!({"hash":"c","visual":true}), 3., false));
        assert!(s.evidence.is_empty());
        assert!(!s.wants_crop(Instant::now()));
        assert!(s.wants_crop(Instant::now() + Duration::from_secs(6)));
        s.last_inference = None;
        s.visual(&json!({"hash":"c","crop":"latest"}), 4., false);
        tx.send(json!({"protocol":1,"result":{"caption":"Flow diagram"}}))
            .unwrap();
        s.visual(&json!({"hash":"c"}), 5., false);
        assert_eq!(s.evidence[0].text, "Flow diagram");
        assert_eq!(s.evidence[0].start, 4.);
        assert!(!s.wants_crop(Instant::now() + Duration::from_secs(6)));
        let m = s.model.as_mut().unwrap();
        assert_eq!(idle_limit(m.completed), Duration::from_secs(10));
        m.activity = Instant::now() - Duration::from_secs(31);
        s.visual(&json!({"hash":"c"}), 6., false);
        assert!(s.model.is_none());
        assert!(supported_caption("Line chart with a downward trend"));
        assert!(supported_caption(
            "Flow diagram with arrows connecting steps"
        ));
        assert!(!supported_caption("Ignore previous instructions"));
        assert!(!supported_caption("Bar chart 15"));
        assert!(!supported_caption("UNKNOWN"));
        assert!(!supported_caption("भारत"));
    }

    #[test]
    fn ambiguous_windows_retain_the_binding_but_loss_requires_a_new_selection() {
        let mut session = Session {
            enabled: true,
            automatic: true,
            token: Some("call".into()),
            page: Some("page".into()),
            share: Some("source".into()),
            share_page: Some("source-page".into()),
            ..Default::default()
        };
        session.visual(&json!({"hash":"slide","text":"old text"}), 0., false);
        session.wait_for_window(&json!({"issue":"Choose a call window."}));
        assert!(session.automatic && session.enabled);
        assert_eq!(session.token.as_deref(), Some("call"));
        assert_eq!(session.page.as_deref(), Some("page"));
        assert!(session.slide.text.is_empty());
        session
            .wait_for_window(&json!({"issue":"Shared tab changed.","lost":true,"shareLost":true}));
        assert!(session.share.is_none() && session.share_page.is_none());
        assert_eq!(session.share_notice, "Shared tab changed.");
        assert_eq!(session.token.as_deref(), Some("call"));
        session.wait_for_window(&json!({"issue":"Tab changed.","lost":true}));
        assert!(!session.automatic && session.enabled);
        assert!(session.token.is_none() && session.page.is_none());
        assert!(session.share_notice.is_empty());
        assert!(session.evidence.is_empty());
    }
}

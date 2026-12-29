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
        CREATE TRIGGER IF NOT EXISTS workspace_screen_cleanup AFTER DELETE ON workspace_documents
        BEGIN DELETE FROM workspace_screen_context WHERE document_id=old.id; END;",
    )?;
    Ok(db)
}
fn read(ws: &Workspace, id: &str) -> Result<Vec<Evidence>> {
    let body: Option<String> = database(ws)?
        .query_row(
            "SELECT evidence FROM workspace_screen_context WHERE document_id=?1",
            [id],
            |r| r.get(0),
        )
        .optional()?;
    Ok(body
        .map(|s| serde_json::from_str(&s))
        .transpose()?
        .unwrap_or_default())
}

#[derive(Default)]
struct Session {
    id: String,
    enabled: bool,
    paused: bool,
    epoch: u64,
    automatic: bool,
    token: Option<String>,
    share: Option<String>,
    target: String,
    platform: String,
    issue: String,
    vision: String,
    evidence: Vec<Evidence>,
    model: Option<Vision>,
}
static SESSION: Mutex<Option<Session>> = Mutex::new(None);
impl Session {
    fn invalidate(&mut self) {
        self.epoch += 1;
        self.model = None;
        self.target.clear();
        self.vision.clear();
        self.issue.clear();
    }
    fn persist(&self, ws: &Workspace) -> Result<()> {
        if self.evidence.is_empty() {
            return Ok(());
        }
        database(ws)?.execute(
            "INSERT OR REPLACE INTO workspace_screen_context(document_id,evidence)
             SELECT id,?2 FROM workspace_documents WHERE id=?1",
            rusqlite::params![self.id, serde_json::to_string(&self.evidence)?],
        )?;
        Ok(())
    }
    fn push(&mut self, t: f64, kind: &str, text: &str) {
        if text.is_empty() {
            return;
        }
        if let Some(last) = self.evidence.iter_mut().rev().find(|e| e.kind == kind) {
            if last.epoch == self.epoch && last.text == text && t <= last.end + 0.65 {
                last.end = t + 1.;
                return;
            }
        }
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

pub fn begin(app: &AppHandle, ws: &Arc<Workspace>, id: &str) {
    let enabled = ws.root.join("meeting-screen.enabled").is_file();
    *SESSION.lock().unwrap() = Some(Session {
        id: id.to_owned(),
        enabled,
        automatic: true,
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
    process: Child,
    answers: mpsc::Receiver<Value>,
    requests: mpsc::SyncSender<String>,
    pending: Option<(f64, String)>,
    activity: Instant,
}
impl Drop for Vision {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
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
        Ok(Self {
            process,
            answers,
            requests,
            pending: None,
            activity: Instant::now(),
        })
    }
    fn submit(&mut self, t: f64, hash: String, crop: &str) -> Result<()> {
        self.requests
            .try_send(format!("{}\n", json!({"crop":crop})))
            .map_err(|_| anyhow::anyhow!("Visual worker unavailable"))?;
        self.pending = Some((t, hash));
        self.activity = Instant::now();
        Ok(())
    }
}
fn visual(
    s: &mut Session,
    app: &AppHandle,
    now: f64,
    hash: &str,
    crop: Option<&str>,
    pressure: bool,
) {
    if pressure {
        s.model = None;
        if !hash.is_empty() {
            s.vision = "Visual descriptions paused to conserve memory".into();
        }
        return;
    }
    if hash.is_empty() || s.vision.contains("conserve memory") {
        s.vision.clear();
    }
    if let Some(m) = s.model.as_mut() {
        if let Ok(answer) = m.answers.try_recv() {
            if let Some((start, original)) = m.pending.take() {
                m.activity = Instant::now();
                if let Some(text) = answer["result"]["caption"].as_str() {
                    s.vision.clear();
                    if original == hash
                        && !text.to_uppercase().contains("UNKNOWN")
                        && !text
                            .chars()
                            .any(|c| c.is_ascii_digit() || ('\u{0900}'..='\u{097f}').contains(&c))
                    {
                        s.push(start, "visual", text);
                    }
                } else {
                    s.vision = "Visual descriptions unavailable".into();
                    s.model = None;
                }
            }
        }
    }
    if let Some(m) = s.model.as_mut() {
        if m.process.try_wait().ok().flatten().is_some()
            || m.activity.elapsed() > Duration::from_secs(if m.pending.is_some() { 90 } else { 10 })
        {
            if m.pending.is_some() {
                s.vision = "Visual descriptions unavailable".into();
            }
            s.model = None;
        }
    }
    if let Some(crop) = crop {
        if s.model.is_none() {
            s.vision = "Loading SmolVLM…".into();
            s.model = Vision::load(app).ok();
        } else {
            s.vision = "Interpreting shared content…".into();
        }
        if !s
            .model
            .as_mut()
            .is_some_and(|m| m.submit(now, hash.to_owned(), crop).is_ok())
        {
            s.vision = "Text only · check the SmolVLM download and runtime".into();
            s.model = None;
        }
    }
}

fn sample(app: &AppHandle, ws: &Workspace, id: &str) {
    let mut epoch = u64::MAX;
    let mut previous = String::new();
    let mut stable = String::new();
    let mut slide = String::new();
    let mut last_inference = None::<Instant>;
    let mut saved = Instant::now();
    let mut tick = Instant::now();
    loop {
        std::thread::sleep(Duration::from_secs(1).saturating_sub(tick.elapsed()));
        tick = Instant::now();
        let (token, automatic, share, ready) = {
            let guard = SESSION.lock().unwrap();
            let Some(s) = guard.as_ref().filter(|s| s.id == id) else {
                break;
            };
            if !s.enabled || s.paused {
                continue;
            }
            if epoch != s.epoch {
                epoch = s.epoch;
                previous.clear();
                stable.clear();
                slide.clear();
            }
            let ready = s.model.as_ref().is_none_or(|m| m.pending.is_none())
                && last_inference.is_none_or(|t| t.elapsed() >= Duration::from_secs(5));
            (s.token.clone(), s.automatic, s.share.clone(), ready)
        };
        let Some(Ok(status)) = capture::try_status(ws) else {
            continue;
        };
        if status.document_id.as_deref() != Some(id) || status.paused || status.error.is_some() {
            continue;
        }
        let t = status.seconds;
        let pressure = memory::available() < 2 * 1024 * 1024 * 1024;
        let mut frame = native(
            json!({"operation":"sample","token":token,"automatic":automatic,
            "skipPresentation":share.is_some(),"previous":stable,"vision":ready && !pressure && !previous.is_empty()}),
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
            let source = native(json!({"operation":"sample","token":selected,"share":true,
                "previous":stable,"vision":ready && !pressure && !previous.is_empty()}))
            .unwrap_or_default();
            if source["token"] != selected {
                frame["issue"] = json!("Shared window changed. Select it again or stop sharing.");
            } else if native(
                json!({"operation":"validate","token":frame["token"],"automatic":automatic}),
            )
            .unwrap_or_default()["valid"]
                != true
            {
                frame["issue"] = json!("Choose a call window.");
            } else {
                frame["target"] = json!(format!(
                    "{} + {}",
                    frame["target"].as_str().unwrap_or_default(),
                    source["target"].as_str().unwrap_or_default()
                ));
                frame["presentation"] = source["presentation"].clone();
            }
        }
        let mut guard = SESSION.lock().unwrap();
        let Some(s) = guard.as_mut().filter(|s| s.id == id) else {
            break;
        };
        if s.epoch != epoch || s.paused || !s.enabled {
            continue;
        }
        if let Some(issue) = frame["issue"].as_str() {
            if s.issue != issue {
                s.invalidate();
                s.issue = issue.to_owned();
            }
            continue;
        }
        s.token = frame["token"].as_str().map(str::to_owned);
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
        let presentation = &frame["presentation"];
        let hash = presentation["hash"].as_str().unwrap_or_default();
        let mut crop = None;
        if hash.is_empty() || hash != previous {
            slide.clear();
            stable.clear();
        } else {
            if hash != stable {
                slide = presentation["text"].as_str().unwrap_or_default().to_owned();
                crop = presentation["crop"].as_str();
                if crop.is_some() {
                    last_inference = Some(Instant::now());
                }
                if ready || pressure {
                    stable = hash.to_owned();
                }
            }
            s.push(t, "slide", &slide);
        }
        previous = hash.to_owned();
        visual(s, app, t, hash, crop, pressure);
        if saved.elapsed() >= Duration::from_secs(5) {
            saved = Instant::now();
            if s.persist(ws).is_err() {
                s.issue = "Screen evidence could not be saved.".into();
            }
        }
    }
}

fn matches(turns: &[SpeakerTurn], evidence: &[Evidence]) -> HashMap<String, String> {
    let mut votes = HashMap::<&str, HashMap<&str, (f64, usize)>>::new();
    let mut previous = HashMap::<(&str, &str), f64>::new();
    for e in evidence.iter().filter(|e| e.kind == "active") {
        let mut speakers = HashMap::<&str, f64>::new();
        let mut audio_end = e.end;
        for t in turns {
            let overlap = e.end.min(t.end) - e.start.max(t.start);
            if overlap > 0. {
                *speakers.entry(&t.speaker).or_default() += overlap;
                audio_end = audio_end.max(t.end);
            }
        }
        // Any simultaneous second cluster or weak audio support disqualifies
        // this episode. Adjacent frames/short gaps cannot vote repeatedly.
        if speakers.len() != 1 {
            continue;
        }
        let (speaker, seconds) = speakers.into_iter().next().unwrap();
        if seconds < 0.8 * (e.end - e.start) {
            continue;
        }
        let score = votes
            .entry(speaker)
            .or_default()
            .entry(&e.text)
            .or_default();
        score.0 += seconds;
        let end = previous
            .entry((speaker, &e.text))
            .or_insert(f64::NEG_INFINITY);
        if e.start - *end >= 1.5 {
            score.1 += 1;
        }
        // Gaps in the visual cue do not turn one long audio turn into three votes.
        *end = end.max(audio_end);
    }
    let mut result = HashMap::new();
    for (speaker, names) in &votes {
        let total: f64 = names.values().map(|pair| pair.0).sum();
        for (name, (seconds, count)) in names {
            if *count >= 3
                && *seconds >= total * 0.8
                && !votes.iter().any(|(other, options)| {
                    other != speaker && options.keys().any(|n| n.eq_ignore_ascii_case(name))
                })
            {
                result.insert(speaker.to_string(), name.to_string());
            }
        }
    }
    result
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
        let Some(index) = segments
            .iter()
            .position(|s| s.end > item.start && s.start < item.end)
        else {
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
            s.invalidate();
            s.enabled = enabled;
        }
        return Ok(json!({"enabled":enabled}));
    }
    let mut guard = SESSION.lock().unwrap();
    if let Some(s) = guard.as_mut().filter(|s| s.id == id) {
        match action {
            "windows" if s.enabled => {
                drop(guard);
                return native(json!({"operation":"windows","share":request["share"]}));
            }
            "switch" if s.enabled => {
                s.invalidate();
                let token = request["token"].as_str().map(str::to_owned);
                if request["share"] == true {
                    s.share = token;
                } else {
                    s.token = token;
                    s.automatic = s.token.is_none();
                    s.share = None;
                    s.platform.clear();
                }
            }
            "stop" => {
                s.invalidate();
                s.enabled = false;
                s.share = None;
            }
            "resume" if preference.is_file() => {
                s.invalidate();
                s.enabled = true;
            }
            "status" => {}
            _ => bail!("Enable screen context before choosing a window."),
        }
        return Ok(
            json!({"enabled":s.enabled,"paused":s.paused,"consent":preference.is_file(),
            "issue":s.issue,"target":s.target,"platform":s.platform,"vision":s.vision,"share":s.share.is_some(),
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
}

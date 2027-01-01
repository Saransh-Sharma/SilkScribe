//! Meeting screen command boundary. Only the UI can request the current crop;
//! no argument from the frontend can supply pixels or a file path.
use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection, TransactionBehavior};

pub(super) struct Snapshot {
    token: String,
    jpeg: Vec<u8>,
    start: f64,
    verified: Instant,
    saved_id: Option<i64>,
}

impl Session {
    pub(super) fn observe_snapshot(&mut self, frame: &Value, t: f64, stable: bool) {
        if !self.snapshots || !self.presentations || !stable {
            self.snapshot = None;
            return;
        }
        if let Some(current) = &mut self.snapshot {
            current.verified = Instant::now();
            if current.saved_id.is_none() {
                current.start = t;
            }
            return;
        }
        let Some(data) = frame["snapshot"]
            .as_str()
            .filter(|data| data.len() <= 2_000_000)
        else {
            return;
        };
        let Ok(jpeg) = STANDARD.decode(data) else {
            return;
        };
        if !jpeg.starts_with(&[0xff, 0xd8]) || !jpeg.ends_with(&[0xff, 0xd9]) {
            return;
        }
        let mut nonce = [0; 16];
        if getrandom::fill(&mut nonce).is_err() {
            return;
        }
        self.snapshot = Some(Snapshot {
            token: STANDARD.encode(nonce),
            jpeg,
            start: t,
            verified: Instant::now(),
            saved_id: None,
        });
    }

    fn current_snapshot(&self) -> Option<&Snapshot> {
        self.snapshot.as_ref().filter(|s| {
            self.enabled
                && !self.paused
                && self.snapshots
                && self.presentations
                && s.saved_id.is_none()
                && self.issue.is_empty()
                && s.verified.elapsed() < Duration::from_secs(2)
        })
    }

    fn configure(&mut self, config: MeetingScreenOptions) {
        self.invalidate();
        self.enabled = config.enabled && (config.speakers || config.presentations);
        self.consent = self.enabled;
        self.speakers = config.speakers;
        self.presentations = config.presentations;
        self.snapshots = config.snapshots && self.presentations;
        if !self.enabled {
            self.suspend("");
            return;
        }
        if !self.presentations || config.token.is_some() && self.token != config.token {
            self.share = None;
            self.share_page = None;
            self.share_notice.clear();
        }
        if let Some(token) = config.token {
            if self.token.as_ref() != Some(&token) {
                self.page = None;
            }
            self.token = Some(token);
            self.automatic = false;
        }
    }

    pub(super) fn signal(&self) -> Value {
        json!({"enabled":self.enabled,"paused":self.paused,"consent":self.consent,
            "speakers":self.speakers,"presentations":self.presentations,"snapshots":self.snapshots,
            "issue":if self.issue.is_empty() && self.enabled && !self.automatic && self.token.is_none() { "Choose a call window." } else { &self.issue },
            "platform":self.platform,"share":self.share.is_some()})
    }

    fn status(&self) -> Value {
        let mut result = self.signal();
        result["target"] = json!(self.target);
        result["shareNotice"] = json!(self.share_notice);
        result["vision"] = json!(self.vision);
        result["visionSeconds"] = json!(self
            .model
            .as_ref()
            .filter(|m| m.pending.is_some())
            .map(|m| m.activity.elapsed().as_secs()));
        result["evidence"] = json!(self.evidence.iter().rev().take(12).collect::<Vec<_>>());
        result["slideToken"] = json!(self.current_snapshot().map(|snap| &snap.token));
        result
    }
}

pub(super) fn preferences(ws: &Workspace) -> MeetingScreenOptions {
    let bytes = std::fs::read(ws.root.join("meeting-screen.enabled")).unwrap_or_default();
    let mut config =
        serde_json::from_slice::<MeetingScreenOptions>(&bytes).unwrap_or(MeetingScreenOptions {
            enabled: bytes == b"1",
            speakers: true,
            presentations: true,
            snapshots: false,
            token: None,
        });
    config.token = None;
    config
}
fn options(
    request: &Value,
    speakers: bool,
    presentations: bool,
    snapshots: bool,
) -> MeetingScreenOptions {
    let presentations = request["presentations"].as_bool().unwrap_or(presentations);
    MeetingScreenOptions {
        enabled: request["enabled"] == true,
        speakers: request["speakers"].as_bool().unwrap_or(speakers),
        presentations,
        snapshots: presentations && request["snapshots"].as_bool().unwrap_or(snapshots),
        token: request["token"].as_str().map(str::to_owned),
    }
}
fn list_slides(db: &Connection, id: &str) -> Result<Vec<Value>> {
    let mut query = db.prepare("SELECT id,start,platform,length(jpeg) FROM workspace_screen_slides WHERE document_id=?1 ORDER BY start,id")?;
    let slides = query.query_map([id], |row| {
        Ok(
            json!({"id":row.get::<_,i64>(0)?, "start":row.get::<_,f64>(1)?,
        "platform":row.get::<_,String>(2)?,"bytes":row.get::<_,i64>(3)?}),
        )
    })?;
    Ok(slides.collect::<rusqlite::Result<Vec<_>>>()?)
}
fn slide_action(db: &Connection, id: &str, slide_id: i64, delete: bool) -> Result<Option<Value>> {
    if delete {
        if db.execute(
            "DELETE FROM workspace_screen_slides WHERE document_id=?1 AND id=?2",
            params![id, slide_id],
        )? != 1
        {
            bail!("This slide is no longer available.")
        }
        return Ok(None);
    }
    let jpeg: Vec<u8> = db
        .query_row(
            "SELECT jpeg FROM workspace_screen_slides WHERE document_id=?1 AND id=?2",
            params![id, slide_id],
            |row| row.get(0),
        )
        .optional()?
        .context("This slide is no longer available.")?;
    Ok(Some(
        json!({"image":format!("data:image/jpeg;base64,{}",STANDARD.encode(jpeg))}),
    ))
}
fn save_slide(ws: &Workspace, id: &str, token: &str) -> Result<()> {
    // Recheck the exact selected presentation after the click. No image may
    // be written if the user paused, switched, navigated, locked or stopped.
    let (epoch, call, shared, hash) = {
        let guard = SESSION.lock().unwrap();
        let s = guard
            .as_ref()
            .filter(|s| s.id == id && s.current_snapshot().is_some_and(|snap| snap.token == token))
            .context("This slide changed. Wait for a stable slide and try again.")?;
        let call = json!({"operation":"sample","epoch":s.epoch,"bundle":s.bundle,"pid":s.pid,"token":s.token,"page":s.page,
            "automatic":s.automatic,"skipPresentation":s.share.is_some(),"speakers":false,"previous":s.slide.hash});
        let shared = s.share.as_ref().map(|share| {
            json!({"operation":"sample","epoch":s.epoch,"share":true,
            "token":share,"page":s.share_page,"previous":s.slide.hash})
        });
        (s.epoch, call, shared, s.slide.hash.clone())
    };
    let mut frame = native(call.clone())?;
    if let Some(shared) = shared {
        if frame["localSharing"] != true {
            bail!("Sharing is no longer visible.")
        }
        frame = native(shared)?;
        if native(call)?["localSharing"] != true {
            bail!("Sharing changed. Choose the shared window again.")
        }
    }
    if frame["presentation"]["hash"] != hash
        || frame["host"]
            .as_f64()
            .and_then(|host| capture::screen_timing(ws, id, host))
            .is_none()
    {
        bail!("This slide changed. Wait for a stable slide and try again.")
    }
    let mut db = database(ws)?;
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let available:bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace_documents WHERE id=?1 AND json_extract(body,'$.stage')='recording'
          AND NOT EXISTS(SELECT 1 FROM privacy_revision WHERE document_id=?1))", [id], |row| row.get(0))?;
    if !available {
        bail!("Resume recording before saving a slide.")
    }
    let (count,bytes):(i64,i64) = tx.query_row(
        "SELECT count(*),coalesce(sum(length(jpeg)),0) FROM workspace_screen_slides WHERE document_id=?1",
        [id],|row|Ok((row.get(0)?,row.get(1)?)))?;
    // Never wait behind a stop/pause while holding the database write lock.
    let mut guard = SESSION
        .try_lock()
        .map_err(|_| anyhow::anyhow!("Screen context changed. Try again."))?;
    let s = guard
        .as_mut()
        .filter(|s| s.id == id && s.epoch == epoch)
        .context("Screen context changed.")?;
    let snap = s
        .current_snapshot()
        .filter(|snap| snap.token == token)
        .context("The selected slide is no longer current.")?;
    if count >= 100 || bytes + snap.jpeg.len() as i64 > 64 * 1024 * 1024 {
        bail!("This meeting reached its slide limit. Delete a slide before saving another.")
    }
    tx.execute(
        "INSERT OR IGNORE INTO workspace_screen_context VALUES(?1,'[]')",
        [id],
    )?;
    tx.execute(
        "INSERT INTO workspace_screen_slides(document_id,start,platform,jpeg) VALUES(?1,?2,?3,?4)",
        params![id, snap.start, s.platform, snap.jpeg],
    )?;
    let saved_id = tx.last_insert_rowid();
    tx.commit()?;
    s.has_slides = true;
    if let Some(snap) = &mut s.snapshot {
        snap.saved_id = Some(saved_id);
        snap.jpeg = Vec::new();
    }
    Ok(())
}

fn decisions(
    db: &Connection,
    id: &str,
) -> Result<(HashMap<String, String>, HashMap<String, String>)> {
    let mut dismissed = HashMap::new();
    let mut confirmed = HashMap::new();
    let mut query = db.prepare(
        "SELECT speaker,name,decision FROM workspace_screen_decisions WHERE document_id=?1",
    )?;
    let mut rows = query.query([id])?;
    while let Some(row) = rows.next()? {
        let map = if row.get::<_, String>(2)? == "accept" {
            &mut confirmed
        } else {
            &mut dismissed
        };
        map.insert(row.get(0)?, row.get(1)?);
    }
    Ok((dismissed, confirmed))
}

fn change_document(db: &mut Connection, id: &str, request: &Value) -> Result<Document> {
    let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let body: String = tx.query_row(
        "SELECT body FROM workspace_documents WHERE id=?1",
        [id],
        |row| row.get(0),
    )?;
    let mut doc: Document = serde_json::from_str(&body)?;
    if !matches!(doc.source, Source::Meeting)
        || doc.stage.active()
        || matches!(doc.stage, Stage::Recording | Stage::Paused | Stage::Queued)
    {
        bail!("Wait for the meeting to finish processing.")
    }
    if request["revision"].as_u64() != Some(u64::from(doc.revision)) {
        bail!("This transcript changed. Reload the meeting and try again.")
    }
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM workspace_drafts WHERE document_id=?1)",
        [id],
        |row| row.get::<_, bool>(0),
    )? {
        bail!("Save or discard the current edits first.")
    }
    if request["action"] == "clear" {
        for (index, speaker) in doc.speakers.iter_mut().enumerate() {
            if doc.automatic_names.get(&speaker.id) == Some(&speaker.name) {
                speaker.name = format!("Speaker {}", index + 1);
            }
        }
        doc.automatic_names.clear();
        tx.execute(
            "DELETE FROM workspace_screen_context WHERE document_id=?1",
            [id],
        )?;
    } else {
        let key = request["speaker"].as_str().context("Choose a speaker.")?;
        let decision = request["decision"]
            .as_str()
            .context("Choose a speaker action.")?;
        let (dismissed, confirmed) = decisions(&tx, id)?;
        // Legacy recordings may have a previously assigned name but no source
        // metadata. Never infer a new identity from such evidence. The existing
        // assignment still needs to be confirmable and reversible.
        let name = doc
            .automatic_names
            .get(key)
            .or_else(|| confirmed.get(key))
            .or_else(|| dismissed.get(key))
            .cloned()
            .or_else(|| matches(&doc.turns, &read_from(&tx, id).ok()?).remove(key))
            .context("No verified match for this speaker.")?;
        let prior: Option<String> = tx.query_row(
            "SELECT decision FROM workspace_screen_decisions WHERE document_id=?1 AND speaker=?2",
            params![id,key],|row|row.get(0)).optional()?;
        let (index, speaker) = doc
            .speakers
            .iter_mut()
            .enumerate()
            .find(|(_, s)| s.id == key)
            .context("Speaker no longer available.")?;
        let default = format!("Speaker {}", index + 1);
        let automatic = doc.automatic_names.get(key) == Some(&speaker.name);
        if speaker.name != default && !automatic && confirmed.get(key) != Some(&speaker.name) {
            bail!("This speaker has a custom name. Edit the name in the transcript.")
        }
        doc.automatic_names.remove(key);
        let stored = match decision {
            "accept" if !dismissed.contains_key(key) => {
                speaker.name = name.clone();
                "accept"
            }
            "dismiss" if !dismissed.contains_key(key) => {
                speaker.name = default;
                if automatic {
                    "dismiss_auto"
                } else if confirmed.contains_key(key) {
                    "dismiss_confirmed"
                } else {
                    "dismiss_suggestion"
                }
            }
            "restore" if dismissed.get(key) == Some(&name) && speaker.name == default => {
                // Undo restores the prior decision. It must never silently
                // accept a suggestion from an unscoped recording.
                match prior.as_deref() {
                    Some("dismiss_auto") => {
                        speaker.name = name.clone();
                        doc.automatic_names.insert(key.into(), name.clone());
                        ""
                    }
                    Some("dismiss_confirmed") => {
                        speaker.name = name.clone();
                        "accept"
                    }
                    _ => "",
                }
            }
            _ => bail!("The speaker suggestion changed. Reload the meeting."),
        };
        if stored.is_empty() {
            tx.execute(
                "DELETE FROM workspace_screen_decisions WHERE document_id=?1 AND speaker=?2",
                params![id, key],
            )?;
        } else {
            tx.execute(
                "INSERT OR REPLACE INTO workspace_screen_decisions VALUES(?1,?2,?3,?4)",
                params![id, key, name, stored],
            )?;
        }
    }
    doc.revision += 1;
    if let Some(notes) = &mut doc.notes {
        notes.reviewed = false;
    }
    tx.execute(
        "UPDATE workspace_documents SET body=?2 WHERE id=?1",
        params![id, serde_json::to_string(&doc)?],
    )?;
    tx.commit()?;
    Ok(doc)
}

pub(super) fn command(app: &AppHandle, request: Value) -> Result<Value> {
    let ws = app.state::<Arc<Workspace>>();
    let id = request["id"].as_str().unwrap_or_default();
    let action = request["action"].as_str().unwrap_or_default();
    if matches!(action, "prefs" | "request" | "enable") {
        let mut config = preferences(&ws);
        let prompt = action == "request" || (action == "enable" && request["enabled"] == true);
        let authorized = native(json!({"operation":if prompt {"request"}else{"check"}}))
            .is_ok_and(|v| v["allowed"] == true);
        if action == "enable" {
            config = options(
                &request,
                config.speakers,
                config.presentations,
                config.snapshots,
            );
            config.token = None;
            if config.enabled && (!authorized || !(config.speakers || config.presentations)) {
                bail!("Choose a screen feature and allow Screen Recording in System Settings → Privacy & Security.")
            }
            let path = ws.root.join("meeting-screen.enabled");
            if config.enabled {
                std::fs::write(path, serde_json::to_vec(&config)?)?;
            } else if path.exists() {
                // Older releases interpret the mere presence of this marker
                // as consent, even when it contains JSON for disabled options.
                std::fs::remove_file(path)?;
            }
            // Global opt-out takes effect immediately. Turning defaults on must
            // not broaden an already active meeting's consent.
            if !config.enabled {
                if let Some(s) = SESSION.lock().unwrap().as_mut() {
                    s.suspend("");
                    s.consent = false;
                    let _ = app.emit("meeting-screen-changed", json!({"id":s.id}));
                }
            }
        }
        let mut result = serde_json::to_value(config)?;
        result["authorized"] = json!(authorized);
        return Ok(result);
    }
    if action == "windows" && id.is_empty() {
        if request["share"] == true {
            bail!("Choose the call before selecting a shared window.")
        }
        return native(json!({"operation":"windows","bundle":request["bundle"]}));
    }
    if id.is_empty() {
        bail!("Choose a meeting.")
    }
    if (action == "resume" || action == "config" && request["enabled"] == true)
        && native(json!({"operation":"check"}))?["allowed"] != true
    {
        bail!("Allow Screen Recording in System Settings → Privacy & Security, then try again.")
    }
    match action {
        "saveSlide" => save_slide(
            &ws,
            id,
            request["slideToken"]
                .as_str()
                .context("Choose a stable slide.")?,
        )?,
        "readSlide" | "deleteSlide" => {
            ws.store.available(id)?;
            if let Some(image) = slide_action(
                &database(&ws)?,
                id,
                request["slideId"]
                    .as_i64()
                    .context("Choose a saved slide.")?,
                action == "deleteSlide",
            )? {
                return Ok(image);
            }
        }
        _ => {}
    }
    let mut guard = SESSION.lock().unwrap();
    if let Some(s) = guard.as_mut().filter(|s| s.id == id) {
        match action {
            "signal" => return Ok(s.signal()),
            "windows" if s.enabled && !s.paused => {
                if request["share"] == true && (!s.presentations || s.token.is_none()) {
                    bail!("Choose a call and enable presentations first.")
                }
                let epoch = s.epoch;
                let bundle = s.bundle.clone();
                let pid = s.pid;
                drop(guard);
                let response = native(
                    json!({"operation":"windows","share":request["share"],"bundle":bundle,"pid":pid}),
                )?;
                let mut guard = SESSION.lock().unwrap();
                let s = guard
                    .as_mut()
                    .filter(|s| s.id == id && s.enabled && s.epoch == epoch)
                    .context("Screen context changed. Choose a window again.")?;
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
                if request["share"] == true
                    && token.is_some()
                    && (s.token.is_none() || !s.presentations)
                {
                    bail!("Choose a call and enable presentations first.")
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
                }
            }
            "config" => s.configure(options(&request, s.speakers, s.presentations, s.snapshots)),
            "stop" => s.suspend(""),
            "resume" if s.consent => {
                s.invalidate();
                s.enabled = true;
            }
            "deleteSlide" => {
                // A deleted current slide can be explicitly saved again, but
                // only after a new sample supplies fresh bytes and a new token.
                if s.snapshot.as_ref().and_then(|snap| snap.saved_id) == request["slideId"].as_i64()
                {
                    s.snapshot = None;
                }
            }
            "status" | "saveSlide" => {}
            _ => bail!("Enable screen context before choosing a window."),
        }
        let mut status = s.status();
        let has_slides = s.has_slides;
        drop(guard);
        if action != "status" {
            let _ = app.emit("meeting-screen-changed", json!({"id":id}));
        }
        status["slides"] = if has_slides {
            json!(list_slides(&database(&ws)?, id)?)
        } else {
            json!([])
        };
        return Ok(status);
    }
    drop(guard);
    if action == "signal" {
        return Ok(json!({"enabled":false,"paused":false}));
    }
    ws.store.available(id)?;
    let mut db = database(&ws)?;
    let changed = match action {
        "clear" | "speaker" => {
            let _lock = ws.lock.lock().unwrap();
            if ws.active.lock().unwrap().as_deref() == Some(id) {
                bail!("Wait for processing to finish.")
            }
            let doc = change_document(&mut db, id, &request)?;
            ws.emit(app);
            Some(doc)
        }
        "status" | "deleteSlide" | "saveSlide" => None,
        _ => bail!("This meeting is no longer recording."),
    };
    let tx = db.transaction()?;
    let evidence = read_from(&tx, id)?;
    let slides = list_slides(&tx, id)?;
    if action == "status" && evidence.is_empty() && slides.is_empty() {
        return Ok(
            json!({"enabled":false,"evidence":[],"slides":[],"matches":{},"defaults":{},"automaticNames":{}}),
        );
    }
    let (dismissed, mut confirmed) = decisions(&tx, id)?;
    let body: String = tx.query_row(
        "SELECT body FROM workspace_documents WHERE id=?1",
        [id],
        |row| row.get(0),
    )?;
    let doc: Document = serde_json::from_str(&body)?;
    let defaults = doc
        .speakers
        .iter()
        .enumerate()
        .map(|(i, s)| (&s.id, format!("Speaker {}", i + 1)))
        .collect::<HashMap<_, _>>();
    let support = supported(&doc.turns, &evidence);
    let names = support
        .iter()
        .map(|(id, s)| (id, &s.label))
        .collect::<HashMap<_, _>>();
    confirmed.retain(|id, name| doc.speakers.iter().any(|s| &s.id == id && s.name == *name));
    let mut result = json!({"evidence":evidence,"slides":slides,"matches":names,"support":support,
        "automaticNames":doc.automatic_names,"defaults":defaults,"dismissed":dismissed,"confirmed":confirmed});
    if let Some(doc) = changed {
        result["document"] = json!(doc);
    }
    if action != "status" {
        let _ = app.emit("meeting-screen-changed", json!({"id":id}));
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> (Connection, Document) {
        let db = Connection::open_in_memory().unwrap();
        db.execute_batch(
            "CREATE TABLE workspace_documents(id TEXT PRIMARY KEY,body TEXT NOT NULL);
           CREATE TABLE workspace_drafts(document_id TEXT PRIMARY KEY,body TEXT NOT NULL);",
        )
        .unwrap();
        schema(&db).unwrap();
        let mut doc = Workspace::new_document(
            "Fictional".to_string(),
            Source::Meeting,
            JobOptions::default(),
        );
        doc.id = "a".into();
        doc.revision = 1;
        doc.stage = Stage::Complete;
        doc.diarized = true;
        doc.speakers = vec![
            Speaker {
                id: "s".into(),
                name: "Asha".into(),
            },
            Speaker {
                id: "m".into(),
                name: "Manual".into(),
            },
        ];
        doc.automatic_names.insert("s".into(), "Asha".into());
        doc.automatic_names.insert("m".into(), "Old".into());
        doc.turns = [0., 4., 8.]
            .into_iter()
            .map(|t| SpeakerTurn {
                speaker: "s".into(),
                start: t,
                end: t + 1.,
            })
            .collect();
        let evidence = doc
            .turns
            .iter()
            .map(|t| Evidence {
                start: t.start,
                end: t.end,
                kind: "active".into(),
                text: "Asha".into(),
                epoch: 1,
                platform: "Meet".into(),
                source: "system".into(),
                cue: "label".into(),
            })
            .collect::<Vec<_>>();
        db.execute(
            "INSERT INTO workspace_documents VALUES('a',?1)",
            [serde_json::to_string(&doc).unwrap()],
        )
        .unwrap();
        db.execute(
            "INSERT INTO workspace_screen_context VALUES('a',?1)",
            [serde_json::to_string(&evidence).unwrap()],
        )
        .unwrap();
        db.execute("INSERT INTO workspace_screen_slides(document_id,start,platform,jpeg) VALUES('a',1.0,'Meet',x'ffd8ffd9')",[]).unwrap();
        (db, doc)
    }

    #[test]
    fn changing_source_and_gaps_cancel_transient_slide_only() {
        let mut s = Session {
            enabled: true,
            presentations: true,
            snapshots: true,
            ..Default::default()
        };
        let first = json!({"hash":"a","text":"Slide title","snapshot":STANDARD.encode([0xff,0xd8,0xff,0xd9])});
        s.visual(&first, 0., false);
        assert!(s.current_snapshot().is_none());
        s.visual(&first, 1., false);
        assert_eq!(s.current_snapshot().unwrap().start, 1.);
        assert!(!s.status().to_string().contains("/9j/2Q"));
        assert!(!s.signal().to_string().contains("Slide title"));
        s.visual(&json!({"hash":"b","text":"different"}), 2., false);
        assert!(s.current_snapshot().is_none());
        s.visual(&first, 3., false);
        s.visual(&first, 4., false);
        s.suspend("lost");
        assert!(s.snapshot.is_none());
        let cfg = options(
            &json!({"enabled":true,"presentations":false,"snapshots":true}),
            true,
            true,
            false,
        );
        assert!(!cfg.snapshots);
        s.configure(cfg);
        s.visual(&first, 5., false);
        s.visual(&first, 6., false);
        assert!(s.snapshot.is_none());
    }

    #[test]
    fn scoped_slides_never_cross_documents_and_purge_with_context_and_note() {
        for purge in [
            "DELETE FROM workspace_screen_context WHERE document_id='a'",
            "DELETE FROM workspace_documents WHERE id='a'",
        ] {
            let (db, _) = fixture();
            assert_eq!(list_slides(&db, "a").unwrap()[0]["bytes"], 4);
            assert!(list_slides(&db, "b").unwrap().is_empty());
            assert!(slide_action(&db, "b", 1, false).is_err());
            assert!(slide_action(&db, "b", 1, true).is_err());
            assert_eq!(
                slide_action(&db, "a", 1, false).unwrap().unwrap()["image"],
                "data:image/jpeg;base64,/9j/2Q=="
            );
            db.execute(
                "INSERT INTO workspace_screen_decisions VALUES('a','s','Asha','dismiss')",
                [],
            )
            .unwrap();
            db.execute(purge, []).unwrap();
            assert!(list_slides(&db, "a").unwrap().is_empty());
            assert!(decisions(&db, "a").unwrap().0.is_empty());
            assert!(read_from(&db, "a").unwrap().is_empty());
        }
        let (db, _) = fixture();
        slide_action(&db, "a", 1, true).unwrap();
        assert!(list_slides(&db, "a").unwrap().is_empty());
        assert_eq!(read_from(&db, "a").unwrap().len(), 3);
    }

    #[test]
    fn undo_dismiss_confirmation_and_removal_preserve_authoritative_edits() {
        let (mut db, _) = fixture();
        let action = |revision: u32, decision: &str| json!({"action":"speaker","speaker":"s","revision":revision,"decision":decision});
        let doc = change_document(&mut db, "a", &action(1, "dismiss")).unwrap();
        assert_eq!(doc.speakers[0].name, "Speaker 1");
        assert_eq!(decisions(&db, "a").unwrap().0["s"], "Asha");
        assert!(change_document(&mut db, "a", &action(1, "restore")).is_err());
        let doc = change_document(&mut db, "a", &action(2, "restore")).unwrap();
        assert_eq!(doc.automatic_names["s"], "Asha");
        let doc = change_document(&mut db, "a", &action(3, "accept")).unwrap();
        assert!(!doc.automatic_names.contains_key("s"));
        assert_eq!(decisions(&db, "a").unwrap().1["s"], "Asha");
        let doc = change_document(&mut db, "a", &json!({"action":"clear","revision":4})).unwrap();
        assert!(doc.automatic_names.is_empty());
        assert_eq!(doc.speakers[0].name, "Asha");
        assert_eq!(doc.speakers[1].name, "Manual");
        assert!(read_from(&db, "a").unwrap().is_empty());
        assert!(list_slides(&db, "a").unwrap().is_empty());
    }

    #[test]
    fn undo_dismissal_of_unscoped_suggestion_does_not_accept_it() {
        let (mut db, mut doc) = fixture();
        doc.automatic_names.clear();
        doc.speakers[0].name = "Speaker 1".into();
        db.execute(
            "UPDATE workspace_documents SET body=?1",
            [serde_json::to_string(&doc).unwrap()],
        )
        .unwrap();
        change_document(
            &mut db,
            "a",
            &json!({"action":"speaker","speaker":"s","decision":"dismiss","revision":1}),
        )
        .unwrap();
        let restored = change_document(
            &mut db,
            "a",
            &json!({"action":"speaker","speaker":"s","decision":"restore","revision":2}),
        )
        .unwrap();
        assert_eq!(restored.speakers[0].name, "Speaker 1");
        assert!(restored.automatic_names.is_empty());
        assert!(decisions(&db, "a").unwrap().0.is_empty());
        assert!(decisions(&db, "a").unwrap().1.is_empty());
    }

    #[test]
    fn stale_manual_edits_are_never_replaced_and_clear_requires_saved_revision() {
        let (mut db, mut doc) = fixture();
        let clear = json!({"action":"clear","revision":1});
        db.execute("INSERT INTO workspace_drafts VALUES('a','{}')", [])
            .unwrap();
        assert!(change_document(&mut db, "a", &clear).is_err());
        db.execute("DELETE FROM workspace_drafts", []).unwrap();
        doc.speakers[0].name = "Custom".into();
        db.execute(
            "UPDATE workspace_documents SET body=?1",
            [serde_json::to_string(&doc).unwrap()],
        )
        .unwrap();
        assert!(change_document(
            &mut db,
            "a",
            &json!({"action":"speaker","speaker":"s","decision":"accept","revision":1})
        )
        .is_err());
        let cleared = change_document(&mut db, "a", &clear).unwrap();
        assert_eq!(cleared.speakers[0].name, "Custom");
        let (mut db, _) = fixture();
        let cleared = change_document(&mut db, "a", &clear).unwrap();
        assert_eq!(cleared.speakers[0].name, "Speaker 1");
    }
}

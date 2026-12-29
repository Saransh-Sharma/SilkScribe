//! Only confirmed sources and bounded, normalized events live on disk. Credentials,
//! raw calendar data and unconfirmed previews never enter the serialized schema.
use super::*;
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::PathBuf,
    sync::{Mutex, MutexGuard},
};

#[derive(Clone, Default, Serialize, Deserialize, Type)]
#[serde(default)]
pub struct Choice {
    pub id: String,
    pub name: String,
    pub color: String,
    pub primary: bool,
    pub shared: bool,
    pub selected: bool,
    pub muted: bool,
}

#[derive(Clone, Default, Serialize, Deserialize, Type)]
#[serde(default)]
pub struct Account {
    pub id: String,
    pub provider: String,
    pub label: String,
    pub calendars: Vec<Choice>,
    pub paused: bool,
    pub error: Option<String>,
    pub last_sync: f64,
    pub revoked: bool,
}

#[derive(Default, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct Source {
    pub account: Account,
    pub rows: Vec<CalendarEvent>,
    pub revision: u64,
    pub failures: u32,
    pub retry: f64,
    pub etag: Option<String>,
    pub modified: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Store {
    pub sources: BTreeMap<String, Source>,
    pub show_titles: bool,
    pub include_solo: bool,
    pub muted_series: HashSet<String>,
    pub prompted: BTreeMap<String, f64>,
    pub snoozed: BTreeMap<String, f64>,
    pub migrated: bool,
}

#[derive(Default)]
pub struct Pending {
    pub attempt: String,
    pub source: Source,
    pub secret: Option<String>,
    pub stats: Option<Stats>,
}

#[derive(Default, Clone, Serialize, Type)]
pub struct Stats {
    pub count: usize,
    pub skipped: usize,
    pub duplicates: usize,
    pub first: Option<f64>,
    pub last: Option<f64>,
}

#[derive(Default)]
pub struct Runtime {
    pub db: Store,
    pub attempt: String,
    pub pending: Option<Pending>,
    pub syncing: HashSet<String>,
    pub unavailable: bool,
}

pub struct State(pub Mutex<Runtime>);

pub fn lock(app: &AppHandle) -> MutexGuard<'_, Runtime> {
    app.state::<State>()
        .inner()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
}

fn path(app: &AppHandle) -> Result<PathBuf, String> {
    crate::portable::app_data_dir(app)
        .map(|dir| dir.join("calendar-v1.json"))
        .map_err(|_| "Calendar storage unavailable.".into())
}

impl Runtime {
    pub fn load(app: &AppHandle) -> Self {
        let data = path(app).and_then(|p| match fs::read(p) {
            Ok(bytes) => {
                serde_json::from_slice(&bytes).map_err(|_| "Invalid calendar cache.".into())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Store::default()),
            Err(_) => Err("Calendar cache unreadable.".into()),
        });
        Self {
            unavailable: data.is_err(),
            db: data.unwrap_or_default(),
            ..Self::default()
        }
    }

    pub fn save(&mut self, app: &AppHandle, next: Store) -> Result<(), String> {
        if self.unavailable {
            return Err("Calendar cache unavailable. Check storage and restart.".into());
        }
        let path = path(app)?;
        let tmp = path.with_extension("tmp");
        let write = || -> std::io::Result<()> {
            let mut opts = fs::OpenOptions::new();
            opts.create(true).write(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut file = std::io::BufWriter::new(opts.open(&tmp)?);
            serde_json::to_writer(&mut file, &next)?;
            file.flush()?;
            file.get_ref().sync_all()?;
            drop(file);
            fs::rename(&tmp, &path)
        };
        write().map_err(|_| {
            let _ = fs::remove_file(tmp);
            "Could not save calendars. Check free space.".to_string()
        })?;
        self.db = next;
        let _ = app.emit("calendar-updated", ());
        Ok(())
    }
}

impl Source {
    pub fn enabled(&self) -> bool {
        !self.account.paused
            && !self.account.revoked
            && (self.account.provider != "mac" || access() == CalendarAccess::Granted)
    }
    pub fn reuse_selection(&mut self, old: &Source) {
        for c in &mut self.account.calendars {
            let prev = old.account.calendars.iter().find(|p| p.id == c.id);
            c.selected = prev.is_some_and(|p| p.selected);
            c.muted = prev.is_some_and(|p| p.muted);
        }
    }
}

impl Store {
    pub fn agenda(&self, hidden: bool, reminders: bool) -> Vec<CalendarEvent> {
        self.filtered(hidden, reminders, |_| true)
    }
    pub fn filtered(
        &self,
        hidden: bool,
        reminders: bool,
        accept: impl Fn(&CalendarEvent) -> bool,
    ) -> Vec<CalendarEvent> {
        let mut occurrences = BTreeMap::<String, CalendarEvent>::new();
        let enabled = self
            .sources
            .values()
            .filter(|s| s.enabled())
            .collect::<Vec<_>>();
        for source in &enabled {
            for e in &source.rows {
                if !accept(e) {
                    continue;
                }
                let Some(cal) = source
                    .account
                    .calendars
                    .iter()
                    .find(|c| c.id == e.calendar_id && c.selected)
                else {
                    continue;
                };
                if !hidden && !(e.is_meeting() || self.include_solo && !e.all_day) {
                    continue;
                }
                if reminders && (cal.muted || self.muted_series.contains(&e.series)) {
                    continue;
                }
                let entry = occurrences.entry(e.id.clone()).or_insert_with(|| e.clone());
                // A fresh direct-provider copy wins over a stale exported snapshot.
                if entry.provider.as_deref() == Some("file") && source.account.provider != "file" {
                    let prior = entry.sources.take();
                    *entry = e.clone();
                    entry.sources = prior;
                }
                entry
                    .sources
                    .get_or_insert_default()
                    .push(format!("{} · {}", source.account.label, cal.name));
            }
        }
        // If a direct copy was filtered out (moved outside the window,
        // no longer a meeting, or muted for reminders), its older export
        // cannot take its place. Check only surviving file candidates, and
        // never let an unselected or disconnected calendar affect the agenda.
        if occurrences
            .values()
            .any(|event| event.provider.as_deref() == Some("file"))
        {
            for source in enabled.iter().filter(|s| s.account.provider != "file") {
                for row in &source.rows {
                    if occurrences
                        .get(&row.id)
                        .is_some_and(|e| e.provider.as_deref() == Some("file"))
                        && source
                            .account
                            .calendars
                            .iter()
                            .any(|c| c.id == row.calendar_id && c.selected)
                    {
                        occurrences.remove(&row.id);
                    }
                }
            }
        }
        let mut events = occurrences.into_values().collect::<Vec<_>>();
        events.sort_by(|a, b| a.start.total_cmp(&b.start));
        events
    }
}

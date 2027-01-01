use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    Dictation,
    Meeting,
    File,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum Stage {
    Recording,
    Paused,
    Queued,
    Preparing,
    Transcribing,
    Diarizing,
    Notes,
    Complete,
    Failed,
    Cancelled,
    Interrupted,
}
impl Stage {
    pub fn active(&self) -> bool {
        matches!(
            self,
            Self::Preparing | Self::Transcribing | Self::Diarizing | Self::Notes
        )
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct Segment {
    pub id: String,
    pub start: f64,
    pub end: f64,
    pub text: String,
    pub original_text: String,
    pub speaker: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct Speaker {
    pub id: String,
    pub name: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct SpeakerTurn {
    pub start: f64,
    pub end: f64,
    pub speaker: String,
}
/// Exact source text retained when a note is generated or created.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
pub struct NoteEvidence {
    pub segment_id: String,
    pub text: String,
    pub start: Option<f64>,
    pub end: Option<f64>,
    /// None for legacy notes whose generation-time source was not retained.
    pub transcript_revision: Option<u32>,
}
/// Who a note item came from. Items the person wrote keep their words and
/// don't need transcript sources; AI items always cite the transcript.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum NoteOrigin {
    #[default]
    Ai,
    User,
}
impl NoteOrigin {
    fn is_ai(&self) -> bool {
        *self == Self::Ai
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct NoteItem {
    pub text: String,
    pub sources: Vec<String>,
    #[serde(default)]
    pub evidence: Vec<NoteEvidence>,
    // specta reads these in order; `default` last keeps the field optional
    // in the generated TypeScript.
    #[serde(skip_serializing_if = "NoteOrigin::is_ai")]
    #[serde(default)]
    pub origin: NoteOrigin,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ActionItem {
    pub text: String,
    pub owner: Option<String>,
    pub due: Option<String>,
    pub sources: Vec<String>,
    #[serde(default)]
    pub evidence: Vec<NoteEvidence>,
    pub done: bool,
    // specta reads these in order; `default` last keeps the field optional
    // in the generated TypeScript.
    #[serde(skip_serializing_if = "NoteOrigin::is_ai")]
    #[serde(default)]
    pub origin: NoteOrigin,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "snake_case")]
pub enum NotesSection {
    Summary,
    Decisions,
    Actions,
}
impl NotesSection {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Summary => "summary",
            Self::Decisions => "decisions",
            Self::Actions => "actions",
        }
    }
}
/// A section a notes template adds, e.g. "Blockers" for a standup. Its
/// items follow the same rules as the summary's.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct NoteSection {
    /// The template's id for it, e.g. "blockers".
    pub id: String,
    /// The English title, for exports. The app shows a translated one.
    pub title: String,
    pub items: Vec<NoteItem>,
}
#[derive(Clone, Debug, Default, Serialize, Deserialize, Type)]
pub struct Notes {
    #[serde(default)]
    pub generated_section: Option<NotesSection>,
    #[serde(default)]
    pub reviewed: bool,
    pub summary: Vec<NoteItem>,
    pub decisions: Vec<NoteItem>,
    pub actions: Vec<ActionItem>,
    pub transcript_revision: u32,
    /// The template's own sections, between decisions and action items.
    // specta reads these in order; `default` last keeps the field optional.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[serde(default)]
    pub sections: Vec<NoteSection>,
    /// The template the notes were written with; none is "General".
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub template: Option<String>,
}
impl Notes {
    /// Every note item except action items: summary, decisions and the
    /// template's sections.
    pub fn items(&self) -> impl Iterator<Item = &NoteItem> {
        self.summary
            .iter()
            .chain(&self.decisions)
            .chain(self.sections.iter().flat_map(|section| &section.items))
    }
    /// Each item's sources and origin, action items included.
    pub fn sources(&self) -> impl Iterator<Item = (&Vec<String>, NoteOrigin)> {
        self.items()
            .map(|item| (&item.sources, item.origin))
            .chain(self.actions.iter().map(|item| (&item.sources, item.origin)))
    }
    /// Each item's sources and its evidence snapshots, action items included.
    pub fn evidence_mut(&mut self) -> impl Iterator<Item = (&Vec<String>, &mut Vec<NoteEvidence>)> {
        let actions = self
            .actions
            .iter_mut()
            .map(|item| (&item.sources, &mut item.evidence));
        self.summary
            .iter_mut()
            .chain(&mut self.decisions)
            .chain(
                self.sections
                    .iter_mut()
                    .flat_map(|section| &mut section.items),
            )
            .map(|item| (&item.sources, &mut item.evidence))
            .chain(actions)
    }
    /// Every evidence snapshot, action items included.
    pub fn evidence(&self) -> impl Iterator<Item = &NoteEvidence> {
        self.items()
            .flat_map(|item| &item.evidence)
            .chain(self.actions.iter().flat_map(|item| &item.evidence))
    }
}
/// Keep the installed pack and MeetingCore configuration inseparable.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
pub enum SpeakerModel {
    #[default]
    #[serde(rename = "nemotron-3")]
    Fast128,
    #[serde(rename = "nemotron-3-offline")]
    Offline,
}
impl SpeakerModel {
    pub fn pack(self) -> &'static str {
        match self {
            Self::Fast128 => "nemotron-3",
            Self::Offline => "nemotron-3-offline",
        }
    }
    pub fn preset(self) -> &'static str {
        match self {
            Self::Fast128 => "fast128",
            Self::Offline => "offline",
        }
    }

    pub(super) fn turns(self, mut response: serde_json::Value) -> anyhow::Result<Vec<SpeakerTurn>> {
        // Early Fast128-only workers omitted preset. Offline always requires
        // an explicit acknowledgement to avoid mislabelling a fallback.
        anyhow::ensure!(
            response["preset"] == self.preset()
                || (self == Self::Fast128 && response.get("preset").is_none()),
            "The speaker engine does not support this preset. Update SilkScribe or choose Fast128."
        );
        Ok(serde_json::from_value(response["turns"].take())?)
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct JobOptions {
    /// Older jobs use Fast128. Only explicit choices need to be persisted.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker_model: Option<SpeakerModel>,
    pub model: String,
    pub language: String,
    pub speakers: bool,
    pub notes_model: Option<String>,
    /// The notes template ("standup", "one_on_one", …); none is General.
    #[serde(default)]
    pub notes_template: Option<String>,
}
impl Default for JobOptions {
    fn default() -> Self {
        Self {
            model: "qwen3-asr".into(),
            speaker_model: None,
            language: "auto".into(),
            // Opt in to speaker labels. Mixed speech presets enable them automatically.
            speakers: false,
            notes_model: None,
            notes_template: None,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct StageError {
    pub stage: Stage,
    pub message: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct Document {
    /// Private source references only. No rejected model prose.
    #[serde(default)]
    pub review_sources: std::collections::BTreeSet<String>,
    #[serde(default)]
    pub automatic_names: std::collections::BTreeMap<String, String>,
    /// Seconds on the mixed audio timeline that recognition must never join across.
    #[serde(default)]
    pub audio_breaks: Option<Vec<f64>>,
    #[serde(default)]
    pub notes_section: Option<NotesSection>,
    #[serde(default)]
    pub attempt_id: String,
    pub id: String,
    pub title: String,
    pub source: Source,
    pub created_at: i64,
    pub duration: f64,
    pub stage: Stage,
    pub progress: f64,
    pub error: Option<String>,
    pub failed_stage: Option<Stage>,
    pub saved: bool,
    pub audio_path: Option<String>,
    pub segments: Vec<Segment>,
    pub speakers: Vec<Speaker>,
    pub turns: Vec<SpeakerTurn>,
    pub notes: Option<Notes>,
    #[serde(default)]
    pub notes_candidate: Option<Notes>,
    #[serde(default)]
    pub original_turns: Option<Vec<SpeakerTurn>>,
    #[serde(default)]
    pub retry_stage: Option<Stage>,
    pub options: JobOptions,
    pub revision: u32,
    pub history_id: Option<i64>,
    pub diarized: bool,
    #[serde(default)]
    pub stage_errors: Vec<StageError>,
    /// Quick "You / Others" lines made while a meeting recorded. Shown until the
    /// full transcript exists; processing never changes them.
    #[serde(default)]
    pub live_segments: Vec<LiveSegment>,
    /// For a recorded meeting: what was captured and when people were told.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub consent: Option<ConsentRecord>,
    /// The Library folder it's filed in, by name; none for unfiled.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub folder: Option<String>,
    // Optional local Library date override. Never changes the linked calendar event.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub meeting_date: Option<i64>,
}

/// What a meeting recorded about letting people know: what audio it
/// captured, whether the reminder to tell people showed when recording
/// started, and each time a heads-up message was copied. Kept with the
/// meeting and in its export, so it can be shown later.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
pub struct ConsentRecord {
    pub capture: CaptureScope,
    /// When the reminder showed (Unix seconds), if it was on.
    #[serde(default)]
    pub reminder_shown_at: Option<i64>,
    /// When a heads-up message was copied (Unix seconds), oldest first.
    #[serde(default)]
    pub heads_up_copied_at: Vec<i64>,
}

/// Whose audio a meeting captured.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CaptureScope {
    /// Only the microphone: the person recording.
    #[default]
    Microphone,
    /// The microphone and all computer audio.
    AllAudio,
    /// The microphone and one app's audio, such as the call app.
    App { bundle_id: String },
}
/// Which side of a meeting a live line came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum LiveSource {
    /// The user's microphone.
    Mic,
    /// Computer audio: everyone else on the call.
    System,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct LiveSegment {
    pub id: String,
    pub source: LiveSource,
    /// Seconds on the recording's timeline.
    pub start: f64,
    pub end: f64,
    pub text: String,
}
#[derive(Clone, Debug, Serialize, Type)]
pub struct LiveTranscript {
    pub document_id: String,
    pub segments: Vec<LiveSegment>,
    /// No dictation engine is available to transcribe with.
    pub unavailable: bool,
    /// Transcription fell behind and dropped some audio.
    pub behind: bool,
}
/// Compact Library/Activity projection. Only an explicit search returns a matching excerpt.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct DocumentSummary {
    // Independent revision only. Reading the library never fetches private text.
    #[serde(default)]
    pub private_revision: u32,
    // The explicit override, if set. Summary created_at is the effective date.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub meeting_date: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub match_segment_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub match_excerpt: Option<String>,
    #[serde(default)]
    pub folders: Vec<String>,
    pub attempt_id: String,
    pub revision: u32,
    pub id: String,
    pub title: String,
    pub source: Source,
    pub created_at: i64,
    pub duration: f64,
    pub stage: Stage,
    pub progress: f64,
    pub saved: bool,
    pub segment_count: u32,
    pub speaker_count: u32,
    // Home only. Bound the participant preview without fetching full documents.
    #[serde(default)]
    pub speaker_preview: Vec<String>,
    pub notes_available: bool,
    pub stage_errors: Vec<StageError>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[serde(default)]
    pub folder: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct DocumentEdit {
    #[serde(default)]
    pub pending_review: Option<Vec<String>>,
    pub id: String,
    pub expected_revision: u32,
    pub title: String,
    pub segments: Vec<Segment>,
    pub speakers: Vec<Speaker>,
    pub notes: Option<Notes>,
    #[serde(default)]
    pub turns: Option<Vec<SpeakerTurn>>,
    pub saved: bool,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ImportResult {
    pub documents: Vec<Document>,
    pub errors: Vec<String>,
    pub remaining_paths: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ImportBatch {
    pub request_id: String,
    pub paths: Vec<String>,
    pub options: JobOptions,
    pub errors: Vec<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct RecordingStatus {
    pub document_id: Option<String>,
    pub paused: bool,
    pub seconds: f64,
    pub microphone_level: f64,
    pub system_level: f64,
    pub error: Option<String>,
    /// Dictation is recording, so the meeting's mic track is silenced.
    #[serde(default)]
    pub mic_gated: bool,
    // Capture started without a computer audio stream.
    #[serde(default)]
    pub microphone_only: bool,
    #[serde(default)]
    pub waiting_for_audio: bool,
    #[serde(default)]
    pub mic_silent: bool,
}
impl Default for RecordingStatus {
    fn default() -> Self {
        Self {
            document_id: None,
            paused: false,
            seconds: 0.0,
            microphone_level: 0.0,
            system_level: 0.0,
            microphone_only: false,
            waiting_for_audio: false,
            mic_silent: false,
            error: None,
            mic_gated: false,
        }
    }
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct MeetingScreenOptions {
    pub enabled: bool,
    pub speakers: bool,
    pub presentations: bool,
    pub snapshots: bool,
    /// Selected call for this capture only. Never persisted with a document.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct RecordingOptions {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub screen: Option<MeetingScreenOptions>,
    #[serde(default)]
    pub prepared_id: Option<String>,
    pub title: String,
    pub microphone_id: Option<String>,
    pub system_audio: bool,
    pub options: JobOptions,
    /// Capture computer audio from just this app (e.g. the call app), by
    /// bundle identifier; None captures every app.
    #[serde(default)]
    pub target_bundle_id: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct CaptureDevice {
    pub id: String,
    pub name: String,
}

/// A passage an answer can cite: part of a transcript, or notes someone typed.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct AskSource {
    /// "p1", "p2", … as the answer cites them.
    pub id: String,
    pub document_id: String,
    pub title: String,
    pub created_at: i64,
    /// Where it starts in the recording; none for typed notes.
    pub start: Option<f64>,
    pub text: String,
}
/// An answer from across the Library, with the passages it cites.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct AskAnswer {
    /// Cites passages as [p1]; empty when nothing in the Library matched.
    pub answer: String,
    pub sources: Vec<AskSource>,
    /// The engine couldn't read everything it was given (a long meeting, a
    /// busy week), so the text covers only part of it.
    #[serde(default)]
    pub truncated: bool,
}

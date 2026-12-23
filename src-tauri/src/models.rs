use serde::{Deserialize, Serialize};

// ---------------------------------------------------------------- phases

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Phase {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub start_date: String,
    pub end_date: String,
    pub status: String,
    pub shorts_per_day: i64,
    pub videos_per_day: i64,
    pub color: String,
    pub notes: String,
    pub sort_order: i64,
    pub archived: bool,
    pub created_at: String,
    pub updated_at: String,
    // derived
    pub duration_days: i64,
    pub days_elapsed: i64,
    pub days_remaining: i64,
    pub planned_shorts: i64,
    pub planned_videos: i64,
    pub planned_total: i64,
    pub content_total: i64,
    pub content_done: i64,
    pub progress_percent: f64,
    pub slots: Vec<PhaseSlot>,
    pub overrides: Vec<PhaseDayOverride>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseSlot {
    pub id: i64,
    pub phase_id: i64,
    pub content_type: String,
    pub slot_time: String,
    pub days_mask: i64,
    pub sort_order: i64,
    /// Which series this slot publishes, mirroring the upload-time grid.
    pub series_id: Option<i64>,
    pub series_name: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseSlotInput {
    pub content_type: String,
    pub slot_time: String,
    #[serde(default = "default_days_mask")]
    pub days_mask: i64,
    #[serde(default)]
    pub series_id: Option<i64>,
}

fn default_days_mask() -> i64 {
    127
}

/// A single date inside a phase that does not follow its normal cadence —
/// a launch day with one upload, a day off, a double drop.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseDayOverride {
    pub id: i64,
    pub phase_id: i64,
    pub day: String,
    pub shorts: i64,
    pub videos: i64,
    pub times: String,
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseDayOverrideInput {
    pub day: String,
    #[serde(default)]
    pub shorts: i64,
    #[serde(default)]
    pub videos: i64,
    #[serde(default)]
    pub times: String,
    #[serde(default)]
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseInput {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub start_date: String,
    pub end_date: String,
    #[serde(default)]
    pub shorts_per_day: i64,
    #[serde(default)]
    pub videos_per_day: i64,
    #[serde(default = "default_phase_color")]
    pub color: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub slots: Vec<PhaseSlotInput>,
    #[serde(default)]
    pub overrides: Vec<PhaseDayOverrideInput>,
}

fn default_phase_color() -> String {
    "#6366f1".into()
}

// --------------------------------------------------------------- content

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Content {
    pub id: i64,
    pub content_number: i64,
    pub content_type: String,
    pub title: String,
    pub description: String,
    pub tags: String,
    pub phase_id: Option<i64>,
    pub playlist_id: Option<i64>,
    pub status: String,
    pub planned_date: Option<String>,
    pub planned_time: Option<String>,
    pub uploaded_at: Option<String>,
    pub video_url: String,
    pub notes: String,
    pub series_id: Option<i64>,
    pub series_number: Option<i64>,
    pub archived: bool,
    pub created_at: String,
    pub updated_at: String,
    // joined
    pub phase_name: Option<String>,
    pub playlist_title: Option<String>,
    pub series_name: Option<String>,
    /// "Barricade #012" — how this item is referred to in titles and descriptions.
    pub series_label: Option<String>,
    /// Position within its phase and playlist, counted in date order rather
    /// than stored, so nothing needs renumbering when an item moves.
    pub phase_number: Option<i64>,
    pub playlist_number: Option<i64>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentInput {
    pub content_type: Option<String>,
    pub content_number: Option<i64>,
    pub title: Option<String>,
    pub description: Option<String>,
    pub tags: Option<String>,
    pub phase_id: Option<Option<i64>>,
    pub playlist_id: Option<Option<i64>>,
    pub status: Option<String>,
    pub planned_date: Option<Option<String>>,
    pub planned_time: Option<Option<String>>,
    pub uploaded_at: Option<Option<String>>,
    pub video_url: Option<String>,
    pub notes: Option<String>,
    pub series_id: Option<Option<i64>>,
    pub series_number: Option<Option<i64>>,
    pub archived: Option<bool>,
    /// Consume this title idea and mark it used.
    #[serde(default)]
    pub title_idea_id: Option<i64>,
}

/// One item of a bulk create — the phase's "fill these slots" form. Unlike
/// [`ContentInput`] nothing is optional: every row states its own values.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkContentItem {
    pub content_type: String,
    #[serde(default)]
    pub phase_id: Option<i64>,
    #[serde(default)]
    pub planned_date: Option<String>,
    #[serde(default)]
    pub planned_time: Option<String>,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: String,
    #[serde(default = "default_bulk_status")]
    pub status: String,
    #[serde(default)]
    pub series_id: Option<i64>,
    #[serde(default)]
    pub playlist_id: Option<i64>,
    #[serde(default)]
    pub title_idea_id: Option<i64>,
}

fn default_bulk_status() -> String {
    "pending".into()
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentFilter {
    pub search: Option<String>,
    pub phase_id: Option<i64>,
    pub playlist_id: Option<i64>,
    pub content_type: Option<String>,
    pub statuses: Option<Vec<String>>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub series_id: Option<i64>,
    #[serde(default)]
    pub include_archived: bool,
    #[serde(default)]
    pub only_archived: bool,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentPage {
    pub items: Vec<Content>,
    pub total: i64,
}

// -------------------------------------------------------------- playlists

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: i64,
    pub title: String,
    pub description: String,
    pub notes: String,
    pub youtube_url: String,
    pub color: String,
    pub sort_order: i64,
    pub archived: bool,
    pub created_at: String,
    pub updated_at: String,
    pub content_count: i64,
    pub uploaded_count: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaylistInput {
    pub title: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default = "default_playlist_color")]
    pub color: String,
}

fn default_playlist_color() -> String {
    "#0ea5e9".into()
}

// ----------------------------------------------------------------- series

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Series {
    pub id: i64,
    pub name: String,
    pub number_label: String,
    pub description: String,
    pub color: String,
    pub sort_order: i64,
    pub archived: bool,
    pub created_at: String,
    pub updated_at: String,
    // derived
    pub content_count: i64,
    pub uploaded_count: i64,
    pub next_number: i64,
    pub ideas_total: i64,
    pub ideas_unused: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesInput {
    pub name: String,
    #[serde(default)]
    pub number_label: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_series_color")]
    pub color: String,
}

fn default_series_color() -> String {
    "#8b5cf6".into()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleIdea {
    pub id: i64,
    pub series_id: Option<i64>,
    pub body: String,
    pub used_at: Option<String>,
    pub used_by_content_id: Option<i64>,
    pub sort_order: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleIdeaInput {
    pub series_id: Option<i64>,
    pub body: String,
}

/// Paste a whole list of ideas at once, one per line.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TitleIdeaBulkInput {
    pub series_id: Option<i64>,
    pub bodies: Vec<String>,
}

// -------------------------------------------------------------- templates

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
/// A named block of reusable text. `kind` is description or tags; `body` is
/// free paragraphs or a comma separated list respectively.
pub struct Template {
    pub id: i64,
    pub name: String,
    pub kind: String,
    pub body: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateInput {
    pub name: String,
    pub kind: String,
    #[serde(default)]
    pub body: String,
}

// --------------------------------------------------------------- schedule

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateRequest {
    pub phase_id: i64,
    /// Optional narrower window inside the phase.
    pub from_date: Option<String>,
    pub to_date: Option<String>,
    /// Skip a day entirely if it already holds content of that type.
    #[serde(default = "default_true")]
    pub skip_existing: bool,
    #[serde(default)]
    pub playlist_id: Option<i64>,
    #[serde(default = "default_gen_status")]
    pub status: String,
    #[serde(default)]
    pub title_prefix: String,
    /// Preview only — nothing is written.
    #[serde(default)]
    pub dry_run: bool,
}

fn default_true() -> bool {
    true
}
fn default_gen_status() -> String {
    "pending".into()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratePreviewItem {
    pub date: String,
    pub time: String,
    pub content_type: String,
    pub content_number: i64,
    pub title: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GenerateResult {
    pub created: i64,
    pub skipped: i64,
    pub items: Vec<GeneratePreviewItem>,
}

// ------------------------------------------------------------------ stats

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusCount {
    pub status: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypeProgress {
    pub content_type: String,
    pub planned: i64,
    pub done: i64,
    pub remaining: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayCount {
    pub date: String,
    pub total: i64,
    pub done: i64,
}

/// One day split by status, for the reports' daily activity chart.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayStatusCount {
    pub date: String,
    pub pending: i64,
    pub ready: i64,
    pub scheduled: i64,
    pub published: i64,
    pub cancelled: i64,
}

/// A playlist or a series, reported the same way: how much it holds and how
/// much of that is on YouTube.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GroupStat {
    pub id: i64,
    pub title: String,
    pub color: String,
    pub total: i64,
    pub done: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardStats {
    pub active_phase: Option<Phase>,
    pub total_content: i64,
    pub total_done: i64,
    pub total_pending: i64,
    pub today_total: i64,
    pub today_done: i64,
    pub overdue: i64,
    pub status_counts: Vec<StatusCount>,
    pub type_progress: Vec<TypeProgress>,
    /// The month ahead, starting today.
    pub next_30_days: Vec<DayCount>,
    pub today: Vec<Content>,
    pub upcoming: Vec<Content>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReportBundle {
    pub generated_at: String,
    /// The window the daily chart covers.
    pub from: String,
    pub to: String,
    pub total_content: i64,
    pub total_done: i64,
    pub total_remaining: i64,
    pub overdue: i64,
    pub archived: i64,
    pub status_counts: Vec<StatusCount>,
    pub type_progress: Vec<TypeProgress>,
    pub phases: Vec<Phase>,
    pub playlists: Vec<GroupStat>,
    pub series: Vec<GroupStat>,
    pub daily: Vec<DayStatusCount>,
}

// --------------------------------------------------------------- calendar

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarDay {
    pub date: String,
    pub items: Vec<Content>,
}

// ---------------------------------------------------------------- backups

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub created_at: String,
}

// ------------------------------------------------------------- bulk edits

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkPatch {
    pub status: Option<String>,
    pub phase_id: Option<Option<i64>>,
    pub playlist_id: Option<Option<i64>>,
    pub series_id: Option<Option<i64>>,
    pub planned_date: Option<Option<String>>,
    pub planned_time: Option<Option<String>>,
    pub archived: Option<bool>,
    /// Shift planned_date by N days (applied after an explicit date set).
    pub shift_days: Option<i64>,
}

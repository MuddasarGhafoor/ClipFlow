use std::path::PathBuf;

use serde::Deserialize;
use tauri::State;

use crate::commands::content::query_content;
use crate::commands::phases::list_phases_inner;
use crate::commands::playlists::list_playlists_inner;
use crate::commands::series::{list_series_inner, list_title_ideas_inner};
use crate::commands::templates::list_templates_inner;
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::ContentFilter;
use crate::util::now_iso;
use crate::with_conn;

// ------------------------------------------------------------- formatting

/// "18:00" → "6:00 PM". Times are stored 24-hour; every export shows them the
/// way the app does, and spreadsheets stop reading them as a number.
fn time_12h(raw: &str) -> String {
    let t = raw.trim();
    if t.is_empty() {
        return String::new();
    }
    let mut parts = t.split(':');
    let hour: i64 = match parts.next().and_then(|h| h.parse().ok()) {
        Some(h) => h,
        None => return t.to_string(),
    };
    let minute = parts.next().unwrap_or("00");
    let suffix = if hour < 12 { "AM" } else { "PM" };
    let twelve = match hour % 12 {
        0 => 12,
        h => h,
    };
    format!("{twelve}:{minute} {suffix}")
}

fn yes_no(v: bool) -> String {
    if v { "Yes" } else { "No" }.to_string()
}

fn opt(v: &Option<String>) -> String {
    v.clone().unwrap_or_default()
}

fn opt_num(v: Option<i64>) -> String {
    v.map(|n| n.to_string()).unwrap_or_default()
}

/// Every dataset becomes one of these, so each format is written once
/// rather than once per kind of thing being exported.
struct Table {
    name: String,
    headers: Vec<&'static str>,
    rows: Vec<Vec<String>>,
}

impl Table {
    fn new(name: &str, headers: Vec<&'static str>) -> Self {
        Table {
            name: name.to_string(),
            headers,
            rows: Vec::new(),
        }
    }
}

fn csv_cell(value: &str) -> String {
    if value.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_string()
    }
}

/// The BOM is what makes Excel read the file as UTF-8 instead of guessing.
const BOM: &str = "\u{feff}";

fn to_csv(tables: &[Table]) -> String {
    let mut out = String::from(BOM);
    for (i, table) in tables.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        if tables.len() > 1 {
            out.push_str(&format!("# {}\n", table.name));
        }
        out.push_str(
            &table
                .headers
                .iter()
                .map(|h| csv_cell(h))
                .collect::<Vec<_>>()
                .join(","),
        );
        out.push('\n');
        for row in &table.rows {
            out.push_str(
                &row.iter().map(|v| csv_cell(v)).collect::<Vec<_>>().join(","),
            );
            out.push('\n');
        }
    }
    out
}

fn to_tsv(tables: &[Table]) -> String {
    let clean = |s: &str| s.replace(['\t', '\n', '\r'], " ");
    let mut out = String::from(BOM);
    for (i, table) in tables.iter().enumerate() {
        if i > 0 {
            out.push('\n');
        }
        if tables.len() > 1 {
            out.push_str(&format!("# {}\n", table.name));
        }
        out.push_str(&table.headers.join("\t"));
        out.push('\n');
        for row in &table.rows {
            out.push_str(
                &row.iter().map(|v| clean(v)).collect::<Vec<_>>().join("\t"),
            );
            out.push('\n');
        }
    }
    out
}

fn to_markdown(tables: &[Table]) -> String {
    let esc = |s: &str| s.replace('|', "\\|").replace(['\n', '\r'], "<br>");
    let mut out = format!("# ClipFlow export\n\n_{}_\n", now_iso());
    for table in tables {
        out.push_str(&format!("\n## {} ({})\n\n", table.name, table.rows.len()));
        out.push_str(&format!("| {} |\n", table.headers.join(" | ")));
        out.push_str(&format!(
            "|{}|\n",
            table
                .headers
                .iter()
                .map(|_| "---")
                .collect::<Vec<_>>()
                .join("|")
        ));
        for row in &table.rows {
            out.push_str(&format!(
                "| {} |\n",
                row.iter().map(|v| esc(v)).collect::<Vec<_>>().join(" | ")
            ));
        }
    }
    out
}

/// One block per row, every field on its own line - the shape you want when
/// the point is reading a description rather than scanning a grid.
fn to_txt(tables: &[Table]) -> String {
    let mut out = format!("ClipFlow export - {}\n", now_iso());
    for table in tables {
        out.push_str(&format!("\n{}\n", "=".repeat(64)));
        out.push_str(&format!("{} ({})\n", table.name.to_uppercase(), table.rows.len()));
        out.push_str(&format!("{}\n", "=".repeat(64)));
        let width = table.headers.iter().map(|h| h.len()).max().unwrap_or(0);
        for row in &table.rows {
            out.push_str(&format!("{}\n", "-".repeat(64)));
            for (header, value) in table.headers.iter().zip(row) {
                if value.trim().is_empty() {
                    continue;
                }
                if value.contains('\n') {
                    out.push_str(&format!("{header}:\n{value}\n"));
                } else {
                    out.push_str(&format!("{header:<width$}  {value}\n"));
                }
            }
        }
    }
    out
}

// --------------------------------------------------------------- datasets

/// What an export may include. Anything not asked for is not even queried.
#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExportRequest {
    pub format: String,
    /// content | phases | series | playlists | templates | titles | report
    pub datasets: Vec<String>,
    #[serde(default)]
    pub filter: ContentFilter,
    /// Window for the report's daily figures.
    #[serde(default)]
    pub from: Option<String>,
    #[serde(default)]
    pub to: Option<String>,
}

impl ExportRequest {
    fn wants(&self, name: &str) -> bool {
        self.datasets.iter().any(|d| d == name)
    }
}

const CONTENT_HEADERS: [&str; 19] = [
    "Number",
    "Type",
    "Title",
    "Description",
    "Tags",
    "Status",
    "Planned Date",
    "Planned Time",
    "Phase",
    "No. in Phase",
    "Series",
    "Series Label",
    "No. in Series",
    "Playlist",
    "No. in Playlist",
    "Uploaded At",
    "Notes",
    "Archived",
    "Created At",
];

/// Render an export in the requested text format.
#[tauri::command]
pub fn export_data(db: State<Db>, request: ExportRequest) -> Result<String> {
    let conn = with_conn!(db);

    if request.format == "json" {
        return json_bundle(&conn, &request);
    }

    let mut tables: Vec<Table> = Vec::new();

    if request.wants("content") {
        let mut filter = request.filter.clone();
        filter.limit = Some(20_000);
        let items = query_content(&conn, &filter)?.items;
        let mut t = Table::new("Content", CONTENT_HEADERS.to_vec());
        for c in &items {
            t.rows.push(vec![
                format!(
                    "{}{}",
                    if c.content_type == "video" { "V" } else { "S" },
                    c.content_number
                ),
                c.content_type.clone(),
                c.title.clone(),
                c.description.clone(),
                c.tags.clone(),
                c.status.clone(),
                opt(&c.planned_date),
                time_12h(&opt(&c.planned_time)),
                opt(&c.phase_name),
                opt_num(c.phase_number),
                opt(&c.series_name),
                opt(&c.series_label),
                opt_num(c.series_number),
                opt(&c.playlist_title),
                opt_num(c.playlist_number),
                opt(&c.uploaded_at),
                c.notes.clone(),
                yes_no(c.archived),
                c.created_at.clone(),
            ]);
        }
        tables.push(t);
    }

    if request.wants("phases") {
        let mut t = Table::new(
            "Phases",
            vec![
                "Name",
                "Status",
                "Start Date",
                "End Date",
                "Days",
                "Shorts/day",
                "Videos/day",
                "Planned",
                "Created",
                "Uploaded",
                "Progress %",
                "Upload Times",
                "Exception Days",
                "Colour",
                "Description",
                "Notes",
                "Archived",
            ],
        );
        for p in list_phases_inner(&conn, true)? {
            t.rows.push(vec![
                p.name.clone(),
                p.status.clone(),
                p.start_date.clone(),
                p.end_date.clone(),
                p.duration_days.to_string(),
                p.shorts_per_day.to_string(),
                p.videos_per_day.to_string(),
                p.planned_total.to_string(),
                p.content_total.to_string(),
                p.content_done.to_string(),
                format!("{:.0}", p.progress_percent),
                p.slots
                    .iter()
                    .map(|s| {
                        format!(
                            "{} {}",
                            time_12h(&s.slot_time),
                            if s.content_type == "video" { "V" } else { "S" }
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(", "),
                p.overrides
                    .iter()
                    .map(|o| o.day.clone())
                    .collect::<Vec<_>>()
                    .join(", "),
                p.color.clone(),
                p.description.clone(),
                p.notes.clone(),
                yes_no(p.archived),
            ]);
        }
        tables.push(t);
    }

    if request.wants("series") {
        let mut t = Table::new(
            "Series",
            vec![
                "Name",
                "Description",
                "Items",
                "Uploaded",
                "Next Number",
                "Titles",
                "Titles Free",
                "Colour",
                "Archived",
            ],
        );
        for s in list_series_inner(&conn, true)? {
            t.rows.push(vec![
                s.name.clone(),
                s.description.clone(),
                s.content_count.to_string(),
                s.uploaded_count.to_string(),
                format!("{:03}", s.next_number),
                s.ideas_total.to_string(),
                s.ideas_unused.to_string(),
                s.color.clone(),
                yes_no(s.archived),
            ]);
        }
        tables.push(t);
    }

    if request.wants("playlists") {
        let mut t = Table::new(
            "Playlists",
            vec![
                "Title",
                "Description",
                "Notes",
                "Items",
                "Uploaded",
                "Colour",
                "Archived",
            ],
        );
        for p in list_playlists_inner(&conn, true)? {
            t.rows.push(vec![
                p.title.clone(),
                p.description.clone(),
                p.notes.clone(),
                p.content_count.to_string(),
                p.uploaded_count.to_string(),
                p.color.clone(),
                yes_no(p.archived),
            ]);
        }
        tables.push(t);
    }

    if request.wants("templates") {
        let mut t = Table::new("Templates", vec!["Name", "Kind", "Body"]);
        for tpl in list_templates_inner(&conn, None)? {
            t.rows
                .push(vec![tpl.name.clone(), tpl.kind.clone(), tpl.body.clone()]);
        }
        tables.push(t);
    }

    if request.wants("titles") {
        let series = list_series_inner(&conn, true)?;
        let name_of = |id: Option<i64>| {
            id.and_then(|i| series.iter().find(|s| s.id == i))
                .map(|s| s.name.clone())
                .unwrap_or_default()
        };
        let mut t = Table::new("Title bank", vec!["Series", "Title", "Used", "Used At"]);
        for idea in list_title_ideas_inner(&conn, None, None)? {
            t.rows.push(vec![
                name_of(idea.series_id),
                idea.body.clone(),
                yes_no(idea.used_at.is_some()),
                opt(&idea.used_at),
            ]);
        }
        tables.push(t);
    }

    if request.wants("report") {
        let bundle = crate::commands::stats::report_bundle_inner(
            &conn,
            request.from.clone(),
            request.to.clone(),
        )?;
        let mut totals = Table::new("Report totals", vec!["Metric", "Value"]);
        for (k, v) in [
            ("Generated", bundle.generated_at.clone()),
            ("Window from", bundle.from.clone()),
            ("Window to", bundle.to.clone()),
            ("Total content", bundle.total_content.to_string()),
            ("Completed", bundle.total_done.to_string()),
            ("Remaining", bundle.total_remaining.to_string()),
            ("Overdue", bundle.overdue.to_string()),
            ("Archived", bundle.archived.to_string()),
            ("Phases", bundle.phases.len().to_string()),
            ("Series", bundle.series.len().to_string()),
            ("Playlists", bundle.playlists.len().to_string()),
        ] {
            totals.rows.push(vec![k.to_string(), v]);
        }
        for s in &bundle.status_counts {
            totals
                .rows
                .push(vec![format!("Status - {}", s.status), s.count.to_string()]);
        }
        for tp in &bundle.type_progress {
            totals.rows.push(vec![
                format!("{}s uploaded", tp.content_type),
                format!("{} / {}", tp.done, tp.planned),
            ]);
        }
        tables.push(totals);

        let mut daily = Table::new(
            "Report - daily activity",
            vec![
                "Date",
                "Pending",
                "Ready",
                "Scheduled",
                "Published",
                "Cancelled",
            ],
        );
        for d in &bundle.daily {
            daily.rows.push(vec![
                d.date.clone(),
                d.pending.to_string(),
                d.ready.to_string(),
                d.scheduled.to_string(),
                d.published.to_string(),
                d.cancelled.to_string(),
            ]);
        }
        tables.push(daily);
    }

    if tables.is_empty() {
        return Err(AppError::invalid("nothing was selected to export"));
    }

    Ok(match request.format.as_str() {
        "csv" => to_csv(&tables),
        "tsv" | "excel" => to_tsv(&tables),
        "txt" => to_txt(&tables),
        "md" | "markdown" => to_markdown(&tables),
        other => {
            return Err(AppError::invalid(format!(
                "unknown export format '{other}'"
            )))
        }
    })
}

/// JSON keeps the real shapes rather than flattening everything to strings.
fn json_bundle(conn: &rusqlite::Connection, request: &ExportRequest) -> Result<String> {
    let mut bundle = serde_json::Map::new();
    bundle.insert("app".into(), serde_json::json!("ClipFlow"));
    bundle.insert("exportedAt".into(), serde_json::json!(now_iso()));

    if request.wants("content") {
        let mut filter = request.filter.clone();
        filter.limit = Some(20_000);
        bundle.insert(
            "content".into(),
            serde_json::to_value(query_content(conn, &filter)?.items)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("phases") {
        bundle.insert(
            "phases".into(),
            serde_json::to_value(list_phases_inner(conn, true)?)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("series") {
        bundle.insert(
            "series".into(),
            serde_json::to_value(list_series_inner(conn, true)?)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("playlists") {
        bundle.insert(
            "playlists".into(),
            serde_json::to_value(list_playlists_inner(conn, true)?)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("templates") {
        bundle.insert(
            "templates".into(),
            serde_json::to_value(list_templates_inner(conn, None)?)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("titles") {
        bundle.insert(
            "titleIdeas".into(),
            serde_json::to_value(list_title_ideas_inner(conn, None, None)?)
                .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }
    if request.wants("report") {
        bundle.insert(
            "report".into(),
            serde_json::to_value(crate::commands::stats::report_bundle_inner(
                conn,
                request.from.clone(),
                request.to.clone(),
            )?)
            .map_err(|e| AppError::invalid(e.to_string()))?,
        );
    }

    serde_json::to_string_pretty(&serde_json::Value::Object(bundle))
        .map_err(|e| AppError::invalid(format!("json encode failed: {e}")))
}

/// Everything, as JSON - the shortcut Settings offers.
#[tauri::command]
pub fn export_all_json(db: State<Db>) -> Result<String> {
    let conn = with_conn!(db);
    json_bundle(
        &conn,
        &ExportRequest {
            format: "json".into(),
            datasets: vec![
                "content".into(),
                "phases".into(),
                "series".into(),
                "playlists".into(),
                "templates".into(),
                "titles".into(),
                "report".into(),
            ],
            filter: ContentFilter {
                include_archived: true,
                ..Default::default()
            },
            from: None,
            to: None,
        },
    )
}

/// Write text produced by an export command to disk.
#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<String> {
    let path = PathBuf::from(path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, contents)?;
    Ok(path.to_string_lossy().to_string())
}

/// Write bytes - how the generated PDF reaches the disk.
#[tauri::command]
pub fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<String> {
    let path = PathBuf::from(path);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(&path, bytes)?;
    Ok(path.to_string_lossy().to_string())
}

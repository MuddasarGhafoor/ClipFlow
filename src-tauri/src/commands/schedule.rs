use std::collections::{HashMap, VecDeque};

use rusqlite::{params, Connection};
use tauri::State;

use crate::commands::content::{insert_content, mark_generated, next_number};
use crate::commands::log;
use crate::commands::phases::{get_phase, load_slots};
use crate::commands::series::{next_series_number_inner, series_label};
use crate::db::Db;
use crate::error::{AppError, Result};
use crate::models::{
    ContentInput, GeneratePreviewItem, GenerateRequest, GenerateResult, PhaseDayOverride,
    PhaseSlot,
};
use crate::util::{day_selected, fmt_date, parse_date};
use crate::with_conn;

/// Fallback upload times when a phase defines per-day counts but no explicit
/// slots: first item at 09:00, then every two hours.
fn fallback_time(index: usize) -> String {
    let hour = (9 + index * 2).min(23);
    format!("{hour:02}:00")
}

/// One item the phase wants published on a given day.
#[derive(Clone)]
pub struct PlannedSlot {
    pub content_type: String,
    pub time: String,
    pub series_id: Option<i64>,
}

/// One entry of an override's `times` list. Either a bare `HH:MM`, which
/// takes its type from the matching upload slot, or `HH:MM=video` to state
/// the type outright - which is how a one-off upload the phase does not
/// normally make gets expressed.
fn parse_time_entry(entry: &str) -> (String, Option<String>) {
    match entry.split_once('=') {
        Some((time, kind)) => {
            let kind = kind.trim();
            let forced = (kind == "short" || kind == "video").then(|| kind.to_string());
            (time.trim().to_string(), forced)
        }
        None => (entry.trim().to_string(), None),
    }
}

/// A day that breaks the phase's cadence. When `times` is given it decides
/// exactly which uploads run; otherwise the counts take the first N slots.
fn override_plan(slots: &[PhaseSlot], over: &PhaseDayOverride) -> Vec<PlannedSlot> {
    let entries: Vec<(String, Option<String>)> = over
        .times
        .split(',')
        .map(|t| t.trim())
        .filter(|t| !t.is_empty())
        .map(parse_time_entry)
        .filter(|(time, _)| !time.is_empty())
        .collect();

    let mut plan: Vec<PlannedSlot> = Vec::new();
    if !entries.is_empty() {
        for (time, forced) in entries {
            // A stated type wins; otherwise the slot at that time decides, and
            // a time the phase never uses falls back to a Short.
            let matching = slots.iter().find(|s| {
                s.slot_time == time && forced.as_ref().is_none_or(|kind| *kind == s.content_type)
            });
            plan.push(PlannedSlot {
                content_type: forced
                    .or_else(|| matching.map(|s| s.content_type.clone()))
                    .unwrap_or_else(|| "short".into()),
                time,
                series_id: matching.and_then(|s| s.series_id),
            });
        }
    } else {
        for (content_type, count, offset) in
            [("short", over.shorts, 0usize), ("video", over.videos, 6usize)]
        {
            let mut candidates: Vec<&PhaseSlot> =
                slots.iter().filter(|s| s.content_type == content_type).collect();
            candidates.sort_by(|a, b| a.slot_time.cmp(&b.slot_time));
            for i in 0..count.max(0) as usize {
                match candidates.get(i) {
                    Some(slot) => plan.push(PlannedSlot {
                        content_type: content_type.into(),
                        time: slot.slot_time.clone(),
                        series_id: slot.series_id,
                    }),
                    None => plan.push(PlannedSlot {
                        content_type: content_type.into(),
                        time: fallback_time(i + offset),
                        series_id: None,
                    }),
                }
            }
        }
    }
    plan.sort_by(|a, b| a.time.cmp(&b.time));
    plan
}

/// The single source of truth for what a phase publishes on one day.
/// Both the planned totals and generation go through here, so the number
/// shown on the Phases page is always what generation would create.
pub fn day_plan(
    slots: &[PhaseSlot],
    over: Option<&PhaseDayOverride>,
    date: chrono::NaiveDate,
    shorts_per_day: i64,
    videos_per_day: i64,
) -> Vec<PlannedSlot> {
    if let Some(over) = over {
        return override_plan(slots, over);
    }

    let has_short_slots = slots.iter().any(|s| s.content_type == "short");
    let has_video_slots = slots.iter().any(|s| s.content_type == "video");
    let mut plan: Vec<PlannedSlot> = Vec::new();

    for slot in slots {
        if day_selected(date, slot.days_mask) {
            plan.push(PlannedSlot {
                content_type: slot.content_type.clone(),
                time: slot.slot_time.clone(),
                series_id: slot.series_id,
            });
        }
    }
    if !has_short_slots {
        for i in 0..shorts_per_day.max(0) {
            plan.push(PlannedSlot {
                content_type: "short".into(),
                time: fallback_time(i as usize),
                series_id: None,
            });
        }
    }
    if !has_video_slots {
        for i in 0..videos_per_day.max(0) {
            plan.push(PlannedSlot {
                content_type: "video".into(),
                time: fallback_time(i as usize + 6),
                series_id: None,
            });
        }
    }
    plan.sort_by(|a, b| a.time.cmp(&b.time));
    plan
}

fn existing_counts(
    conn: &Connection,
    phase_id: i64,
    from: &str,
    to: &str,
) -> Result<HashMap<(String, String), i64>> {
    let mut stmt = conn.prepare(
        "SELECT planned_date, content_type, COUNT(*)
           FROM content
          WHERE phase_id = ?1 AND planned_date BETWEEN ?2 AND ?3 AND archived = 0
          GROUP BY planned_date, content_type",
    )?;
    let mut map = HashMap::new();
    let rows = stmt.query_map(params![phase_id, from, to], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, i64>(2)?,
        ))
    })?;
    for row in rows {
        let (date, ct, n) = row?;
        map.insert((date, ct), n);
    }
    Ok(map)
}

/// Unused title ideas for a series, oldest first, held in memory so a dry run
/// can hand out the same titles it would really assign without consuming them.
fn load_idea_pool(conn: &Connection, series_id: i64) -> Result<VecDeque<(i64, String)>> {
    let mut stmt = conn.prepare(
        "SELECT id, body FROM title_ideas
          WHERE series_id = ?1 AND used_at IS NULL
          ORDER BY sort_order, id",
    )?;
    let rows = stmt
        .query_map([series_id], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(rows.into())
}

#[tauri::command]
pub fn generate_schedule(db: State<Db>, request: GenerateRequest) -> Result<GenerateResult> {
    let mut conn = with_conn!(db);
    generate_schedule_inner(&mut conn, &request)
}

pub fn generate_schedule_inner(
    conn: &mut Connection,
    request: &GenerateRequest,
) -> Result<GenerateResult> {
    let phase = get_phase(conn, request.phase_id)?;
    let slots = load_slots(conn, phase.id)?;

    let phase_start = parse_date(&phase.start_date)?;
    let phase_end = parse_date(&phase.end_date)?;
    let mut start = phase_start;
    let mut end = phase_end;
    if let Some(f) = request.from_date.as_ref().filter(|s| !s.is_empty()) {
        start = start.max(parse_date(f)?);
    }
    if let Some(t) = request.to_date.as_ref().filter(|s| !s.is_empty()) {
        end = end.min(parse_date(t)?);
    }
    if end < start {
        return Err(AppError::invalid(
            "the requested window falls outside the phase dates",
        ));
    }
    crate::commands::validate_one_of(&request.status, &crate::commands::ALL_STATUSES, "status")?;

    let mut existing = existing_counts(conn, phase.id, &fmt_date(start), &fmt_date(end))?;

    // Counters so numbering stays contiguous across the whole run.
    let mut type_counters: HashMap<String, i64> = HashMap::new();
    for ct in ["short", "video"] {
        type_counters.insert(ct.to_string(), next_number(conn, ct)?);
    }
    let mut series_counters: HashMap<i64, i64> = HashMap::new();
    let mut idea_pools: HashMap<i64, VecDeque<(i64, String)>> = HashMap::new();
    for slot in &slots {
        if let Some(sid) = slot.series_id {
            if !series_counters.contains_key(&sid) {
                series_counters.insert(sid, next_series_number_inner(conn, sid)?);
                idea_pools.insert(sid, load_idea_pool(conn, sid)?);
            }
        }
    }

    let mut items: Vec<GeneratePreviewItem> = Vec::new();
    let mut created = 0i64;
    let mut skipped = 0i64;

    let tx = conn.transaction()?;
    let mut cursor = start;
    while cursor <= end {
        let date = fmt_date(cursor);
        let over = phase.overrides.iter().find(|o| o.day == date);
        let plan = day_plan(&slots, over, cursor, phase.shorts_per_day, phase.videos_per_day);

        // Per-day, per-type index so skip_existing can honour partial days.
        let mut used: HashMap<String, i64> = HashMap::new();
        for slot in plan {
            let idx = used.entry(slot.content_type.clone()).or_insert(0);
            let already = existing
                .get(&(date.clone(), slot.content_type.clone()))
                .copied()
                .unwrap_or(0);
            if request.skip_existing && *idx < already {
                *idx += 1;
                skipped += 1;
                continue;
            }
            *idx += 1;

            let type_number = type_counters.entry(slot.content_type.clone()).or_insert(1);
            let assigned = *type_number;
            *type_number += 1;

            // A series slot claims the next number in that series and, when the
            // bank has one, the next unused title idea.
            let mut series_number = None;
            let mut idea: Option<(i64, String)> = None;
            if let Some(sid) = slot.series_id {
                let counter = series_counters.entry(sid).or_insert(1);
                series_number = Some(*counter);
                *counter += 1;
                idea = idea_pools.get_mut(&sid).and_then(|pool| pool.pop_front());
            }

            let title = if !request.title_prefix.trim().is_empty() {
                format!("{} #{assigned:03}", request.title_prefix.trim())
            } else if let Some((_, body)) = &idea {
                body.clone()
            } else if let Some(sid) = slot.series_id {
                series_label(&tx, sid, series_number)?
            } else {
                let label = if slot.content_type == "video" { "Video" } else { "Short" };
                format!("{label} #{assigned:03}")
            };

            items.push(GeneratePreviewItem {
                date: date.clone(),
                time: slot.time.clone(),
                content_type: slot.content_type.clone(),
                content_number: assigned,
                title: title.clone(),
            });

            if !request.dry_run {
                let input = ContentInput {
                    content_type: Some(slot.content_type.clone()),
                    content_number: Some(assigned),
                    title: Some(title),
                    phase_id: Some(Some(phase.id)),
                    playlist_id: Some(request.playlist_id),
                    series_id: Some(slot.series_id),
                    series_number: Some(series_number),
                    status: Some(request.status.clone()),
                    planned_date: Some(Some(date.clone())),
                    planned_time: Some(Some(slot.time.clone())),
                    title_idea_id: idea.as_ref().map(|(id, _)| *id),
                    ..Default::default()
                };
                let id = insert_content(&tx, &input)?;
                mark_generated(&tx, id)?;
                *existing
                    .entry((date.clone(), slot.content_type.clone()))
                    .or_insert(0) += 1;
            }
            created += 1;
        }
        match cursor.succ_opt() {
            Some(next) => cursor = next,
            None => break,
        }
    }

    if request.dry_run {
        tx.rollback()?;
    } else {
        log(
            &tx,
            "phase",
            Some(phase.id),
            "generate",
            &format!("{created} item(s)"),
        );
        tx.commit()?;
    }

    Ok(GenerateResult {
        created,
        skipped,
        items,
    })
}

/// Take back what Generate made in a phase and nobody has touched since.
/// Items added by hand, edited or uploaded all stay.
#[tauri::command]
pub fn clear_generated(
    db: State<Db>,
    phase_id: i64,
    from: Option<String>,
    to: Option<String>,
) -> Result<i64> {
    let mut conn = with_conn!(db);
    clear_generated_inner(&mut conn, phase_id, from, to)
}

pub fn clear_generated_inner(
    conn: &mut Connection,
    phase_id: i64,
    from: Option<String>,
    to: Option<String>,
) -> Result<i64> {
    let from = from.unwrap_or_else(|| "0000-01-01".into());
    let to = to.unwrap_or_else(|| "9999-12-31".into());
    let tx = conn.transaction()?;

    let doomed: Vec<i64> = {
        let mut stmt = tx.prepare(
            "SELECT id FROM content
              WHERE phase_id = ?1 AND generated = 1 AND status = 'pending'
                AND uploaded_at IS NULL AND video_url = '' AND archived = 0
                AND planned_date BETWEEN ?2 AND ?3",
        )?;
        let rows = stmt
            .query_map(params![phase_id, from, to], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<i64>>>()?;
        rows
    };

    crate::commands::series::release_ideas_for(&tx, &doomed)?;
    let mut n = 0i64;
    for id in &doomed {
        n += tx.execute("DELETE FROM content WHERE id = ?1", [id])? as i64;
    }
    log(
        &tx,
        "phase",
        Some(phase_id),
        "clear_generated",
        &format!("{n} item(s)"),
    );
    tx.commit()?;
    Ok(n)
}

// ---------------------------------------------------------- free slots

/// One upload the phase plans on a day, and whether something already fills it.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeSlot {
    pub date: String,
    pub time: String,
    pub content_type: String,
    pub series_id: Option<i64>,
    /// The title already sitting in this slot, when one does.
    pub taken_by: Option<String>,
}

/// Every slot the phase plans, marked with whatever already occupies it.
/// This is what the content form offers when you pick a date and time - the
/// same `day_plan` the schedule is generated from, so the two never disagree.
#[tauri::command]
pub fn phase_free_slots(db: State<Db>, phase_id: i64) -> Result<Vec<FreeSlot>> {
    let conn = with_conn!(db);
    let phase = get_phase(&conn, phase_id)?;
    let slots = load_slots(&conn, phase_id)?;

    // What is already booked, keyed by date and time.
    let mut taken: HashMap<(String, String), String> = HashMap::new();
    {
        let mut stmt = conn.prepare(
            "SELECT planned_date, planned_time, title, content_number
               FROM content
              WHERE phase_id = ?1 AND planned_date IS NOT NULL AND planned_time IS NOT NULL",
        )?;
        let rows = stmt.query_map([phase_id], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
                r.get::<_, i64>(3)?,
            ))
        })?;
        for row in rows {
            let (date, time, title, number) = row?;
            let label = if title.trim().is_empty() {
                format!("#{number}")
            } else {
                title
            };
            taken.insert((date, time), label);
        }
    }

    let start = parse_date(&phase.start_date)?;
    let end = parse_date(&phase.end_date)?;
    let mut out = Vec::new();
    let mut cursor = start;
    while cursor <= end {
        let date = fmt_date(cursor);
        let over = phase.overrides.iter().find(|o| o.day == date);
        for slot in day_plan(&slots, over, cursor, phase.shorts_per_day, phase.videos_per_day) {
            out.push(FreeSlot {
                taken_by: taken.get(&(date.clone(), slot.time.clone())).cloned(),
                date: date.clone(),
                time: slot.time,
                content_type: slot.content_type,
                series_id: slot.series_id,
            });
        }
        cursor += chrono::Duration::days(1);
    }
    Ok(out)
}

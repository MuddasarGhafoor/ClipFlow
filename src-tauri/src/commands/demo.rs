//! Generates a self-contained demo dataset so every screen has something
//! real to show. Everything here is invented — no personal channel data.

use tauri::State;

use crate::db::Db;
use crate::error::Result;
use crate::with_conn;

#[cfg(test)]
use {
    crate::commands::phases::create_phase_inner,
    crate::commands::schedule::generate_schedule_inner,
    crate::commands::series::{add_title_ideas_inner, create_series_inner},
    crate::models::{
        GenerateRequest, PhaseDayOverrideInput, PhaseInput, PhaseSlotInput, SeriesInput,
    },
    crate::util::{fmt_date, now_iso, today},
    chrono::Duration,
    rusqlite::params,
};

#[cfg(test)]
#[derive(Debug)]
pub struct DemoSummary {
    pub playlists: i64,
    pub series: i64,
    pub phases: i64,
    pub content: i64,
    pub title_ideas: i64,
}

/// Banks are split in two: the first half is consumed by generation, the
/// second is added afterwards so every series still has free titles to pick
/// from when the app is opened.
#[cfg(test)]
const PUZZLE_IDEAS: &[&str] = &[
    "Can You Solve This?",
    "Wait For The Last Move",
    "This One Looks Easy",
    "One Move Changes Everything",
    "Watch The Final Piece",
    "The Cleanest Solution",
    "Perfectly Solved",
    "That Was Too Smooth",
    "Every Move Was Perfect",
    "I Almost Failed This",
    "One Wrong Move",
    "Saved At The Last Second",
];

#[cfg(test)]
const PUZZLE_FRESH: &[&str] = &[
    "The Route Nobody Finds",
    "Solved It Backwards",
    "Three Moves, One Answer",
    "This Level Broke Me",
    "Try Not To Blink",
    "The Trick Is The Corner",
    "Last Piece Fits Perfectly",
    "Everyone Misses This Step",
];

#[cfg(test)]
const ARCADE_IDEAS: &[&str] = &[
    "That Timing Was Insane",
    "Impossible Comeback",
    "Last Second Victory",
    "Peak Gameplay",
    "No One Saw This Coming",
    "That Backfired Fast",
    "Worst Timing Ever",
    "Instant Regret",
    "Everything Went Wrong",
];

#[cfg(test)]
const ARCADE_FRESH: &[&str] = &[
    "One Life, One Chance",
    "The Run That Almost Ended",
    "New Personal Best",
    "Chaos From The First Second",
    "How Did That Work?",
    "Pure Luck, Nothing Else",
];

#[cfg(test)]
const MAZE_IDEAS: &[&str] = &[
    "Left Or Right?",
    "The Wall Moved",
    "Dead End Every Time",
    "Found The Shortcut",
    "One Second Left",
    "The Maze Changes Itself",
    "Escaped With Nothing To Spare",
    "This Corner Is A Trap",
    "Colour Coded Chaos",
    "The Fastest Way Out",
];

#[cfg(test)]
const MAZE_FRESH: &[&str] = &[
    "The Level That Never Ends",
    "One Colour Too Many",
    "Straight Through The Middle",
    "This Maze Fights Back",
    "Out In Under Ten Seconds",
    "Every Turn Was Wrong",
    "The Exit Was Right There",
];

#[cfg(test)]
fn insert_playlist(
    conn: &rusqlite::Connection,
    title: &str,
    description: &str,
    notes: &str,
    color: &str,
    order: i64,
) -> Result<i64> {
    let now = now_iso();
    conn.execute(
        "INSERT INTO playlists (title, description, notes, youtube_url, color,
                                sort_order, archived, created_at, updated_at)
         VALUES (?1,?2,?3,'',?4,?5,0,?6,?6)",
        params![title, description, notes, color, order, now],
    )?;
    Ok(conn.last_insert_rowid())
}

#[cfg(test)]
fn insert_template(conn: &rusqlite::Connection, name: &str, kind: &str, body: &str) -> Result<()> {
    let now = now_iso();
    conn.execute(
        "INSERT INTO templates (name, kind, body, created_at, updated_at)
         VALUES (?1,?2,?3,?4,?4)",
        params![name, kind, body, now],
    )?;
    Ok(())
}

/// Wipe every user row. Settings and the schema are left alone.
pub fn clear_all_inner(conn: &rusqlite::Connection) -> Result<()> {
    for table in [
        "title_ideas",
        "content",
        "phase_slots",
        "phase_day_overrides",
        "phases",
        "series",
        "playlists",
        "templates",
        "activity_log",
    ] {
        conn.execute(&format!("DELETE FROM {table}"), [])?;
    }
    conn.execute("DELETE FROM sqlite_sequence", [])?;
    Ok(())
}

/// "Start empty" leaves a bare database — there are no starter templates to
/// put back, the bank is yours to fill.
#[tauri::command]
pub fn clear_all_data(db: State<Db>) -> Result<()> {
    let conn = with_conn!(db);
    clear_all_inner(&conn)?;
    crate::commands::log(&conn, "database", None, "clear", "all user data");
    Ok(())
}

/// Test fixture only — deliberately not exposed as a command, so demo
/// content can never land in a real database.
#[cfg(test)]
pub fn seed_demo_inner(conn: &mut rusqlite::Connection, reset: bool) -> Result<DemoSummary> {
    if reset {
        clear_all_inner(conn)?;
    }

    // ---------------------------------------------------------- playlists
    let puzzle_pl = insert_playlist(
        conn,
        "Puzzle Highlights",
        "Short puzzle solves, clever routes and satisfying finishes. New Shorts added regularly.",
        "Pin the best solve of the week to the top.",
        "#0ea5e9",
        0,
    )?;
    let arcade_pl = insert_playlist(
        conn,
        "Arcade Chaos",
        "Fast arcade runs, lucky escapes and the occasional disaster.",
        "",
        "#e11d48",
        1,
    )?;
    let full_pl = insert_playlist(
        conn,
        "Full Playthroughs",
        "Complete start-to-finish runs of every game on the channel.",
        "Long-form only — nothing under ten minutes.",
        "#059669",
        2,
    )?;
    let maze_pl = insert_playlist(
        conn,
        "Maze Escapes",
        "Every maze level, one Short at a time.",
        "",
        "#8b5cf6",
        3,
    )?;

    // ------------------------------------------------------------- series
    let puzzle = create_series_inner(
        conn,
        &SeriesInput {
            name: "Puzzle Quest".into(),
            number_label: String::new(),
            description: "One level per Short, in order.".into(),
            color: "#0ea5e9".into(),
        },
    )?;
    let arcade = create_series_inner(
        conn,
        &SeriesInput {
            name: "Arcade Rush".into(),
            number_label: String::new(),
            description: "Best and worst moments from arcade runs.".into(),
            color: "#e11d48".into(),
        },
    )?;
    let maze = create_series_inner(
        conn,
        &SeriesInput {
            name: "Maze Masters".into(),
            number_label: String::new(),
            description: "Colour maze levels, from the easy ones to the ones that hurt.".into(),
            color: "#8b5cf6".into(),
        },
    )?;

    // --------------------------------------------------------- title bank
    let mut ideas = 0i64;
    for (series_id, bank) in [
        (puzzle, PUZZLE_IDEAS),
        (arcade, ARCADE_IDEAS),
        (maze, MAZE_IDEAS),
    ] {
        let owned: Vec<String> = bank.iter().map(|s| s.to_string()).collect();
        ideas += add_title_ideas_inner(conn, Some(series_id), &owned)?;
    }

    // ---------------------------------------------------------- templates
    insert_template(
        conn,
        "Short description",
        "description",
        "{title} | {series}\n\nSubscribe for more daily Shorts.\n\n#shorts #gaming #gameplay",
    )?;
    insert_template(
        conn,
        "Video description",
        "description",
        "{title}\n\nFull playthrough, every level from start to finish.\n\n#gaming #fullgameplay",
    )?;
    insert_template(
        conn,
        "Maze description",
        "description",
        "{title}\n\nOne maze, one attempt, no edits.\n\n#shorts #maze #puzzle",
    )?;
    insert_template(
        conn,
        "Default tags",
        "tags",
        "gaming, gaming shorts, mobile gaming, gameplay, puzzle game, arcade, clips",
    )?;
    insert_template(
        conn,
        "Arcade tags",
        "tags",
        "arcade, retro gaming, high score, speedrun, shorts",
    )?;

    // ------------------------------------------------------------- phases
    // Four phases: two finished, one running through today, one still ahead
    // and deliberately empty so Generate has something to demonstrate.
    let t = today();
    let phase_plan: [(&str, &str, i64, i64, &str); 4] = [
        (
            "Phase 01 — Launch",
            "The first two weeks: two Shorts a day while the channel found its feet.",
            -45,
            -29,
            "#6366f1",
        ),
        (
            "Phase 02 — Daily Shorts",
            "Three a day, every day, plus a Sunday long-form video.",
            -28,
            -14,
            "#0ea5e9",
        ),
        (
            "Phase 03 — Current Run",
            "The phase running now: two puzzle Shorts, one arcade Short and a weekly video.",
            -13,
            14,
            "#059669",
        ),
        (
            "Phase 04 — Scale Up",
            "Next month's plan — nothing generated yet.",
            15,
            42,
            "#d97706",
        ),
    ];

    let mut phase_ids = Vec::new();
    for (i, (name, description, from, to, color)) in phase_plan.iter().enumerate() {
        let slots = match i {
            0 => vec![
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "18:00".into(),
                    days_mask: 127,
                    series_id: Some(arcade),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "22:00".into(),
                    days_mask: 127,
                    series_id: Some(arcade),
                },
            ],
            1 => vec![
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "13:00".into(),
                    days_mask: 127,
                    series_id: Some(puzzle),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "18:00".into(),
                    days_mask: 127,
                    series_id: Some(maze),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "22:00".into(),
                    days_mask: 127,
                    series_id: Some(arcade),
                },
                PhaseSlotInput {
                    content_type: "video".into(),
                    slot_time: "20:00".into(),
                    days_mask: 0b1000000, // Sundays
                    series_id: None,
                },
            ],
            2 => vec![
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "13:00".into(),
                    days_mask: 127,
                    series_id: Some(puzzle),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "18:00".into(),
                    days_mask: 127,
                    series_id: Some(puzzle),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "22:00".into(),
                    days_mask: 127,
                    series_id: Some(arcade),
                },
                PhaseSlotInput {
                    content_type: "video".into(),
                    slot_time: "20:00".into(),
                    days_mask: 0b1000000, // Sundays
                    series_id: None,
                },
            ],
            _ => vec![
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "10:00".into(),
                    days_mask: 127,
                    series_id: Some(maze),
                },
                PhaseSlotInput {
                    content_type: "short".into(),
                    slot_time: "18:00".into(),
                    days_mask: 127,
                    series_id: Some(arcade),
                },
                PhaseSlotInput {
                    content_type: "video".into(),
                    slot_time: "20:00".into(),
                    days_mask: 0b0100000, // Saturdays
                    series_id: None,
                },
            ],
        };

        let mut input = PhaseInput {
            name: (*name).into(),
            description: (*description).into(),
            start_date: fmt_date(t + Duration::days(*from)),
            end_date: fmt_date(t + Duration::days(*to)),
            shorts_per_day: 0,
            videos_per_day: 0,
            color: (*color).into(),
            notes: String::new(),
            slots,
            overrides: vec![],
        };

        // The running phase launched with a single evening upload, the way a
        // real phase often starts mid-day — this is what exception days are for.
        if i == 2 {
            input.notes = "Keep two days of buffer ready before the weekend.".into();
            input.overrides = vec![
                PhaseDayOverrideInput {
                    day: fmt_date(t + Duration::days(*from)),
                    shorts: 1,
                    videos: 0,
                    times: "22:00=short".into(),
                    note: "Launch day".into(),
                },
                PhaseDayOverrideInput {
                    day: fmt_date(t + Duration::days(7)),
                    shorts: 0,
                    videos: 0,
                    times: String::new(),
                    note: "Day off".into(),
                },
            ];
        }
        phase_ids.push(create_phase_inner(conn, &input)?);
    }

    // ------------------------------------------------------- the schedule
    // Only the finished and running phases get content; the last one is left
    // empty so "Generate" has something to demonstrate.
    for (i, phase_id) in phase_ids.iter().take(3).enumerate() {
        generate_schedule_inner(
            conn,
            &GenerateRequest {
                phase_id: *phase_id,
                from_date: None,
                to_date: None,
                skip_existing: true,
                playlist_id: Some(match i {
                    0 => arcade_pl,
                    1 => maze_pl,
                    _ => puzzle_pl,
                }),
                status: "pending".into(),
                title_prefix: String::new(),
                dry_run: false,
            },
        )?;
    }

    // Statuses tell the story: the past is live, today is ready to go up, the
    // next couple of days are already scheduled on YouTube, and a handful is
    // deliberately left unfinished or dropped.
    let today_s = fmt_date(t);
    conn.execute(
        "UPDATE content
            SET status = 'published', uploaded_at = planned_date || 'T12:00:00'
          WHERE planned_date < ?1",
        [&today_s],
    )?;
    conn.execute(
        "UPDATE content SET status = 'ready' WHERE planned_date = ?1",
        [&today_s],
    )?;
    conn.execute(
        "UPDATE content SET status = 'scheduled'
          WHERE planned_date > ?1 AND planned_date <= date(?1, '+2 days')",
        [&today_s],
    )?;
    // A couple left unfinished, to exercise Pending and Overdue.
    conn.execute(
        "UPDATE content SET status = 'pending', uploaded_at = NULL
          WHERE planned_date IN (date(?1,'-3 days'), date(?1,'-1 day'))
            AND planned_time = '22:00'",
        [&today_s],
    )?;
    // And two dropped, so the self-archiving statuses have something to show.
    conn.execute(
        "UPDATE content SET status = 'cancelled', uploaded_at = NULL
          WHERE planned_date = date(?1,'-6 days') AND planned_time = '18:00'",
        [&today_s],
    )?;
    // One archived by hand, which is a different thing from a dropped item.
    conn.execute(
        "UPDATE content SET archived = 1
          WHERE planned_date = date(?1,'-9 days') AND planned_time = '13:00'",
        [&today_s],
    )?;

    // A standalone full playthrough video, not tied to a slot.
    conn.execute(
        "INSERT INTO content (content_number, content_type, title, description, tags,
                              phase_id, playlist_id, status,
                              planned_date, planned_time, video_url, notes,
                              archived, created_at, updated_at)
         VALUES (?1, 'video', ?2, ?3, ?4, ?5, ?6, 'pending',
                 ?7, '20:00', '', 'Record the last three levels again.', 0, ?8, ?8)",
        params![
            crate::commands::content::next_number(conn, "video")?,
            "I Completed Every Level — Full Playthrough",
            "Complete playthrough covering every level from start to finish.\n\n#gaming #fullgameplay",
            "full gameplay, playthrough, gaming, all levels",
            phase_ids[2],
            full_pl,
            fmt_date(t + Duration::days(5)),
            now_iso()
        ],
    )?;

    // Fresh ideas added after generation, so each bank still has free titles.
    for (series_id, bank) in [
        (puzzle, PUZZLE_FRESH),
        (arcade, ARCADE_FRESH),
        (maze, MAZE_FRESH),
    ] {
        let owned: Vec<String> = bank.iter().map(|s| s.to_string()).collect();
        ideas += add_title_ideas_inner(conn, Some(series_id), &owned)?;
    }

    let count = |table: &str| -> Result<i64> {
        Ok(conn.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))?)
    };
    let summary = DemoSummary {
        playlists: count("playlists")?,
        series: count("series")?,
        phases: count("phases")?,
        content: count("content")?,
        title_ideas: ideas,
    };
    crate::commands::log(conn, "database", None, "seed_demo", "demo data loaded");
    Ok(summary)
}

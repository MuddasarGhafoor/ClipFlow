//! Behavioural tests for the command layer, run against an in-memory
//! database that goes through the same migrations as the real one.

use crate::commands::content::{
    create_content_batch_inner, get_content, insert_content, next_number, query_content,
    update_content_inner,
};
use crate::commands::phases::{
    create_phase_inner, get_phase, list_phases_inner, update_phase_inner,
};
use crate::commands::demo::{clear_all_inner, seed_demo_inner};
use crate::commands::schedule::generate_schedule_inner;
use crate::commands::series::{
    add_title_ideas_inner, create_series_inner, next_series_number_inner, release_ideas_for,
};
use crate::db::test_conn;
use crate::models::{
    BulkContentItem, ContentFilter, ContentInput, GenerateRequest, PhaseDayOverrideInput,
    PhaseInput, PhaseSlotInput, SeriesInput,
};

fn phase_input(name: &str, start: &str, end: &str) -> PhaseInput {
    PhaseInput {
        name: name.into(),
        description: String::new(),
        start_date: start.into(),
        end_date: end.into(),
        shorts_per_day: 3,
        videos_per_day: 0,
        color: "#6366f1".into(),
        notes: String::new(),
        slots: vec![],
        overrides: vec![],
    }
}

fn slot(content_type: &str, time: &str, days_mask: i64) -> PhaseSlotInput {
    PhaseSlotInput {
        content_type: content_type.into(),
        slot_time: time.into(),
        days_mask,
        series_id: None,
    }
}

fn generate_request(phase_id: i64) -> GenerateRequest {
    GenerateRequest {
        phase_id,
        from_date: None,
        to_date: None,
        skip_existing: true,
        playlist_id: None,
        status: "pending".into(),
        title_prefix: String::new(),
        dry_run: false,
    }
}

// ------------------------------------------------------------- phases

#[test]
fn creates_a_phase_and_derives_its_totals() {
    let mut conn = test_conn().unwrap();
    let id = create_phase_inner(&mut conn, &phase_input("Phase 01", "2026-08-03", "2026-08-18"))
        .expect("phase creation should succeed");

    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.name, "Phase 01");
    assert_eq!(phase.duration_days, 16);
    assert_eq!(phase.planned_shorts, 48);
    assert_eq!(phase.planned_videos, 0);
    assert_eq!(phase.planned_total, 48);
    assert_eq!(phase.content_total, 0);
    assert_eq!(phase.progress_percent, 0.0);
}

#[test]
fn creates_a_phase_with_upload_slots() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Phase 01", "2026-08-03", "2026-08-09");
    input.slots = vec![
        slot("short", "13:00", 127),
        slot("short", "18:00", 127),
        slot("short", "22:00", 127),
    ];
    let id = create_phase_inner(&mut conn, &input).unwrap();

    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.slots.len(), 3);
    // Slots win over shorts_per_day: 7 days x 3 slots.
    assert_eq!(phase.planned_shorts, 21);
}

#[test]
fn weekday_masks_limit_planned_counts() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Weekdays only", "2026-08-03", "2026-08-16"); // Mon..Sun x2
    input.shorts_per_day = 0;
    input.slots = vec![slot("short", "10:00", 0b0011111)]; // Mon-Fri
    let id = create_phase_inner(&mut conn, &input).unwrap();
    assert_eq!(get_phase(&conn, id).unwrap().planned_shorts, 10);
}

#[test]
fn rejects_an_inverted_date_range() {
    let mut conn = test_conn().unwrap();
    let err = create_phase_inner(&mut conn, &phase_input("Bad", "2026-08-18", "2026-08-03"))
        .unwrap_err();
    assert!(err.to_string().contains("end date"), "got: {err}");
}

#[test]
fn rejects_a_blank_phase_name() {
    let mut conn = test_conn().unwrap();
    let err =
        create_phase_inner(&mut conn, &phase_input("   ", "2026-08-03", "2026-08-18")).unwrap_err();
    assert!(err.to_string().contains("name"), "got: {err}");
}

#[test]
fn updating_a_phase_replaces_its_slots() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Phase 01", "2026-08-03", "2026-08-18");
    input.slots = vec![slot("short", "13:00", 127)];
    let id = create_phase_inner(&mut conn, &input).unwrap();

    input.slots = vec![
        slot("short", "10:00", 127),
        slot("video", "20:00", 1),
    ];
    update_phase_inner(&mut conn, id, &input).unwrap();

    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.slots.len(), 2);
    assert_eq!(phase.slots.iter().filter(|s| s.content_type == "video").count(), 1);
}

#[test]
fn listing_hides_archived_phases_by_default() {
    let mut conn = test_conn().unwrap();
    let id = create_phase_inner(&mut conn, &phase_input("A", "2026-08-03", "2026-08-18")).unwrap();
    create_phase_inner(&mut conn, &phase_input("B", "2026-08-19", "2026-09-02")).unwrap();
    conn.execute("UPDATE phases SET archived = 1 WHERE id = ?1", [id]).unwrap();

    assert_eq!(list_phases_inner(&conn, false).unwrap().len(), 1);
    assert_eq!(list_phases_inner(&conn, true).unwrap().len(), 2);
}

// ---------------------------------------------------------- templates

fn insert_template_row(conn: &rusqlite::Connection, name: &str, kind: &str, body: &str) -> i64 {
    crate::commands::templates::insert_template(
        conn,
        &crate::models::TemplateInput {
            name: name.into(),
            kind: kind.into(),
            body: body.into(),
        },
    )
    .unwrap()
}

#[test]
fn a_template_is_just_a_name_a_kind_and_a_body() {
    let conn = test_conn().unwrap();
    insert_template_row(&conn, "Barricade description", "description", "Episode {number}.");
    insert_template_row(&conn, "Gaming tags", "tags", "gaming, shorts");

    let kinds: Vec<String> = conn
        .prepare("SELECT kind FROM templates ORDER BY kind")
        .unwrap()
        .query_map([], |r| r.get(0))
        .unwrap()
        .collect::<rusqlite::Result<_>>()
        .unwrap();
    assert_eq!(kinds, ["description", "tags"]);
}

/// Titles belong to a series' own bank, so the templates table refuses them.
#[test]
fn rejects_a_template_kind_outside_description_and_tags() {
    let conn = test_conn().unwrap();
    for kind in ["title", "content"] {
        let err = crate::commands::templates::insert_template(
            &conn,
            &crate::models::TemplateInput {
                name: "Nope".into(),
                kind: kind.into(),
                body: String::new(),
            },
        )
        .unwrap_err();
        assert!(err.to_string().contains("template kind"), "{kind}: {err}");
    }
}

#[test]
fn rejects_a_blank_template_name() {
    let conn = test_conn().unwrap();
    let err = crate::commands::templates::insert_template(
        &conn,
        &crate::models::TemplateInput {
            name: "   ".into(),
            kind: "title".into(),
            body: String::new(),
        },
    )
    .unwrap_err();
    assert!(err.to_string().contains("name"), "got: {err}");
}

// ------------------------------------------------------------ content

#[test]
fn numbers_each_content_type_independently() {
    let conn = test_conn().unwrap();
    assert_eq!(next_number(&conn, "short").unwrap(), 1);

    for _ in 0..3 {
        insert_content(
            &conn,
            &ContentInput { content_type: Some("short".into()), ..Default::default() },
        )
        .unwrap();
    }
    insert_content(
        &conn,
        &ContentInput { content_type: Some("video".into()), ..Default::default() },
    )
    .unwrap();

    assert_eq!(next_number(&conn, "short").unwrap(), 4);
    assert_eq!(next_number(&conn, "video").unwrap(), 2);
}

#[test]
fn rejects_a_duplicate_content_number() {
    let conn = test_conn().unwrap();
    let base = ContentInput {
        content_type: Some("short".into()),
        content_number: Some(7),
        ..Default::default()
    };
    insert_content(&conn, &base).unwrap();
    let err = insert_content(&conn, &base).unwrap_err();
    assert!(err.to_string().contains("already exists"), "got: {err}");
}

/// Templates are a reference bank now: creating content never reaches into
/// them, so blank fields stay blank until you paste something in.
#[test]
fn creating_content_leaves_blank_fields_blank() {
    let conn = test_conn().unwrap();
    insert_template_row(&conn, "Gaming tags", "tags", "shorts, viral");
    insert_template_row(&conn, "Gaming description", "description", "Episode {number}.");
    let id = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            title: Some("My title".into()),
            ..Default::default()
        },
    )
    .unwrap();

    let item = get_content(&conn, id).unwrap();
    assert_eq!(item.description, "");
    assert_eq!(item.tags, "");
}

/// The "Done" button on the home page sends nothing but a status. This also
/// guards the UPDATE statement's column list against schema drift — it once
/// still wrote the `series` column that migration v2 dropped, which failed
/// every edit, not just this one.
#[test]
fn a_status_only_patch_leaves_every_other_field_alone() {
    let conn = test_conn().unwrap();
    let series_id = make_series(&conn, "Barricade");
    let id = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            title: Some("Keep me".into()),
            tags: Some("gaming".into()),
            planned_date: Some(Some("2026-08-03".into())),
            series_id: Some(Some(series_id)),
            status: Some("ready".into()),
            ..Default::default()
        },
    )
    .unwrap();

    let updated = update_content_inner(
        &conn,
        id,
        &ContentInput { status: Some("scheduled".into()), ..Default::default() },
    )
    .unwrap();

    assert_eq!(updated.status, "scheduled");
    assert_eq!(updated.title, "Keep me");
    assert_eq!(updated.tags, "gaming");
    assert_eq!(updated.planned_date.as_deref(), Some("2026-08-03"));
    assert_eq!(updated.series_id, Some(series_id));
    // Reaching a done status stamps the upload time once.
    assert!(updated.uploaded_at.is_some(), "uploaded_at should be stamped");
}

#[test]
fn normalises_and_deduplicates_tags() {
    let conn = test_conn().unwrap();
    let id = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            tags: Some("  gaming , Gaming,shorts ,, gaming".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(get_content(&conn, id).unwrap().tags, "gaming, shorts");
}

#[test]
fn filters_content_by_status_type_and_date() {
    let conn = test_conn().unwrap();
    insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            status: Some("ready".into()),
            planned_date: Some(Some("2026-08-05".into())),
            ..Default::default()
        },
    )
    .unwrap();
    insert_content(
        &conn,
        &ContentInput {
            content_type: Some("video".into()),
            status: Some("pending".into()),
            planned_date: Some(Some("2026-08-20".into())),
            ..Default::default()
        },
    )
    .unwrap();

    let by_type = query_content(
        &conn,
        &ContentFilter { content_type: Some("short".into()), ..Default::default() },
    )
    .unwrap();
    assert_eq!(by_type.total, 1);

    let by_status = query_content(
        &conn,
        &ContentFilter { statuses: Some(vec!["ready".into()]), ..Default::default() },
    )
    .unwrap();
    assert_eq!(by_status.total, 1);

    let by_date = query_content(
        &conn,
        &ContentFilter {
            date_from: Some("2026-08-10".into()),
            date_to: Some("2026-08-31".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(by_date.total, 1);
    assert_eq!(by_date.items[0].content_type, "video");
}

#[test]
fn searches_across_title_tags_and_number() {
    let conn = test_conn().unwrap();
    insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            title: Some("Wait For the Ending...".into()),
            tags: Some("barricade, gaming".into()),
            ..Default::default()
        },
    )
    .unwrap();

    for term in ["Ending", "barricade", "1"] {
        let found = query_content(
            &conn,
            &ContentFilter { search: Some(term.into()), ..Default::default() },
        )
        .unwrap();
        assert_eq!(found.total, 1, "search term {term:?} found nothing");
    }
}

// ------------------------------------------------- bulk create (phases)

fn bulk_item(series_id: Option<i64>, date: &str, time: &str, title: &str) -> BulkContentItem {
    BulkContentItem {
        content_type: "short".into(),
        phase_id: None,
        planned_date: Some(date.into()),
        planned_time: Some(time.into()),
        title: title.into(),
        description: "Shared description".into(),
        tags: "gaming, shorts".into(),
        status: "ready".into(),
        series_id,
        playlist_id: None,
        title_idea_id: None,
    }
}

/// Filling a phase's slots in one pass numbers each item exactly as creating
/// them one at a time would, and each row keeps its own series and status.
#[test]
fn a_batch_numbers_and_places_every_item_it_creates() {
    let mut conn = test_conn().unwrap();
    let puzzle = create_series_inner(
        &conn,
        &SeriesInput {
            name: "Puzzle Quest".into(),
            number_label: String::new(),
            description: String::new(),
            color: "#000".into(),
        },
    )
    .unwrap();
    let arcade = create_series_inner(
        &conn,
        &SeriesInput {
            name: "Arcade Rush".into(),
            number_label: String::new(),
            description: String::new(),
            color: "#000".into(),
        },
    )
    .unwrap();

    let phase_id =
        create_phase_inner(&mut conn, &phase_input("Phase 01", "2026-08-03", "2026-08-04")).unwrap();

    let mut items = vec![
        bulk_item(Some(puzzle), "2026-08-03", "13:00", "First one"),
        bulk_item(Some(puzzle), "2026-08-03", "18:00", "Second one"),
        bulk_item(Some(arcade), "2026-08-04", "13:00", "Arcade one"),
    ];
    items[2].status = "pending".into();
    for item in &mut items {
        item.phase_id = Some(phase_id);
    }

    assert_eq!(create_content_batch_inner(&mut conn, &items).unwrap(), 3);

    let created = query_content(&conn, &ContentFilter::default()).unwrap().items;
    assert_eq!(created.len(), 3);
    // Each type numbers itself contiguously across the whole batch.
    let mut numbers: Vec<i64> = created.iter().map(|c| c.content_number).collect();
    numbers.sort();
    assert_eq!(numbers, vec![1, 2, 3]);

    // Series numbering restarts per series, and the rows keep their own status.
    let puzzle_items: Vec<_> = created.iter().filter(|c| c.series_id == Some(puzzle)).collect();
    assert_eq!(puzzle_items.len(), 2);
    let mut puzzle_numbers: Vec<i64> =
        puzzle_items.iter().filter_map(|c| c.series_number).collect();
    puzzle_numbers.sort();
    assert_eq!(puzzle_numbers, vec![1, 2]);

    let arcade_item = created.iter().find(|c| c.series_id == Some(arcade)).unwrap();
    assert_eq!(arcade_item.series_number, Some(1));
    assert_eq!(arcade_item.status, "pending");
    assert!(created.iter().all(|c| c.phase_id == Some(phase_id)));
    assert!(created.iter().all(|c| c.tags == "gaming, shorts"));

    // Position within the phase is counted in date order, not stored.
    let first = created
        .iter()
        .find(|c| c.planned_date.as_deref() == Some("2026-08-03") && c.planned_time.as_deref() == Some("13:00"))
        .unwrap();
    assert_eq!(first.phase_number, Some(1));
}

/// A row left blank still gets a name, and a row that claims a title idea
/// spends it — the same rules a single create follows.
#[test]
fn a_batch_names_blank_rows_and_spends_the_titles_it_claims() {
    let mut conn = test_conn().unwrap();
    let series = create_series_inner(
        &conn,
        &SeriesInput {
            name: "Maze Masters".into(),
            number_label: String::new(),
            description: String::new(),
            color: "#000".into(),
        },
    )
    .unwrap();
    add_title_ideas_inner(&conn, Some(series), &["Left Or Right?".to_string()]).unwrap();
    let idea_id: i64 = conn
        .query_row("SELECT id FROM title_ideas LIMIT 1", [], |r| r.get(0))
        .unwrap();

    let mut claimed = bulk_item(Some(series), "2026-08-03", "13:00", "");
    claimed.title_idea_id = Some(idea_id);
    let blank_with_series = bulk_item(Some(series), "2026-08-03", "18:00", "");
    let blank_without = bulk_item(None, "2026-08-03", "22:00", "");

    create_content_batch_inner(&mut conn, &[claimed, blank_with_series, blank_without]).unwrap();

    let items = query_content(&conn, &ContentFilter::default()).unwrap().items;
    let titles: Vec<&str> = items.iter().map(|c| c.title.as_str()).collect();
    assert!(titles.contains(&"Left Or Right?"));
    assert!(titles.iter().any(|t| t.starts_with("Maze Masters #")));
    assert!(titles.iter().any(|t| t.starts_with("Short #")));

    // The claimed idea is spent and points at the item that took it.
    let used: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM title_ideas WHERE used_at IS NOT NULL AND used_by_content_id IS NOT NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(used, 1);
}

// ------------------------------------------------------ phase statuses

/// A phase never carries a status of its own: today's date decides, whatever
/// the stored column happens to say.
#[test]
fn phase_status_follows_the_dates_not_the_stored_column() {
    let mut conn = test_conn().unwrap();
    let today = crate::util::today();
    let day = |offset: i64| crate::util::fmt_date(today + chrono::Duration::days(offset));

    let past = create_phase_inner(&mut conn, &phase_input("Past", &day(-20), &day(-10))).unwrap();
    let now = create_phase_inner(&mut conn, &phase_input("Now", &day(-2), &day(5))).unwrap();
    let ahead = create_phase_inner(&mut conn, &phase_input("Ahead", &day(10), &day(20))).unwrap();

    assert_eq!(get_phase(&conn, past).unwrap().status, "completed");
    assert_eq!(get_phase(&conn, now).unwrap().status, "active");
    assert_eq!(get_phase(&conn, ahead).unwrap().status, "upcoming");

    // Even a row edited behind the app's back reports what its dates say.
    conn.execute("UPDATE phases SET status = 'paused'", []).unwrap();
    assert_eq!(get_phase(&conn, now).unwrap().status, "active");
    assert_eq!(
        list_phases_inner(&conn, true)
            .unwrap()
            .iter()
            .filter(|p| p.status == "active")
            .count(),
        1
    );
}

// --------------------------------------------------------- demo data

/// A generator rather than a test: writes `samples/clipflow-demo-backup.db`
/// so the restore flow can be tried without inventing data by hand. It lives
/// outside `public/` so it is never bundled into a build, and is `#[ignore]`d
/// so ordinary test runs never touch the working tree.
///
///     cargo test --lib -- --ignored generate_demo_backup
#[test]
#[ignore]
fn generate_demo_backup() {
    let out = std::path::Path::new("../samples/clipflow-demo-backup.db");
    let scratch = std::path::Path::new("target/demo-seed.db");
    for path in [out, scratch] {
        let _ = std::fs::remove_file(path);
        for suffix in ["-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{suffix}", path.to_string_lossy()));
        }
    }

    let db = crate::db::Db::closed().expect("database handle");
    db.attach("scratch", scratch).expect("open scratch database");
    let summary = {
        let mut guard = db.conn.lock().unwrap();
        let summary = seed_demo_inner(&mut guard, true).expect("seed demo data");
        // VACUUM INTO gives a single tidy file, exactly like a real backup.
        guard
            .execute("VACUUM INTO ?1", [out.to_string_lossy().to_string()])
            .expect("write backup");
        summary
    };
    drop(db);
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", scratch.to_string_lossy()));
    }

    assert!(out.exists(), "backup file was not written");
    println!(
        "wrote {} — {} content items, {} phases, {} series, {} playlists",
        out.display(),
        summary.content,
        summary.phases,
        summary.series,
        summary.playlists
    );
}

#[test]
fn the_demo_dataset_is_coherent() {
    let mut conn = test_conn().unwrap();
    let summary = seed_demo_inner(&mut conn, true).unwrap();

    assert_eq!(summary.playlists, 4);
    assert_eq!(summary.series, 3);
    assert_eq!(summary.phases, 4);
    assert!(summary.content > 100, "expected a full schedule, got {}", summary.content);
    assert!(summary.title_ideas > 25);

    // Statuses are derived from the dates, so exactly one phase holds today
    // and the one still ahead is left empty for Generate to fill.
    let phases = list_phases_inner(&conn, true).unwrap();
    let active: Vec<_> = phases.iter().filter(|p| p.status == "active").collect();
    assert_eq!(active.len(), 1);
    assert!(active[0].content_total > 0);
    assert!(active[0].progress_percent > 0.0);

    let upcoming: Vec<_> = phases.iter().filter(|p| p.status == "upcoming").collect();
    assert_eq!(upcoming.len(), 1);
    assert_eq!(upcoming[0].content_total, 0);
    assert!(upcoming[0].planned_total > 0);
    assert_eq!(phases.iter().filter(|p| p.status == "completed").count(), 2);

    // Today has something to show, and the past is published.
    let today = crate::util::today_str();
    let todays = query_content(
        &conn,
        &ContentFilter {
            date_from: Some(today.clone()),
            date_to: Some(today.clone()),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(todays.total > 0, "Today view would be empty");

    let published = query_content(
        &conn,
        &ContentFilter { statuses: Some(vec!["published".into()]), ..Default::default() },
    )
    .unwrap();
    assert!(published.total > 0);

    // Every status is represented, and something is archived by hand — the
    // Content tab's default view and its "Show archived" box both have
    // something to say.
    for status in crate::commands::ALL_STATUSES {
        let found = query_content(
            &conn,
            &ContentFilter {
                statuses: Some(vec![status.into()]),
                include_archived: true,
                ..Default::default()
            },
        )
        .unwrap();
        assert!(found.total > 0, "no demo content is {status}");
    }
    let archived = query_content(
        &conn,
        &ContentFilter { only_archived: true, ..Default::default() },
    )
    .unwrap();
    assert!(archived.total > 0, "nothing is archived by hand");

    // Every series keeps free titles, so the bank picker is never empty.
    for series in crate::commands::series::list_series_inner(&conn, true).unwrap() {
        assert!(
            series.ideas_unused > 0,
            "{} has no free titles left",
            series.name
        );
    }

    // Series items carry their own numbering and labels.
    let all = query_content(&conn, &ContentFilter { limit: Some(5000), ..Default::default() })
        .unwrap()
        .items;
    let with_series: Vec<_> = all.iter().filter(|c| c.series_id.is_some()).collect();
    assert!(with_series.len() > 40);
    assert!(with_series.iter().all(|c| c.series_number.is_some()));
    assert!(with_series
        .iter()
        .any(|c| c.series_label.as_deref() == Some("Puzzle Quest #001")));

    // Seeding again from scratch must not double up.
    let second = seed_demo_inner(&mut conn, true).unwrap();
    assert_eq!(second.playlists, 4);
    assert_eq!(second.series, 3);
}

/// A fresh install ships no templates at all — the bank starts empty and
/// stays that way until you write one.
#[test]
fn a_fresh_database_has_an_empty_template_bank() {
    let conn = test_conn().unwrap();
    let n: i64 = conn
        .query_row("SELECT COUNT(*) FROM templates", [], |r| r.get(0))
        .unwrap();
    assert_eq!(n, 0);
}

#[test]
fn clearing_removes_every_user_row_but_keeps_settings() {
    let mut conn = test_conn().unwrap();
    seed_demo_inner(&mut conn, true).unwrap();
    clear_all_inner(&conn).unwrap();

    for table in ["content", "phases", "series", "playlists", "title_ideas"] {
        let n: i64 = conn
            .query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0, "{table} should be empty");
    }
    let settings: i64 = conn
        .query_row("SELECT COUNT(*) FROM settings", [], |r| r.get(0))
        .unwrap();
    assert!(settings > 0, "settings should survive a clear");
}

// ------------------------------------------------- series & title bank

fn make_series(conn: &rusqlite::Connection, name: &str) -> i64 {
    create_series_inner(
        conn,
        &SeriesInput {
            name: name.into(),
            number_label: name.into(),
            description: String::new(),
            color: "#8b5cf6".into(),
        },
    )
    .unwrap()
}

#[test]
fn each_series_numbers_its_own_items() {
    let conn = test_conn().unwrap();
    let barricade = make_series(&conn, "Barricade");
    let maze = make_series(&conn, "Color Maze");

    for _ in 0..3 {
        insert_content(
            &conn,
            &ContentInput {
                content_type: Some("short".into()),
                series_id: Some(Some(barricade)),
                ..Default::default()
            },
        )
        .unwrap();
    }
    let maze_id = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            series_id: Some(Some(maze)),
            ..Default::default()
        },
    )
    .unwrap();

    assert_eq!(next_series_number_inner(&conn, barricade).unwrap(), 4);
    assert_eq!(next_series_number_inner(&conn, maze).unwrap(), 2);
    // Both series start at 1 even though the global short counter is at 5.
    assert_eq!(get_content(&conn, maze_id).unwrap().series_number, Some(1));
    assert_eq!(next_number(&conn, "short").unwrap(), 5);
}

#[test]
fn builds_the_series_label_used_in_descriptions() {
    let conn = test_conn().unwrap();
    let id = make_series(&conn, "Barricade");
    let content = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            series_id: Some(Some(id)),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        get_content(&conn, content).unwrap().series_label.as_deref(),
        Some("Barricade #001")
    );
}

#[test]
fn rejects_a_duplicate_series_name() {
    let conn = test_conn().unwrap();
    make_series(&conn, "Barricade");
    let err = create_series_inner(
        &conn,
        &SeriesInput {
            name: "barricade".into(),
            number_label: String::new(),
            description: String::new(),
            color: "#8b5cf6".into(),
        },
    )
    .unwrap_err();
    assert!(err.to_string().contains("already exists"), "got: {err}");
}

#[test]
fn adding_title_ideas_skips_duplicates_and_blanks() {
    let conn = test_conn().unwrap();
    let id = make_series(&conn, "Barricade");
    let added = add_title_ideas_inner(
        &conn,
        Some(id),
        &[
            "Wait For The Last Move...".into(),
            "  ".into(),
            "wait for the last move...".into(),
            "Don't Blink".into(),
        ],
    )
    .unwrap();
    assert_eq!(added, 2);
}

#[test]
fn taking_an_idea_marks_it_used_and_deleting_frees_it() {
    let conn = test_conn().unwrap();
    let series_id = make_series(&conn, "Barricade");
    add_title_ideas_inner(&conn, Some(series_id), &["One Move Changes Everything".into()])
        .unwrap();
    let idea_id: i64 = conn
        .query_row("SELECT id FROM title_ideas LIMIT 1", [], |r| r.get(0))
        .unwrap();

    let content_id = insert_content(
        &conn,
        &ContentInput {
            content_type: Some("short".into()),
            series_id: Some(Some(series_id)),
            title_idea_id: Some(idea_id),
            ..Default::default()
        },
    )
    .unwrap();

    let item = get_content(&conn, content_id).unwrap();
    assert_eq!(item.title, "One Move Changes Everything");
    let used: Option<String> = conn
        .query_row("SELECT used_at FROM title_ideas WHERE id = ?1", [idea_id], |r| r.get(0))
        .unwrap();
    assert!(used.is_some(), "idea should be marked used");

    release_ideas_for(&conn, &[content_id]).unwrap();
    let used_after: Option<String> = conn
        .query_row("SELECT used_at FROM title_ideas WHERE id = ?1", [idea_id], |r| r.get(0))
        .unwrap();
    assert!(used_after.is_none(), "idea should be back in the bank");
}

// ----------------------------------------------------------- schedule

#[test]
fn generates_one_entry_per_slot_per_day() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Phase 01", "2026-08-03", "2026-08-05"); // 3 days
    input.shorts_per_day = 0;
    input.slots = vec![
        slot("short", "13:00", 127),
        slot("short", "18:00", 127),
        slot("short", "22:00", 127),
    ];
    let id = create_phase_inner(&mut conn, &input).unwrap();

    let result = generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();
    assert_eq!(result.created, 9);

    let all = query_content(&conn, &ContentFilter::default()).unwrap();
    assert_eq!(all.total, 9);
    assert_eq!(all.items[0].planned_date.as_deref(), Some("2026-08-03"));
    assert_eq!(all.items[0].planned_time.as_deref(), Some("13:00"));
    // Numbers are contiguous.
    let mut numbers: Vec<i64> = all.items.iter().map(|c| c.content_number).collect();
    numbers.sort_unstable();
    assert_eq!(numbers, (1..=9).collect::<Vec<_>>());
}

#[test]
fn a_dry_run_writes_nothing() {
    let mut conn = test_conn().unwrap();
    let id = create_phase_inner(&mut conn, &phase_input("P", "2026-08-03", "2026-08-04")).unwrap();

    let mut request = generate_request(id);
    request.dry_run = true;
    let result = generate_schedule_inner(&mut conn, &request).unwrap();

    assert_eq!(result.created, 6);
    assert_eq!(result.items.len(), 6);
    assert_eq!(query_content(&conn, &ContentFilter::default()).unwrap().total, 0);
}

#[test]
fn regenerating_skips_days_that_already_have_content() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("P", "2026-08-03", "2026-08-04");
    input.shorts_per_day = 2;
    let id = create_phase_inner(&mut conn, &input).unwrap();

    let first = generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();
    assert_eq!(first.created, 4);

    let second = generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();
    assert_eq!(second.created, 0);
    assert_eq!(second.skipped, 4);
    assert_eq!(query_content(&conn, &ContentFilter::default()).unwrap().total, 4);
}

#[test]
fn a_narrower_window_only_generates_inside_the_phase() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("P", "2026-08-03", "2026-08-31");
    input.shorts_per_day = 1;
    let id = create_phase_inner(&mut conn, &input).unwrap();

    let mut request = generate_request(id);
    request.from_date = Some("2026-07-01".into()); // clamped to the phase start
    request.to_date = Some("2026-08-05".into());
    let result = generate_schedule_inner(&mut conn, &request).unwrap();

    assert_eq!(result.created, 3); // Aug 3, 4, 5
}

#[test]
fn a_window_outside_the_phase_is_an_error() {
    let mut conn = test_conn().unwrap();
    let id = create_phase_inner(&mut conn, &phase_input("P", "2026-08-03", "2026-08-18")).unwrap();

    let mut request = generate_request(id);
    request.from_date = Some("2026-09-01".into());
    request.to_date = Some("2026-09-10".into());
    assert!(generate_schedule_inner(&mut conn, &request).is_err());
}

#[test]
fn generation_follows_the_series_in_each_upload_slot() {
    let mut conn = test_conn().unwrap();
    let barricade = make_series(&conn, "Barricade");
    let maze = make_series(&conn, "Color Maze");

    // Mirrors a Phase 02 style grid: 1PM + 6PM Color Maze, 10PM Barricade.
    let mut input = phase_input("Phase 02", "2026-08-19", "2026-08-20");
    input.shorts_per_day = 0;
    input.slots = vec![
        PhaseSlotInput { series_id: Some(maze), ..slot("short", "13:00", 127) },
        PhaseSlotInput { series_id: Some(maze), ..slot("short", "18:00", 127) },
        PhaseSlotInput { series_id: Some(barricade), ..slot("short", "22:00", 127) },
    ];
    let phase_id = create_phase_inner(&mut conn, &input).unwrap();

    let result = generate_schedule_inner(&mut conn, &generate_request(phase_id)).unwrap();
    assert_eq!(result.created, 6);

    let all = query_content(&conn, &ContentFilter::default()).unwrap().items;
    let maze_items: Vec<_> = all.iter().filter(|c| c.series_id == Some(maze)).collect();
    let barricade_items: Vec<_> =
        all.iter().filter(|c| c.series_id == Some(barricade)).collect();
    assert_eq!(maze_items.len(), 4);
    assert_eq!(barricade_items.len(), 2);

    // Each series numbers itself from 1, independently of the other.
    let mut maze_numbers: Vec<i64> = maze_items.iter().filter_map(|c| c.series_number).collect();
    maze_numbers.sort_unstable();
    assert_eq!(maze_numbers, vec![1, 2, 3, 4]);

    let mut barricade_numbers: Vec<i64> =
        barricade_items.iter().filter_map(|c| c.series_number).collect();
    barricade_numbers.sort_unstable();
    assert_eq!(barricade_numbers, vec![1, 2]);

    // The 10PM slot is always the Barricade one.
    assert!(barricade_items
        .iter()
        .all(|c| c.planned_time.as_deref() == Some("22:00")));
    assert_eq!(barricade_items[0].series_label.as_deref(), Some("Barricade #001"));
}

#[test]
fn generation_draws_titles_from_the_series_title_bank() {
    let mut conn = test_conn().unwrap();
    let series_id = make_series(&conn, "Barricade");
    add_title_ideas_inner(
        &conn,
        Some(series_id),
        &["One Move Changes Everything".into(), "Don't Blink".into()],
    )
    .unwrap();

    let mut input = phase_input("P", "2026-08-03", "2026-08-04");
    input.shorts_per_day = 0;
    input.slots = vec![PhaseSlotInput {
        series_id: Some(series_id),
        ..slot("short", "22:00", 127)
    }];
    let phase_id = create_phase_inner(&mut conn, &input).unwrap();

    let preview = generate_schedule_inner(
        &mut conn,
        &GenerateRequest { dry_run: true, ..generate_request(phase_id) },
    )
    .unwrap();
    // A dry run shows the real titles without consuming them.
    assert_eq!(preview.items[0].title, "One Move Changes Everything");
    assert_eq!(preview.items[1].title, "Don't Blink");
    let still_free: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM title_ideas WHERE used_at IS NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(still_free, 2);

    generate_schedule_inner(&mut conn, &generate_request(phase_id)).unwrap();
    let consumed: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM title_ideas WHERE used_at IS NOT NULL",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(consumed, 2, "both ideas should now be claimed");
}

#[test]
fn generation_falls_back_to_the_series_label_when_the_bank_runs_dry() {
    let mut conn = test_conn().unwrap();
    let series_id = make_series(&conn, "Barricade");
    add_title_ideas_inner(&conn, Some(series_id), &["Only One Idea".into()]).unwrap();

    let mut input = phase_input("P", "2026-08-03", "2026-08-05");
    input.shorts_per_day = 0;
    input.slots = vec![PhaseSlotInput {
        series_id: Some(series_id),
        ..slot("short", "22:00", 127)
    }];
    let phase_id = create_phase_inner(&mut conn, &input).unwrap();

    let result = generate_schedule_inner(&mut conn, &generate_request(phase_id)).unwrap();
    assert_eq!(result.items[0].title, "Only One Idea");
    assert_eq!(result.items[1].title, "Barricade #002");
    assert_eq!(result.items[2].title, "Barricade #003");
}

/// Phase 01 as actually planned: 3 Aug launches with a single 22:00 upload,
/// then 15 full days of three. 1 + 45 = 46, not 16 x 3 = 48.
#[test]
fn a_launch_day_exception_gives_the_real_phase_total() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Phase 01", "2026-08-03", "2026-08-18");
    input.shorts_per_day = 0;
    input.slots = vec![
        slot("short", "13:00", 127),
        slot("short", "18:00", 127),
        slot("short", "22:00", 127),
    ];
    input.overrides = vec![PhaseDayOverrideInput {
        day: "2026-08-03".into(),
        shorts: 1,
        videos: 0,
        times: "22:00".into(),
        note: "Launch day".into(),
    }];
    let id = create_phase_inner(&mut conn, &input).unwrap();

    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.duration_days, 16);
    assert_eq!(phase.planned_shorts, 46);
    assert_eq!(phase.overrides.len(), 1);

    // Generation must produce exactly the planned number, not one more.
    let result = generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();
    assert_eq!(result.created, 46);

    let third = query_content(
        &conn,
        &ContentFilter {
            date_from: Some("2026-08-03".into()),
            date_to: Some("2026-08-03".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(third.total, 1, "launch day should hold a single upload");
    assert_eq!(third.items[0].planned_time.as_deref(), Some("22:00"));
}

/// The upload grid writes an exception per day it changes. A day with every
/// circle cleared publishes nothing; a day can also gain a one-off upload of
/// a type the phase never otherwise makes.
#[test]
fn an_exception_day_can_be_emptied_or_given_an_extra_upload() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("Phase 01", "2026-08-25", "2026-08-27");
    input.shorts_per_day = 0;
    input.slots = vec![slot("short", "13:00", 127), slot("short", "18:00", 127)];
    input.overrides = vec![
        // Every circle cleared.
        PhaseDayOverrideInput {
            day: "2026-08-26".into(),
            shorts: 0,
            videos: 0,
            times: String::new(),
            note: "Day off".into(),
        },
        // Both kept, plus a video at an hour the phase never uses.
        PhaseDayOverrideInput {
            day: "2026-08-27".into(),
            shorts: 2,
            videos: 1,
            times: "10:00=video, 13:00=short, 18:00=short".into(),
            note: "Bonus video".into(),
        },
    ];
    let id = create_phase_inner(&mut conn, &input).unwrap();

    // 2 + 0 + 3 across the three days.
    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.planned_total, 5);
    assert_eq!(phase.planned_videos, 1, "the extra upload must count as a video");

    let result = generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();
    assert_eq!(result.created, 5);

    let day_off = query_content(
        &conn,
        &ContentFilter {
            date_from: Some("2026-08-26".into()),
            date_to: Some("2026-08-26".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(day_off.total, 0, "a cleared day publishes nothing");

    let bonus = query_content(
        &conn,
        &ContentFilter {
            date_from: Some("2026-08-27".into()),
            date_to: Some("2026-08-27".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(bonus.total, 3);
    let ten = bonus
        .items
        .iter()
        .find(|c| c.planned_time.as_deref() == Some("10:00"))
        .expect("the 10:00 upload should exist");
    assert_eq!(ten.content_type, "video");
}

/// The number on the Phases page must always equal what generation creates,
/// whatever mix of slots, weekday masks and exception days is in play.
#[test]
fn planned_totals_always_match_generation() {
    let cases: Vec<(&str, &str, i64, Vec<PhaseSlotInput>, Vec<PhaseDayOverrideInput>)> = vec![
        ("2026-08-03", "2026-08-09", 2, vec![], vec![]),
        (
            "2026-08-03",
            "2026-08-16",
            0,
            vec![slot("short", "10:00", 0b0011111), slot("video", "20:00", 0b1000000)],
            vec![],
        ),
        (
            "2026-08-03",
            "2026-08-10",
            0,
            vec![slot("short", "13:00", 127), slot("short", "22:00", 127)],
            vec![
                PhaseDayOverrideInput {
                    day: "2026-08-03".into(),
                    shorts: 1,
                    videos: 0,
                    times: "22:00".into(),
                    note: String::new(),
                },
                // A day off entirely.
                PhaseDayOverrideInput {
                    day: "2026-08-07".into(),
                    shorts: 0,
                    videos: 0,
                    times: String::new(),
                    note: "Break".into(),
                },
            ],
        ),
    ];

    for (start, end, per_day, slots, overrides) in cases {
        let mut conn = test_conn().unwrap();
        let mut input = phase_input("P", start, end);
        input.shorts_per_day = per_day;
        input.videos_per_day = 0;
        input.slots = slots;
        input.overrides = overrides;
        let id = create_phase_inner(&mut conn, &input).unwrap();

        let planned = get_phase(&conn, id).unwrap().planned_total;
        let created = generate_schedule_inner(&mut conn, &generate_request(id))
            .unwrap()
            .created;
        assert_eq!(planned, created, "phase {start}..{end} planned/created drift");
    }
}

#[test]
fn phase_progress_tracks_uploaded_content() {
    let mut conn = test_conn().unwrap();
    let mut input = phase_input("P", "2026-08-03", "2026-08-04");
    input.shorts_per_day = 2;
    let id = create_phase_inner(&mut conn, &input).unwrap();
    generate_schedule_inner(&mut conn, &generate_request(id)).unwrap();

    conn.execute(
        "UPDATE content SET status = 'published' WHERE planned_date = '2026-08-03'",
        [],
    )
    .unwrap();

    let phase = get_phase(&conn, id).unwrap();
    assert_eq!(phase.planned_total, 4);
    assert_eq!(phase.content_done, 2);
    assert_eq!(phase.progress_percent, 50.0);
}

/// The first launch after channels arrived must not lose the single database
/// this app used to keep. It becomes a channel; the original is kept aside.
#[test]
fn adopting_the_old_database_keeps_every_row() {
    let root = std::env::temp_dir().join(format!(
        "clipflow-adopt-{}",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    std::fs::create_dir_all(&root).unwrap();

    // A legacy database with one recognisable phase in it.
    let legacy = root.join("clipflow.db");
    {
        let mut conn = crate::db::open_connection(&legacy).unwrap();
        create_phase_inner(&mut conn, &phase_input("Before channels", "2026-08-01", "2026-08-05"))
            .unwrap();
    }

    let channels = crate::channels::Channels::new(root.clone());
    let registry = crate::channels::adopt_existing(&channels).unwrap();

    assert_eq!(registry.channels.len(), 1, "one channel is created");
    let id = registry.channels[0].id.clone();
    assert_eq!(registry.last_opened.as_deref(), Some(id.as_str()));
    assert!(!legacy.exists(), "the original is moved out of the way");
    assert!(
        root.join("clipflow-pre-channels.db").exists(),
        "the original is kept as a safety net"
    );

    let conn = crate::db::open_connection(&channels.db_path(&id)).unwrap();
    let name: String = conn
        .query_row("SELECT name FROM phases", [], |r| r.get(0))
        .unwrap();
    assert_eq!(name, "Before channels", "the data came across");
    drop(conn);

    // A second launch must not adopt anything again.
    let again = channels.read().unwrap();
    assert_eq!(again.channels.len(), 1);

    let _ = std::fs::remove_dir_all(&root);
}

/// No channel open means no command may touch a database.
#[test]
fn a_closed_handle_refuses_to_hand_out_a_connection() {
    let db = crate::db::Db::closed().unwrap();
    assert!(!db.is_open(), "nothing is open until a channel is picked");
}

// ------------------------------------------------------------- backups

/// A folder of its own per test, and an open channel inside it.
fn open_channel(tag: &str) -> (std::path::PathBuf, crate::db::Db) {
    let root = std::env::temp_dir().join(format!("clipflow-{tag}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&root).unwrap();
    let db = crate::db::Db::closed().unwrap();
    db.attach("ch-one", &root.join("clipflow.db")).unwrap();
    (root, db)
}

fn phase_names(db: &crate::db::Db) -> Vec<String> {
    list_phases_inner(&db.conn.lock().unwrap(), true)
        .unwrap()
        .into_iter()
        .map(|p| p.name)
        .collect()
}

#[test]
fn cleaning_up_old_backups_leaves_other_files_alone() {
    use crate::commands::backup::{is_backup_name, prune};
    assert!(is_backup_name("clipflow-20260818-153000.db"));
    assert!(is_backup_name("clipflow-20260818-153000-auto.db"));
    for other in ["photos.db", "clipflow.db", "clipflow-demo-backup.db", "clipflow-20260818-153000.txt"] {
        assert!(!is_backup_name(other), "{other}");
    }

    let (root, _db) = open_channel("prune");
    let dir = root.join("mine");
    std::fs::create_dir_all(&dir).unwrap();
    for name in [
        "photos.db",
        "clipflow-20260101-000000.db",
        "clipflow-20260102-000000-auto.db",
        "clipflow-20260103-000000.db",
    ] {
        std::fs::write(dir.join(name), "x").unwrap();
    }
    prune(&dir, 1).unwrap();
    assert!(dir.join("photos.db").exists(), "someone else's file survives");
    assert!(dir.join("clipflow-20260103-000000.db").exists());
    assert!(!dir.join("clipflow-20260102-000000-auto.db").exists());
    assert!(!dir.join("clipflow-20260101-000000.db").exists());
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn channels_sharing_a_backup_folder_stay_apart() {
    use crate::commands::backup::{create_backup_inner, delete_backup_inner};
    use crate::commands::settings::put_value;
    let (root, one) = open_channel("shared");
    let two = crate::db::Db::closed().unwrap();
    two.attach("ch-two", &root.join("two.db")).unwrap();
    let shared = root.join("shared").to_string_lossy().to_string();
    for db in [&one, &two] {
        let conn = db.conn.lock().unwrap();
        put_value(&conn, "backup_dir", &shared).unwrap();
        put_value(&conn, "auto_backup_keep", "1").unwrap();
    }
    let a = create_backup_inner(&one, Some("a".into())).unwrap();
    let b = create_backup_inner(&two, Some("b".into())).unwrap();
    assert!(std::path::Path::new(&a.path).exists());
    assert!(std::path::Path::new(&b.path).exists());

    assert!(delete_backup_inner(&one, &b.path).is_err(), "not this channel's");
    assert!(delete_backup_inner(&one, &root.join("two.db").to_string_lossy()).is_err());
    delete_backup_inner(&one, &a.path).unwrap();
    assert!(!std::path::Path::new(&a.path).exists());
    drop((one, two));
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn restoring_swaps_the_data_and_keeps_a_way_back() {
    use crate::commands::backup::{create_backup_inner, restore_backup_inner};
    use crate::commands::settings::{get_value, put_value};
    let (root, db) = open_channel("restore");
    create_phase_inner(
        &mut db.conn.lock().unwrap(),
        &phase_input("Old", "2026-08-01", "2026-08-02"),
    )
    .unwrap();
    let backup = create_backup_inner(&db, None).unwrap();
    create_phase_inner(
        &mut db.conn.lock().unwrap(),
        &phase_input("New", "2026-08-03", "2026-08-04"),
    )
    .unwrap();
    put_value(&db.conn.lock().unwrap(), "password_hash", "salt$hash").unwrap();

    let safety = restore_backup_inner(&db, std::path::Path::new(&backup.path)).unwrap();
    assert_eq!(phase_names(&db), ["Old"]);
    assert_eq!(
        get_value(&db.conn.lock().unwrap(), "password_hash").unwrap().as_deref(),
        Some("salt$hash"),
        "restoring must not take the lock off"
    );
    restore_backup_inner(&db, std::path::Path::new(&safety)).unwrap();
    assert_eq!(phase_names(&db), ["Old", "New"]);
    drop(db);
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn restoring_a_wrong_file_changes_nothing() {
    use crate::commands::backup::restore_backup_inner;
    let (root, db) = open_channel("wrong");
    create_phase_inner(
        &mut db.conn.lock().unwrap(),
        &phase_input("Mine", "2026-08-01", "2026-08-02"),
    )
    .unwrap();

    let text = root.join("text.db");
    std::fs::write(&text, "this is not a database at all, not even close").unwrap();
    let foreign = root.join("foreign.db");
    rusqlite::Connection::open(&foreign)
        .unwrap()
        .execute_batch("CREATE TABLE photos (id INTEGER); PRAGMA user_version = 3;")
        .unwrap();
    let newer = root.join("newer.db");
    {
        let conn = crate::db::open_connection(&newer).unwrap();
        conn.pragma_update(None, "user_version", 999i64).unwrap();
    }
    for file in [&text, &foreign, &newer, &root.join("missing.db")] {
        assert!(restore_backup_inner(&db, file).is_err(), "{}", file.display());
        assert_eq!(phase_names(&db), ["Mine"]);
    }
    assert!(!root.join("clipflow.restoring").exists());
    drop(db);
    let _ = std::fs::remove_dir_all(&root);
}

// ----------------------------------------------------- clear generated

#[test]
fn clearing_a_generated_plan_keeps_edited_and_hand_made_items() {
    use crate::commands::schedule::clear_generated_inner;
    let mut conn = test_conn().unwrap();
    let phase = create_phase_inner(&mut conn, &phase_input("P", "2026-08-01", "2026-08-02")).unwrap();
    generate_schedule_inner(&mut conn, &generate_request(phase)).unwrap();
    let ids: Vec<i64> = query_content(&conn, &ContentFilter::default())
        .unwrap()
        .items
        .iter()
        .map(|c| c.id)
        .collect();
    assert_eq!(ids.len(), 6);

    let edit = ContentInput { title: Some("Mine now".into()), ..Default::default() };
    update_content_inner(&conn, ids[0], &edit).unwrap();
    let by_hand = insert_content(
        &conn,
        &ContentInput {
            title: Some("By hand".into()),
            phase_id: Some(Some(phase)),
            planned_date: Some(Some("2026-08-01".into())),
            ..Default::default()
        },
    )
    .unwrap();

    assert_eq!(clear_generated_inner(&mut conn, phase, None, None).unwrap(), 5);
    let left: Vec<i64> = query_content(&conn, &ContentFilter::default())
        .unwrap()
        .items
        .iter()
        .map(|c| c.id)
        .collect();
    assert_eq!(left.len(), 2);
    assert!(left.contains(&ids[0]) && left.contains(&by_hand));
}

// ------------------------------------------------- editing an item

fn free_titles(conn: &rusqlite::Connection, series: i64) -> Vec<String> {
    crate::commands::series::list_title_ideas_inner(conn, Some(series), Some(true))
        .unwrap()
        .into_iter()
        .map(|i| i.body)
        .collect()
}

#[test]
fn a_bank_title_picked_while_editing_is_marked_used() {
    use crate::commands::series::{add_used_title_idea_inner, list_title_ideas_inner};
    let conn = test_conn().unwrap();
    let series = make_series(&conn, "Maze");
    add_title_ideas_inner(&conn, Some(series), &["One".into(), "Two".into()]).unwrap();
    let ideas = list_title_ideas_inner(&conn, Some(series), None).unwrap();
    let pick = |i: usize| ContentInput {
        title: Some(ideas[i].body.clone()),
        series_id: Some(Some(series)),
        title_idea_id: Some(ideas[i].id),
        ..Default::default()
    };
    let id = insert_content(&conn, &ContentInput::default()).unwrap();

    update_content_inner(&conn, id, &pick(0)).unwrap();
    assert_eq!(free_titles(&conn, series), ["Two"]);
    update_content_inner(&conn, id, &pick(1)).unwrap();
    assert_eq!(free_titles(&conn, series), ["One"], "the first one goes back");

    // Typing over it frees the bank title, and fixing a typo leaves no trace.
    for title in ["Tpyo", "Typo"] {
        let typed = ContentInput { title: Some(title.into()), ..Default::default() };
        update_content_inner(&conn, id, &typed).unwrap();
        add_used_title_idea_inner(&conn, series, title, Some(id)).unwrap();
    }
    assert_eq!(free_titles(&conn, series), ["One", "Two"]);
    assert_eq!(list_title_ideas_inner(&conn, Some(series), None).unwrap().len(), 3);

    // A status change alone must not give anything back.
    let status = ContentInput { status: Some("ready".into()), ..Default::default() };
    update_content_inner(&conn, id, &status).unwrap();
    assert_eq!(free_titles(&conn, series), ["One", "Two"]);

    // A second item with the same title does not take over the claim.
    let other = insert_content(&conn, &ContentInput::default()).unwrap();
    add_used_title_idea_inner(&conn, series, "typo", Some(other)).unwrap();
    release_ideas_for(&conn, &[other]).unwrap();
    assert_eq!(free_titles(&conn, series), ["One", "Two"]);
}

#[test]
fn switching_between_short_and_video_takes_a_free_number() {
    let conn = test_conn().unwrap();
    let make = |kind: &str| {
        let input = ContentInput { content_type: Some(kind.into()), ..Default::default() };
        insert_content(&conn, &input).unwrap()
    };
    let short = make("short");
    make("video");
    let to_video = ContentInput { content_type: Some("video".into()), ..Default::default() };
    let moved = update_content_inner(&conn, short, &to_video).unwrap();
    assert_eq!((moved.content_type.as_str(), moved.content_number), ("video", 2));
}

#[test]
fn a_channel_with_a_password_is_not_deleted_without_it() {
    use crate::commands::channels::delete_channel_inner;
    let root = std::env::temp_dir().join(format!("clipflow-lock-{}", uuid::Uuid::new_v4()));
    let channels = crate::channels::Channels::new(root.clone());
    let channel = |id: &str| crate::channels::Channel {
        id: id.into(),
        name: id.into(),
        description: String::new(),
        color: String::new(),
        created_at: String::new(),
    };
    channels
        .write(&crate::channels::Registry {
            channels: vec![channel("ch-locked"), channel("ch-open")],
            last_opened: None,
        })
        .unwrap();
    for (id, password) in [("ch-locked", "hunter22"), ("ch-open", "")] {
        let conn = crate::db::open_connection(&channels.db_path(id)).unwrap();
        crate::commands::settings::set_password_inner(&conn, None, password).unwrap();
    }

    let db = crate::db::Db::closed().unwrap();
    assert!(delete_channel_inner(&db, &channels, "ch-locked", None).is_err());
    assert!(delete_channel_inner(&db, &channels, "ch-locked", Some("wrong")).is_err());
    assert!(channels.db_path("ch-locked").exists());
    delete_channel_inner(&db, &channels, "ch-open", None).unwrap();
    delete_channel_inner(&db, &channels, "ch-locked", Some("hunter22")).unwrap();
    assert!(channels.read().unwrap().channels.is_empty());
    assert!(!channels.db_path("ch-locked").exists());
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn cancelled_items_are_not_remaining() {
    let conn = test_conn().unwrap();
    for status in ["pending", "ready", "scheduled", "published", "cancelled", "cancelled"] {
        let input = ContentInput {
            content_type: Some("short".into()),
            status: Some(status.into()),
            ..Default::default()
        };
        insert_content(&conn, &input).unwrap();
    }
    let report = crate::commands::stats::report_bundle_inner(&conn, None, None).unwrap();
    assert_eq!((report.total_content, report.total_done, report.total_remaining), (6, 2, 2));
    let shorts = &report.type_progress[0];
    assert_eq!((shorts.planned, shorts.done, shorts.remaining), (4, 2, 2));
}

#[test]
fn bulk_edit_numbers_items_in_their_new_series_and_moves_dates() {
    use crate::commands::content::{bulk_update_content_inner, duplicate_content_inner};
    let conn = test_conn().unwrap();
    let (old, new) = (make_series(&conn, "Old"), make_series(&conn, "New"));
    let ids: Vec<i64> = [Some("2026-02-27"), Some("2026-12-31"), None]
        .iter()
        .map(|date| {
            let input = ContentInput {
                series_id: Some(Some(old)),
                planned_date: Some(date.map(String::from)),
                ..Default::default()
            };
            insert_content(&conn, &input).unwrap()
        })
        .collect();
    let patch = crate::models::BulkPatch {
        series_id: Some(Some(new)),
        status: Some("scheduled".into()),
        shift_days: Some(2),
        ..Default::default()
    };
    assert_eq!(bulk_update_content_inner(&conn, &ids, &patch).unwrap(), 3);
    let all: Vec<_> = ids.iter().map(|id| get_content(&conn, *id).unwrap()).collect();
    let numbers: Vec<_> = all.iter().map(|c| c.series_number).collect();
    assert_eq!(numbers, [Some(1), Some(2), Some(3)]);
    let dates: Vec<_> = all.iter().map(|c| c.planned_date.as_deref()).collect();
    assert_eq!(dates, [Some("2026-03-01"), Some("2027-01-02"), None]);
    assert!(all.iter().all(|c| c.uploaded_at.is_some()));

    // One bad id and nothing changes.
    let back = crate::models::BulkPatch { status: Some("pending".into()), ..Default::default() };
    assert!(bulk_update_content_inner(&conn, &[ids[0], 9999], &back).is_err());
    assert_eq!(get_content(&conn, ids[0]).unwrap().status, "scheduled");

    // Taking a status back also takes back the upload date.
    bulk_update_content_inner(&conn, &ids[..1], &back).unwrap();
    assert!(get_content(&conn, ids[0]).unwrap().uploaded_at.is_none());

    let copy = &duplicate_content_inner(&conn, &ids[1..2]).unwrap()[0];
    assert_eq!((copy.status.as_str(), copy.series_number), ("pending", Some(4)));
    assert!(copy.planned_date.is_none() && copy.uploaded_at.is_none());
}

#[test]
fn templates_fill_themselves_in() {
    use crate::commands::series::{add_used_title_idea_inner, list_title_ideas_inner};
    let conn = test_conn().unwrap();
    let maze = make_series(&conn, "Maze");
    add_title_ideas_inner(&conn, Some(maze), &["{series} level {number}".into()]).unwrap();
    let idea = list_title_ideas_inner(&conn, Some(maze), None).unwrap()[0].id;
    let make = |series: Option<i64>, title: &str, idea: Option<i64>| {
        let input = ContentInput {
            title: Some(title.into()),
            description: Some("{title} | {series}\n{type} {number} {other}".into()),
            tags: Some("{series}, fun".into()),
            series_id: Some(series),
            title_idea_id: idea,
            ..Default::default()
        };
        get_content(&conn, insert_content(&conn, &input).unwrap()).unwrap()
    };
    make(None, "First", None);
    let item = make(Some(maze), "", Some(idea));
    assert_eq!(item.title, "Maze level 1");
    assert_eq!(item.description, "Maze level 1 | Maze\nShort 1 {other}");
    assert_eq!(item.tags, "Maze, fun");

    // The filled-in title is still the one from the bank.
    let text = ContentInput { notes: Some("x".into()), ..Default::default() };
    update_content_inner(&conn, item.id, &text).unwrap();
    add_used_title_idea_inner(&conn, maze, &item.title, Some(item.id)).unwrap();
    assert!(free_titles(&conn, maze).is_empty());
    assert_eq!(list_title_ideas_inner(&conn, Some(maze), None).unwrap().len(), 1);

    // What is missing waits for the save that adds it.
    let bare = make(None, "", None);
    assert_eq!(bare.description, "{title} | {series}\nShort 3 {other}");
    let named = ContentInput {
        title: Some("Named".into()),
        series_id: Some(Some(maze)),
        ..Default::default()
    };
    let named = update_content_inner(&conn, bare.id, &named).unwrap();
    assert_eq!(named.description, "Named | Maze\nShort 3 {other}");
}

#[test]
fn reminders_come_once_the_time_is_near() {
    use crate::commands::settings::{put_value, set_password_inner};
    use crate::reminders::{due_soon, wording};
    let conn = test_conn().unwrap();
    let make = |title: &str, date: &str, time: &str, status: &str| {
        let input = ContentInput {
            title: Some(title.into()),
            planned_date: Some(Some(date.into())),
            planned_time: Some(Some(time.into())),
            status: Some(status.into()),
            ..Default::default()
        };
        insert_content(&conn, &input).unwrap();
    };
    make("Late", "2026-03-01", "22:00", "pending");
    make("Soon", "2026-03-01", "23:55", "ready");
    make("After midnight", "2026-03-02", "00:20", "pending");
    make("Already set", "2026-03-02", "00:10", "scheduled");
    make("Later", "2026-03-02", "09:00", "pending");
    let now = crate::util::parse_date("2026-03-01").unwrap().and_hms_opt(23, 30, 0).unwrap();
    let names = |now| -> Vec<String> {
        due_soon(&conn, now).unwrap().into_iter().map(|d| d.name).collect()
    };
    assert_eq!(names(now), ["Soon", "After midnight"]);
    let due = due_soon(&conn, now).unwrap();
    assert_eq!(wording(&due[..1], now), ("Upload due 11:55 PM".into(), "Soon".into()));
    assert_eq!(wording(&due, now).1, "11:55 PM - Soon\ntomorrow, 12:20 AM - After midnight");

    put_value(&conn, "notify_upcoming_minutes", "0").unwrap();
    assert!(names(now).is_empty());
    assert_eq!(names(now + chrono::Duration::minutes(25)), ["Soon"]);

    put_value(&conn, "notify_upcoming_minutes", "60").unwrap();
    set_password_inner(&conn, None, "hunter22").unwrap();
    assert_eq!(names(now), ["Short 2", "Short 3"], "no titles on a locked channel");
    put_value(&conn, "notifications_enabled", "false").unwrap();
    assert!(names(now).is_empty());
}

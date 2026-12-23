use chrono::{Datelike, Local, NaiveDate, NaiveTime};

use crate::error::{AppError, Result};

pub const DATE_FMT: &str = "%Y-%m-%d";
pub const TIME_FMT: &str = "%H:%M";
pub const DATETIME_FMT: &str = "%Y-%m-%dT%H:%M:%S";

pub fn now_iso() -> String {
    Local::now().format(DATETIME_FMT).to_string()
}

pub fn today() -> NaiveDate {
    Local::now().date_naive()
}

pub fn today_str() -> String {
    today().format(DATE_FMT).to_string()
}

pub fn parse_date(value: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(value, DATE_FMT)
        .map_err(|_| AppError::invalid(format!("invalid date '{value}', expected YYYY-MM-DD")))
}

pub fn parse_time(value: &str) -> Result<NaiveTime> {
    NaiveTime::parse_from_str(value, TIME_FMT)
        .or_else(|_| NaiveTime::parse_from_str(value, "%H:%M:%S"))
        .map_err(|_| AppError::invalid(format!("invalid time '{value}', expected HH:MM")))
}

pub fn fmt_date(d: NaiveDate) -> String {
    d.format(DATE_FMT).to_string()
}

/// Inclusive day count between two dates (start == end yields 1).
pub fn inclusive_days(start: NaiveDate, end: NaiveDate) -> i64 {
    (end - start).num_days() + 1
}

/// Bit index for a weekday, Monday = 0 ... Sunday = 6.
pub fn weekday_bit(date: NaiveDate) -> u32 {
    date.weekday().num_days_from_monday()
}

pub fn day_selected(date: NaiveDate, days_mask: i64) -> bool {
    days_mask & (1 << weekday_bit(date)) != 0
}

/// Split a comma separated tag string into trimmed, de-duplicated tags.
pub fn split_tags(raw: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for part in raw.split(',') {
        let t = part.trim();
        if t.is_empty() {
            continue;
        }
        if !out.iter().any(|e| e.eq_ignore_ascii_case(t)) {
            out.push(t.to_string());
        }
    }
    out
}

pub fn join_tags(tags: &[String]) -> String {
    tags.join(", ")
}

/// Substitute `{placeholder}` tokens in a template body. An empty value leaves
/// its token standing.
pub fn render_template(body: &str, vars: &[(&str, String)]) -> String {
    let mut out = body.to_string();
    for (key, value) in vars.iter().filter(|(_, value)| !value.trim().is_empty()) {
        out = out.replace(&format!("{{{key}}}"), value);
    }
    out
}

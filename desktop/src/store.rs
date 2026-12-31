use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Paper {
    pub id: u64,
    pub title: String,
    #[serde(default)]
    pub subject: String,
    pub total_marks: f64,
    /// Path of the downloaded paper (PDF) this paper points at, if any.
    #[serde(default)]
    pub file: String,
    pub created_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Attempt {
    pub id: u64,
    pub paper_id: Option<u64>,
    pub paper_title: String,
    pub started_at: i64,
    pub minutes: u32,
    pub score: Option<f64>,
    pub total: f64,
    #[serde(default)]
    pub notes: String,
    #[serde(default)]
    pub emergency_exit: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Settings {
    /// When true, every user app that is not on the whitelist is closed during a test.
    #[serde(default = "default_true")]
    pub allow_only: bool,
    #[serde(default)]
    pub whitelist: Vec<String>,
    #[serde(default = "default_zoom")]
    pub zoom: f32,
}

fn default_true() -> bool {
    true
}

fn default_zoom() -> f32 {
    1.0
}

impl Default for Settings {
    fn default() -> Self {
        Settings {
            allow_only: true,
            whitelist: Vec::new(),
            zoom: 1.0,
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Store {
    #[serde(default)]
    pub papers: Vec<Paper>,
    #[serde(default)]
    pub attempts: Vec<Attempt>,
    #[serde(default)]
    pub settings: Settings,
    #[serde(default)]
    pub next_id: u64,
}

impl Store {
    pub fn path() -> PathBuf {
        data_dir().join("lockin.json")
    }

    pub fn load() -> Store {
        match fs::read_to_string(Store::path()) {
            Ok(text) => serde_json::from_str(&text).unwrap_or_default(),
            Err(_) => Store::default(),
        }
    }

    pub fn save(&self) {
        let _ = fs::create_dir_all(data_dir());
        if let Ok(text) = serde_json::to_string_pretty(self) {
            let _ = fs::write(Store::path(), text);
        }
    }

    pub fn new_id(&mut self) -> u64 {
        self.next_id += 1;
        self.next_id
    }
}

/// %APPDATA%/LockIn on Windows, ~/.local/share/lockin elsewhere.
pub fn data_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("LockIn");
    }
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join(".local/share/lockin");
    }
    PathBuf::from(".")
}

pub fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// "31 Dec 2026 · 14:05" — civil-from-days, so no date crate is needed.
pub fn fmt_time(secs: i64) -> String {
    const MONTHS: [&str; 12] = [
        "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
    ];
    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    let hour = tod / 3600;
    let min = (tod % 3600) / 60;
    format!(
        "{} {} {} · {:02}:{:02}",
        d,
        MONTHS[(m as usize).saturating_sub(1).min(11)],
        y,
        hour,
        min
    )
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    let y = if m <= 2 { y + 1 } else { y };
    (y, m, d)
}

/// mm:ss for the countdown, h:mm:ss when an hour or more is left.
pub fn fmt_countdown(secs: u64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    let s = secs % 60;
    if h > 0 {
        format!("{}:{:02}:{:02}", h, m, s)
    } else {
        format!("{:02}:{:02}", m, s)
    }
}

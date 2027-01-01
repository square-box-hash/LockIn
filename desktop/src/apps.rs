use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// One app the user can see on their Windows desktop or Start Menu.
#[derive(Clone, Debug)]
pub struct AppEntry {
    /// What the shortcut is called ("VLC media player").
    pub name: String,
    /// The process name the whitelist matches on — the exe stem, lowercase ("vlc").
    pub exe: String,
}

fn shortcut_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(profile) = std::env::var("USERPROFILE") {
        dirs.push(PathBuf::from(&profile).join("Desktop"));
    }
    if let Ok(public) = std::env::var("PUBLIC") {
        dirs.push(PathBuf::from(public).join("Desktop"));
    }
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(
            PathBuf::from(appdata)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    if let Ok(program_data) = std::env::var("ProgramData") {
        dirs.push(
            PathBuf::from(program_data)
                .join("Microsoft")
                .join("Windows")
                .join("Start Menu")
                .join("Programs"),
        );
    }
    dirs
}

fn collect_shortcuts(dir: &Path, depth: u32, out: &mut Vec<PathBuf>) {
    if depth > 4 {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            collect_shortcuts(&path, depth + 1, out);
        } else if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            if ext.eq_ignore_ascii_case("lnk") {
                out.push(path);
            }
        }
    }
}

/// The exe a .lnk points at, as the process name the whitelist uses.
fn target_exe(path: &Path) -> Option<String> {
    let link = lnk::ShellLink::open(path, encoding_rs::WINDOWS_1252).ok()?;
    // link_target can panic on a malformed link — one bad shortcut must not kill the list.
    let target = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| link.link_target()))
        .ok()
        .flatten()
        .or_else(|| link.string_data().relative_path().clone());

    let target = target?;
    let file = target.rsplit(['\\', '/']).next()?.trim();
    let stem = file.trim_end_matches(".exe").trim_end_matches(".EXE").to_lowercase();
    if stem.is_empty() {
        return None;
    }
    if stem.ends_with(".msc") || stem.ends_with(".bat") || stem.ends_with(".cmd") || stem.ends_with(".url") {
        return None;
    }
    Some(stem)
}

fn boring(name: &str) -> bool {
    let n = name.to_lowercase();
    ["uninstall", "readme", "help", "website", "documentation", "license", "release notes"]
        .iter()
        .any(|word| n.contains(word))
}

/// Every app on the desktop and in the Start Menu, plus anything running now.
pub fn installed_apps(running: &[String]) -> Vec<AppEntry> {
    let mut by_exe: BTreeMap<String, String> = BTreeMap::new();
    let mut files = Vec::new();
    for dir in shortcut_dirs() {
        collect_shortcuts(&dir, 0, &mut files);
    }

    for file in files {
        let name = file
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        if name.is_empty() || boring(&name) {
            continue;
        }
        let Some(exe) = target_exe(&file) else { continue };
        by_exe.entry(exe).or_insert(name);
    }

    // Anything open right now that has no shortcut still belongs on the list.
    for exe in running {
        by_exe.entry(exe.to_lowercase()).or_insert_with(|| exe.to_lowercase());
    }

    let mut apps: Vec<AppEntry> = by_exe
        .into_iter()
        .map(|(exe, name)| AppEntry { name, exe })
        .collect();
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

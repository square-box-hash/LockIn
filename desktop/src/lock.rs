use std::path::Path;
use sysinfo::{ProcessesToUpdate, System};

/// System processes that are never closed, whatever the whitelist says.
const PROTECTED: &[&str] = &[
    "system",
    "system idle process",
    "registry",
    "memory compression",
    "smss",
    "csrss",
    "wininit",
    "services",
    "lsass",
    "winlogon",
    "explorer",
    "dwm",
    "fontdrvhost",
    "ctfmon",
    "sihost",
    "taskhostw",
    "spoolsv",
    "searchindexer",
    "searchhost",
    "startmenuexperiencehost",
    "runtimebroker",
    "shellexperiencehost",
    "textinputhost",
    "conhost",
    "svchost",
    "audiodg",
    "dllhost",
    "msmpeng",
    "securityhealthservice",
    "lockin-desktop",
];

fn stem(name: &str) -> String {
    name.trim().to_lowercase().trim_end_matches(".exe").to_string()
}

fn is_system_path(exe: &Path) -> bool {
    let path = exe.to_string_lossy().to_lowercase();
    if path.contains("\\windows\\") {
        return true;
    }
    // Linux/macOS equivalents, so the guard can be exercised outside Windows.
    path.starts_with("/usr/") || path.starts_with("/bin/") || path.starts_with("/sbin/") || path.starts_with("/system/")
}

/// The process guard: closes every user app that is not on the whitelist.
pub struct Guard {
    sys: System,
}

impl Guard {
    pub fn new() -> Self {
        Guard { sys: System::new_all() }
    }

    /// The user apps running right now — the list the whitelist is picked from.
    pub fn running_apps(&mut self) -> Vec<String> {
        self.sys.refresh_processes(ProcessesToUpdate::All, true);
        let mut names: Vec<String> = self
            .sys
            .processes()
            .values()
            .filter_map(|p| {
                let name = stem(&p.name().to_string_lossy());
                if name.is_empty() || PROTECTED.contains(&name.as_str()) {
                    return None;
                }
                if let Some(exe) = p.exe() {
                    if is_system_path(exe) {
                        return None;
                    }
                }
                Some(name)
            })
            .collect();
        names.sort();
        names.dedup();
        names
    }

    /// Close everything that is not whitelisted. Returns the names it closed.
    pub fn enforce(&mut self, whitelist: &[String]) -> Vec<String> {
        self.sys.refresh_processes(ProcessesToUpdate::All, true);
        let me = std::process::id();
        let allowed: Vec<String> = whitelist.iter().map(|w| stem(w)).collect();
        let mut closed = Vec::new();

        for (pid, p) in self.sys.processes() {
            if pid.as_u32() == me {
                continue;
            }
            let name = stem(&p.name().to_string_lossy());
            if name.is_empty() || PROTECTED.contains(&name.as_str()) {
                continue;
            }
            if allowed.iter().any(|w| *w == name) {
                continue;
            }
            if let Some(exe) = p.exe() {
                if is_system_path(exe) {
                    continue;
                }
            }
            if p.kill() {
                closed.push(name);
            }
        }
        closed.sort();
        closed.dedup();
        closed
    }
}

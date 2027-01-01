use std::path::PathBuf;
use std::time::Duration;

/// The commit this exe was built from (set by CI as LOCKIN_BUILD).
pub const BUILD: &str = match option_env!("LOCKIN_BUILD") {
    Some(sha) => sha,
    None => "dev",
};

pub fn build_short() -> String {
    BUILD.chars().take(7).collect()
}

pub fn short(sha: &str) -> String {
    sha.chars().take(7).collect()
}

#[derive(Clone, Debug, PartialEq)]
pub enum UpdateState {
    Idle,
    Checking,
    UpToDate,
    Available { sha: String },
    Downloading,
    Ready,
    Failed(String),
}

const REPO: &str = "square-box-hash/LockIn";

/// Where the downloaded exe is staged until the app restarts.
pub fn staged_exe() -> PathBuf {
    crate::store::data_dir().join("update").join("lockin-desktop.exe")
}

/// The commit sha of main on GitHub — what the latest release was built from.
pub fn check_latest() -> Result<String, String> {
    let url = format!("https://api.github.com/repos/{REPO}/commits/main");
    let resp = ureq::get(&url)
        .set("User-Agent", "LockIn-Desktop")
        .timeout(Duration::from_secs(15))
        .call()
        .map_err(|e| e.to_string())?;
    let text = resp.into_string().map_err(|e| e.to_string())?;
    let json: serde_json::Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    json.get("sha")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "GitHub sent no sha".to_string())
}

/// Download the latest exe from the release to `dest`.
pub fn download_latest(dest: &PathBuf) -> Result<(), String> {
    let url = format!("https://github.com/{REPO}/releases/latest/download/lockin-desktop.exe");
    let resp = ureq::get(&url)
        .set("User-Agent", "LockIn-Desktop")
        .timeout(Duration::from_secs(180))
        .call()
        .map_err(|e| e.to_string())?;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let mut reader = resp.into_reader();
    let mut file = std::fs::File::create(dest).map_err(|e| e.to_string())?;
    std::io::copy(&mut reader, &mut file).map_err(|e| e.to_string())?;
    Ok(())
}

/// Swap the exe and start it again. On Windows the running exe cannot be
/// overwritten, so a small batch waits for this process to exit, moves the
/// downloaded file into place, starts it and deletes itself.
pub fn apply_update(new_exe: &PathBuf) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let current = std::env::current_exe().map_err(|e| e.to_string())?;
        let pid = std::process::id();
        let script = new_exe
            .parent()
            .map(|p| p.join("apply-update.cmd"))
            .ok_or_else(|| "no update directory".to_string())?;
        let body = format!(
            "@echo off\r\n\
             :wait\r\n\
             tasklist /FI \"PID eq {pid}\" 2>nul | find \"{pid}\" >nul\r\n\
             if not errorlevel 1 (\r\n\
               timeout /t 1 /nobreak >nul\r\n\
               goto wait\r\n\
             )\r\n\
             move /Y \"{new}\" \"{cur}\" >nul\r\n\
             start \"\" \"{cur}\"\r\n\
             del \"%~f0\"\r\n",
            pid = pid,
            new = new_exe.display(),
            cur = current.display()
        );
        std::fs::write(&script, body).map_err(|e| e.to_string())?;
        std::process::Command::new("cmd")
            .args(["/C", &script.to_string_lossy()])
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .spawn()
            .map_err(|e| e.to_string())?;
        std::process::exit(0);
    }
    #[cfg(not(windows))]
    {
        let _ = new_exe;
        Err("Updates are wired for Windows only.".to_string())
    }
}

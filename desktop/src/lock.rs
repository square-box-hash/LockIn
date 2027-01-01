use std::path::Path;
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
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

fn running_apps(sys: &mut System) -> Vec<String> {
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let mut names: Vec<String> = sys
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
fn enforce(sys: &mut System, whitelist: &[String]) -> Vec<String> {
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let me = std::process::id();
    let allowed: Vec<String> = whitelist.iter().map(|w| stem(w)).collect();
    let mut closed = Vec::new();

    for (pid, p) in sys.processes() {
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

enum Msg {
    Start(Vec<String>),
    Stop,
    Running(Sender<Vec<String>>),
}

/// The process guard. Everything slow — enumerating every process on Windows
/// and closing the ones that are not whitelisted — runs on its own thread, so
/// the UI thread never blocks (that is what froze the timer before).
#[derive(Clone)]
pub struct Guard {
    tx: Sender<Msg>,
    closed: Arc<Mutex<Vec<String>>>,
}

impl Guard {
    pub fn new() -> Self {
        let (tx, rx) = channel::<Msg>();
        let closed = Arc::new(Mutex::new(Vec::new()));
        let worker_closed = closed.clone();
        thread::spawn(move || worker(rx, worker_closed));
        Guard { tx, closed }
    }

    /// Start closing everything that is not on the whitelist, every two seconds.
    pub fn start(&self, whitelist: Vec<String>) {
        let _ = self.tx.send(Msg::Start(whitelist));
    }

    pub fn stop(&self) {
        let _ = self.tx.send(Msg::Stop);
    }

    /// Names the worker closed since the last call. Never blocks.
    pub fn take_closed(&self) -> Vec<String> {
        self.closed
            .lock()
            .map(|mut g| std::mem::take(&mut *g))
            .unwrap_or_default()
    }

    /// The user apps running right now. Blocks the calling thread — call it
    /// from a background thread, never from the UI.
    pub fn running_apps(&self) -> Vec<String> {
        let (tx, rx) = channel();
        if self.tx.send(Msg::Running(tx)).is_err() {
            return Vec::new();
        }
        rx.recv_timeout(Duration::from_secs(15)).unwrap_or_default()
    }
}

fn worker(rx: Receiver<Msg>, closed: Arc<Mutex<Vec<String>>>) {
    let mut sys = System::new_all();
    let mut whitelist: Option<Vec<String>> = None;
    let mut last: Option<Instant> = None;

    loop {
        loop {
            match rx.try_recv() {
                Ok(Msg::Start(w)) => {
                    whitelist = Some(w);
                    last = None;
                }
                Ok(Msg::Stop) => {
                    whitelist = None;
                    last = None;
                }
                Ok(Msg::Running(reply)) => {
                    let _ = reply.send(running_apps(&mut sys));
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }

        if let Some(w) = &whitelist {
            let due = last.map_or(true, |t| t.elapsed() >= Duration::from_secs(2));
            if due {
                last = Some(Instant::now());
                let names = enforce(&mut sys, w);
                if !names.is_empty() {
                    if let Ok(mut g) = closed.lock() {
                        g.extend(names);
                    }
                }
            }
        }

        thread::sleep(Duration::from_millis(120));
    }
}

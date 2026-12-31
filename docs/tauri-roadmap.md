# Tauri shell + OS-level Study Mode

> **Superseded.** The desktop app is built in pure Rust (egui/eframe) in `desktop/` — no Tauri, no webview.
> This document is kept as the reference for the process-blocking rules and the crash-recovery watchdog.

The web build cannot block anything. This document is the spec for the Tauri v2
shell that adds real process and network blocking, and it is the only place the
Rust side is described.

## Why Tauri, and why not yet

Rust/cargo was not available in the environment where v0.1.0 was built, so the
shell was not written rather than shipped untested. Everything it needs already
exists on the frontend side:

- `src/platform/blocker.ts` defines `BlockerBridge` (`capabilities`, `activate`,
  `deactivate`, `heartbeat`, `isActive`) and `registerBlocker()`.
- The Study Mode UI reads capabilities and reports honestly when blocking is
  unavailable.
- Session records already store `completed` and `emergency_exit`, which is what
  the threat engine reads.

Swapping in the Tauri bridge is therefore one file at bootstrap, not a rewrite.

```ts
// src/main.tsx, Tauri build only
import { invoke } from '@tauri-apps/api/core';
import { registerBlocker, type BlockerBridge } from './platform/blocker';

registerBlocker({
  kind: 'tauri',
  capabilities: () => ({ processBlock: true, networkBlock: true, crashRecovery: true }),
  async activate(targets) {
    return await invoke('blocker_activate', {
      apps: targets.filter((t) => t.kind === 'app').map((t) => t.id),
      domains: targets.filter((t) => t.kind === 'domain').map((t) => t.id),
    });
  },
  async deactivate() { return await invoke('blocker_deactivate'); },
  async heartbeat() { await invoke('blocker_heartbeat'); },
  async isActive() { return await invoke('blocker_is_active'); },
});
```

## Rust side

### Cargo dependencies

```toml
[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
sysinfo = "0.32"          # process enumeration and termination
directories = "5"         # per-user state dir
anyhow = "1"
```

### Process blocking (Windows, macOS, Linux)

```rust
// src-tauri/src/blocker.rs
use sysinfo::{ProcessesToUpdate, System};

const PROTECTED: &[&str] = &["explorer.exe", "Finder", "systemd", "launchd", "kernel_task", "csrss.exe"];

pub fn kill_targets(apps: &[String]) -> Vec<(String, String)> {
    let mut sys = System::new_all();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    let mut failures = Vec::new();

    for app in apps {
        let needle = app.to_lowercase();
        if PROTECTED.iter().any(|p| p.eq_ignore_ascii_case(&needle)) {
            failures.push((app.clone(), "refused: protected system process".into()));
            continue;
        }
        let mut hit = false;
        for (_, proc) in sys.processes() {
            let name = proc.name().to_string_lossy().to_lowercase();
            // Match on exact executable stem, never substring: "code" must not
            // match "vscode-server" or a user's unrelated binary.
            let stem = name.trim_end_matches(".exe");
            if stem == needle {
                proc.kill();          // SIGTERM first, never SIGKILL immediately
                hit = true;
            }
        }
        if !hit {
            failures.push((app.clone(), "not running".into()));
        }
    }
    failures
}
```

Rules that must not be relaxed:

1. **Exact stem match only.** Substring matching kills innocent processes.
2. **Never kill a protected system process**, even if the config lists it.
3. `SIGTERM` first so applications can save state. Escalate to `SIGKILL` only
   after a grace period, and only for the same process id.
4. Blocking is re-applied on a loop (every 2 s) because the user can relaunch an
   app. The loop, not the one-shot kill, is what makes this work.

### Network restriction

Do **not** rewrite the system hosts file. It needs root, it breaks other
applications, and a crash mid-write leaves the machine without DNS.

Two better options, in order of preference:

1. **Loopback DNS sinkhole.** Run an embedded DNS server that resolves every
   non-whitelisted domain to `127.0.0.1`, and point the OS resolver at it for the
   duration of the block. Restoring the previous resolver config is a single
   atomic write of a saved value.
2. **Per-app firewall rules** where the platform allows it
   (`netsh advfirewall` on Windows, `pf` anchor on macOS). Linux needs root
   (`nftables`), so treat it as unsupported there and say so in the UI.

Whitelist defaults live in `src/platform/blocker.ts` (`DEFAULT_WHITELIST`).

### Crash-recovery watchdog

The requirement is: *blocking rules must never survive an unexpected crash.*

Three layers, all cheap:

```rust
// 1. Write intent before acting, so a cold start knows what to undo.
std::fs::write(state_path("block-active.json"), serde_json::to_vec(&saved)?)?;

// 2. On startup, if that file exists, restore and delete it.
if state_path("block-active.json").exists() {
    restore_resolver()?;
    kill_targets(&running_targets())?;   // or simply release: nothing to kill
    std::fs::remove_file(state_path("block-active.json"))?;
}

// 3. Heartbeat from the frontend every 15 s. If no beat for 60 s, the shell
//    assumes the UI died and restores everything itself.
```

Also register a `RunEvent::Exit` handler and a panic hook that both call
`restore_all()`. A restored state must be idempotent — calling it twice is safe.

### Frontend contract

| Command | Arguments | Returns |
| --- | --- | --- |
| `blocker_activate` | `apps: string[]`, `domains: string[]` | `BlockerReport` |
| `blocker_deactivate` | — | `BlockerReport` |
| `blocker_heartbeat` | — | `null` |
| `blocker_is_active` | — | `boolean` |

`BlockerReport` is `{ active, blocked: BlockTarget[], failed: { target, reason }[], note }`,
matching the TypeScript type exactly so no mapping layer is needed.

## Platform capability matrix

| Capability | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Kill user apps | yes | yes | yes (same-user processes) |
| Loopback DNS sinkhole | yes | yes | yes |
| Firewall rules without root | yes | partial | no |
| Restore after crash | yes | yes | yes |

Linux must report `networkBlock: false` unless the shell was started with the
privileges needed for `nftables`. The UI already renders whatever capabilities
are reported, so this degrades correctly.

## Build notes

```bash
npm create tauri-app@latest -- --template react-ts   # or add tauri to this repo
npm run tauri dev
npm run tauri build
```

Two build-time changes to this repo:

1. `src/db/api.ts` currently persists SQLite to `localStorage`. In Tauri, swap
   `persist()` for `tauri-plugin-sql` (or write `db.export()` bytes to the app
   data directory). Nothing above `api.ts` changes.
2. `sql.js` WASM stays as-is; no change needed for the Tauri webview.

## Testing checklist for the shell

- [ ] Start a block, kill the app with Task Manager / `kill -9`, relaunch: resolver and processes restored, no orphaned `block-active.json`.
- [ ] Start a block, close the window normally: restored.
- [ ] Blacklist a protected process name: refused, reported in `failed[]`, block still starts.
- [ ] Blacklist an app that is not running: reported as `not running`, block still starts.
- [ ] Sleep/resume mid-block: blocking re-applies within 2 s.
- [ ] Emergency exit path: timer finishes, phrase typed, everything restored.

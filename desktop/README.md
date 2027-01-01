# LockIn Desktop (Rust, Windows)

A pure-Rust desktop app for the LockIn test mode. No Tauri, no webview — egui/eframe only.

## What it does

- **Hard test mode** — pick a duration, tick the apps that may stay open (every app on your desktop and Start Menu is listed, searchable), start.
  The window goes fullscreen and always-on-top, refuses to close, re-focuses itself
  every second, and every two seconds closes any user app that is not on the whitelist.
  System processes (`explorer.exe`, `dwm.exe`, services, …) and anything under
  `C:\Windows` are never touched.
- **Countdown** — a large `h:mm:ss` clock at the top of the screen.
- **Zoom** — `Ctrl +` / `Ctrl -` / `Ctrl 0`, or the `+` / `−` buttons in the header
  (0.6× to 2.5×, saved between runs).
- **Notes** — a text area during the test; the text is saved with the attempt.
- **Emergency exit** — type `END TEST` to unlock early; the attempt is marked
  *emergency exit*.
- **Papers** — add a paper you downloaded (title, subject, total marks, pick the PDF),
  retake it, and see every attempt.
- **Scores and progress** — enter your score for an attempt; the paper page and the
  Progress screen show every attempt, its score and percentage.
- **Retake** — the Retake button starts a new test with that paper pre-selected and
  its total marks filled in.
- **Over-the-air updates** — the app checks GitHub for a newer build (it compares its
  own build sha with `main`), and the Updates card on the Dashboard downloads the new
  exe and swaps it in on restart. No installer, no manual download.

## Download

[![Download LockIn Desktop for Windows](https://img.shields.io/badge/Download%20.exe-Windows%20(64--bit)-2ea44f?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/square-box-hash/LockIn/releases/latest/download/lockin-desktop.exe)

## Build and run (Windows)

1. Install Rust: <https://rustup.rs> (stable, `x86_64-pc-windows-msvc`).
2. From this folder:

```powershell
cargo run --release
```

The exe lands at `target\release\lockin-desktop.exe`. Copy it anywhere — it is a
single self-contained file.

`cargo build --release` also works on Linux/macOS for a quick look, but the hard
lock is tuned for Windows.

## Where your data lives

`%APPDATA%\LockIn\lockin.json` — papers, attempts, notes and settings, one JSON file.

## Files

```
desktop/
  Cargo.toml
  src/main.rs    screens, timer, zoom, notes, papers, scores
  src/lock.rs    process guard (whitelist enforcement)
  src/store.rs   papers, attempts and the JSON file
```

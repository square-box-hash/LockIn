#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! LockIn Desktop — a pure-Rust Windows app with the web app's look.
//!
//! Test mode is a hard lock: the window goes fullscreen, always on top and
//! refuses to close, and every user app that is not on the whitelist is closed
//! every two seconds until the countdown ends. Notes typed during the test are
//! saved with the attempt; papers, scores and progress live in one JSON file.

use eframe::egui;
use egui::{Color32, FontFamily, FontId, Margin, RichText, Rounding, Stroke};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

mod apps;
mod lock;
mod store;
mod update;

use store::{fmt_countdown, fmt_time, Attempt, Paper, Store};
use update::UpdateState;

// ---- palette, copied from the web app's styles.css ----
const CANVAS: Color32 = Color32::from_rgb(0xfa, 0xf9, 0xf5);
const SURFACE: Color32 = Color32::from_rgb(0xff, 0xff, 0xff);
const SURFACE2: Color32 = Color32::from_rgb(0xf6, 0xf4, 0xf0);
const INK: Color32 = Color32::from_rgb(0x15, 0x15, 0x15);
const INK2: Color32 = Color32::from_rgb(0x4f, 0x4b, 0x45);
const INK3: Color32 = Color32::from_rgb(0x5e, 0x5a, 0x54);
const FAINT: Color32 = Color32::from_rgb(0x9a, 0x95, 0x8c);
const LINE: Color32 = Color32::from_rgb(0xdd, 0xd8, 0xcf);
const LINE2: Color32 = Color32::from_rgb(0xe4, 0xe1, 0xdb);
const LIME: Color32 = Color32::from_rgb(0xcf, 0xe8, 0x7a);
const LIME_SOFT: Color32 = Color32::from_rgb(0xe3, 0xf0, 0xc0);
const LIME_INK: Color32 = Color32::from_rgb(0x2e, 0x4a, 0x0a);
const PEACH: Color32 = Color32::from_rgb(0xfb, 0xe3, 0xd4);
const LILAC: Color32 = Color32::from_rgb(0xe6, 0xe0, 0xf5);
const GREY_SOFT: Color32 = Color32::from_rgb(0xed, 0xea, 0xe3);
const DARK: Color32 = Color32::from_rgb(0x12, 0x12, 0x12);
const DARK2: Color32 = Color32::from_rgb(0x1c, 0x1c, 0x1c);
const DARK3: Color32 = Color32::from_rgb(0x26, 0x26, 0x26);
const DARK_LINE: Color32 = Color32::from_rgb(0x2e, 0x2e, 0x2e);
const DARK_TEXT: Color32 = Color32::from_rgb(0xfa, 0xf9, 0xf5);
const DARK_MUTED: Color32 = Color32::from_rgb(0xc9, 0xc5, 0xbd);

fn bold() -> FontFamily {
    FontFamily::Name(Arc::from("bold"))
}

/// Plus Jakarta Sans, the web app's typeface, embedded so the exe is one file.
fn install_fonts(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    fonts.font_data.insert(
        "jakarta".to_owned(),
        egui::FontData::from_static(include_bytes!("../assets/PlusJakartaSans-Regular.ttf")),
    );
    fonts.font_data.insert(
        "jakarta-bold".to_owned(),
        egui::FontData::from_static(include_bytes!("../assets/PlusJakartaSans-Bold.ttf")),
    );
    fonts
        .families
        .entry(FontFamily::Proportional)
        .or_default()
        .insert(0, "jakarta".to_owned());
    fonts
        .families
        .insert(FontFamily::Name(Arc::from("bold")), vec!["jakarta-bold".to_owned()]);
    ctx.set_fonts(fonts);
}

fn install_style(ctx: &egui::Context) {
    let mut v = egui::Visuals::light();
    v.panel_fill = CANVAS;
    v.window_fill = SURFACE;
    v.extreme_bg_color = SURFACE2;
    v.faint_bg_color = SURFACE2;
    v.override_text_color = Some(INK);
    v.widgets.noninteractive.bg_stroke = Stroke::new(1.0, LINE);
    v.widgets.inactive.bg_stroke = Stroke::new(1.0, LINE);
    v.widgets.hovered.bg_stroke = Stroke::new(1.0, LINE2);
    v.selection.bg_fill = LIME;
    v.selection.stroke = Stroke::new(1.0, INK);
    ctx.set_visuals(v);

    ctx.style_mut(|s| {
        s.spacing.item_spacing = egui::vec2(10.0, 8.0);
        s.spacing.button_padding = egui::vec2(14.0, 7.0);
        s.text_styles
            .insert(egui::TextStyle::Body, FontId::new(14.0, FontFamily::Proportional));
        s.text_styles
            .insert(egui::TextStyle::Button, FontId::new(14.0, FontFamily::Proportional));
        s.text_styles
            .insert(egui::TextStyle::Small, FontId::new(12.0, FontFamily::Proportional));
        s.text_styles
            .insert(egui::TextStyle::Heading, FontId::new(26.0, bold()));
        s.text_styles
            .insert(egui::TextStyle::Monospace, FontId::new(13.0, FontFamily::Monospace));
    });
}

fn card(ui: &mut egui::Ui, fill: Color32, add: impl FnOnce(&mut egui::Ui)) {
    let mut frame = egui::Frame::none()
        .fill(fill)
        .rounding(Rounding::same(26.0))
        .inner_margin(Margin::same(20.0));
    if fill == SURFACE {
        frame = frame.shadow(egui::epaint::Shadow {
            offset: egui::vec2(0.0, 10.0),
            blur: 30.0,
            spread: 0.0,
            color: Color32::from_rgba_unmultiplied(21, 21, 21, 20),
        });
    }
    frame.show(ui, add);
}

fn primary_button(ui: &mut egui::Ui, label: &str) -> egui::Response {
    ui.add(
        egui::Button::new(
            RichText::new(label)
                .size(14.0)
                .family(bold())
                .color(Color32::WHITE),
        )
        .fill(INK)
        .stroke(Stroke::NONE)
        .rounding(Rounding::same(999.0)),
    )
}

fn ghost_button(ui: &mut egui::Ui, label: &str) -> egui::Response {
    ui.add(
        egui::Button::new(RichText::new(label).size(13.5).color(INK2))
            .fill(SURFACE)
            .stroke(Stroke::new(1.0, LINE))
            .rounding(Rounding::same(999.0)),
    )
}

fn pill(ui: &mut egui::Ui, label: &str, active: bool) -> egui::Response {
    let text = if active { LIME_INK } else { INK2 };
    let fill = if active { LIME } else { SURFACE2 };
    ui.add(
        egui::Button::new(RichText::new(label).size(12.5).color(text))
            .fill(fill)
            .stroke(Stroke::NONE)
            .rounding(Rounding::same(999.0)),
    )
}

/// One sidebar row: a black pill when active, a soft hover otherwise.
fn nav_button(ui: &mut egui::Ui, label: &str, active: bool) -> bool {
    let (rect, response) =
        ui.allocate_exact_size(egui::vec2(ui.available_width(), 38.0), egui::Sense::click());
    let bg = if active {
        INK
    } else if response.hovered() {
        SURFACE2
    } else {
        Color32::TRANSPARENT
    };
    let painter = ui.painter();
    painter.rect_filled(rect, Rounding::same(19.0), bg);
    painter.text(
        rect.left_center() + egui::vec2(16.0, 0.0),
        egui::Align2::LEFT_CENTER,
        label,
        FontId::new(13.5, FontFamily::Proportional),
        if active { Color32::WHITE } else { INK2 },
    );
    response.clicked()
}

#[derive(Clone, Copy, PartialEq)]
enum Screen {
    Home,
    Setup,
    Test,
    Papers,
    Paper(usize),
    Progress,
}

struct Session {
    started: Instant,
    duration: Duration,
    paper_id: Option<u64>,
    paper_title: String,
    total_marks: f64,
    notes: String,
    last_focus: Instant,
    finished: bool,
    closed: Vec<String>,
}

struct App {
    store: Store,
    guard: lock::Guard,
    screen: Screen,
    session: Option<Session>,
    minutes: u32,
    apps: Vec<apps::AppEntry>,
    apps_slot: Arc<Mutex<Option<Vec<apps::AppEntry>>>>,
    apps_loading: bool,
    app_search: String,
    paper_pick: Option<u64>,
    new_title: String,
    new_subject: String,
    new_total: String,
    new_file: String,
    editing: Option<u64>,
    editing_score: String,
    phrase: String,
    update: Arc<Mutex<UpdateState>>,
    auto_checked: bool,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        install_fonts(&cc.egui_ctx);
        install_style(&cc.egui_ctx);
        let store = Store::load();
        cc.egui_ctx.set_zoom_factor(store.settings.zoom);
        let guard = lock::Guard::new();
        let apps_slot: Arc<Mutex<Option<Vec<apps::AppEntry>>>> = Arc::new(Mutex::new(None));
        {
            // Scanning the desktop/Start Menu shortcuts takes a moment — never on the UI thread.
            let slot = apps_slot.clone();
            let guard_for_scan = guard.clone();
            std::thread::spawn(move || {
                let running = guard_for_scan.running_apps();
                let list = apps::installed_apps(&running);
                if let Ok(mut s) = slot.lock() {
                    *s = Some(list);
                }
            });
        }
        App {
            store,
            guard,
            screen: Screen::Home,
            session: None,
            minutes: 60,
            apps: Vec::new(),
            apps_slot,
            apps_loading: true,
            app_search: String::new(),
            paper_pick: None,
            new_title: String::new(),
            new_subject: String::new(),
            new_total: String::new(),
            new_file: String::new(),
            editing: None,
            editing_score: String::new(),
            phrase: String::new(),
            update: Arc::new(Mutex::new(UpdateState::Idle)),
            auto_checked: false,
        }
    }

    fn start_test(&mut self, ctx: &egui::Context) {
        let picked = self
            .paper_pick
            .and_then(|id| self.store.papers.iter().find(|p| p.id == id).cloned());
        let (paper_id, title, total) = match picked {
            Some(p) => (Some(p.id), p.title.clone(), p.total_marks),
            None => (None, "Quick test".to_string(), 0.0),
        };
        let now = Instant::now();
        self.session = Some(Session {
            started: now,
            duration: Duration::from_secs(self.minutes as u64 * 60),
            paper_id,
            paper_title: title,
            total_marks: total,
            notes: String::new(),
            last_focus: now,
            finished: false,
            closed: Vec::new(),
        });
        self.phrase.clear();
        self.screen = Screen::Test;
        // The guard works on its own thread — this returns immediately.
        if self.store.settings.allow_only {
            self.guard.start(self.store.settings.whitelist.clone());
        } else {
            self.guard.stop();
        }
        ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(true));
        ctx.send_viewport_cmd(egui::ViewportCommand::WindowLevel(egui::WindowLevel::AlwaysOnTop));
    }

    fn end_test(&mut self, ctx: &egui::Context, emergency: bool) {
        self.guard.stop();
        let Some(s) = self.session.take() else { return };
        let elapsed = s.started.elapsed().as_secs() as i64;
        let id = self.store.new_id();
        self.store.attempts.push(Attempt {
            id,
            paper_id: s.paper_id,
            paper_title: s.paper_title,
            started_at: store::now() - elapsed,
            minutes: (elapsed / 60) as u32,
            score: None,
            total: s.total_marks,
            notes: s.notes,
            emergency_exit: emergency,
        });
        self.store.save();
        ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(false));
        ctx.send_viewport_cmd(egui::ViewportCommand::WindowLevel(egui::WindowLevel::Normal));
        self.editing = Some(id);
        self.editing_score.clear();
        self.screen = Screen::Progress;
    }

    fn tick_test(&mut self, ctx: &egui::Context) {
        let Some(mut s) = self.session.take() else { return };
        if !s.finished && s.started.elapsed() >= s.duration {
            s.finished = true;
        }
        if !s.finished {
            // The guard closes apps on its own thread; here we only read what it closed.
            let closed = self.guard.take_closed();
            if !closed.is_empty() {
                s.closed = closed;
            }
            if s.last_focus.elapsed() >= Duration::from_secs(1) {
                s.last_focus = Instant::now();
                ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            }
        }
        self.session = Some(s);
    }

    fn save_score(&mut self, id: u64) {
        let Ok(value) = self.editing_score.trim().parse::<f64>() else { return };
        if let Some(a) = self.store.attempts.iter_mut().find(|a| a.id == id) {
            a.score = Some(value);
            self.store.save();
        }
        self.editing = None;
        self.editing_score.clear();
    }

    fn add_paper(&mut self) {
        let title = self.new_title.trim().to_string();
        if title.is_empty() {
            return;
        }
        let total = self.new_total.trim().parse::<f64>().unwrap_or(0.0);
        let id = self.store.new_id();
        self.store.papers.push(Paper {
            id,
            title,
            subject: self.new_subject.trim().to_string(),
            total_marks: total,
            file: self.new_file.clone(),
            created_at: store::now(),
        });
        self.store.save();
        self.new_title.clear();
        self.new_subject.clear();
        self.new_total.clear();
        self.new_file.clear();
    }

    fn retake(&mut self, paper_id: u64) {
        self.paper_pick = Some(paper_id);
        self.screen = Screen::Setup;
    }

    fn sidebar(&mut self, ctx: &egui::Context) {
        egui::SidePanel::left("nav")
            .exact_width(252.0)
            .resizable(false)
            .frame(
                egui::Frame::none()
                    .fill(CANVAS)
                    .inner_margin(Margin::same(14.0)),
            )
            .show(ctx, |ui| {
                egui::Frame::none()
                    .fill(SURFACE)
                    .rounding(Rounding::same(30.0))
                    .inner_margin(Margin::same(16.0))
                    .shadow(egui::epaint::Shadow {
                        offset: egui::vec2(0.0, 10.0),
                        blur: 30.0,
                        spread: 0.0,
                        color: Color32::from_rgba_unmultiplied(21, 21, 21, 20),
                    })
                    .show(ui, |ui| {
                        ui.set_min_height(ui.available_height());
                        ui.set_min_width(ui.available_width());

                        // brand: a black rounded square with a white padlock + the name
                        ui.horizontal(|ui| {
                            let (rect, _) =
                                ui.allocate_exact_size(egui::vec2(34.0, 34.0), egui::Sense::hover());
                            let painter = ui.painter();
                            painter.rect_filled(rect, Rounding::same(11.0), INK);
                            let c = rect.center();
                            painter.circle_stroke(
                                c + egui::vec2(0.0, -3.0),
                                5.5,
                                Stroke::new(2.2, Color32::WHITE),
                            );
                            painter.rect_filled(
                                egui::Rect::from_center_size(
                                    c + egui::vec2(0.0, 3.5),
                                    egui::vec2(14.0, 11.0),
                                ),
                                Rounding::same(3.0),
                                Color32::WHITE,
                            );
                            ui.add_space(4.0);
                            ui.label(
                                RichText::new("LockIn")
                                    .size(19.0)
                                    .family(bold())
                                    .color(INK),
                            );
                        });
                        ui.add_space(18.0);

                        if nav_button(ui, "Dashboard", self.screen == Screen::Home) {
                            self.screen = Screen::Home;
                        }
                        if nav_button(
                            ui,
                            "Focus",
                            matches!(self.screen, Screen::Setup | Screen::Test),
                        ) {
                            self.screen = Screen::Setup;
                        }
                        if nav_button(
                            ui,
                            "Papers",
                            matches!(self.screen, Screen::Papers | Screen::Paper(_)),
                        ) {
                            self.screen = Screen::Papers;
                        }
                        if nav_button(ui, "Progress", self.screen == Screen::Progress) {
                            self.screen = Screen::Progress;
                        }

                        // footer: text size, the same zoom as Ctrl +/-
                        ui.with_layout(egui::Layout::bottom_up(egui::Align::Min), |ui| {
                            ui.add_space(4.0);
                            ui.horizontal(|ui| {
                                ui.label(RichText::new("Text size").size(11.5).color(FAINT));
                                if ui.button("−").clicked() {
                                    self.set_zoom(ctx, self.store.settings.zoom - 0.1);
                                }
                                ui.label(
                                    RichText::new(format!(
                                        "{:.0}%",
                                        self.store.settings.zoom * 100.0
                                    ))
                                    .size(11.5)
                                    .color(INK3),
                                );
                                if ui.button("+").clicked() {
                                    self.set_zoom(ctx, self.store.settings.zoom + 0.1);
                                }
                            });
                            ui.label(
                                RichText::new("Ctrl + / Ctrl − zoom the window")
                                    .size(11.0)
                                    .color(FAINT),
                            );
                            ui.label(
                                RichText::new(format!("build {}", update::build_short()))
                                    .size(11.0)
                                    .color(FAINT),
                            );
                        });
                    });
            });
    }

    fn refresh_apps(&mut self) {
        self.apps_loading = true;
        let slot = self.apps_slot.clone();
        let guard = self.guard.clone();
        std::thread::spawn(move || {
            let running = guard.running_apps();
            let list = apps::installed_apps(&running);
            if let Ok(mut s) = slot.lock() {
                *s = Some(list);
            }
        });
    }

    fn check_updates(&mut self) {
        if let Ok(mut st) = self.update.lock() {
            if matches!(*st, UpdateState::Checking | UpdateState::Downloading) {
                return;
            }
            *st = UpdateState::Checking;
        }
        let slot = self.update.clone();
        std::thread::spawn(move || {
            let next = match update::check_latest() {
                Ok(sha) if sha == update::BUILD => UpdateState::UpToDate,
                Ok(sha) => UpdateState::Available { sha },
                Err(e) => UpdateState::Failed(e),
            };
            if let Ok(mut st) = slot.lock() {
                *st = next;
            }
        });
    }

    fn download_update(&mut self) {
        if let Ok(mut st) = self.update.lock() {
            *st = UpdateState::Downloading;
        }
        let slot = self.update.clone();
        std::thread::spawn(move || {
            let dest = update::staged_exe();
            let next = match update::download_latest(&dest) {
                Ok(()) => UpdateState::Ready,
                Err(e) => UpdateState::Failed(e),
            };
            if let Ok(mut st) = slot.lock() {
                *st = next;
            }
        });
    }

    fn apply_update(&mut self) {
        let dest = update::staged_exe();
        if let Err(e) = update::apply_update(&dest) {
            if let Ok(mut st) = self.update.lock() {
                *st = UpdateState::Failed(e);
            }
        }
    }

    fn update_card(&mut self, ui: &mut egui::Ui) {
        let state = self
            .update
            .lock()
            .map(|g| g.clone())
            .unwrap_or(UpdateState::Idle);
        card(ui, SURFACE, |ui| {
            ui.horizontal(|ui| {
                ui.label(RichText::new("Updates").size(18.0).family(bold()).color(INK));
                ui.label(
                    RichText::new(format!("build {}", update::build_short()))
                        .size(12.0)
                        .color(FAINT),
                );
            });
            match &state {
                UpdateState::Idle => {
                    ui.label(RichText::new("Not checked yet.").size(12.5).color(INK3));
                }
                UpdateState::Checking => {
                    ui.label(
                        RichText::new("Checking GitHub for a newer build…")
                            .size(12.5)
                            .color(INK3),
                    );
                }
                UpdateState::UpToDate => {
                    ui.label(
                        RichText::new("You are on the latest build.")
                            .size(12.5)
                            .color(INK3),
                    );
                }
                UpdateState::Available { sha } => {
                    ui.label(
                        RichText::new(format!(
                            "A newer build is ready — {} (you have {}).",
                            update::short(sha),
                            update::build_short()
                        ))
                        .size(12.5)
                        .color(INK),
                    );
                }
                UpdateState::Downloading => {
                    ui.label(
                        RichText::new("Downloading the new exe…")
                            .size(12.5)
                            .color(INK3),
                    );
                }
                UpdateState::Ready => {
                    ui.label(
                        RichText::new("Update downloaded — restart to apply it.")
                            .size(12.5)
                            .color(INK),
                    );
                }
                UpdateState::Failed(e) => {
                    ui.label(
                        RichText::new(format!("Update check failed: {e}"))
                            .size(12.5)
                            .color(Color32::from_rgb(0xc6, 0x28, 0x28)),
                    );
                }
            }
            ui.horizontal(|ui| match state {
                UpdateState::Available { .. } => {
                    if primary_button(ui, "Download update").clicked() {
                        self.download_update();
                    }
                }
                UpdateState::Ready => {
                    if primary_button(ui, "Restart and update").clicked() {
                        self.apply_update();
                    }
                }
                _ => {
                    if ghost_button(ui, "Check for updates").clicked() {
                        self.check_updates();
                    }
                }
            });
        });
    }

    fn set_zoom(&mut self, ctx: &egui::Context, zoom: f32) {
        let z = zoom.clamp(0.6, 2.5);
        self.store.settings.zoom = z;
        ctx.set_zoom_factor(z);
        self.store.save();
    }
}

impl eframe::App for App {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        // Ctrl + / Ctrl - / Ctrl 0 zoom the whole window.
        let (zoom_in, zoom_out, zoom_reset) = ctx.input(|i| {
            let ctrl = i.modifiers.ctrl;
            (
                ctrl && (i.key_pressed(egui::Key::Plus) || i.key_pressed(egui::Key::Equals)),
                ctrl && i.key_pressed(egui::Key::Minus),
                ctrl && i.key_pressed(egui::Key::Num0),
            )
        });
        if zoom_in {
            self.set_zoom(ctx, self.store.settings.zoom + 0.1);
        }
        if zoom_out {
            self.set_zoom(ctx, self.store.settings.zoom - 0.1);
        }
        if zoom_reset {
            self.set_zoom(ctx, 1.0);
        }

        let loaded = self.apps_slot.lock().ok().and_then(|mut slot| slot.take());
        if let Some(list) = loaded {
            self.apps = list;
            self.apps_loading = false;
        }

        if !self.auto_checked {
            self.auto_checked = true;
            self.check_updates();
        }
        let pending = self
            .update
            .lock()
            .map(|st| matches!(*st, UpdateState::Checking | UpdateState::Downloading))
            .unwrap_or(false);
        if pending {
            ctx.request_repaint_after(Duration::from_millis(400));
        }

        // A running test cannot be closed with the window button.
        if self.session.is_some() && ctx.input(|i| i.viewport().close_requested()) {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
        }

        if self.session.is_some() {
            self.tick_test(ctx);
        }

        if self.screen == Screen::Test {
            // The dark focus stage, like the web app's Study Mode: no sidebar.
            egui::CentralPanel::default()
                .frame(egui::Frame::none().fill(DARK).inner_margin(Margin::same(28.0)))
                .show(ctx, |ui| self.ui_test(ui));
            return;
        }

        self.sidebar(ctx);

        egui::CentralPanel::default()
            .frame(
                egui::Frame::none()
                    .fill(CANVAS)
                    .inner_margin(Margin::same(26.0)),
            )
            .show(ctx, |ui| {
                egui::ScrollArea::vertical()
                    .auto_shrink([false; 2])
                    .show(ui, |ui| match self.screen {
                        Screen::Home => self.ui_home(ui),
                        Screen::Setup => self.ui_setup(ui),
                        Screen::Papers => self.ui_papers(ui),
                        Screen::Paper(index) => self.ui_paper(ui, index),
                        Screen::Progress => self.ui_progress(ui),
                        Screen::Test => {}
                    });
            });
    }
}

fn page_head(ui: &mut egui::Ui, eyebrow: &str, title: &str) {
    ui.label(RichText::new(eyebrow).size(13.0).color(INK3));
    ui.label(RichText::new(title).size(30.0).family(bold()).color(INK));
    ui.add_space(4.0);
}

impl App {
    fn ui_home(&mut self, ui: &mut egui::Ui) {
        page_head(ui, "Dashboard", "Welcome back");

        let papers = self.store.papers.len();
        let attempts = self.store.attempts.len();
        let scored: Vec<f64> = self
            .store
            .attempts
            .iter()
            .filter_map(|a| {
                a.score
                    .map(|s| if a.total > 0.0 { s / a.total * 100.0 } else { 0.0 })
            })
            .collect();
        let avg = if scored.is_empty() {
            0.0
        } else {
            scored.iter().sum::<f64>() / scored.len() as f64
        };

        ui.columns(3, |cols| {
            card(&mut cols[0], LIME, |ui| {
                ui.label(
                    RichText::new("Papers")
                        .size(15.0)
                        .family(bold())
                        .color(LIME_INK),
                );
                ui.label(RichText::new(papers.to_string()).size(54.0).family(bold()).color(INK));
                ui.label(
                    RichText::new("downloaded papers, ready to retake")
                        .size(12.0)
                        .color(LIME_INK),
                );
            });
            card(&mut cols[1], SURFACE, |ui| {
                ui.label(RichText::new("Attempts").size(13.0).color(INK3));
                ui.label(RichText::new(attempts.to_string()).size(54.0).family(bold()).color(INK));
                ui.label(RichText::new("tests sat in test mode").size(12.0).color(FAINT));
            });
            card(&mut cols[2], SURFACE, |ui| {
                ui.label(RichText::new("Average score").size(13.0).color(INK3));
                ui.label(RichText::new(format!("{:.0}%", avg)).size(54.0).family(bold()).color(INK));
                ui.label(RichText::new("across scored attempts").size(12.0).color(FAINT));
            });
        });

        ui.add_space(14.0);
        ui.horizontal(|ui| {
            if primary_button(ui, "Start test mode").clicked() {
                self.screen = Screen::Setup;
            }
            if ghost_button(ui, "Papers").clicked() {
                self.screen = Screen::Papers;
            }
            if ghost_button(ui, "Progress").clicked() {
                self.screen = Screen::Progress;
            }
        });

        ui.add_space(14.0);
        self.update_card(ui);
        ui.add_space(14.0);
        card(ui, SURFACE, |ui| {
            ui.label(RichText::new("How test mode works").size(18.0).family(bold()).color(INK));
            ui.add_space(4.0);
            for line in [
                "Pick a duration and tick the apps that may stay open, then start.",
                "The window goes fullscreen and always on top, refuses to close, and every two seconds closes any user app that is not on the whitelist.",
                "Type notes while you work — they are saved with the attempt when the timer ends.",
                "Ctrl + and Ctrl − zoom the window; Ctrl 0 resets it.",
                "Emergency exit: type END TEST to unlock early (the attempt is marked emergency exit).",
            ] {
                ui.label(RichText::new(format!("·  {line}")).size(13.0).color(INK2));
            }
        });
    }

    fn ui_setup(&mut self, ui: &mut egui::Ui) {
        page_head(ui, "Focus", "Test mode");
        ui.label(
            RichText::new("A timer you cannot casually cancel.")
                .size(13.5)
                .color(INK3),
        );
        ui.add_space(10.0);

        let papers: Vec<(u64, String)> = self
            .store
            .papers
            .iter()
            .map(|p| (p.id, format!("{} ({} marks)", p.title, p.total_marks)))
            .collect();

        ui.columns(2, |cols| {
            card(&mut cols[0], SURFACE, |ui| {
                ui.label(RichText::new("Start a test").size(18.0).family(bold()).color(INK));
                ui.add_space(6.0);

                ui.label(RichText::new("Duration").size(12.0).color(INK3));
                ui.horizontal_wrapped(|ui| {
                    for d in [25u32, 45, 60, 90, 120] {
                        if pill(ui, &format!("{d} min"), self.minutes == d).clicked() {
                            self.minutes = d;
                        }
                    }
                });
                ui.add(egui::Slider::new(&mut self.minutes, 10..=240).suffix(" min"));

                ui.add_space(6.0);
                ui.label(RichText::new("Paper").size(12.0).color(INK3));
                egui::ComboBox::from_id_salt("paper_pick")
                    .selected_text(match self.paper_pick {
                        Some(id) => papers
                            .iter()
                            .find(|(pid, _)| *pid == id)
                            .map(|(_, t)| t.clone())
                            .unwrap_or_else(|| "Quick test".to_string()),
                        None => "Quick test (no paper)".to_string(),
                    })
                    .show_ui(ui, |ui| {
                        ui.selectable_value(&mut self.paper_pick, None, "Quick test (no paper)");
                        for (id, label) in &papers {
                            ui.selectable_value(&mut self.paper_pick, Some(*id), label.as_str());
                        }
                    });

                ui.add_space(6.0);
                ui.checkbox(
                    &mut self.store.settings.allow_only,
                    "Allow only the apps on the whitelist — close every other user app",
                );

                ui.add_space(6.0);
                ui.horizontal(|ui| {
                    ui.label(RichText::new("Apps").size(12.0).color(INK3));
                    ui.label(
                        RichText::new(format!(
                            "{} apps · {} allowed to stay open",
                            self.apps.len(),
                            self.store.settings.whitelist.len()
                        ))
                        .size(11.5)
                        .color(FAINT),
                    );
                });
                ui.add(
                    egui::TextEdit::singleline(&mut self.app_search)
                        .hint_text("Search your desktop and Start Menu apps…")
                        .desired_width(f32::INFINITY),
                );
                egui::ScrollArea::vertical()
                    .id_salt("apps")
                    .max_height(230.0)
                    .show(ui, |ui| {
                        let q = self.app_search.trim().to_lowercase();
                        let mut shown = 0;
                        if self.apps_loading {
                            ui.label(
                                RichText::new("Scanning your desktop and Start Menu…")
                                    .size(12.0)
                                    .color(FAINT),
                            );
                        }
                        for i in 0..self.apps.len() {
                            let name = self.apps[i].name.clone();
                            let exe = self.apps[i].exe.clone();
                            if !q.is_empty()
                                && !name.to_lowercase().contains(&q)
                                && !exe.contains(&q)
                            {
                                continue;
                            }
                            shown += 1;
                            let mut on = self.store.settings.whitelist.iter().any(|w| w == &exe);
                            if ui
                                .checkbox(&mut on, format!("{name}   ({exe}.exe)"))
                                .changed()
                            {
                                if on {
                                    self.store.settings.whitelist.push(exe);
                                } else {
                                    self.store.settings.whitelist.retain(|w| w != &exe);
                                }
                                self.store.save();
                            }
                        }
                        if shown == 0 {
                            ui.label(
                                RichText::new("No app matches that search.").size(12.0).color(FAINT),
                            );
                        }
                    });

                ui.add_space(10.0);
                if primary_button(ui, "Start test").clicked() {
                    let ctx = ui.ctx().clone();
                    self.start_test(&ctx);
                }
            });

            card(&mut cols[1], SURFACE, |ui| {
                ui.label(RichText::new("What the lock does").size(18.0).family(bold()).color(INK));
                ui.add_space(4.0);
                for line in [
                    "Fullscreen, always on top, and the window will not close until the timer ends.",
                    "Every two seconds, user apps that are not on the whitelist are closed.",
                    "System processes (explorer, dwm, services) and C:\\Windows are never touched.",
                    "Notes, zoom and an emergency exit stay available the whole time.",
                ] {
                    ui.label(RichText::new(format!("·  {line}")).size(12.5).color(INK2));
                }
                ui.add_space(8.0);
                if ghost_button(ui, "Refresh apps").clicked() {
                    self.refresh_apps();
                }
                ui.label(
                    RichText::new(if self.apps_loading {
                        "Scanning your desktop and Start Menu…".to_string()
                    } else {
                        format!("{} apps listed", self.apps.len())
                    })
                    .size(12.0)
                    .color(FAINT),
                );
            });
        });
    }

    fn ui_test(&mut self, ui: &mut egui::Ui) {
        let Some(mut s) = self.session.take() else {
            self.screen = Screen::Home;
            return;
        };
        let remaining = s.duration.saturating_sub(s.started.elapsed());
        let elapsed = s.started.elapsed().as_secs_f32();
        let total = s.duration.as_secs_f32().max(1.0);
        let mut finish: Option<bool> = None;

        {
            let v = ui.visuals_mut();
            v.override_text_color = Some(DARK_TEXT);
            v.extreme_bg_color = DARK2;
            v.widgets.inactive.bg_fill = DARK2;
            v.widgets.inactive.bg_stroke = Stroke::new(1.0, DARK_LINE);
            v.widgets.hovered.bg_fill = DARK3;
            v.widgets.hovered.bg_stroke = Stroke::new(1.0, DARK_LINE);
            v.widgets.active.bg_fill = DARK3;
        }

        ui.horizontal(|ui| {
            ui.label(
                RichText::new("LockIn")
                    .size(18.0)
                    .family(bold())
                    .color(DARK_TEXT),
            );
            ui.label(RichText::new(s.paper_title.as_str()).size(12.5).color(DARK_MUTED));
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.label(
                    RichText::new(format!("{} min block", s.duration.as_secs() / 60))
                        .size(12.5)
                        .color(DARK_MUTED),
                );
            });
        });

        ui.add_space(18.0);
        ui.vertical_centered(|ui| {
            ui.label(RichText::new("TIME LEFT").size(12.0).color(DARK_MUTED));
            ui.label(
                RichText::new(fmt_countdown(remaining.as_secs()))
                    .size(128.0)
                    .color(DARK_TEXT),
            );
            if s.finished {
                ui.label(
                    RichText::new("Time is up — finish to save this attempt.")
                        .size(14.0)
                        .color(LIME),
                );
            }
        });

        // the lime progress line, like the web app's focus stage
        let (bar, _) = ui.allocate_exact_size(
            egui::vec2(ui.available_width(), 6.0),
            egui::Sense::hover(),
        );
        ui.painter().rect_filled(bar, Rounding::same(3.0), DARK_LINE);
        let p = (elapsed / total).clamp(0.0, 1.0);
        ui.painter().rect_filled(
            egui::Rect::from_min_size(bar.min, egui::vec2(bar.width() * p, bar.height())),
            Rounding::same(3.0),
            LIME,
        );

        ui.add_space(14.0);
        if !s.closed.is_empty() {
            ui.label(
                RichText::new(format!("Closed: {}", s.closed.join(", ")))
                    .size(12.0)
                    .color(DARK_MUTED),
            );
        }

        ui.label(RichText::new("Notes").size(13.0).color(DARK_MUTED));
        ui.add(
            egui::TextEdit::multiline(&mut s.notes)
                .desired_rows(8)
                .desired_width(f32::INFINITY)
                .hint_text("Write rough work, formulas, questions to revisit…"),
        );

        ui.add_space(12.0);
        ui.horizontal(|ui| {
            if s.finished {
                if primary_button(ui, "Finish and save").clicked() {
                    finish = Some(false);
                }
            } else {
                ui.label(RichText::new("Emergency exit — type END TEST to unlock early:").size(12.5).color(DARK_MUTED));
                ui.add(egui::TextEdit::singleline(&mut self.phrase).desired_width(170.0));
                let can = self.phrase.trim().eq_ignore_ascii_case("END TEST");
                if ui.add_enabled(can, egui::Button::new("End now")).clicked() {
                    finish = Some(true);
                }
            }
        });

        match finish {
            Some(emergency) => self.end_test(ui.ctx(), emergency),
            None => self.session = Some(s),
        }
    }

    fn ui_papers(&mut self, ui: &mut egui::Ui) {
        page_head(ui, "Papers", "Your papers");
        ui.label(
            RichText::new("Add a paper you downloaded, retake it, and track every attempt.")
                .size(13.5)
                .color(INK3),
        );
        ui.add_space(10.0);

        card(ui, SURFACE, |ui| {
            ui.label(RichText::new("Add a paper").size(18.0).family(bold()).color(INK));
            ui.add_space(4.0);
            ui.horizontal(|ui| {
                ui.label(RichText::new("Title").size(12.0).color(INK3));
                ui.add(egui::TextEdit::singleline(&mut self.new_title).desired_width(220.0));
                ui.label(RichText::new("Subject").size(12.0).color(INK3));
                ui.add(egui::TextEdit::singleline(&mut self.new_subject).desired_width(150.0));
                ui.label(RichText::new("Total marks").size(12.0).color(INK3));
                ui.add(egui::TextEdit::singleline(&mut self.new_total).desired_width(60.0));
            });
            ui.horizontal(|ui| {
                ui.label(RichText::new("PDF").size(12.0).color(INK3));
                ui.add(
                    egui::TextEdit::singleline(&mut self.new_file)
                        .desired_width(380.0)
                        .hint_text("path to the downloaded paper"),
                );
                if ghost_button(ui, "Pick file…").clicked() {
                    if let Some(path) = rfd::FileDialog::new()
                        .add_filter("Paper", &["pdf", "png", "jpg", "jpeg"])
                        .pick_file()
                    {
                        self.new_file = path.display().to_string();
                    }
                }
                if primary_button(ui, "Add paper").clicked() {
                    self.add_paper();
                }
            });
        });

        ui.add_space(12.0);
        let papers: Vec<Paper> = self.store.papers.clone();
        if papers.is_empty() {
            ui.label(
                RichText::new("No papers yet — add one above.")
                    .size(13.0)
                    .color(FAINT),
            );
        }
        for (index, p) in papers.iter().enumerate() {
            card(ui, SURFACE, |ui| {
                ui.horizontal(|ui| {
                    ui.label(RichText::new(p.title.as_str()).size(18.0).family(bold()).color(INK));
                    if !p.subject.is_empty() {
                        ui.label(RichText::new(p.subject.as_str()).size(12.5).color(INK3));
                    }
                    ui.label(
                        RichText::new(format!("{} marks", p.total_marks))
                            .size(12.5)
                            .color(FAINT),
                    );
                });
                if !p.file.is_empty() {
                    ui.label(RichText::new(p.file.as_str()).size(11.5).color(FAINT));
                }
                let mine: Vec<&Attempt> = self
                    .store
                    .attempts
                    .iter()
                    .filter(|a| a.paper_id == Some(p.id))
                    .collect();
                if mine.is_empty() {
                    ui.label(RichText::new("Not attempted yet.").size(12.5).color(FAINT));
                } else {
                    let best = mine
                        .iter()
                        .filter_map(|a| a.score)
                        .fold(None::<f64>, |acc, v| Some(acc.map_or(v, |m| m.max(v))));
                    ui.label(
                        RichText::new(format!(
                            "{} attempt(s){}",
                            mine.len(),
                            best.map(|b| format!(" · best {:.1}", b)).unwrap_or_default()
                        ))
                        .size(12.5)
                        .color(INK3),
                    );
                }
                ui.horizontal(|ui| {
                    if ghost_button(ui, "Open").clicked() {
                        self.screen = Screen::Paper(index);
                    }
                    if primary_button(ui, "Retake").clicked() {
                        self.retake(p.id);
                    }
                });
            });
            ui.add_space(10.0);
        }
    }

    fn ui_paper(&mut self, ui: &mut egui::Ui, index: usize) {
        let Some(p) = self.store.papers.get(index).cloned() else {
            self.screen = Screen::Papers;
            return;
        };
        ui.horizontal(|ui| {
            if ghost_button(ui, "← Papers").clicked() {
                self.screen = Screen::Papers;
            }
            ui.label(RichText::new(p.title.as_str()).size(28.0).family(bold()).color(INK));
        });
        ui.label(
            RichText::new(format!("{} · {} marks", p.subject, p.total_marks))
                .size(13.0)
                .color(INK3),
        );
        if !p.file.is_empty() {
            ui.label(RichText::new(p.file.as_str()).size(11.5).color(FAINT));
        }
        ui.add_space(8.0);
        if primary_button(ui, "Retake this paper").clicked() {
            self.retake(p.id);
        }
        ui.add_space(12.0);

        ui.label(RichText::new("Attempts").size(18.0).family(bold()).color(INK));
        let attempts: Vec<Attempt> = self
            .store
            .attempts
            .iter()
            .filter(|a| a.paper_id == Some(p.id))
            .cloned()
            .collect();
        if attempts.is_empty() {
            ui.label(RichText::new("No attempts yet.").size(13.0).color(FAINT));
            return;
        }
        for a in attempts.iter().rev() {
            self.attempt_row(ui, a);
        }
    }

    fn attempt_row(&mut self, ui: &mut egui::Ui, a: &Attempt) {
        card(ui, SURFACE, |ui| {
            ui.horizontal(|ui| {
                ui.label(RichText::new(fmt_time(a.started_at)).size(12.5).color(INK3));
                ui.label(
                    RichText::new(format!("{} min", a.minutes))
                        .size(12.5)
                        .color(FAINT),
                );
                if a.emergency_exit {
                    ui.label(
                        RichText::new("emergency exit")
                            .size(12.0)
                            .color(Color32::from_rgb(0x8a, 0x32, 0x07)),
                    );
                }
                match a.score {
                    Some(score) => {
                        let pct = if a.total > 0.0 { score / a.total * 100.0 } else { 0.0 };
                        ui.label(
                            RichText::new(format!("{:.1} / {:.0}  ({:.0}%)", score, a.total, pct))
                                .size(13.0)
                                .family(bold())
                                .color(INK),
                        );
                    }
                    None => {
                        if self.editing == Some(a.id) {
                            ui.add(
                                egui::TextEdit::singleline(&mut self.editing_score)
                                    .desired_width(70.0)
                                    .hint_text("score"),
                            );
                            if primary_button(ui, "Save").clicked() {
                                self.save_score(a.id);
                            }
                            if ghost_button(ui, "Cancel").clicked() {
                                self.editing = None;
                            }
                        } else if ghost_button(ui, "Add score").clicked() {
                            self.editing = Some(a.id);
                            self.editing_score.clear();
                        }
                    }
                }
            });
            if !a.notes.trim().is_empty() {
                ui.collapsing("Notes", |ui| {
                    ui.label(
                        RichText::new(a.notes.as_str())
                            .size(12.5)
                            .family(FontFamily::Monospace)
                            .color(INK2),
                    );
                });
            }
        });
        ui.add_space(8.0);
    }

    fn ui_progress(&mut self, ui: &mut egui::Ui) {
        page_head(ui, "Progress", "Your attempts");
        if self.store.attempts.is_empty() {
            ui.label(
                RichText::new("No attempts yet — start a test to see progress here.")
                    .size(13.0)
                    .color(FAINT),
            );
            return;
        }
        let attempts: Vec<Attempt> = self.store.attempts.clone();
        for a in attempts.iter().rev() {
            ui.label(
                RichText::new(a.paper_title.as_str())
                    .size(14.0)
                    .family(bold())
                    .color(INK),
            );
            self.attempt_row(ui, a);
        }
    }
}

fn log_line(message: &str) {
    use std::io::Write;
    let dir = store::data_dir();
    let _ = std::fs::create_dir_all(&dir);
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("desktop.log"))
    {
        let _ = writeln!(file, "[{}] {}", store::now(), message);
    }
}

fn native_options(renderer: eframe::Renderer) -> eframe::NativeOptions {
    eframe::NativeOptions {
        renderer,
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1180.0, 780.0])
            .with_min_inner_size([860.0, 560.0])
            .with_title("LockIn"),
        ..Default::default()
    }
}

fn main() -> eframe::Result<()> {
    std::panic::set_hook(Box::new(|info| {
        log_line(&format!("panic: {info}"));
    }));

    // wgpu draws through Direct3D 12 (and WARP software rendering when there is
    // no GPU driver); glow needs OpenGL 2 and a black window on machines without
    // it, so glow is only the fallback.
    match eframe::run_native(
        "LockIn",
        native_options(eframe::Renderer::Wgpu),
        Box::new(|cc| Ok(Box::new(App::new(cc)))),
    ) {
        Ok(()) => Ok(()),
        Err(err) => {
            log_line(&format!("wgpu renderer failed: {err}"));
            match eframe::run_native(
                "LockIn",
                native_options(eframe::Renderer::Glow),
                Box::new(|cc| Ok(Box::new(App::new(cc)))),
            ) {
                Ok(()) => Ok(()),
                Err(err2) => {
                    log_line(&format!("glow renderer failed: {err2}"));
                    rfd::MessageDialog::new()
                        .set_title("LockIn could not start")
                        .set_description(format!(
                            "LockIn could not open a window on this machine.\n\nwgpu: {err}\nglow: {err2}\n\nA log is in %APPDATA%\\LockIn\\desktop.log"
                        ))
                        .show();
                    Err(err2)
                }
            }
        }
    }
}

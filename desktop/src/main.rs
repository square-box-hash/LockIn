//! LockIn Desktop — a pure-Rust Windows app.
//!
//! Test mode is a hard lock: the window goes fullscreen, always on top and
//! refuses to close, and every user app that is not on the whitelist is closed
//! every two seconds until the countdown ends. Notes typed during the test are
//! saved with the attempt; papers, scores and progress live in one JSON file.

use eframe::egui;
use std::time::{Duration, Instant};

mod lock;
mod store;

use store::{fmt_countdown, fmt_time, Attempt, Paper, Store};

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
    last_guard: Instant,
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
    running: Vec<String>,
    paper_pick: Option<u64>,
    new_title: String,
    new_subject: String,
    new_total: String,
    new_file: String,
    editing: Option<u64>,
    editing_score: String,
    phrase: String,
    notice: String,
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Self {
        let store = Store::load();
        cc.egui_ctx.set_zoom_factor(store.settings.zoom);
        cc.egui_ctx.set_visuals(egui::Visuals::dark());
        let mut guard = lock::Guard::new();
        let running = guard.running_apps();
        App {
            store,
            guard,
            screen: Screen::Home,
            session: None,
            minutes: 60,
            running,
            paper_pick: None,
            new_title: String::new(),
            new_subject: String::new(),
            new_total: String::new(),
            new_file: String::new(),
            editing: None,
            editing_score: String::new(),
            phrase: String::new(),
            notice: String::new(),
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
            last_guard: now,
            last_focus: now,
            finished: false,
            closed: Vec::new(),
        });
        self.phrase.clear();
        self.screen = Screen::Test;
        ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(true));
        ctx.send_viewport_cmd(egui::ViewportCommand::WindowLevel(egui::WindowLevel::AlwaysOnTop));
    }

    fn end_test(&mut self, ctx: &egui::Context, emergency: bool) {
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
            if s.last_guard.elapsed() >= Duration::from_secs(2) {
                s.last_guard = Instant::now();
                if self.store.settings.allow_only {
                    let closed = self.guard.enforce(&self.store.settings.whitelist);
                    if !closed.is_empty() {
                        s.closed = closed;
                    }
                }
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
        if let Some(p) = self.store.papers.iter().find(|p| p.id == paper_id) {
            if p.total_marks > 0.0 {
                self.new_total = format!("{:.0}", p.total_marks);
            }
        }
        self.screen = Screen::Setup;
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
        if zoom_in || zoom_out || zoom_reset {
            let mut z = self.store.settings.zoom;
            if zoom_in {
                z = (z + 0.1).min(2.5);
            }
            if zoom_out {
                z = (z - 0.1).max(0.6);
            }
            if zoom_reset {
                z = 1.0;
            }
            self.store.settings.zoom = z;
            ctx.set_zoom_factor(z);
            self.store.save();
        }

        // A running test cannot be closed with the window button.
        if self.session.is_some() && ctx.input(|i| i.viewport().close_requested()) {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
        }

        if self.session.is_some() {
            self.tick_test(ctx);
        }

        let in_test = self.session.is_some();
        if !in_test {
            egui::TopBottomPanel::top("nav").show(ctx, |ui| {
                ui.add_space(4.0);
                ui.horizontal(|ui| {
                    ui.heading("LockIn");
                    ui.add_space(12.0);
                    if ui.selectable_label(self.screen == Screen::Home, "Home").clicked() {
                        self.screen = Screen::Home;
                    }
                    if ui.selectable_label(self.screen == Screen::Setup, "Test mode").clicked() {
                        self.screen = Screen::Setup;
                    }
                    if ui
                        .selectable_label(matches!(self.screen, Screen::Papers | Screen::Paper(_)), "Papers")
                        .clicked()
                    {
                        self.screen = Screen::Papers;
                    }
                    if ui.selectable_label(self.screen == Screen::Progress, "Progress").clicked() {
                        self.screen = Screen::Progress;
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.button("−").clicked() {
                            self.store.settings.zoom = (self.store.settings.zoom - 0.1).max(0.6);
                            ctx.set_zoom_factor(self.store.settings.zoom);
                        }
                        ui.label(format!("{:.0}%", self.store.settings.zoom * 100.0));
                        if ui.button("+").clicked() {
                            self.store.settings.zoom = (self.store.settings.zoom + 0.1).min(2.5);
                            ctx.set_zoom_factor(self.store.settings.zoom);
                        }
                    });
                });
                ui.add_space(4.0);
            });
        }

        egui::CentralPanel::default().show(ctx, |ui| {
            match self.screen {
                Screen::Home => self.ui_home(ui),
                Screen::Setup => self.ui_setup(ui),
                Screen::Test => self.ui_test(ui),
                Screen::Papers => self.ui_papers(ui),
                Screen::Paper(index) => self.ui_paper(ui, index),
                Screen::Progress => self.ui_progress(ui),
            }
        });
    }
}

fn stat(ui: &mut egui::Ui, label: &str, value: &str) {
    ui.vertical(|ui| {
        ui.label(egui::RichText::new(value).size(30.0).strong());
        ui.label(egui::RichText::new(label).size(12.0).weak());
    });
    ui.add_space(28.0);
}

impl App {
    fn ui_home(&mut self, ui: &mut egui::Ui) {
        ui.add_space(16.0);
        ui.heading("LockIn Desktop");
        ui.label("A hard test mode, notes, papers, scores and progress — pure Rust, for Windows.");
        ui.add_space(20.0);

        let papers = self.store.papers.len();
        let attempts = self.store.attempts.len();
        let scored: Vec<f64> = self
            .store
            .attempts
            .iter()
            .filter_map(|a| a.score.map(|s| if a.total > 0.0 { s / a.total * 100.0 } else { 0.0 }))
            .collect();
        let avg = if scored.is_empty() {
            0.0
        } else {
            scored.iter().sum::<f64>() / scored.len() as f64
        };
        ui.horizontal(|ui| {
            stat(ui, "papers", &papers.to_string());
            stat(ui, "attempts", &attempts.to_string());
            stat(ui, "average", &format!("{:.0}%", avg));
        });

        ui.add_space(16.0);
        ui.horizontal(|ui| {
            if ui.button("Start test mode").clicked() {
                self.screen = Screen::Setup;
            }
            if ui.button("Papers").clicked() {
                self.screen = Screen::Papers;
            }
            if ui.button("Progress").clicked() {
                self.screen = Screen::Progress;
            }
        });
        ui.add_space(20.0);
        ui.label(
            egui::RichText::new(
                "During a test the window is fullscreen and always on top, every app not on the whitelist is closed \
                 every two seconds, and Ctrl + / Ctrl - zoom the window. Type notes while you work — they are saved \
                 with the attempt when the timer ends.",
            )
            .weak(),
        );
    }

    fn ui_setup(&mut self, ui: &mut egui::Ui) {
        ui.add_space(8.0);
        ui.heading("Test mode");
        ui.add_space(8.0);

        ui.horizontal(|ui| {
            ui.label("Duration");
            ui.add(egui::Slider::new(&mut self.minutes, 10..=240).suffix(" min"));
        });

        let papers: Vec<(u64, String)> = self
            .store
            .papers
            .iter()
            .map(|p| (p.id, format!("{} ({} marks)", p.title, p.total_marks)))
            .collect();
        egui::ComboBox::from_label("Paper")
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

        ui.add_space(8.0);
        ui.checkbox(
            &mut self.store.settings.allow_only,
            "Allow only the apps on the whitelist — close every other user app",
        );

        ui.add_space(8.0);
        ui.horizontal(|ui| {
            ui.label("Whitelist (apps that may stay open)");
            if ui.button("Refresh running apps").clicked() {
                self.running = self.guard.running_apps();
            }
        });
        egui::ScrollArea::vertical()
            .max_height(260.0)
            .show(ui, |ui| {
                let running = self.running.clone();
                for app in running {
                    let mut on = self.store.settings.whitelist.iter().any(|w| w == &app);
                    if ui.checkbox(&mut on, app.as_str()).changed() {
                        if on {
                            self.store.settings.whitelist.push(app.clone());
                        } else {
                            self.store.settings.whitelist.retain(|w| w != &app);
                        }
                        self.store.save();
                    }
                }
            });

        ui.add_space(12.0);
        if ui.button("Start test").clicked() {
            let ctx = ui.ctx().clone();
            self.start_test(&ctx);
        }
    }

    fn ui_test(&mut self, ui: &mut egui::Ui) {
        let Some(mut s) = self.session.take() else {
            self.screen = Screen::Home;
            return;
        };
        let remaining = s.duration.saturating_sub(s.started.elapsed());
        let mut finish: Option<bool> = None;

        ui.add_space(10.0);
        ui.vertical_centered(|ui| {
            ui.label(
                egui::RichText::new(fmt_countdown(remaining.as_secs()))
                    .size(64.0)
                    .strong(),
            );
            ui.label(format!("{} · {} min", s.paper_title, s.duration.as_secs() / 60));
            if s.finished {
                ui.colored_label(egui::Color32::from_rgb(120, 220, 140), "Time is up — finish to save this attempt.");
            }
        });
        ui.add_space(10.0);

        if !s.closed.is_empty() {
            ui.label(
                egui::RichText::new(format!("Closed: {}", s.closed.join(", "))).weak(),
            );
        }

        ui.label("Notes");
        ui.add(
            egui::TextEdit::multiline(&mut s.notes)
                .desired_rows(10)
                .desired_width(f32::INFINITY)
                .hint_text("Write rough work, formulas, questions to revisit…"),
        );

        ui.add_space(12.0);
        ui.horizontal(|ui| {
            if s.finished {
                if ui.button("Finish and save").clicked() {
                    finish = Some(false);
                }
            } else {
                ui.label("Emergency exit — type END TEST to unlock early:");
                ui.add(egui::TextEdit::singleline(&mut self.phrase).desired_width(180.0));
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
        ui.add_space(8.0);
        ui.heading("Papers");
        ui.add_space(8.0);

        ui.group(|ui| {
            ui.label("Add a paper you downloaded");
            ui.horizontal(|ui| {
                ui.label("Title");
                ui.text_edit_singleline(&mut self.new_title);
                ui.label("Subject");
                ui.text_edit_singleline(&mut self.new_subject);
                ui.label("Total marks");
                ui.add(egui::TextEdit::singleline(&mut self.new_total).desired_width(70.0));
            });
            ui.horizontal(|ui| {
                ui.label("PDF");
                ui.add(
                    egui::TextEdit::singleline(&mut self.new_file)
                        .desired_width(420.0)
                        .hint_text("path to the downloaded paper"),
                );
                if ui.button("Pick file…").clicked() {
                    if let Some(path) = rfd::FileDialog::new()
                        .add_filter("Paper", &["pdf", "png", "jpg", "jpeg"])
                        .pick_file()
                    {
                        self.new_file = path.display().to_string();
                    }
                }
                if ui.button("Add paper").clicked() {
                    self.add_paper();
                }
            });
        });

        ui.add_space(10.0);
        let papers: Vec<Paper> = self.store.papers.clone();
        if papers.is_empty() {
            ui.label("No papers yet — add one above.");
        }
        egui::ScrollArea::vertical().show(ui, |ui| {
            for (index, p) in papers.iter().enumerate() {
                ui.group(|ui| {
                    ui.horizontal(|ui| {
                        ui.heading(p.title.as_str());
                        if !p.subject.is_empty() {
                            ui.label(egui::RichText::new(p.subject.as_str()).weak());
                        }
                        ui.label(format!("{} marks", p.total_marks));
                    });
                    if !p.file.is_empty() {
                        ui.label(egui::RichText::new(p.file.as_str()).monospace().weak());
                    }
                    let mine: Vec<&Attempt> = self
                        .store
                        .attempts
                        .iter()
                        .filter(|a| a.paper_id == Some(p.id))
                        .collect();
                    if mine.is_empty() {
                        ui.label("Not attempted yet.");
                    } else {
                        let best = mine
                            .iter()
                            .filter_map(|a| a.score)
                            .fold(None::<f64>, |acc, v| Some(acc.map_or(v, |m| m.max(v))));
                        ui.label(format!(
                            "{} attempt(s){}",
                            mine.len(),
                            best.map(|b| format!(" · best {:.1}", b)).unwrap_or_default()
                        ));
                    }
                    ui.horizontal(|ui| {
                        if ui.button("Open").clicked() {
                            self.screen = Screen::Paper(index);
                        }
                        if ui.button("Retake").clicked() {
                            self.retake(p.id);
                        }
                    });
                });
                ui.add_space(6.0);
            }
        });
    }

    fn ui_paper(&mut self, ui: &mut egui::Ui, index: usize) {
        let Some(p) = self.store.papers.get(index).cloned() else {
            self.screen = Screen::Papers;
            return;
        };
        ui.add_space(8.0);
        ui.horizontal(|ui| {
            if ui.button("← Papers").clicked() {
                self.screen = Screen::Papers;
            }
            ui.heading(p.title.as_str());
        });
        ui.label(format!("{} · {} marks", p.subject, p.total_marks));
        if !p.file.is_empty() {
            ui.label(egui::RichText::new(p.file.as_str()).monospace().weak());
        }
        ui.add_space(8.0);
        if ui.button("Retake this paper").clicked() {
            self.retake(p.id);
        }
        ui.add_space(10.0);

        ui.label("Attempts");
        let attempts: Vec<Attempt> = self
            .store
            .attempts
            .iter()
            .filter(|a| a.paper_id == Some(p.id))
            .cloned()
            .collect();
        if attempts.is_empty() {
            ui.label("No attempts yet.");
            return;
        }
        egui::ScrollArea::vertical().show(ui, |ui| {
            for a in attempts.iter().rev() {
                self.attempt_row(ui, a);
            }
        });
    }

    fn attempt_row(&mut self, ui: &mut egui::Ui, a: &Attempt) {
        ui.group(|ui| {
            ui.horizontal(|ui| {
                ui.label(fmt_time(a.started_at));
                ui.label(format!("{} min", a.minutes));
                if a.emergency_exit {
                    ui.colored_label(egui::Color32::from_rgb(230, 150, 120), "emergency exit");
                }
                match a.score {
                    Some(score) => {
                        let pct = if a.total > 0.0 { score / a.total * 100.0 } else { 0.0 };
                        ui.label(format!("{:.1} / {:.0}  ({:.0}%)", score, a.total, pct));
                    }
                    None => {
                        if self.editing == Some(a.id) {
                            ui.add(
                                egui::TextEdit::singleline(&mut self.editing_score)
                                    .desired_width(70.0)
                                    .hint_text("score"),
                            );
                            if ui.button("Save").clicked() {
                                self.save_score(a.id);
                            }
                            if ui.button("Cancel").clicked() {
                                self.editing = None;
                            }
                        } else if ui.button("Add score").clicked() {
                            self.editing = Some(a.id);
                            self.editing_score.clear();
                        }
                    }
                }
            });
            if !a.notes.trim().is_empty() {
                ui.collapsing("Notes", |ui| {
                    ui.label(egui::RichText::new(a.notes.as_str()).monospace());
                });
            }
        });
    }

    fn ui_progress(&mut self, ui: &mut egui::Ui) {
        ui.add_space(8.0);
        ui.heading("Progress");
        ui.add_space(8.0);
        if self.store.attempts.is_empty() {
            ui.label("No attempts yet — start a test to see progress here.");
            return;
        }
        let attempts: Vec<Attempt> = self.store.attempts.clone();
        egui::ScrollArea::vertical().show(ui, |ui| {
            for a in attempts.iter().rev() {
                ui.horizontal(|ui| {
                    ui.label(format!("{:<24}", a.paper_title));
                    ui.label(fmt_time(a.started_at));
                });
                self.attempt_row(ui, a);
                ui.add_space(4.0);
            }
        });
    }
}

fn main() -> eframe::Result<()> {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1080.0, 760.0])
            .with_min_inner_size([720.0, 520.0])
            .with_title("LockIn"),
        ..Default::default()
    };
    eframe::run_native(
        "LockIn",
        options,
        Box::new(|cc| Ok(Box::new(App::new(cc)))),
    )
}

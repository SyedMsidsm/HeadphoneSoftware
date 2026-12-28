#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
//! Muffs Mission Control. One thread ("desk") owns the sound devices and does every job; the page only shows and asks.
mod audio;
mod buttons;
mod eq;
mod media;
mod press;
mod store;

use audio::{Live, Sound};
use media::Do;
use serde::Serialize;
use std::{
    path::PathBuf,
    process::Command,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering::Relaxed},
        mpsc::{Receiver, RecvTimeoutError, Sender, channel},
    },
    thread,
    time::{Duration, Instant},
};
use store::{HANDY, NORMAL, Store};
use tauri::{
    AppHandle, DeviceEventFilter, Emitter, LogicalSize, Manager, PhysicalPosition, RunEvent, State, WebviewWindowBuilder, WindowEvent,
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use windows::{
    Win32::{
        Foundation::{ERROR_TIMEOUT, GetLastError, HWND, LPARAM, WPARAM},
        System::{DataExchange::COPYDATASTRUCT, Registry::*, Threading::CreateMutexW},
        UI::{Shell::ShellExecuteW, WindowsAndMessaging::{FindWindowW, PostMessageW, SMTO_NORMAL, SW_SHOWNORMAL, SendMessageTimeoutW, WM_APP, WM_COPYDATA}},
    },
    core::{HSTRING, w},
};

const POLL: Duration = Duration::from_millis(200);
const APO_PAGE: &str = "https://sourceforge.net/projects/equalizerapo/";

enum Msg {
    Press(usize),
    Bluetooth(Do),
    Job(String),
    Volume(i32),
    Mute(bool),
    Mic(i32),
    MicMute(bool),
    Pretend(Live),
}

struct App {
    store: Mutex<Store>,
    live: Mutex<Live>,
    eq_step: Mutex<Option<u8>>,
    /// The latest pop-up message, for a pop-up window that is still opening.
    said: Mutex<Option<Say>>,
    to_desk: Sender<Msg>,
    file: PathBuf,
}

/// A short message: a picture (a sign with or without a line through it, or a patch) and a few words.
#[derive(Clone, Serialize)]
struct Say {
    text: String,
    sign: &'static str,
    off: bool,
    patch: Option<String>,
}

/* ---------- tests: a debug build with MUFFS_TEST=folder never touches the real headphones, Handy or Windows ---------- */
fn test() -> Option<&'static PathBuf> {
    static T: OnceLock<Option<PathBuf>> = OnceLock::new();
    T.get_or_init(|| if cfg!(debug_assertions) { std::env::var_os("MUFFS_TEST").map(PathBuf::from) } else { None }).as_ref()
}
/// In a test, writes down what would have been done and returns true.
fn only_noted(what: &str) -> bool {
    use std::io::Write;
    let Some(folder) = test() else { return false };
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(folder.join("did.txt")) {
        let _ = writeln!(f, "{what}");
    }
    true
}
static LISTENER: AtomicIsize = AtomicIsize::new(0);

/* ---------- windows and messages ---------- */
/// A window needs a whole browser (about 150 MB), so each one is made when it is wanted and thrown away
/// this long after it was hidden. Without windows the app is about 5 MB.
const KEEP: Duration = Duration::from_secs(10);
/// Goes up each time the window is shown or hidden, so an old timer knows it is too late.
static MAIN: AtomicU32 = AtomicU32::new(0);
static POP: AtomicU32 = AtomicU32::new(0);

/// Makes a window out of sight. Its page calls `ready` or `message` to be shown. Not on the main thread: that would lock up.
fn make(app: &AppHandle, label: &'static str) {
    let app = app.clone();
    thread::spawn(move || {
        let Some(c) = app.config().app.windows.iter().find(|c| c.label == label) else { return };
        match WebviewWindowBuilder::from_config(&app, c).and_then(|b| b.build()) {
            Ok(w) if label == "main" => {
                if let Ok(Some(m)) = w.primary_monitor() {
                    let area = m.work_area().size.to_logical::<f64>(m.scale_factor());
                    let fit = (area.width / 1120.).min(area.height / 708.).min(1.);
                    let _ = (w.set_size(LogicalSize::new(1120. * fit, 708. * fit)), w.center());
                }
            }
            Ok(w) => drop(w.set_ignore_cursor_events(true)),
            Err(tauri::Error::WindowLabelAlreadyExists(_) | tauri::Error::WebviewLabelAlreadyExists(_)) => {} // asked twice, one is enough
            Err(e) => eprintln!("window {label}: {e}"),
        }
    });
}

/// Throws the window away after `KEEP`, unless `count` moves on first.
fn drop_later(app: &AppHandle, label: &'static str, count: &'static AtomicU32) {
    let (app, me) = (app.clone(), count.load(Relaxed));
    thread::spawn(move || {
        thread::sleep(KEEP);
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(w) = handle.get_webview_window(label).filter(|_| count.load(Relaxed) == me) {
                let _ = w.destroy();
            }
        });
    });
}

fn show(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        MAIN.fetch_add(1, Relaxed);
        match handle.get_webview_window("main") {
            Some(w) => drop((w.show(), w.unminimize(), w.set_focus())),
            None => make(&handle, "main"),
        }
    });
}

fn say(app: &AppHandle, text: impl Into<String>, sign: &'static str, off: bool, patch: Option<String>) {
    let s = Say { text: text.into(), sign, off, patch };
    let st = app.state::<App>();
    if !st.store.lock().unwrap().set.pop {
        return;
    }
    if app.get_webview_window("main").is_some_and(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false)) {
        let _ = app.emit_to("main", "say", s);
        return;
    }
    *st.said.lock().unwrap() = Some(s.clone());
    if app.get_webview_window("pop").is_none() {
        return make(app, "pop"); // its page asks for the message
    }
    show_pop(app);
    let _ = app.emit_to("pop", "say", s);
}

fn show_pop(app: &AppHandle) {
    let Some(pop) = app.get_webview_window("pop") else { return };
    let me = POP.fetch_add(1, Relaxed) + 1;
    if let Ok(Some(m)) = pop.primary_monitor() {
        let (area, size) = (m.work_area(), pop.outer_size().unwrap_or_default());
        let x = area.position.x + (area.size.width as i32 - size.width as i32) / 2;
        let y = area.position.y + area.size.height as i32 - size.height as i32;
        let _ = pop.set_position(PhysicalPosition::new(x, y));
    }
    let _ = pop.show();
    let app = app.clone();
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(2600));
        if POP.load(Relaxed) == me {
            let _ = pop.hide();
            drop_later(&app, "pop", &POP);
        }
    });
}

fn close_main(app: &AppHandle) {
    let st = app.state::<App>();
    let (stay, told) = {
        let s = st.store.lock().unwrap();
        (s.set.stay, s.told)
    };
    if !stay {
        return app.exit(0);
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
        MAIN.fetch_add(1, Relaxed);
        drop_later(app, "main", &MAIN); // not at once: the page may still be saving, and it may be opened again
    }
    if !told {
        say(app, "Still running, next to the clock", "", false, None);
        change(app, |s| s.told = true);
    }
}

fn draw_tray(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let app = &handle;
        let st = app.state::<App>();
        let (s, mic, ready) = (st.store.lock().unwrap().clone(), st.live.lock().unwrap().clone(), st.eq_step.lock().unwrap().is_none());
        let make = || -> tauri::Result<Menu<tauri::Wry>> {
            let menu = Menu::new(app)?;
            let line = || PredefinedMenuItem::separator(app);
            menu.append(&MenuItem::with_id(app, "open", "Open", true, None::<&str>)?)?;
            menu.append(&line()?)?;
            for (i, p) in s.profiles.iter().enumerate() {
                menu.append(&CheckMenuItem::with_id(app, format!("p{i}"), p.name.replace('&', "&&"), true, i == s.current, None::<&str>)?)?;
            }
            menu.append(&line()?)?;
            menu.append(&CheckMenuItem::with_id(app, "mic", "Mute mic", mic.has_mic, mic.mic_muted, None::<&str>)?)?;
            menu.append(&CheckMenuItem::with_id(app, "eq", "Equaliser on", ready, ready && s.eq_on, None::<&str>)?)?;
            menu.append(&line()?)?;
            menu.append(&MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?)?;
            Ok(menu)
        };
        if let (Some(tray), Ok(menu)) = (app.tray_by_id("tray"), make()) {
            let _ = tray.set_menu(Some(menu));
        }
    });
}

fn on_menu(app: &AppHandle, id: &str) {
    let desk = &app.state::<App>().to_desk;
    match id {
        "open" => show(app),
        "mic" => drop(desk.send(Msg::Job("Mute microphone".into()))),
        "eq" => drop(desk.send(Msg::Job("Equaliser on/off".into()))),
        "quit" => app.exit(0),
        _ => {
            if let Some(i) = id.strip_prefix('p').and_then(|n| n.parse().ok()) {
                choose(app, i);
            }
        }
    }
    draw_tray(app); // Windows flips the tick by itself; put back the truth
}

/* ---------- what is chosen, and making it so ---------- */
/// Changes the settings from this side and tells the page.
fn change(app: &AppHandle, how: impl FnOnce(&mut Store)) {
    let st = app.state::<App>();
    let now = {
        let mut s = st.store.lock().unwrap();
        how(&mut s);
        *s = s.clone().tidy();
        s.clone()
    };
    let _ = app.emit_to("main", "changed", &now);
    apply(app);
}

fn choose(app: &AppHandle, i: usize) {
    change(app, |s| s.current = i.min(s.profiles.len() - 1));
    let p = app.state::<App>().store.lock().unwrap().mine().clone();
    say(app, p.name, "", false, Some(p.patch));
}

fn eq_folder() -> Option<PathBuf> {
    match test() { Some(t) => Some(t.join("apo")).filter(|p| p.is_dir()), None => eq::folder() }
}
fn eq_step(outs: &[String]) -> Option<u8> {
    match test() {
        Some(t) => std::fs::read_to_string(t.join("step.txt")).ok().and_then(|s| s.trim().parse().ok()),
        None => eq::step(outs),
    }
}

/// Saves the settings and puts all of them into effect.
fn apply(app: &AppHandle) {
    let st = app.state::<App>();
    let s = st.store.lock().unwrap().clone();
    if let Err(e) = s.save(&st.file) {
        eprintln!("could not save: {e}");
    }
    let p = s.mine();
    let mut taken = 1; // Power is always ours: Windows cannot tell once and 3 times apart
    for (n, job) in p.jobs.iter().enumerate() {
        taken |= ((job != NORMAL[n]) as u8) << n;
    }
    buttons::TAKEN.store(taken, Relaxed);
    if let Some(folder) = eq_folder() {
        if let Err(e) = eq::write(&folder, &eq::text(s.eq_on.then_some(&p.eq), &s.outs)) {
            eprintln!("could not write the equaliser file: {e}");
            static SAID: AtomicBool = AtomicBool::new(false);
            if !SAID.swap(true, Relaxed) {
                say(app, "Windows blocked the equaliser file", "eq", true, None);
            }
        }
    }
    start_with_windows(s.set.boot);
    join_line(app);
    draw_tray(app);
}

fn start_with_windows(on: bool) {
    static LAST: Mutex<Option<bool>> = Mutex::new(None);
    if LAST.lock().unwrap().replace(on) == Some(on) || only_noted(&format!("start with Windows: {on}")) {
        return;
    }
    let (path, name) = (w!(r"Software\Microsoft\Windows\CurrentVersion\Run"), w!("Muffs Mission Control"));
    let Ok(exe) = std::env::current_exe() else { return };
    let line: Vec<u16> = format!("\"{}\" --hidden\0", exe.display()).encode_utf16().collect();
    unsafe {
        let _ = if on { RegSetKeyValueW(HKEY_CURRENT_USER, path, name, REG_SZ.0, Some(line.as_ptr().cast()), line.len() as u32 * 2) } else { RegDeleteKeyValueW(HKEY_CURRENT_USER, path, name) };
    }
}

/// Over Bluetooth, presses are caught only while a button that can be caught there has another job.
fn wants_line(app: &AppHandle) -> bool {
    let st = app.state::<App>();
    let jobs = st.store.lock().unwrap().mine().jobs.clone();
    st.live.lock().unwrap().link == "bt" && [0, 3, 5].iter().any(|n| jobs[*n] != NORMAL[*n])
}
fn join_line(app: &AppHandle) {
    static LAST: Mutex<bool> = Mutex::new(false);
    let on = wants_line(app);
    let mut last = LAST.lock().unwrap();
    if *last == on || only_noted(&format!("first in line for Bluetooth buttons: {on}")) {
        *last = on;
        return;
    }
    *last = on;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let desk = handle.state::<App>().to_desk.clone();
        if let Err(e) = media::join_line(on, move |d| drop(desk.send(Msg::Bluetooth(d)))) {
            eprintln!("Bluetooth buttons: {e}");
        }
    });
}

/* ---------- the desk: one thread that owns the sound devices and does the jobs ---------- */
struct Desk {
    app: AppHandle,
    sound: Sound,
    pretend: Option<Live>, // tests only
    live: Live,
    older: i32, // the volume one look earlier
    looked: Instant,
    ticks: u32,
    heard: Option<Instant>,
    charge: Option<u8>,
}

impl Desk {
    fn run(mut self, inbox: Receiver<Msg>) {
        audio::com();
        loop {
            match inbox.recv_timeout(POLL.saturating_sub(self.looked.elapsed())) {
                Ok(m) => self.handle(m),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => return,
            }
            if self.looked.elapsed() >= POLL {
                self.tick();
            }
        }
    }

    fn tick(&mut self) {
        self.looked = Instant::now();
        if self.ticks % 5 == 0 {
            if self.pretend.is_none() {
                self.sound.look();
            }
            if self.ticks > 0 && test().is_none() && wants_line(&self.app) {
                media::stay_first();
            }
        }
        if self.ticks % 300 == 0 || (self.live.link != "bt" && self.ticks % 10 == 0) {
            self.charge = audio::battery();
        }
        self.older = self.live.volume;
        self.refresh();
        if self.ticks % 10 == 0 {
            self.check_eq();
        }
        self.ticks = self.ticks.wrapping_add(1);
    }

    fn read(&mut self) -> Live {
        if let Some(l) = &self.pretend {
            return l.clone();
        }
        let mut l = self.sound.read();
        if l.playing {
            self.heard = Some(Instant::now());
        }
        l.playing = self.heard.is_some_and(|t| t.elapsed() < Duration::from_millis(1500)); // quiet moments are not a pause
        l.charge = self.charge.filter(|_| l.link == "bt");
        l
    }

    /// Looks at the headphones and passes on whatever changed.
    fn refresh(&mut self) {
        let new = self.read();
        if new == self.live {
            return;
        }
        let old = std::mem::replace(&mut self.live, new.clone());
        let st = self.app.state::<App>();
        *st.live.lock().unwrap() = new.clone();
        let _ = self.app.emit_to("main", "live", &new);
        if let (Some(v), was) = (new.charge, old.charge) {
            if v <= 20 && was.is_none_or(|w| w > 20) {
                say(&self.app, format!("Battery low, {v}%"), "batt", false, None);
            }
        }
        if new.link != old.link {
            let id = self.sound.out_id().map(String::from);
            if let Some(id) = id.filter(|id| !st.store.lock().unwrap().outs.contains(id)) {
                st.store.lock().unwrap().outs.push(id);
            }
            apply(&self.app);
            self.check_eq();
        } else if new.mic_muted != old.mic_muted || new.has_mic != old.has_mic {
            draw_tray(&self.app);
        }
    }

    fn check_eq(&self) {
        let st = self.app.state::<App>();
        let outs = st.store.lock().unwrap().outs.clone();
        let here = self.sound.out_id().map(|id| vec![id.to_string()]).unwrap_or(outs);
        let step = eq_step(&here);
        if std::mem::replace(&mut *st.eq_step.lock().unwrap(), step) != step {
            let _ = self.app.emit_to("main", "eq", step);
            apply(&self.app);
        }
    }

    fn handle(&mut self, m: Msg) {
        match m {
            Msg::Press(n) => self.press(n),
            Msg::Bluetooth(d) => {
                // While this app is first in line, keys on a real keyboard come here too. Those keep their usual job.
                if buttons::now() - buttons::KEYBOARD.load(Relaxed) < 500 {
                    media::send(d);
                } else {
                    let n = match d { Do::Toggle => 0, Do::Next => 3, Do::Previous => 5 };
                    let _ = self.app.emit_to("main", "press", n);
                    let job = self.job_of(n);
                    self.job(&job);
                }
            }
            Msg::Job(j) => self.job(&j),
            Msg::Volume(v) => self.volume(v),
            Msg::Mute(on) => self.set(|s| s.set_mute(on), |l| l.muted = on),
            Msg::Mic(v) => self.set(|s| s.set_mic(v), |l| l.mic = v),
            Msg::MicMute(on) => self.set(|s| s.set_mic_mute(on), |l| l.mic_muted = on),
            Msg::Pretend(l) => {
                self.pretend = Some(l);
                self.refresh();
            }
        }
    }

    fn set(&mut self, real: impl Fn(&Sound), pretend: impl Fn(&mut Live)) {
        match &mut self.pretend { Some(l) => pretend(l), None => real(&self.sound) }
        self.refresh();
    }
    fn volume(&mut self, v: i32) {
        let v = v.clamp(0, 100);
        self.set(|s| s.set_volume(v), |l| l.volume = v);
    }

    fn job_of(&self, n: usize) -> String {
        self.app.state::<App>().store.lock().unwrap().mine().jobs[n].clone()
    }

    /// A press on the dongle.
    fn press(&mut self, n: usize) {
        let _ = self.app.emit_to("main", "press", n);
        let job = self.job_of(n);
        if n >= 2 && job == NORMAL[n] {
            return; // its own Windows key does the work
        }
        if n == 2 || n == 4 {
            // Plus and Minus can change the volume without any key to stop, so put the volume back.
            let before = if self.looked.elapsed() < Duration::from_millis(100) { self.older } else { self.live.volume };
            for _ in 0..4 {
                thread::sleep(Duration::from_millis(35));
                if self.read().volume != before {
                    self.volume(before);
                }
            }
        }
        self.job(&job);
    }

    fn job(&mut self, job: &str) {
        let app = self.app.clone();
        if !matches!(job, "Do nothing") {
            only_noted(job);
        }
        let ready = app.state::<App>().eq_step.lock().unwrap().is_none();
        let real = test().is_none();
        match job {
            "Play or pause" if real => self.media(Do::Toggle, 0xB3),
            "Next track" if real => self.media(Do::Next, 0xB0),
            "Previous track" if real => self.media(Do::Previous, 0xB1),
            "Volume up" => self.volume(self.live.volume + 6),
            "Volume down" => self.volume(self.live.volume - 6),
            "Mute sound" if self.live.link != "off" => {
                let on = !self.live.muted;
                self.set(|s| s.set_mute(on), |l| l.muted = on);
                say(&app, if on { "Sound muted" } else { "Sound on" }, "sound", on, None);
            }
            "Mute microphone" if !self.live.has_mic => say(&app, "The headphone mic is not there", "mic", true, None),
            "Mute microphone" => {
                let on = !self.live.mic_muted;
                self.set(|s| s.set_mic_mute(on), |l| l.mic_muted = on);
                say(&app, if on { "Mic muted" } else { "Mic on" }, "mic", on, None);
            }
            "Equaliser on/off" if !ready => say(&app, "The equaliser is not set up yet", "eq", true, None),
            "Equaliser on/off" => {
                change(&app, |s| s.eq_on = !s.eq_on);
                let on = app.state::<App>().store.lock().unwrap().eq_on;
                say(&app, if on { "Equaliser on" } else { "Equaliser off" }, "eq", !on, None);
            }
            "Next profile" => {
                let next = { let st = app.state::<App>(); let s = st.store.lock().unwrap(); (s.current + 1) % s.profiles.len() };
                choose(&app, next);
            }
            HANDY if real => handy(&app),
            "Voice assistant" if real => {
                if open("ms-copilot:") { return }
                say(&app, "No voice assistant on this PC", "mic", true, None);
            }
            "Take a screenshot" => {
                if real {
                    buttons::tap(&[0x5B, 0x2C]); // Windows key and Print Screen: Windows saves the picture itself
                    thread::sleep(Duration::from_millis(700)); // the message must not be in the picture
                }
                say(&app, "Screenshot saved in Pictures", "shot", false, None);
            }
            "Open this app" => show(&app),
            _ => {}
        }
    }

    fn media(&self, what: Do, key: u16) {
        if !media::send(what) && !wants_line(&self.app) {
            buttons::tap(&[key]); // a player that Windows does not list
        }
    }
}

/// Opens a page, a program or an app link. False if nothing on this PC can open it.
fn open(what: &str) -> bool {
    if what.starts_with("ms-") {
        let scheme = what.trim_end_matches(':');
        let mut key = HKEY::default();
        if unsafe { RegOpenKeyExW(HKEY_CLASSES_ROOT, &HSTRING::from(scheme), None, KEY_READ, &mut key) }.is_err() {
            return false;
        }
        let _ = unsafe { RegCloseKey(key) };
    }
    let place = home_of(what);
    unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(what), None, &HSTRING::from(place.as_os_str()), SW_SHOWNORMAL) }.0 as isize > 32
}

/// A program starts in its own folder: Equalizer APO's device list looks for its parts there. Empty for a web page.
fn home_of(what: &str) -> PathBuf {
    std::path::Path::new(what).parent().filter(|p| p.is_absolute()).map(PathBuf::from).unwrap_or_default()
}

/// Says it straight to the open Handy, in the way a second handy.exe would, without starting one. False if Handy did not take it.
fn tell_handy(what: &str) -> bool {
    let words = format!("C:\\|handy.exe|{what}\0");
    let data = COPYDATASTRUCT { dwData: 1542, cbData: words.len() as u32, lpData: words.as_ptr() as _ };
    unsafe {
        let Ok(window) = FindWindowW(w!("com.pais.handy-sic"), None) else { return false };
        let mut took = 0;
        let sent = SendMessageTimeoutW(window, WM_COPYDATA, WPARAM(0), LPARAM(&raw const data as isize), SMTO_NORMAL, 3000, Some(&mut took));
        // too slow is not a no: it may still come through, and asking twice would stop it again
        if sent.0 == 0 { GetLastError() == ERROR_TIMEOUT } else { took == 1 }
    }
}

/// The same as Handy's own shortcut. Opens Handy next to the clock first if it is closed.
fn handy(app: &AppHandle) {
    static BUSY: AtomicBool = AtomicBool::new(false);
    let local = PathBuf::from(std::env::var_os("LOCALAPPDATA").unwrap_or_default());
    let places = [r"Handy\handy.exe", r"Packages\Claude_pzs8sxrjxfjjc\LocalCache\Local\Handy\handy.exe"];
    let Some(exe) = places.iter().map(|p| local.join(p)).find(|p| p.exists()) else {
        return say(app, "Can’t find Handy on this PC", "mic", true, None);
    };
    if BUSY.swap(true, Relaxed) {
        return; // a second press while Handy is still opening would stop it again
    }
    thread::spawn(move || {
        let is_open = || unsafe { FindWindowW(w!("com.pais.handy-sic"), None) }.is_ok();
        if !is_open() {
            let _ = Command::new(&exe).arg("--start-hidden").spawn();
            let end = Instant::now() + Duration::from_secs(30);
            while !is_open() && Instant::now() < end {
                thread::sleep(Duration::from_millis(100));
            }
            thread::sleep(Duration::from_secs(2)); // it drops commands sent earlier
        }
        if !tell_handy("--toggle-transcription") {
            let _ = Command::new(&exe).arg("--toggle-transcription").spawn();
        }
        BUSY.store(false, Relaxed);
    });
}

/* ---------- what the page can ask ---------- */
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Start {
    store: Store,
    live: Live,
    eq: Option<u8>,
    fresh: Store,
}
#[tauri::command]
fn begin(st: State<App>) -> Start {
    Start { store: st.store.lock().unwrap().clone(), live: st.live.lock().unwrap().clone(), eq: *st.eq_step.lock().unwrap(), fresh: Store::default() }
}
/// The page is drawn and may be seen.
#[tauri::command]
fn ready(app: AppHandle) {
    show(&app);
}
/// The pop-up page has just opened and wants its message.
#[tauri::command]
fn message(app: AppHandle, st: State<App>) -> Option<Say> {
    show_pop(&app);
    st.said.lock().unwrap().clone()
}
#[tauri::command]
fn save(app: AppHandle, store: Store) {
    {
        let st = app.state::<App>();
        let mut s = st.store.lock().unwrap();
        *s = Store { told: s.told, outs: s.outs.clone(), ..store }.tidy();
    }
    apply(&app);
}
#[tauri::command]
fn sound(st: State<App>, what: &str, value: i32) {
    let _ = st.to_desk.send(match what {
        "volume" => Msg::Volume(value),
        "mute" => Msg::Mute(value != 0),
        "mic" => Msg::Mic(value.clamp(0, 100)),
        "micMute" => Msg::MicMute(value != 0),
        _ => return,
    });
}
#[tauri::command]
fn close(app: AppHandle) {
    close_main(&app);
}
/// The button on the equaliser set-up sheet.
#[tauri::command]
fn set_up(step: u8) -> bool {
    if only_noted(&format!("set-up step {step}")) {
        return true;
    }
    match step {
        0 => open(APO_PAGE),
        1 => eq::picker().is_some_and(|p| open(&p.to_string_lossy())),
        _ => Command::new("shutdown").args(["/r", "/t", "3"]).spawn().is_ok(),
    }
}
/// Tests only: a made-up signal from the dongle, or made-up headphones.
#[tauri::command]
fn pretend(st: State<App>, signal: Option<u8>, link: Option<String>, charge: Option<u8>, playing: Option<bool>) {
    if test().is_none() {
        return;
    }
    if let Some(s) = signal {
        let _ = unsafe { PostMessageW(Some(HWND(LISTENER.load(Relaxed) as *mut _)), WM_APP, WPARAM(s as usize), LPARAM(0)) };
    }
    if let Some(l) = link {
        let mut live = st.live.lock().unwrap().clone();
        live.link = match l.as_str() { "bt" => "bt", "usb" => "usb", _ => "off" };
        live.has_mic = live.link != "off";
        live.charge = charge.filter(|_| live.link == "bt");
        live.playing = playing.unwrap_or(false);
        let _ = st.to_desk.send(Msg::Pretend(live));
    }
}

fn main() {
    media::name_app();
    // The small program headphone_button.py stands down while this name exists, so a press never counts twice.
    let _name = if test().is_none() { unsafe { CreateMutexW(None, false, w!("muffs-mission-control")).ok() } } else { None };
    // ready before any window opens: the page asks for it at once
    let home = test().cloned().unwrap_or_else(|| PathBuf::from(std::env::var_os("APPDATA").unwrap_or_default()).join("com.muffs.missioncontrol"));
    let file = home.join("settings.json");
    let store = Store::load(&file);
    let (to_desk, inbox) = channel();
    let presses = to_desk.clone();
    let state = App { eq_step: Mutex::new(eq_step(&store.outs)), store: Mutex::new(store), live: Mutex::new(Live::default()), said: Mutex::new(None), to_desk, file };
    let mut builder = tauri::Builder::default().manage(state).device_event_filter(DeviceEventFilter::Always); // no raw keyboard input in this process
    if test().is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| show(app)));
    }
    builder
        .invoke_handler(tauri::generate_handler![begin, ready, message, save, sound, close, set_up, pretend])
        .on_window_event(|w, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                if w.label() == "main" {
                    close_main(w.app_handle());
                }
            }
        })
        .setup(|app| {
            let app = app.handle().clone();
            let live = if test().is_some() { Live { link: "bt", volume: 62, has_mic: true, mic: 80, charge: Some(80), ..Live::default() } } else { Live::default() };

            if !std::env::args().any(|a| a == "--hidden") {
                make(&app, "main");
            }
            TrayIconBuilder::with_id("tray")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Muffs Mission Control")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| on_menu(app, e.id().as_ref()))
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show(tray.app_handle());
                    }
                })
                .build(&app)?;

            thread::spawn(move || {
                let real = test().is_none();
                if let Err(e) = buttons::listen(real, |w| LISTENER.store(w, Relaxed), move |n| drop(presses.send(Msg::Press(n)))) {
                    eprintln!("buttons: {e}");
                }
            });
            apply(&app);
            // built inside its thread: Windows sound objects stay where they are made
            thread::spawn(move || Desk { app, sound: Sound::default(), pretend: test().map(|_| live), live: Live::default(), older: 0, looked: Instant::now() - POLL, ticks: 0, heard: None, charge: None }.run(inbox));
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|_, e| {
            if let RunEvent::ExitRequested { code: None, api, .. } = e {
                api.prevent_exit(); // the last window is gone, but the buttons and the icon next to the clock go on
            }
        });
}

#[cfg(test)]
mod tests {
    #[test]
    fn programs_start_in_their_own_folder() {
        assert_eq!(super::home_of(r"C:\Program Files\EqualizerAPO\DeviceSelector.exe"), std::path::Path::new(r"C:\Program Files\EqualizerAPO"));
        assert_eq!(super::home_of(super::APO_PAGE), std::path::Path::new(""));
    }

    /// Needs an open, idle Handy. "--cancel" does nothing while it is idle.
    #[test]
    #[ignore]
    fn handy_takes_a_message() {
        let t = std::time::Instant::now();
        assert!(super::tell_handy("--cancel"));
        println!("Handy took it in {:?}", t.elapsed());
    }
}

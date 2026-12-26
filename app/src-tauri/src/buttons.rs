//! Listens to the dongle and stops the Windows key a press makes, when the press has another job.
//! Raw input is asked for the media-button page only: asking for keyboards would switch the key hook off.
use crate::press::{Decoder, TWIN, key_of};
use std::{
    cell::RefCell,
    ffi::c_void,
    sync::atomic::{AtomicU8, AtomicU64, Ordering::Relaxed},
};
use windows::{
    Win32::{
        Foundation::{HWND, LPARAM, LRESULT, WPARAM},
        System::{LibraryLoader::GetModuleHandleW, SystemInformation::GetTickCount64},
        UI::{Input::KeyboardAndMouse::*, Input::*, WindowsAndMessaging::*},
    },
    core::{Result, w},
};

const DONGLE: &str = "VID_0124&PID_0C21";
const WINDOW: u64 = 150; // ms; the key follows the button within a few ms
const OURS: usize = 0x4D554646; // marks keys this app sends itself

/// One bit per press (see press.rs): its Windows key must not get through.
pub static TAKEN: AtomicU8 = AtomicU8::new(0);
/// When a media key last came from a real keyboard. Over Bluetooth this tells the keyboard and the headphones apart.
pub static KEYBOARD: AtomicU64 = AtomicU64::new(0);

pub fn now() -> u64 {
    unsafe { GetTickCount64() }
}

struct Listener {
    window: HWND,
    decoder: Decoder,
    seen: Option<(u32, u64)>, // the key we expect, and since when
    caught: Vec<u32>,         // stopped going down, so stop them going up too
    on_press: Box<dyn Fn(usize)>,
}
thread_local!(static ME: RefCell<Option<Listener>> = const { RefCell::new(None) });

fn taken(key: u32) -> bool {
    let bits = TAKEN.load(Relaxed);
    let mask = match key { 0xB3 => 0b11, 0xAF => 0b100, 0xB0 => 0b1000, 0xAE => 0b1_0000, 0xB1 => 0b10_0000, _ => 0 };
    bits & mask != 0
}

impl Listener {
    fn signal(&mut self, signal: u8) {
        if let Some(key) = key_of(signal) {
            self.seen = Some((key, now()));
        }
        if let Some(n) = self.decoder.feed(signal, now()) {
            (self.on_press)(n);
        }
        if self.decoder.is_waiting() {
            unsafe { SetTimer(Some(self.window), 1, TWIN as u32 + 5, None) };
        }
    }

    /// Reads one raw signal and passes it on if it came from the dongle.
    fn report(&mut self, handle: LPARAM) {
        unsafe {
            let raw = HRAWINPUT(handle.0 as *mut c_void);
            let head = size_of::<RAWINPUTHEADER>() as u32;
            let mut size = 0;
            GetRawInputData(raw, RID_INPUT, None, &mut size, head);
            let mut data = vec![0u64; size.div_ceil(8) as usize]; // u64 keeps it aligned for RAWINPUT
            if (size as usize) < head as usize + 10 || GetRawInputData(raw, RID_INPUT, Some(data.as_mut_ptr().cast()), &mut size, head) != size {
                return;
            }
            let bytes = std::slice::from_raw_parts(data.as_ptr().cast::<u8>(), size as usize);
            let device = (*data.as_ptr().cast::<RAWINPUTHEADER>()).hDevice;
            let mut length = 0;
            GetRawInputDeviceInfoW(Some(device), RIDI_DEVICENAME, None, &mut length);
            let mut name = vec![0u16; length as usize + 1];
            GetRawInputDeviceInfoW(Some(device), RIDI_DEVICENAME, Some(name.as_mut_ptr().cast()), &mut length);
            if String::from_utf16_lossy(&name).to_uppercase().contains(DONGLE) {
                self.signal(bytes[head as usize + 9]); // two counts, the report number, then the button
            }
        }
    }

    /// True if this key came from the headphones and must go no further.
    fn stop(&mut self, key: u32, up: bool) -> bool {
        if up {
            let had = self.caught.contains(&key);
            self.caught.retain(|k| *k != key);
            return had;
        }
        let ours = self.seen.is_some_and(|(k, t)| k == key && now() - t < WINDOW);
        if !ours {
            KEYBOARD.store(now(), Relaxed);
        }
        let stop = ours && taken(key);
        if stop && !self.caught.contains(&key) {
            self.caught.push(key);
        }
        stop
    }
}

unsafe extern "system" fn hook(code: i32, message: WPARAM, info: LPARAM) -> LRESULT {
    unsafe {
        if code == 0 {
            let key = &*(info.0 as *const KBDLLHOOKSTRUCT);
            if (0xAD..=0xB3).contains(&key.vkCode) && key.dwExtraInfo != OURS {
                let stop = ME.with(|me| {
                    let Ok(mut me) = me.try_borrow_mut() else { return false };
                    let Some(me) = me.as_mut() else { return false };
                    let mut msg = MSG::default(); // the button's own signal may still be waiting in line
                    while PeekMessageW(&mut msg, Some(me.window), WM_INPUT, WM_INPUT, PM_REMOVE).as_bool() {
                        me.report(msg.lParam);
                    }
                    me.stop(key.vkCode, key.flags.contains(LLKHF_UP))
                });
                if stop {
                    return LRESULT(1);
                }
            }
        }
        CallNextHookEx(None, code, message, info)
    }
}

/// Runs until the app ends. `real` is false in tests: then the real headphones are left alone.
/// `ready` gets the window that takes made-up signals (WM_APP) in tests.
pub fn listen(real: bool, ready: impl FnOnce(isize), on_press: impl Fn(usize) + 'static) -> Result<()> {
    unsafe {
        let window = CreateWindowExW(WINDOW_EX_STYLE(0), w!("Static"), None, WINDOW_STYLE(0), 0, 0, 0, 0, Some(HWND_MESSAGE), None, None, None)?;
        ME.set(Some(Listener { window, decoder: Decoder::default(), seen: None, caught: vec![], on_press: Box::new(on_press) }));
        if real {
            let page = RAWINPUTDEVICE { usUsagePage: 0x0C, usUsage: 1, dwFlags: RIDEV_INPUTSINK, hwndTarget: window };
            RegisterRawInputDevices(&[page], size_of::<RAWINPUTDEVICE>() as u32)?;
        }
        SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), Some(GetModuleHandleW(None)?.into()), 0)?;
        ready(window.0 as isize);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            ME.with_borrow_mut(|me| {
                let me = me.as_mut().unwrap();
                match msg.message {
                    WM_INPUT => me.report(msg.lParam),
                    WM_APP if cfg!(debug_assertions) => me.signal(msg.wParam.0 as u8),
                    WM_TIMER => {
                        let _ = KillTimer(Some(me.window), 1);
                        if let Some(n) = me.decoder.tick(now()) {
                            (me.on_press)(n);
                        }
                    }
                    _ => {}
                }
            });
            DispatchMessageW(&msg);
        }
    }
    Ok(())
}

/// Presses keys together, like a person would. The app's own hook lets them through.
pub fn tap(keys: &[u16]) {
    let one = |vk: u16, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), wScan: 0, dwFlags: flags, time: 0, dwExtraInfo: OURS } },
    };
    let mut all: Vec<INPUT> = keys.iter().map(|k| one(*k, KEYBD_EVENT_FLAGS(0))).collect();
    all.extend(keys.iter().rev().map(|k| one(*k, KEYEVENTF_KEYUP)));
    unsafe { SendInput(&all, size_of::<INPUT>() as i32) };
}

#[cfg(test)]
mod tests {
    /// Asks Windows for the real dongle's signals: cargo test -- --ignored
    #[test]
    #[ignore]
    fn listening_starts() {
        let (tx, rx) = std::sync::mpsc::channel();
        let bad = tx.clone();
        std::thread::spawn(move || {
            if let Err(e) = super::listen(true, move |_| tx.send(Ok(())).unwrap(), |_| {}) {
                bad.send(Err(e)).unwrap();
            }
        });
        rx.recv_timeout(std::time::Duration::from_secs(5)).unwrap().unwrap();
    }
}

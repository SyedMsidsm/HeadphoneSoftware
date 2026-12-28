//! Play, pause and skip in whatever app is playing. Also catches the headphone buttons over Bluetooth: there a press
//! goes straight to the app that is playing, so this app has to stand first in that line while a button has another job.
use std::sync::Mutex;
use windows::{
    Foundation::TypedEventHandler,
    Media::{Control::*, *},
    Win32::{System::WinRT::ISystemMediaTransportControlsInterop, UI::{Shell::SetCurrentProcessExplicitAppUserModelID, WindowsAndMessaging::{CreateWindowExW, WINDOW_EX_STYLE, WINDOW_STYLE}}},
    core::{HSTRING, Result, factory, w},
};

pub const APP: &str = "Muffs.MissionControl";

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Do { Toggle, Next, Previous }

fn sessions() -> Result<Vec<GlobalSystemMediaTransportControlsSession>> {
    let all = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.join()?;
    let mut list: Vec<_> = all.GetSessions()?.into_iter().collect();
    if let Ok(first) = all.GetCurrentSession() {
        list.insert(0, first); // the one Windows would pick
    }
    Ok(list)
}
fn ours(s: &GlobalSystemMediaTransportControlsSession) -> bool {
    s.SourceAppUserModelId().is_ok_and(|id| id == APP)
}

/// True if another app took it.
pub fn send(what: Do) -> bool {
    let go = || -> Result<bool> {
        let list: Vec<_> = sessions()?.into_iter().filter(|s| !ours(s)).collect();
        let playing = list.iter().find(|s| s.GetPlaybackInfo().and_then(|i| i.PlaybackStatus()).is_ok_and(|p| p == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing));
        let Some(s) = playing.or(list.first()) else { return Ok(false) };
        match what { Do::Toggle => s.TryTogglePlayPauseAsync()?, Do::Next => s.TrySkipNextAsync()?, Do::Previous => s.TrySkipPreviousAsync()? }.join()
    };
    go().unwrap_or(false)
}

static LINE: Mutex<Option<SystemMediaTransportControls>> = Mutex::new(None);

pub fn name_app() {
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(APP)) };
}

/// Stands in line for button presses. Run it on the main thread: Windows ties the place in line to a window there,
/// and that is an empty one of its own that is never seen, because the real windows come and go.
pub fn join_line(on: bool, press: impl Fn(Do) + Send + 'static) -> Result<()> {
    let mut line = LINE.lock().unwrap();
    if !on {
        if let Some(c) = line.as_ref() {
            c.SetPlaybackStatus(MediaPlaybackStatus::Closed)?;
            c.SetIsEnabled(false)?;
        }
        return Ok(());
    }
    if line.is_none() {
        let window = unsafe { CreateWindowExW(WINDOW_EX_STYLE(0), w!("Static"), None, WINDOW_STYLE(0), 0, 0, 0, 0, None, None, None, None)? };
        let c: SystemMediaTransportControls = unsafe { factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?.GetForWindow(window)? };
        c.ButtonPressed(&TypedEventHandler::new(move |_, e: windows::core::Ref<SystemMediaTransportControlsButtonPressedEventArgs>| {
            match e.ok()?.Button()? {
                SystemMediaTransportControlsButton::Play | SystemMediaTransportControlsButton::Pause => press(Do::Toggle),
                SystemMediaTransportControlsButton::Next => press(Do::Next),
                SystemMediaTransportControlsButton::Previous => press(Do::Previous),
                _ => {}
            }
            Ok(())
        }))?;
        *line = Some(c);
    }
    let c = line.as_ref().unwrap();
    c.SetIsEnabled(true)?;
    c.SetIsPlayEnabled(true)?;
    c.SetIsPauseEnabled(true)?;
    c.SetIsNextEnabled(true)?;
    c.SetIsPreviousEnabled(true)?;
    let show = c.DisplayUpdater()?;
    show.SetType(MediaPlaybackType::Music)?;
    show.MusicProperties()?.SetTitle(&HSTRING::from("Headphone buttons are ready"))?;
    show.MusicProperties()?.SetArtist(&HSTRING::from("Muffs Mission Control"))?;
    show.Update()?;
    c.SetPlaybackStatus(MediaPlaybackStatus::Playing)
}

/// Another app that starts playing goes to the front of the line. This steps in front again.
pub fn stay_first() -> bool {
    let check = || -> Result<bool> {
        let all = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()?.join()?;
        if all.GetCurrentSession().is_ok_and(|s| ours(&s)) {
            return Ok(true);
        }
        if let Some(c) = LINE.lock().unwrap().as_ref() {
            c.SetPlaybackStatus(MediaPlaybackStatus::Paused)?;
            c.SetPlaybackStatus(MediaPlaybackStatus::Playing)?;
        }
        Ok(false)
    };
    check().unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::mpsc::channel, thread, time::{Duration, Instant}};
    use windows::Win32::UI::WindowsAndMessaging::*;

    /// Uses the real Windows media controls: cargo test -- --ignored. Presses only its own buttons.
    #[test]
    #[ignore]
    fn first_in_line_gets_the_presses() {
        name_app();
        crate::audio::com();
        let (tx, rx) = channel();
        thread::spawn(move || unsafe {
            join_line(true, move |d| tx.send(d).unwrap()).unwrap();
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() {
                DispatchMessageW(&m);
            }
        });
        let end = Instant::now() + Duration::from_secs(6);
        while !stay_first() && Instant::now() < end {
            thread::sleep(Duration::from_millis(300));
        }
        for s in sessions().unwrap() {
            println!("{} ours={}", s.SourceAppUserModelId().unwrap(), ours(&s));
        }
        assert!(stay_first(), "not first in line");
        let me = sessions().unwrap().into_iter().find(ours).unwrap();
        for want in [Do::Toggle, Do::Next, Do::Previous] {
            // one at a time: these calls start at once and may overtake each other
            let go = match want { Do::Toggle => me.TryPauseAsync(), Do::Next => me.TrySkipNextAsync(), Do::Previous => me.TrySkipPreviousAsync() };
            assert!(go.unwrap().join().unwrap());
            assert_eq!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), want);
        }
    }
}

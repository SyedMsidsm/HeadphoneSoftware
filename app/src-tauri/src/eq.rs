//! The equaliser. Equalizer APO does the sound work; this writes the file it reads and tells how far its set-up is.
use std::{fs, io, path::{Path, PathBuf}};
use windows::{
    Win32::{
        Foundation::FILETIME,
        System::{Registry::*, SystemInformation::{GetSystemTimeAsFileTime, GetTickCount64}},
    },
    core::HSTRING,
};

const HZ: [u32; 10] = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const FILE: &str = "muffs.txt";
const LINE: &str = "Include: muffs.txt";
const APO: &str = r"SOFTWARE\EqualizerAPO";
const OUTPUTS: &str = r"SOFTWARE\Microsoft\Windows\CurrentVersion\MMDevices\Audio\Render";

/// The text for Equalizer APO. The loudest raised band is taken off the whole sound, so nothing distorts.
pub fn text(eq: Option<&[i32]>, outs: &[String]) -> String {
    let head = "# Written by Muffs Mission Control. Changes made here are replaced.\r\n";
    let Some(eq) = eq.filter(|e| !outs.is_empty() && e.iter().any(|v| *v != 0)) else { return format!("{head}# Equaliser is off or flat.\r\n") };
    let bands: Vec<String> = HZ.iter().zip(eq).map(|(hz, db)| format!("{hz} {db}")).collect();
    let loudest = eq.iter().copied().max().unwrap_or(0).max(0);
    // "Device: all" at the end, so lines after ours in config.txt still work for every device.
    format!("{head}Device: {}\r\nPreamp: -{loudest} dB\r\nGraphicEQ: {}\r\nDevice: all\r\n", outs.join("; "), bands.join("; "))
}

/// Adds our line to config.txt once. The example that Equalizer APO starts with is switched off, or flat would not be flat.
fn joined(config: &str) -> Option<String> {
    if config.lines().any(|l| l.trim() == LINE) {
        return None;
    }
    let mut out: String = config.lines().map(|l| if l.trim() == "Include: example.txt" { format!("# {l}\r\n") } else { format!("{l}\r\n") }).collect();
    out.push_str(LINE);
    out.push_str("\r\n");
    Some(out)
}

pub fn write(folder: &Path, text: &str) -> io::Result<()> {
    if fs::read_to_string(folder.join(FILE)).is_ok_and(|old| old == text) && fs::read_to_string(folder.join("config.txt")).is_ok_and(|c| joined(&c).is_none()) {
        return Ok(());
    }
    fs::write(folder.join(FILE), text)?;
    let main = folder.join("config.txt");
    let old = match fs::read(&main) {
        Ok(b) => String::from_utf8_lossy(&b).into_owned(),
        Err(e) if e.kind() == io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e),
    };
    if let Some(new) = joined(&old) {
        if !old.is_empty() {
            fs::copy(&main, folder.join("config before muffs.txt"))?;
        }
        fs::write(main, new)?;
    }
    Ok(())
}

fn text_value(path: &str, name: &str) -> Option<String> {
    let mut buf = [0u16; 1024];
    let mut size = size_of_val(&buf) as u32;
    unsafe { RegGetValueW(HKEY_LOCAL_MACHINE, &HSTRING::from(path), &HSTRING::from(name), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size)) }.ok().ok()?;
    Some(String::from_utf16_lossy(&buf[..(size as usize / 2).saturating_sub(1)]))
}

/// When a registry key was last changed, or None if it is not there.
fn changed(path: &str) -> Option<u64> {
    unsafe {
        let mut key = HKEY::default();
        RegOpenKeyExW(HKEY_LOCAL_MACHINE, &HSTRING::from(path), None, KEY_READ, &mut key).ok().ok()?;
        let mut at = FILETIME::default();
        let got = RegQueryInfoKeyW(key, None, None, None, None, None, None, None, None, None, None, Some(&mut at));
        let _ = RegCloseKey(key);
        got.ok().ok()?;
        Some((at.dwHighDateTime as u64) << 32 | at.dwLowDateTime as u64)
    }
}

pub fn folder() -> Option<PathBuf> {
    let p = PathBuf::from(text_value(APO, "ConfigPath")?);
    p.is_dir().then_some(p)
}

/// The set-up step still to do: 0 install, 1 pick the headphones, 2 restart. None means ready.
pub fn step(outs: &[String]) -> Option<u8> {
    if folder().is_none() {
        return Some(0);
    }
    let picked = outs.iter().filter_map(|id| changed(&format!(r"{APO}\Child APOs\{id}")).filter(|_| changed(&format!(r"{OUTPUTS}\{id}")).is_some()));
    let Some(at) = picked.min() else { return Some(1) };
    let now = unsafe { GetSystemTimeAsFileTime() };
    let started = ((now.dwHighDateTime as u64) << 32 | now.dwLowDateTime as u64) - unsafe { GetTickCount64() } * 10_000;
    if at > started { Some(2) } else { None }
}

/// The program where the headphones are ticked.
pub fn picker() -> Option<PathBuf> {
    let home = folder()?.parent()?.to_path_buf();
    ["DeviceSelector.exe", "Configurator.exe"].iter().map(|n| home.join(n)).find(|p| p.exists())
}

#[cfg(test)]
mod tests {
    use super::*;
    const OUT: &str = "{d6265b0d-0252-4e18-b2c8-67321b294dec}";

    #[test]
    fn file_has_every_band_and_room_for_the_loudest() {
        let t = text(Some(&[5, 5, 4, 2, 0, -1, 0, 2, 3, 3]), &[OUT.into(), "{b}".into()]);
        assert!(t.contains(&format!("Device: {OUT}; {{b}}\r\n")));
        assert!(t.contains("Preamp: -5 dB\r\n"));
        assert!(t.contains("GraphicEQ: 31 5; 62 5; 125 4; 250 2; 500 0; 1000 -1; 2000 0; 4000 2; 8000 3; 16000 3\r\n"));
        assert!(t.ends_with("Device: all\r\n"));
    }
    #[test]
    fn off_flat_or_no_headphones_changes_nothing() {
        for t in [text(None, &[OUT.into()]), text(Some(&[0; 10]), &[OUT.into()]), text(Some(&[5; 10]), &[])] {
            assert!(t.lines().all(|l| l.starts_with('#')), "{t}");
        }
    }
    #[test]
    fn only_lowered_bands_need_no_room() {
        assert!(text(Some(&[-3; 10]), &[OUT.into()]).contains("Preamp: -0 dB"));
    }
    #[test]
    fn config_gets_our_line_once_and_keeps_the_rest() {
        let d = std::env::temp_dir().join(format!("muffs-eq-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("config.txt"), "Preamp: -6 dB\r\nInclude: example.txt\r\nInclude: mine.txt").unwrap();
        write(&d, "one").unwrap();
        write(&d, "two").unwrap();
        assert_eq!(fs::read_to_string(d.join("config.txt")).unwrap(), "Preamp: -6 dB\r\n# Include: example.txt\r\nInclude: mine.txt\r\nInclude: muffs.txt\r\n");
        assert_eq!(fs::read_to_string(d.join("config before muffs.txt")).unwrap(), "Preamp: -6 dB\r\nInclude: example.txt\r\nInclude: mine.txt");
        assert_eq!(fs::read_to_string(d.join("muffs.txt")).unwrap(), "two");
    }
    #[test]
    fn registry_reading_works_on_this_pc() {
        assert!(changed(r"SOFTWARE\Microsoft\Windows\CurrentVersion").is_some());
        assert!(changed(r"SOFTWARE\Not there at all").is_none());
        assert!(text_value(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "SystemRoot").unwrap().to_lowercase().contains("windows"));
    }
}

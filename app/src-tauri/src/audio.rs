//! The headphones as Windows sees them: how they are connected, their volume, their microphone and their battery.
use serde::Serialize;
use windows::{
    Win32::{
        Devices::{DeviceAndDriverInstallation::*, FunctionDiscovery::PKEY_Device_FriendlyName, Properties::*},
        Foundation::{DEVPROPKEY, PROPERTYKEY},
        Media::Audio::{Endpoints::*, *},
        System::Com::*,
    },
    core::{GUID, HSTRING, PCWSTR, Result},
};

const NAME: &str = "Muffs A4";
const DONGLE: &str = "VID_0124&PID_0C21";
/// The device behind a sound output, like "{1}.USB\VID_0124&PID_0C21...".
const BEHIND: PROPERTYKEY = PROPERTYKEY { fmtid: GUID::from_u128(0xb3f8fa53_0004_438e_9003_51a46e139bfc), pid: 2 };
const BATTERY: DEVPROPKEY = DEVPROPKEY { fmtid: GUID::from_u128(0x104ea319_6ee2_4701_bd47_8ddbf425bbe5), pid: 2 };
const FRIENDLY: DEVPROPKEY = DEVPROPKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Live {
    pub link: &'static str, // bt, usb or off
    pub volume: i32,
    pub muted: bool,
    pub has_mic: bool,
    pub mic: i32,
    pub mic_muted: bool,
    pub playing: bool,
    pub charge: Option<u8>,
}
impl Default for Live {
    fn default() -> Self {
        Self { link: "off", volume: 0, muted: false, has_mic: false, mic: 0, mic_muted: false, playing: false, charge: None }
    }
}

/// How well a sound device fits: Bluetooth music, then Bluetooth calls, then the dongle. The dongle comes last
/// because it stays plugged in while the headphones are on Bluetooth.
fn rank(name: &str, behind: &str) -> Option<(u8, &'static str)> {
    let behind = behind.to_uppercase();
    if behind.contains(DONGLE) {
        Some((2, "usb"))
    } else if name.contains(NAME) {
        Some((behind.contains("BTHHFENUM") as u8, "bt"))
    } else {
        None
    }
}

struct Found {
    link: &'static str,
    id: String,
    level: IAudioEndpointVolume,
    meter: Option<IAudioMeterInformation>,
}

#[derive(Default)]
pub struct Sound {
    out: Option<Found>,
    mic: Option<Found>,
}

fn find(all: &IMMDeviceEnumerator, flow: EDataFlow, link: Option<&str>) -> Result<Option<Found>> {
    unsafe {
        let list = all.EnumAudioEndpoints(flow, DEVICE_STATE_ACTIVE)?;
        let mut best: Option<(u8, &'static str, IMMDevice)> = None;
        for i in 0..list.GetCount()? {
            let device = list.Item(i)?;
            let props = device.OpenPropertyStore(STGM_READ)?;
            let read = |key: &PROPERTYKEY| props.GetValue(key).map(|v| v.to_string()).unwrap_or_default();
            let Some((r, l)) = rank(&read(&PKEY_Device_FriendlyName), &read(&BEHIND)) else { continue };
            if link.is_none_or(|want| want == l) && best.as_ref().is_none_or(|b| r < b.0) {
                best = Some((r, l, device));
            }
        }
        let Some((_, link, device)) = best else { return Ok(None) };
        let raw = device.GetId()?;
        let id = raw.to_string().unwrap_or_default();
        CoTaskMemFree(Some(raw.0.cast()));
        Ok(Some(Found { link, id: id.rsplit('.').next().unwrap_or("").into(), level: device.Activate(CLSCTX_ALL, None)?, meter: device.Activate(CLSCTX_ALL, None).ok() }))
    }
}

impl Sound {
    /// Looks again for the headphones. Call it now and then: they come and go.
    pub fn look(&mut self) {
        let look = || -> Result<Self> {
            let all: IMMDeviceEnumerator = unsafe { CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)? };
            let out = find(&all, eRender, None)?;
            let mic = match &out { Some(o) => find(&all, eCapture, Some(o.link))?, None => None };
            Ok(Self { out, mic })
        };
        *self = look().unwrap_or_default();
    }

    pub fn out_id(&self) -> Option<&str> {
        self.out.as_ref().map(|o| o.id.as_str())
    }

    pub fn read(&self) -> Live {
        let level = |f: &Option<Found>| -> Option<(i32, bool)> {
            let v = &f.as_ref()?.level;
            unsafe { Some(((v.GetMasterVolumeLevelScalar().ok()? * 100.).round() as i32, v.GetMute().ok()?.as_bool())) }
        };
        let Some((volume, muted)) = level(&self.out) else { return Live::default() };
        let out = self.out.as_ref().unwrap();
        let peak = out.meter.as_ref().and_then(|m| unsafe { m.GetPeakValue().ok() }).unwrap_or(0.);
        let mic = level(&self.mic);
        Live { link: out.link, volume, muted, has_mic: mic.is_some(), mic: mic.map_or(0, |m| m.0), mic_muted: mic.is_some_and(|m| m.1), playing: peak > 0.0005, charge: None }
    }

    pub fn set_volume(&self, v: i32) {
        if let Some(o) = &self.out {
            let _ = unsafe { o.level.SetMasterVolumeLevelScalar(v.clamp(0, 100) as f32 / 100., std::ptr::null()) };
        }
    }
    pub fn set_mute(&self, on: bool) {
        if let Some(o) = &self.out {
            let _ = unsafe { o.level.SetMute(on, std::ptr::null()) };
        }
    }
    pub fn set_mic(&self, v: i32) {
        if let Some(m) = &self.mic {
            let _ = unsafe { m.level.SetMasterVolumeLevelScalar(v.clamp(0, 100) as f32 / 100., std::ptr::null()) };
        }
    }
    pub fn set_mic_mute(&self, on: bool) {
        if let Some(m) = &self.mic {
            let _ = unsafe { m.level.SetMute(on, std::ptr::null()) };
        }
    }
}

/// The battery in percent. Windows only knows it over Bluetooth.
pub fn battery() -> Option<u8> {
    unsafe {
        let kind = HSTRING::from("BTHENUM");
        let flags = CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT;
        let mut size = 0;
        if CM_Get_Device_ID_List_SizeW(&mut size, &kind, flags) != CR_SUCCESS {
            return None;
        }
        let mut list = vec![0u16; size as usize];
        if CM_Get_Device_ID_ListW(&kind, &mut list, flags) != CR_SUCCESS {
            return None;
        }
        list.split(|c| *c == 0).filter(|id| !id.is_empty()).find_map(|id| {
            let id: Vec<u16> = id.iter().copied().chain([0]).collect();
            let mut node = 0;
            if CM_Locate_DevNodeW(&mut node, PCWSTR(id.as_ptr()), CM_LOCATE_DEVNODE_NORMAL) != CR_SUCCESS {
                return None;
            }
            let read = |key: &DEVPROPKEY| {
                let (mut kind, mut buf, mut size) = (DEVPROPTYPE(0), [0u8; 512], 512);
                (CM_Get_DevNode_PropertyW(node, key, &mut kind, Some(buf.as_mut_ptr()), &mut size, 0) == CR_SUCCESS).then(|| buf[..size as usize].to_vec())
            };
            let name: Vec<u16> = read(&FRIENDLY)?.chunks_exact(2).map(|b| u16::from_le_bytes([b[0], b[1]])).collect();
            if !String::from_utf16_lossy(&name).contains(NAME) {
                return None;
            }
            read(&BATTERY)?.first().copied().filter(|v| *v <= 100)
        })
    }
}

pub fn com() {
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn right_device_is_chosen() {
        let bt = rank("Headphones (Muffs A4)", r"{1}.BTHENUM\{0000110B}").unwrap();
        let calls = rank("Headset (Muffs A4 Hands-Free)", r"{1}.BTHHFENUM\BTHHFPAUDIO").unwrap();
        let usb = rank("Headphones (USB dongle)", r"{1}.USB\VID_0124&PID_0C21&MI_00\7").unwrap();
        assert!(bt < calls && calls < usb);
        assert_eq!(rank("Speakers (Realtek(R) Audio)", r"{1}.HDAUDIO\FUNC_01"), None);
    }

    /// Needs the real headphones: cargo test -- --ignored. Moves the volume by 2 and puts it back.
    #[test]
    #[ignore]
    fn real_headphones() {
        com();
        let mut s = Sound::default();
        s.look();
        let before = s.read();
        println!("{before:?} output {:?} battery {:?}", s.out_id(), battery());
        assert_ne!(before.link, "off", "headphones not found");
        let near = |a: i32, b: i32| (a - b).abs() <= 1;
        let try_volume = if before.volume > 50 { before.volume - 2 } else { before.volume + 2 };
        s.set_volume(try_volume);
        let after = s.read().volume;
        s.set_volume(before.volume);
        assert!(near(after, try_volume), "{after} {try_volume}");
        assert!(near(s.read().volume, before.volume));
        if before.has_mic {
            s.set_mic((before.mic - 2).max(0));
            let after = s.read().mic;
            s.set_mic(before.mic);
            assert!(near(after, (before.mic - 2).max(0)));
            assert!(near(s.read().mic, before.mic));
        }
    }
}

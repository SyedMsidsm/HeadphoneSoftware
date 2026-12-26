//! What the user has chosen, kept in one small JSON file.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

/// What each press does before any change. Order: Power once, Power 3 times, Plus once, Plus held, Minus once, Minus held.
pub const NORMAL: [&str; 6] = ["Play or pause", "Voice assistant", "Volume up", "Next track", "Volume down", "Previous track"];
pub const HANDY: &str = "Handy on/off";
const JOBS: [&str; 14] = [
    "Play or pause", "Next track", "Previous track", "Volume up", "Volume down", "Mute sound", "Mute microphone", "Equaliser on/off",
    "Next profile", HANDY, "Voice assistant", "Take a screenshot", "Open this app", "Do nothing",
];
const PATCHES: [&str; 8] = ["music", "calls", "gaming", "star", "sleep", "movies", "podcasts", "study"];
pub const MOST: usize = 6;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Profile {
    pub id: u32,
    pub name: String,
    pub patch: String,
    pub eq: Vec<i32>,
    pub jobs: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Switches {
    pub boot: bool,
    pub pop: bool,
    pub stay: bool,
    #[serde(rename = "move")]
    pub movement: Option<bool>, // nothing chosen yet: follow Windows
}
impl Default for Switches {
    fn default() -> Self {
        Self { boot: true, pop: true, stay: true, movement: None }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Store {
    pub profiles: Vec<Profile>,
    pub current: usize,
    pub eq_on: bool,
    pub set: Switches,
    pub told: bool,        // "still running next to the clock" is said once
    pub outs: Vec<String>, // sound outputs of the headphones seen so far, for the equaliser
}
impl Default for Store {
    fn default() -> Self {
        let make = |id, name: &str, patch: &str, eq: [i32; 10], triple: &str| {
            let mut jobs = NORMAL.map(String::from).to_vec();
            jobs[0] = HANDY.into();
            jobs[1] = triple.into();
            Profile { id, name: name.into(), patch: patch.into(), eq: eq.to_vec(), jobs }
        };
        Self {
            profiles: vec![
                make(1, "Coding", "study", [-4, -3, -2, -2, 0, 2, 4, 4, 1, 0], NORMAL[1]), // spoken words: less rumble, more 1-4 kHz
                make(2, "Gaming", "gaming", [-2, 0, 1, -1, -1, 1, 4, 5, 3, 1], "Mute microphone"), // footsteps: 2-8 kHz
                make(3, "Movies", "movies", [5, 5, 3, 0, -1, 1, 3, 2, 2, 2], NORMAL[1]), // deep bass, voices still clear
                make(4, "Music", "music", [4, 4, 2, 0, -1, 0, 1, 2, 3, 3], NORMAL[1]), // warm bass, open top, singing left alone
            ],
            current: 0,
            eq_on: true,
            set: Switches::default(),
            told: false,
            outs: vec![],
        }
    }
}

impl Store {
    pub fn mine(&self) -> &Profile {
        &self.profiles[self.current]
    }

    /// Makes any file or message safe to use: wrong values are pulled back into range.
    pub fn tidy(mut self) -> Self {
        self.profiles.truncate(MOST);
        if self.profiles.is_empty() {
            self.profiles = Self::default().profiles;
        }
        let mut seen = vec![];
        for p in &mut self.profiles {
            if p.id == 0 || seen.contains(&p.id) {
                p.id = (1..).find(|i| !seen.contains(i)).unwrap();
            }
            seen.push(p.id);
            p.name = p.name.trim().chars().take(14).collect();
            if p.name.is_empty() {
                p.name = "Profile".into();
            }
            if !PATCHES.contains(&p.patch.as_str()) {
                p.patch = PATCHES[0].into();
            }
            p.eq.resize(10, 0);
            p.eq.iter_mut().for_each(|v| *v = (*v).clamp(-12, 12));
            p.jobs.resize(6, String::new());
            for (job, normal) in p.jobs.iter_mut().zip(NORMAL) {
                if !JOBS.contains(&job.as_str()) {
                    *job = normal.into();
                }
            }
        }
        self.current = self.current.min(self.profiles.len() - 1);
        self
    }

    /// A damaged file is set aside, never overwritten, and the app starts fresh.
    pub fn load(file: &Path) -> Self {
        let Ok(text) = fs::read_to_string(file) else { return Self::default() };
        match serde_json::from_str::<Self>(&text) {
            Ok(s) => s.tidy(),
            Err(_) => {
                let _ = fs::rename(file, file.with_extension("damaged.json"));
                Self::default()
            }
        }
    }

    /// Written next to the old file first, so a power cut can never leave half a file.
    pub fn save(&self, file: &Path) -> io::Result<()> {
        fs::create_dir_all(file.parent().unwrap())?;
        let new = file.with_extension("new");
        fs::write(&new, serde_json::to_string_pretty(self)?)?;
        fs::rename(new, file)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("muffs-store-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn saves_and_loads_the_same_thing() {
        let f = folder("same").join("deep/settings.json");
        let mut s = Store::default();
        s.current = 2;
        s.profiles[1].name = "Zoom ☎".into();
        s.set.movement = Some(false);
        s.save(&f).unwrap();
        s.save(&f).unwrap(); // over an existing file
        assert_eq!(Store::load(&f), s);
    }

    #[test]
    fn a_damaged_file_is_kept_and_not_used() {
        let d = folder("bad");
        fs::create_dir_all(&d).unwrap();
        let f = d.join("settings.json");
        fs::write(&f, "{ half a fi").unwrap();
        assert_eq!(Store::load(&f), Store::default());
        assert_eq!(fs::read_to_string(d.join("settings.damaged.json")).unwrap(), "{ half a fi");
    }

    #[test]
    fn wrong_values_are_pulled_into_range() {
        let s: Store = serde_json::from_str(
            r#"{"current":9,"profiles":[{"id":1,"name":"  A name that is far too long ","patch":"nope","eq":[99,-99],"jobs":["Format C:"]},{"id":1,"name":" ","patch":"moon","eq":[],"jobs":[]}]}"#,
        ).unwrap();
        let s = s.tidy();
        assert_eq!((s.current, s.profiles[0].id, s.profiles[1].id), (1, 1, 2));
        assert_eq!(s.profiles[0].name.chars().count(), 14);
        assert_eq!(s.profiles[0].eq, [12, -12, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert_eq!(s.profiles[0].jobs, NORMAL);
        assert_eq!((s.profiles[1].name.as_str(), s.profiles[1].patch.as_str()), ("Profile", "music"));
        assert!(s.set.boot && s.eq_on); // missing parts get their usual value
    }

    #[test]
    fn never_empty_and_never_more_than_six() {
        let mut s = Store { profiles: vec![], ..Store::default() }.tidy();
        assert_eq!(s.profiles.len(), 4);
        let p = s.profiles[0].clone();
        s.profiles = vec![p; 9];
        assert_eq!(s.tidy().profiles.len(), MOST);
    }
}

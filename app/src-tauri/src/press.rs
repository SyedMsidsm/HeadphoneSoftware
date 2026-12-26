//! Turns the dongle's raw signals into button presses. Tested against the pattern of the real headphones:
//! one press sends the button's number and then 0 about 5 ms later; Power 3 times sends 1 twice within 3 ms.
pub const TWIN: u64 = 40; // ms to wait for the second signal before Power counts as one press
const LOCKOUT: u64 = 400; // ms; a double signal is not a second press

/// Button number and the Windows key that follows it: Power, Plus, Minus, Plus held, Minus held.
const KEYS: [(u8, u32); 5] = [(0x01, 0xB3), (0x02, 0xAF), (0x04, 0xAE), (0x20, 0xB0), (0x40, 0xB1)];
pub fn key_of(signal: u8) -> Option<u32> {
    KEYS.iter().find(|k| k.0 == signal).map(|k| k.1)
}

#[derive(Default)]
pub struct Decoder {
    waiting: Option<u64>, // Power was pressed; once or 3 times is not known yet
    power: Option<u64>,
    down: u8,
}

impl Decoder {
    /// The number of the press: 0 Power, 1 Power 3 times, 2 Plus, 3 Plus held, 4 Minus, 5 Minus held.
    pub fn feed(&mut self, signal: u8, now: u64) -> Option<usize> {
        let again = std::mem::replace(&mut self.down, signal) == signal;
        match signal {
            0x01 => {
                if let Some(t) = self.waiting.take() {
                    self.power = Some(now);
                    return Some(if now - t < TWIN { 1 } else { 0 });
                }
                let twin = self.power.is_some_and(|t| now - t <= LOCKOUT);
                self.power = Some(now);
                if !twin {
                    self.waiting = Some(now);
                }
                None
            }
            0x00 => self.waiting.take().map(|_| 0), // let go this soon: only one press does that
            0x02 if !again => Some(2),
            0x20 if !again => Some(3),
            0x04 if !again => Some(4),
            0x40 if !again => Some(5),
            _ => None,
        }
    }

    pub fn is_waiting(&self) -> bool {
        self.waiting.is_some()
    }

    /// Call this TWIN ms after `is_waiting` turned true.
    pub fn tick(&mut self, now: u64) -> Option<usize> {
        self.waiting.take_if(|t| now - *t >= TWIN).map(|_| 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Plays signals at their times and returns every press found.
    fn play(signals: &[(u8, u64)]) -> Vec<usize> {
        let (mut d, mut out) = (Decoder::default(), vec![]);
        for t in 0..5000 {
            out.extend(d.tick(t));
            for s in signals.iter().filter(|s| s.1 == t) {
                out.extend(d.feed(s.0, t));
            }
        }
        out
    }

    #[test]
    fn power_once() {
        assert_eq!(play(&[(1, 10), (0, 15)]), [0]);
    }
    #[test]
    fn power_once_does_not_wait_for_the_timer() {
        let mut d = Decoder::default();
        assert_eq!((d.feed(1, 10), d.feed(0, 15), d.tick(100)), (None, Some(0), None));
    }
    #[test]
    fn power_three_times_is_one_press_of_its_own() {
        assert_eq!(play(&[(1, 10), (1, 13), (0, 510)]), [1]);
    }
    #[test]
    fn start_then_stop_are_two_presses() {
        assert_eq!(play(&[(1, 10), (0, 15), (1, 900), (0, 905)]), [0, 0]);
    }
    #[test]
    fn a_double_signal_is_one_press() {
        assert_eq!(play(&[(1, 10), (0, 15), (1, 200), (0, 205)]), [0]);
    }
    #[test]
    fn plus_minus_and_holding() {
        assert_eq!(play(&[(2, 10), (0, 15), (2, 160), (0, 165), (4, 300), (0, 305), (0x20, 600), (0x20, 640), (0, 700), (0x40, 900), (0, 905)]), [2, 2, 4, 3, 5]);
    }
    #[test]
    fn a_late_second_signal_still_gives_one_press() {
        let mut d = Decoder::default();
        assert_eq!(d.feed(1, 0), None);
        assert_eq!(d.feed(1, 90), Some(0)); // the timer was late
        assert_eq!(d.tick(200), None);
    }
    #[test]
    fn unknown_signals_do_nothing() {
        assert_eq!(play(&[(0x80, 10), (0x03, 20), (0, 30)]), [] as [usize; 0]);
    }
}

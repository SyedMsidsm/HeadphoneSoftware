"""Press Power once on the Muffs A4 (USB dongle) to start Handy dictation, press it again to stop.

python headphone_button.py          run it (Ctrl+C to stop)
pythonw headphone_button.py         run it hidden; writes headphone_button.log next to itself
python headphone_button.py --dry    only report presses, leave Handy alone
Works on the dongle only: over Bluetooth, Windows gets no key that could be caught.
"""
import ctypes, os, subprocess, sys, threading, time
from ctypes import wintypes as w
from pathlib import Path

DONGLE = "VID_0124&PID_0C21"
# What the dongle sends, and the media key Windows makes from it:
#   Hold Plus 0x20, 0xB0 (next track)   Hold Minus 0x40, 0xB1 (previous track)   Power 0x01, 0xB3 (play/pause)
BUTTON, KEY = 0x01, 0xB3
WINDOW = .15              # seconds; the media key follows the button within a few ms
LOCKOUT = .4              # seconds; ignore a double signal
READY = 2                 # seconds Handy needs after opening; it drops commands sent earlier

LOCAL = Path(os.environ["LOCALAPPDATA"])
HANDY = next((p for p in (LOCAL / "Handy/handy.exe",
                          LOCAL / "Packages/Claude_pzs8sxrjxfjjc/LocalCache/Local/Handy/handy.exe") if p.exists()), None)

WM_INPUT, WH_KEYBOARD_LL, RIDEV_INPUTSINK = 0xFF, 13, 0x100
user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)


class RawDevice(ctypes.Structure):
    _fields_ = [("page", w.USHORT), ("usage", w.USHORT), ("flags", w.DWORD), ("target", w.HWND)]


class KeyInfo(ctypes.Structure):
    _fields_ = [("vk", w.DWORD), ("scan", w.DWORD), ("flags", w.DWORD), ("time", w.DWORD), ("extra", ctypes.c_void_p)]


HookProc = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, w.WPARAM, w.LPARAM)
for name, result, args in (
        ("CreateWindowExW", w.HWND, (w.DWORD, w.LPCWSTR, w.LPCWSTR, w.DWORD, *[ctypes.c_int] * 4, w.HWND, w.HMENU, w.HINSTANCE, w.LPVOID)),
        ("RegisterRawInputDevices", w.BOOL, (ctypes.POINTER(RawDevice), w.UINT, w.UINT)),
        ("GetRawInputData", w.UINT, (w.HANDLE, w.UINT, w.LPVOID, ctypes.POINTER(w.UINT), w.UINT)),
        ("GetRawInputDeviceInfoW", w.UINT, (w.HANDLE, w.UINT, w.LPVOID, ctypes.POINTER(w.UINT))),
        ("SetWindowsHookExW", w.HHOOK, (ctypes.c_int, HookProc, w.HINSTANCE, w.DWORD)),
        ("CallNextHookEx", ctypes.c_ssize_t, (w.HHOOK, ctypes.c_int, w.WPARAM, w.LPARAM)),
        ("GetMessageW", ctypes.c_int, (ctypes.POINTER(w.MSG), w.HWND, w.UINT, w.UINT)),
        ("PeekMessageW", w.BOOL, (ctypes.POINTER(w.MSG), w.HWND, w.UINT, w.UINT, w.UINT)),
        ("DispatchMessageW", ctypes.c_ssize_t, (ctypes.POINTER(w.MSG),)),
        ("SetTimer", ctypes.c_size_t, (w.HWND, ctypes.c_size_t, w.UINT, w.LPVOID)),
        ("FindWindowW", w.HWND, (w.LPCWSTR, w.LPCWSTR))):
    f = getattr(user32, name)
    f.restype, f.argtypes = result, args
kernel32.GetModuleHandleW.restype, kernel32.GetModuleHandleW.argtypes = w.HMODULE, (w.LPCWSTR,)
kernel32.OpenMutexW.restype, kernel32.OpenMutexW.argtypes = w.HANDLE, (w.DWORD, w.BOOL, w.LPCWSTR)
kernel32.CloseHandle.argtypes = (w.HANDLE,)

busy = threading.Lock()   # held while a press is being passed on


def toggle_handy():
    """Same as tapping Handy's own shortcut. Opens Handy in the tray first if it isn't running."""
    with busy:
        is_open = lambda: bool(user32.FindWindowW("com.pais.handy-sic", None))
        if not is_open():
            print("Opening Handy...", flush=True)
            subprocess.Popen([str(HANDY), "--start-hidden"])
            end = time.monotonic() + 30
            while not is_open() and time.monotonic() < end:
                time.sleep(.1)
            time.sleep(READY)
        subprocess.Popen([str(HANDY), "--toggle-transcription"])


def app_open():
    """Muffs Mission Control does the button jobs while it runs, so one press never counts twice."""
    handle = kernel32.OpenMutexW(0x100000, False, "muffs-mission-control")
    return bool(handle and kernel32.CloseHandle(handle))


class Listener:
    def __init__(self, on_press):
        self.on_press = on_press
        self.pressed = -9.0    # when the button was last seen
        self.caught = False    # the key-down was stopped, so stop its key-up too

    def start(self):
        self.window = user32.CreateWindowExW(0, "Static", None, 0, 0, 0, 0, 0, w.HWND(-3), None, None, None)
        # Only the media-button page. Listening to keyboards here would switch the hook below off.
        device = RawDevice(0x0C, 1, RIDEV_INPUTSINK, self.window)
        if not user32.RegisterRawInputDevices(device, 1, ctypes.sizeof(device)):
            raise ctypes.WinError(ctypes.get_last_error())
        self.proc = HookProc(self.hook)
        self.handle = user32.SetWindowsHookExW(WH_KEYBOARD_LL, self.proc, kernel32.GetModuleHandleW(None), 0)
        if not self.handle:
            raise ctypes.WinError(ctypes.get_last_error())

    def report(self, handle):
        """Read one signal and note it if it is our button on the dongle."""
        size = w.UINT(0)
        user32.GetRawInputData(handle, 0x10000003, None, size, 24)
        data = ctypes.create_string_buffer(size.value)
        if user32.GetRawInputData(handle, 0x10000003, data, size, 24) != size.value or size.value < 34:
            return
        device = int.from_bytes(data.raw[8:16], "little")
        length = w.UINT(0)
        user32.GetRawInputDeviceInfoW(device, 0x20000007, None, length)
        name = ctypes.create_unicode_buffer(length.value + 1)
        user32.GetRawInputDeviceInfoW(device, 0x20000007, name, length)
        self.signal(name.value, data.raw[32:])

    def signal(self, name, data):
        if DONGLE not in name.upper() or data[1] != BUTTON or app_open():
            return
        now = time.monotonic()
        if now - self.pressed > LOCKOUT:
            self.on_press()
        self.pressed = now

    def hook(self, code, message, info):
        if code == 0:
            key = KeyInfo.from_address(info)
            if key.vk == KEY:
                msg = w.MSG()  # the button's own signal may still be waiting in line
                while user32.PeekMessageW(msg, self.window, WM_INPUT, WM_INPUT, 1):
                    self.report(msg.lParam)
                if self.stop(bool(key.flags & 0x80)):
                    return 1
        return user32.CallNextHookEx(None, code, message, info)

    def stop(self, up):
        """True if this media key came from our button, so Windows must not act on it."""
        if up:
            caught, self.caught = self.caught, False
            return caught
        self.caught = time.monotonic() - self.pressed < WINDOW
        return self.caught

    def run(self):
        user32.SetTimer(self.window, 1, 500, None)  # wakes the loop so Ctrl+C works
        msg = w.MSG()
        while user32.GetMessageW(msg, None, 0, 0) > 0:
            if msg.message == WM_INPUT:
                self.report(msg.lParam)
            user32.DispatchMessageW(msg)


def main():
    dry = "--dry" in sys.argv
    kernel32.CreateMutexW(None, False, "muffs-headphone-button")  # held until this program ends
    if ctypes.get_last_error() == 183:  # two copies would start and stop Handy on the same press, and wipe the log
        sys.exit("Already running.")
    if sys.stdout is None:  # hidden: keep a small log (press times and errors only), fresh at every start
        sys.stdout = sys.stderr = open(Path(__file__).with_suffix(".log"), "w", buffering=1, encoding="utf-8")
    if not HANDY and not dry:
        sys.exit("Can't find Handy on this PC.")

    def on_press():
        print(time.strftime("%H:%M:%S"), "press", flush=True)
        if not dry and not busy.locked():  # a second press while Handy is still opening would stop it again
            threading.Thread(target=toggle_handy, daemon=True).start()

    listener = Listener(on_press)
    listener.start()
    print("Listening. Press Power to start dictating, press it again to stop.", flush=True)
    try:
        listener.run()
    except KeyboardInterrupt:
        print("Stopped.")


if __name__ == "__main__":
    main()

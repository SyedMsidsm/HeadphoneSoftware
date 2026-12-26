"""Used by e2e.mjs. Sits behind the app's key hook and says which media keys get through (then stops them, so nothing plays).
Reads lines: 'key 176' presses that key. Answers 'through 176' or 'stopped 176'."""
import ctypes, sys, threading, time
from ctypes import wintypes as w
u, k = ctypes.WinDLL("user32"), ctypes.WinDLL("kernel32")
P = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, ctypes.c_int, w.WPARAM, w.LPARAM)
u.SetWindowsHookExW.argtypes, u.SetWindowsHookExW.restype = (ctypes.c_int, P, w.HINSTANCE, w.DWORD), w.HHOOK
u.CallNextHookEx.argtypes, u.CallNextHookEx.restype = (w.HHOOK, ctypes.c_int, w.WPARAM, w.LPARAM), ctypes.c_ssize_t
k.GetModuleHandleW.argtypes, k.GetModuleHandleW.restype = (w.LPCWSTR,), w.HMODULE
u.GetForegroundWindow.restype = w.HWND
seen = []
def hook(code, msg, info):
    vk = ctypes.cast(info, ctypes.POINTER(w.DWORD))[0] if code == 0 else 0
    if 0xAD <= vk <= 0xB3:
        seen.append(vk); return 1
    return u.CallNextHookEx(None, code, msg, info)
proc = P(hook); assert u.SetWindowsHookExW(13, proc, k.GetModuleHandleW(None), 0)
def talk():
    print("ready", flush=True)
    for line in sys.stdin:
        what, *n = line.split()
        if what == "key":
            vk = int(n[0]); seen.clear(); u.keybd_event(vk, 0, 0, 0); u.keybd_event(vk, 0, 2, 0); time.sleep(.15)
            print("through" if seen else "stopped", vk, flush=True)
        elif what == "front":
            b = ctypes.create_unicode_buffer(200); u.GetWindowTextW(w.HWND(u.GetForegroundWindow()), b, 200); print("front", b.value, flush=True)
    u.PostThreadMessageW(main, 0x12, 0, 0)
main = k.GetCurrentThreadId(); threading.Thread(target=talk, daemon=True).start()
m = w.MSG()
while u.GetMessageW(ctypes.byref(m), None, 0, 0) > 0: pass

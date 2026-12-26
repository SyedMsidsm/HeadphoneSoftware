# Muffs Mission Control

A Windows app for the Portronics Muffs A4 headphones, with a retro space desk look.

![The app](docs/app.png)

## What it does

- **Headphone buttons:** give each press a new job, such as starting and stopping [Handy](https://handy.computer) dictation.
- **Profiles:** up to 6, each with its own patch, equaliser and button jobs.
- **Volume, microphone and battery:** the battery shows on Bluetooth only.
- **Equaliser:** 10 bands. It needs the free [Equalizer APO](https://sourceforge.net/projects/equalizerapo/).
- **Next to the clock:** it keeps running when closed, so the buttons still work.

## Limits

- Noise cancelling and Spatial Audio can only be changed on the headphones. They accept no commands from a PC.
- All buttons except Mode can be changed on the USB dongle. On Bluetooth only Power once, Hold Plus and Hold Minus can.
- Not tested yet: real Bluetooth button presses, and the equaliser's sound.

## Build it

You need Windows 11, [Rust](https://rustup.rs), the Visual Studio C++ build tools and Node.js.

```powershell
cd app
npx -y @tauri-apps/cli@2 build
```

The installer lands in `app/src-tauri/target/release/bundle/nsis`.

## Test it

```powershell
cd app/src-tauri
cargo test
cargo build
node ../tests/e2e.mjs
```

The last one opens the app with pretend headphones and clicks through every screen. It expects Python at `C:/Python314`.

## What is where

- `app/`: the app (Rust and Tauri, with a plain web page for the screens)
- `design/`: the clickable design it was built from
- `headphone_button.py`: a small program that only does Power = Handy. It stands aside while the app is open.

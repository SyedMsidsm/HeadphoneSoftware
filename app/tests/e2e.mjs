// Opens the real app (debug build) with made-up headphones and clicks through every screen.
// node tests/e2e.mjs [folder for pictures]     Never touches the real headphones, Handy or Windows settings.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const here = path.dirname(import.meta.filename), pics = process.argv[2], T = fs.mkdtempSync(path.join(os.tmpdir(), 'muffs-e2e-'));
const wait = ms => new Promise(r => setTimeout(r, ms)), file = n => path.join(T, n), text = n => fs.existsSync(file(n)) ? fs.readFileSync(file(n), 'utf8') : '';
const OUT = '{11111111-2222-3333-4444-555555555555}';
fs.mkdirSync(file('apo')); fs.writeFileSync(file('apo/config.txt'), 'Preamp: -6 dB\r\nInclude: example.txt\r\n');
process.on('uncaughtException', e => { console.log('STOPPED', e.message, '\nerrors in the app:', errors); app?.kill(); keys.kill(); process.exit(1); });
let good = 0; const bad = [];
const is = (what, got, want) => { if (JSON.stringify(got) === JSON.stringify(want)) good++; else { bad.push(what); console.log(`FAIL ${what}\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`); } };
const until = async (what, get, want, ms = 2500) => { const end = Date.now() + ms; let got; do { try { got = await get(); } catch (e) { got = String(e); } if (JSON.stringify(got) === JSON.stringify(want)) break; await wait(40); } while (Date.now() < end); is(what, got, want); };

// the key watcher starts first, so it stands behind the app
const keys = spawn('C:/Python314/python.exe', [path.join(here, 'keys.py')]); let lines = [], heard = '';
keys.stdout.on('data', d => { heard += d; const p = heard.split(/\r?\n/); heard = p.pop(); lines.push(...p); }); keys.stderr.on('data', d => console.log('keys.py: ' + d));
const line = async () => { for (let i = 0; i < 100 && !lines.length; i++) await wait(30); return lines.shift(); }, askKeys = s => { keys.stdin.write(s + '\n'); return line(); };
is('key watcher', await line(), 'ready');

const PORT = 9333, exe = path.join(here, '../src-tauri/target/debug/muffs-mission-control.exe');
const saved = { profiles: null }; let app, errors = [];
async function open(args = []) {
  app = spawn(exe, args, { env: { ...process.env, MUFFS_TEST: T, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}`, WEBVIEW2_USER_DATA_FOLDER: file('web') } });
  app.stderr.on('data', d => { errors.push(String(d)); });
}
const pages = {};
async function page(name) {
  let t; for (let i = 0; i < 150 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(x => x.url.endsWith(name) || name === 'index.html' && /localhost\/?$/.test(x.url)); } catch {} if (!t) await wait(100); }
  if (!t) throw Error('no page ' + name);
  const ws = new WebSocket(t.webSocketDebuggerUrl), todo = new Map(); let id = 0; await new Promise(r => { ws.onopen = r; });
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { todo.get(m.id)(m); todo.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(name + ': ' + (m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.exception?.value ?? m.params.exceptionDetails.text)); else if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(name + ': ' + m.params.entry.text); };
  const send = (method, params = {}) => new Promise(r => { todo.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Log.enable');
  const js = async code => { const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
  return { send, js };
}
await open(); let main = await page('index.html'), pop; const js = c => main.js(c), send = (m, p) => main.send(m, p);
const shown = async () => { try { return (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).map(x => x.url.split('/').pop() || 'index.html').sort(); } catch { return []; } };
const click = async (sel, n = 1) => { const [x, y] = await js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: n }); };
const key = async (k, code = 0) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code }); };
const type = async s => { await js(`document.activeElement.select?.()`); await send('Input.insertText', { text: s }); };
const T$ = id => js(`document.getElementById('${id}').textContent`), S = () => JSON.parse(text('settings.json'));
const shot = async (n, p = main) => { if (pics) { const r = await p.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(pics, n + '.png'), Buffer.from(r.result.data, 'base64')); } };
const signal = async (...list) => { for (const s of list) await js(`__TAURI__.core.invoke('pretend',{signal:${s}})`); };
const phones = o => js(`__TAURI__.core.invoke('pretend',${JSON.stringify(o)})`);
const did = () => text('did.txt').split(/\r?\n/).filter(Boolean), clear = () => fs.writeFileSync(file('did.txt'), '');
const said = async (what, words) => { await until(what, () => js(`document.getElementById('say').classList.contains('show') && document.getElementById('sayText').textContent`), words); };

/* start */
await until('connection text', () => T$('linkText'), 'Connected by Bluetooth'); await until('app is in front', () => askKeys('front'), 'front Muffs Mission Control'); is('no pop-up window before it is needed', await shown(), ['index.html']); await wait(1900); await shot('1-start');
is('four profiles', await js(`[...document.querySelectorAll('.prof b')].map(b=>b.textContent)`), ['Coding', 'Gaming', 'Movies', 'Music', 'Add profile']);
is('starts with the sky of its own planet', await js(`[...document.getElementById('world').getContext('2d').getImageData(0,0,1,1).data].slice(0,3)`), [0x13, 0x20, 0x1b]);
is('volume number', await js(`document.querySelector('#volSeg span').textContent`), '62'); is('mic number', await js(`document.querySelector('#micSeg span').textContent`), '80'); is('battery number', await js(`document.querySelector('#battSeg span').textContent`), '80');
is('fader of 31 Hz', await js(`+document.getElementById('f0').value`), -4); is('fader text', await T$('pText'), 'A little less bass, a little more voice and a little more treble');
is('settings file is there', S().profiles.length, 4); is('starts with Windows', did().includes('start with Windows: true'), true);

/* equaliser */
const seeOuts = async () => { const s = S(); s.outs = [OUT]; return s; };
fs.writeFileSync(file('outs.json'), JSON.stringify(await seeOuts()));
await js(`(()=>{const f=document.getElementById('f3');f.focus()})()`); for (let i = 0; i < 3; i++) await key('ArrowUp', 38); await until('a moved fader is saved', () => S().profiles[0].eq[3], 1);
await click('#f3', 1); await click('#f3', 2); await wait(50); await js(`document.getElementById('f3').ondblclick()`); await until('double click sets a fader to 0', () => S().profiles[0].eq[3], 0);
await until('config.txt has our line', () => text('apo/config.txt'), 'Preamp: -6 dB\r\n# Include: example.txt\r\nInclude: muffs.txt\r\n');
await click('#eqBtn'); await until('equaliser off is saved', () => S().eqOn, false); is('button says off', await T$('eqBtn'), 'Equaliser off'); await click('#eqBtn'); await until('equaliser on again', () => S().eqOn, true);
await click('#flatBtn'); await until('flat', () => S().profiles[0].eq, Array(10).fill(0));

/* profiles */
await click('.prof:nth-child(2)'); await until('second profile chosen', () => S().current, 1); is('name on the plate', await T$('pName'), 'Gaming'); await wait(900); await shot('2-gaming');
await click('.prof.add'); await until('a new profile', () => S().profiles.length, 5); await wait(400); await shot('3-edit'); await type('Night & day'); await click('#pats button:nth-child(5)'); await key('Enter', 13); await click('#edit button[type=submit]').catch(() => {});
await until('named and dressed', () => { const p = S().profiles[4]; return [p.name, p.patch]; }, ['Night & day', 'sleep']);
await click('#editBtn'); await type('Oops'); await key('Escape', 27); await wait(200); is('Escape keeps the old name', S().profiles[4].name, 'Night & day');
await click('#editBtn'); await click('#delBtn'); await until('deleted', () => S().profiles.length, 4); await said('delete message', 'Night & day deleted'); await wait(300); await click('#undoBtn'); await until('undo brings it back', () => S().profiles[4]?.name, 'Night & day');
await click('.prof.add'); await until('six profiles', () => S().profiles.length, 6); await wait(700); is('no seventh', await js(`!!document.querySelector('.prof.add')`), false); await shot('4-six');

/* headphone buttons */
await click('.prof:nth-child(1)'); await click('#tabJobs'); await wait(300); await shot('5-buttons');
const job = (n, j) => js(`(()=>{const s=document.querySelector('select[data-n="${n}"]');s.value=${JSON.stringify(j)};s.dispatchEvent(new Event('change',{bubbles:true}));return s.value})()`);
is('Power starts Handy at first', S().profiles[0].jobs[0], 'Handy on/off'); is('faint on Bluetooth', await js(`document.querySelectorAll('.far').length`), 3);
await phones({ link: 'usb' }); await until('dongle text', () => T$('linkText'), 'Connected by USB dongle'); is('none faint on the dongle', await js(`document.querySelectorAll('.far').length`), 0);
await until('leaves the Bluetooth line', () => did().at(-1), 'first in line for Bluetooth buttons: false'); clear(); await signal(1, 0); await until('Power once', did, ['Handy on/off']); clear(); await wait(450); await js(`Promise.all([1,1,0].map(s=>__TAURI__.core.invoke('pretend',{signal:s})))`); await until('Power 3 times', did, ['Voice assistant']);
clear(); await signal(2, 0, 32, 0); await wait(400); is('usual jobs are left to Windows', did(), []);
is('job chosen', await job(3, 'Mute sound'), 'Mute sound'); await until('job saved', () => S().profiles[0].jobs[3], 'Mute sound'); is('orange', await js(`document.querySelector('select[data-n="3"]').parentElement.classList.contains('changed')`), true);
await signal(32, 0); await until('Hold Plus mutes', () => T$('muteBtn'), 'Muted'); is('no volume number while muted', await js(`document.querySelector('#volSeg span').textContent`), '---');
/* keys: the app must stop exactly the ones that come from a changed button */
await signal(32); is('key of a changed button', await askKeys('key 176'), 'stopped 176'); await wait(300); is('same key from a keyboard', await askKeys('key 176'), 'through 176');
await signal(0, 64); is('key of an unchanged button', await askKeys('key 177'), 'through 177'); await signal(0, 1); is('Power key', await askKeys('key 179'), 'stopped 179'); await wait(300); is('play key on a keyboard', await askKeys('key 179'), 'through 179'); await signal(0);
if (await T$('muteBtn') === 'Muted') await click('#muteBtn'); await until('sound on', () => T$('muteBtn'), 'Mute');
await job(2, 'Volume down'); await until('saved', () => S().profiles[0].jobs[2], 'Volume down'); await signal(2, 0); await until('Plus as volume down', () => js(`document.querySelector('#volSeg span').textContent`), '56'); await signal(4, 0); await wait(200);
await job(5, 'Mute microphone'); await until('saved', () => S().profiles[0].jobs[5], 'Mute microphone'); await signal(64, 0); await until('mic muted', () => T$('micBtn'), 'Mic is muted'); await signal(64, 0); await until('mic on', () => T$('micBtn'), 'Mute mic');
await job(5, 'Equaliser on/off'); await until('saved', () => S().profiles[0].jobs[5], 'Equaliser on/off'); await signal(64, 0); await until('equaliser off by button', () => S().eqOn, false); is('page follows', await T$('eqBtn'), 'Equaliser off'); await signal(64, 0); await until('and on', () => S().eqOn, true);
await job(5, 'Next profile'); await until('Next profile goes into every profile', () => S().profiles.every(p => p.jobs[5] === 'Next profile'), true); await signal(64, 0); await until('next profile', () => S().current, 1); await until('page follows', () => T$('pName'), 'Gaming');
await job(5, 'Take a screenshot'); await until('saved', () => S().profiles[1].jobs[5], 'Take a screenshot'); clear(); await signal(64, 0); await until('screenshot job', did, ['Take a screenshot']);
await job(5, 'Do nothing'); await until('saved', () => S().profiles[1].jobs[5], 'Do nothing'); clear(); await signal(64); is('its key is stopped', await askKeys('key 177'), 'stopped 177'); is('and nothing is done', did(), []); await signal(0);
await js(`document.querySelector('select[data-n="1"]').focus()`); await click('select[data-n="1"]'); await wait(300); await shot('6-list'); await key('Escape', 27);
await click('#normalBtn'); await until('set to normal', () => S().profiles[1].jobs, ['Play or pause', 'Voice assistant', 'Volume up', 'Next track', 'Volume down', 'Previous track']);
/* Bluetooth line */
clear(); await phones({ link: 'bt', charge: 80, playing: true }); await wait(300); is('all normal: other apps keep the Bluetooth buttons', did(), []); await click('.prof:nth-child(3)'); await until('a changed job: first in line', did, ['first in line for Bluetooth buttons: true']);

/* connection and battery */
await phones({ link: 'bt', charge: 15 }); await said('low battery', 'Battery low, 15%'); await until('low text', () => T$('battText'), 'Battery low'); await shot('7-low');
await phones({ link: 'off' }); await until('off', () => T$('linkText'), 'Not connected'); await wait(700); is('says not found', await js(`document.getElementById('lost').classList.contains('show')`), true); await shot('8-off');
await phones({ link: 'bt', charge: 80, playing: true }); await wait(600);

/* volume and microphone */
await js(`document.getElementById('knob').focus()`); const v0 = +await js(`document.querySelector('#volSeg span').textContent`); await key('ArrowUp', 38); await key('PageUp', 33); await until('knob', () => js(`__TAURI__.core.invoke('begin').then(b=>b.live.volume)`), v0 + 11);
await js(`(()=>{const m=document.getElementById('mic');m.value=33;m.oninput()})()`); await until('mic level', () => js(`__TAURI__.core.invoke('begin').then(b=>b.live.mic)`), 33); await click('#micBtn'); await until('mic mute', () => js(`__TAURI__.core.invoke('begin').then(b=>b.live.micMuted)`), true); await click('#micBtn');

/* equaliser set-up */
await click('#tabEq'); fs.writeFileSync(file('step.txt'), '0'); await until('needs set-up', () => T$('eqBtn'), 'Set it up', 4000); await click('#eqBtn'); await wait(300); is('step 1', (await T$('stepText')).startsWith('It needs Equalizer APO'), true); await shot('9-setup'); clear(); await click('#stepBtn'); await until('asks to open the page', did, ['set-up step 0']);
fs.writeFileSync(file('step.txt'), '1'); await until('moves on to step 2', async () => (await T$('stepText')).startsWith('A list opens'), true, 4000); fs.writeFileSync(file('step.txt'), '2'); await until('moves on to step 3', async () => (await T$('stepText')).startsWith('Restart your PC'), true, 4000); await shot('10-restart');
fs.rmSync(file('step.txt')); await said('ready message', 'The equaliser is ready').catch(() => {}); await until('ready', () => T$('eqBtn'), 'Equaliser on', 4000); is('sheet is gone', await js(`document.getElementById('sheet').hidden`), true);

fs.rmSync(file('apo/muffs.txt'), { force: true }); fs.mkdirSync(file('apo/muffs.txt')); await click('#eqBtn'); await said('a blocked equaliser file is not hidden', 'Windows blocked the equaliser file'); fs.rmdirSync(file('apo/muffs.txt')); await click('#eqBtn'); await wait(250);

/* settings */
await click('#tabSet'); await wait(250); await shot('11-settings'); clear(); await click('.sw[data-k=boot]'); await until('start with Windows off', did, ['start with Windows: false']); await click('.sw[data-k=move]'); await until('calm', () => js(`document.documentElement.classList.contains('calm')`), true); await until('calm is saved', () => S().set.move, false);
await click('#resetBtn'); await until('reset', () => [S().profiles.length, S().set.boot], [4, true]); await said('reset message', 'Everything is back to normal'); await click('#undoBtn'); await until('undo reset', () => [S().profiles.length, S().set.boot], [6, false]);
await click('.sw[data-k=move]'); await until('movement again', () => S().set.move, true);

/* closed: next to the clock, pop-ups, and back */
await click('#closeBtn'); pop = await page('pop.html'); const popped = words => until('pop-up: ' + words, () => pop.js(`document.getElementById('say').classList.contains('show') && document.getElementById('sayText').textContent`), words); await popped('Still running, next to the clock'); await wait(350); await shot('12-pop', pop); is('told once', S().told, true);
const front = await askKeys('front'); is('window is gone', front === 'front Muffs Mission Control', false); is('the pop-up does not take the keyboard', front === 'front Muffs message', false);
await phones({ link: 'usb' }); await wait(300); clear(); await signal(1, 0); await until('buttons work while closed', did, ['Handy on/off']);
await js(`__TAURI__.core.invoke('save',{store:{...${JSON.stringify({ x: 0 })},...${JSON.stringify(S())}, current:0, profiles:${JSON.stringify(S().profiles.map(p => ({ ...p, jobs: p.jobs.with(3, 'Next profile').with(5, 'Open this app') })))}}})`); await signal(32, 0); await popped('Gaming'); await signal(64, 0); await until('Open this app', () => askKeys('front'), 'front Muffs Mission Control');
is('page and file agree', await js(`document.getElementById('pName').textContent`), S().profiles[S().current].name);
/* memory: a hidden window is thrown away after 10 seconds, and comes back as it was */
await wait(400); await click('#closeBtn'); await wait(8000); is('still there if opened again soon', (await shown()).includes('index.html'), true); await signal(32, 0); await popped(S().profiles[S().current].name);
await until('closed window is gone', shown, ['pop.html'], 5000); clear(); for (const s of [1, 0]) await pop.js(`__TAURI__.core.invoke('pretend',{signal:${s}})`); await until('buttons work without a window', did, ['Handy on/off']);
const t0 = Date.now(); for (const s of [64, 0]) await pop.js(`__TAURI__.core.invoke('pretend',{signal:${s}})`); await until('Open this app makes a new window', () => askKeys('front'), 'front Muffs Mission Control', 8000); console.log(`a new window took ${Date.now() - t0} ms`);
main = await page('index.html'); await until('the new page is right', () => T$('pName'), S().profiles[S().current].name); await until('and moves', () => js(`new Promise(r=>{const c=document.getElementById('world'),a=c.toDataURL();setTimeout(()=>r(a!==c.toDataURL()),600)})`), true); await shot('13-again');
await until('the pop-up window is gone too', shown, ['index.html'], 14000);

is('no errors in the app', errors.filter(e => !/^\s*$|DevTools|WebView2|could not write the equaliser file/.test(e)), []);
app.kill(); await wait(500);

/* a second start: everything is remembered, --hidden stays hidden, and the equaliser file is right */
fs.writeFileSync(file('settings.json'), text('outs.json')); await open(['--hidden']); await until('equaliser file', () => text('apo/muffs.txt').split('\r\n').slice(1, 4), [`Device: ${OUT}`, 'Preamp: -4 dB', 'GraphicEQ: 31 -4; 62 -3; 125 -2; 250 -2; 500 0; 1000 2; 2000 4; 4000 4; 8000 1; 16000 0'], 8000);
await wait(2500); is('no window is made when hidden', await shown(), []); is('--hidden stays hidden', (await askKeys('front')) === 'front Muffs Mission Control', false); app.kill(); keys.stdin.end(); keys.kill(); await wait(600);
try { fs.rmSync(T, { recursive: true, force: true, maxRetries: 5 }); } catch {}
console.log(`${good} checks passed, ${bad.length} failed`); process.exit(bad.length ? 1 : 0);

// What you see and click. The Windows side (src-tauri) owns the headphones and does the jobs; this page shows the truth and asks.
const { invoke } = __TAURI__.core, { listen } = __TAURI__.event, win = __TAURI__.window.getCurrentWindow();
const $ = id => document.getElementById(id), root = document.documentElement, app = $('app');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- everything that can be chosen ---------- */
const HZ = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const JOBS = { Music: ['Play or pause', 'Next track', 'Previous track'], Sound: ['Volume up', 'Volume down', 'Mute sound', 'Mute microphone', 'Equaliser on/off', 'Next profile'], 'This PC': ['Handy on/off', 'Voice assistant', 'Take a screenshot', 'Open this app'], Off: ['Do nothing'] };
// What each press does before any change, straight from the manual. Mode works inside the headphones, so it cannot be changed.
const KEYS = [['Power', 'M20 11v8M14.6 13.6a8 8 0 1 0 10.8 0', ['Press once', 'Play or pause'], ['Press 3 times', 'Voice assistant']], ['Plus', 'M20 12.5v13M13.5 19h13', ['Press once', 'Volume up'], ['Hold', 'Next track']], ['Minus', 'M13.5 19h13', ['Press once', 'Volume down'], ['Hold', 'Previous track']]];
const NORMAL = KEYS.flatMap(k => [k[2][1], k[3][1]]);
const SWITCHES = [['boot', 'Start with Windows', 'So your buttons always work'], ['pop', 'Show pop-ups', 'When you press a headphone button'], ['stay', 'Keep running when closed', 'Find it next to the clock'], ['move', 'Full movement', 'Turn off for a calmer screen']];
const STEPS = [['It needs Equalizer APO, a free sound tool. Its web page opens: download it, run it, then come back here.', 'Open the page'], ['A list opens. Tick every line with Muffs A4 or USB dongle, then press OK.', 'Open the list'], ['Restart your PC to finish. Your profiles are saved.', 'Restart now']];

/* ---------- what is set right now ---------- */
let profiles = [], current = 0, eqOn = true, set = {}, fresh, made = 0;
let link = null, playing = false, volume = 0, charge = null, hasMic = false, ready = true, step = null, zoom = 1;
let shown = Array(10).fill(0), dial = 0;                  // where the faders and the knob are drawn while they glide
const calmly = matchMedia('(prefers-reduced-motion: reduce)'), isOn = k => k === 'move' ? set.move ?? !calmly.matches : set[k];
const muted = { sound: false, mic: false }, mine = () => profiles[current], MOST = 6;
// Every change is saved a moment later, so dragging a fader is one save and not fifty.
let saving; const keep = () => { clearTimeout(saving); saving = setTimeout(() => invoke('save', { store: { profiles, current, eqOn, set } }), 100); };
const starters = () => structuredClone(fresh.profiles).map(p => ({ ...p, id: ++made }));

/* ---------- movement ---------- */
const EASE = 'cubic-bezier(.23,1,.32,1)', still = () => root.classList.contains('calm'), running = {};
// One move per name. Starting it again takes over from whatever is on screen.
function tween(name, ms, show) {
  const t0 = performance.now(), me = running[name] = {}; if (still()) ms = 1;
  const run = now => { if (running[name] !== me) return; const t = clamp((now - t0) / ms, 0, 1); show(1 - (1 - t) ** 3); if (t < 1) requestAnimationFrame(run); else delete running[name]; };
  requestAnimationFrame(run);
}
const FADE = [{ opacity: 0 }, { opacity: 1 }], RISE = [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }];
const play = (el, frames, ms) => el.animate(still() ? FADE : frames, { duration: ms, easing: EASE });
// Starts the way Windows is set. After that, the switch in Settings decides.
const pace = () => { root.classList.toggle('calm', !isOn('move')); World.calm(!isOn('move')); };

/* ---------- segment numbers ---------- */
const SEG = ['2.2,1 9.8,1 8,3.2 4,3.2', '10.4,1.6 10.4,10 9.3,10.6 8.4,9.6 8.4,3.7', '10.4,12 10.4,20.4 8.4,18.3 8.4,12.4 9.3,11.4', '2.2,21 9.8,21 8,18.8 4,18.8', '1.6,12 1.6,20.4 3.6,18.3 3.6,12.4 2.7,11.4', '1.6,1.6 1.6,10 2.7,10.6 3.6,9.6 3.6,3.7', '3.1,11 4,9.9 8,9.9 8.9,11 8,12.1 4,12.1'];
const DIGIT = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, '-': 64, ' ': 0 };
const seg = (id, text) => { $(id).innerHTML = `<span style="position:absolute;clip-path:inset(50%)">${text}</span>` + [...String(text).padStart(3)].map(ch => `<svg viewBox="0 0 12 22" aria-hidden="true">${SEG.map((p, i) => `<polygon points="${p}" class="${DIGIT[ch] >> i & 1 ? '' : 'no'}"/>`).join('')}</svg>`).join(''); };

/* ---------- the screen shows the truth about the headphones ---------- */
function tell() { $('pText').textContent = !ready ? 'The equaliser is not set up yet' : eqOn ? describe(mine().eq) : 'Equaliser is off, so you hear the original sound'; }
function scene() {
  const here = link !== 'off'; World.show(here); World.lift(here && eqOn && ready); World.play(here && playing && !muted.sound); World.mic(!muted.mic);
  $('lost').classList.toggle('show', !here); $('bank').classList.toggle('off', !eqOn); $('bank').classList.toggle('wait', !ready);
  $('eqBtn').textContent = !ready ? 'Set it up' : 'Equaliser ' + (eqOn ? 'on' : 'off'); $('eqBtn').setAttribute('aria-pressed', ready && eqOn); $('flatBtn').disabled = !ready; faders.forEach(f => { f.disabled = !ready; }); tell();
}

/* ---------- equaliser ---------- */
$('bank').innerHTML = [12, 6, 0, -6, -12].map(db => `<div class="rule${db ? '' : ' mid'}" style="--at:${(12 - db) / 24}"><span>${db > 0 ? '+' : db ? '−' : ''}${Math.abs(db)}</span></div>`).join('')
  + HZ.map((h, i) => `<div class="fader" style="grid-column:${i + 1}"><output id="o${i}"></output><input type="range" min="-12" max="12" step="1" id="f${i}" aria-label="${h.replace('k', ' thousand')} hertz"><span class="hz">${h}</span></div>`).join('')
  + '<div class="group" style="grid-column:1/5">Bass</div><div class="group" style="grid-column:5/8">Voice</div><div class="group" style="grid-column:8/11">Treble</div>';
const faders = HZ.map((_, i) => $('f' + i)), sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
function describe(eq) {
  const avg = (a, b) => eq.slice(a, b).reduce((s, v) => s + v, 0) / (b - a);
  const word = (v, n) => Math.abs(v) < 1 ? '' : (Math.abs(v) < 3 ? 'a little ' : '') + (v > 0 ? 'more ' : 'less ') + n;
  const p = [word(avg(0, 4), 'bass'), word(avg(4, 7), 'voice'), word(avg(7, 10), 'treble')].filter(Boolean);
  if (!p.length) return eq.some(Boolean) ? 'Small changes only' : 'Flat, no changes to the sound';
  const s = p.length > 1 ? p.slice(0, -1).join(', ') + ' and ' + p.at(-1) : p[0]; return s[0].toUpperCase() + s.slice(1);
}
function showEq() {
  faders.forEach((f, i) => {
    const v = shown[i], r = Math.round(v), o = $('o' + i); f.value = v; o.textContent = sign(r); o.className = r ? '' : 'zero'; f.setAttribute('aria-valuetext', sign(r) + ' decibels');
    const pos = q => `calc(12px + (100% - 24px) * ${(q + 12) / 24})`; f.style.setProperty('--a', pos(Math.min(0, v))); f.style.setProperty('--b', pos(Math.max(0, v)));
  });
  World.heights(shown);
}
// The faders glide and the mountains go with them. A short way takes a short time.
const glide = (to, ms) => { const from = shown.slice(), far = Math.max(...to.map((v, i) => Math.abs(v - from[i]))); tween('eq', ms ?? clamp(far * 50, 160, 480), e => { shown = to.map((v, i) => from[i] + (v - from[i]) * e); showEq(); }); };
faders.forEach((f, i) => {
  f.oninput = () => { delete running.eq; shown = mine().eq.slice(); shown[i] = mine().eq[i] = +f.value; showEq(); tell(); keep(); };
  f.ondblclick = () => { mine().eq[i] = 0; glide(mine().eq); tell(); keep(); };
});
$('flatBtn').onclick = () => { mine().eq = Array(10).fill(0); glide(mine().eq); tell(); keep(); };
$('eqBtn').onclick = () => { if (!ready) return sheet(step); eqOn = !eqOn; scene(); keep(); };

/* ---------- setting up the equaliser ---------- */
function sheet(n) {
  const s = $('sheet'), first = s.hidden; s.hidden = n === null; if (n === null) return;
  s.dataset.n = n; [...$('steps').children].forEach((li, i) => { li.className = i === n ? 'now' : ''; li.firstChild.classList.toggle('on', i < n); }); $('stepText').textContent = STEPS[n][0]; $('stepBtn').textContent = STEPS[n][1]; $('stepBtn').disabled = false; $('laterBtn').textContent = n === 2 ? 'Later' : 'Not now';
  if (first) play(s, RISE, 220);
}
$('laterBtn').onclick = () => sheet(null);
$('stepBtn').onclick = async () => {
  const n = step; $('steps').children[n].classList.add('busy'); $('stepBtn').textContent = n === 2 ? 'Restarting' : 'Open it again';
  if (!await invoke('set_up', { step: n })) { $('steps').children[n].classList.remove('busy'); $('stepText').textContent = 'That did not open. Please try again.'; }
};
// The Windows side sees each step get done, so the sheet moves on by itself.
function progress(n) {
  const was = step; step = n; ready = n === null; scene();
  if (!$('sheet').hidden) { sheet(n); if (ready) say('The equaliser is ready', { art: cap(SIGN.eq) }); } else if (ready && was !== null && was !== undefined) say('The equaliser is ready', { art: cap(SIGN.eq) });
}

/* ---------- profiles ---------- */
const nodes = new Map(), addBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'prof add', innerHTML: `<span class="art">${SLOT}</span><span class="who"><b>Add profile</b></span>` });
function node(p) {
  let b = nodes.get(p.id);
  if (!b) { b = Object.assign(document.createElement('button'), { type: 'button', className: 'prof', innerHTML: '<span class="art"></span><span class="who"><i class="lamp"></i><b></b></span>' }); b.dataset.id = p.id; nodes.set(p.id, b); b.onanimationend = e => { if (e.animationName === 'sew') b.classList.remove('new'); }; }
  if (b.dataset.patch !== p.patch) { b.dataset.patch = p.patch; b.firstChild.innerHTML = patch(p.patch); }
  if (b.classList.contains('ghost')) { b.classList.remove('ghost'); b.style.top = ''; b.getAnimations().forEach(a => a.cancel()); }
  b.querySelector('b').textContent = p.name; return b;
}
const mark = () => profiles.forEach((p, i) => { const b = nodes.get(p.id); b.setAttribute('aria-pressed', i === current); b.querySelector('.lamp').classList.toggle('on', i === current); });
function drawProfiles() {
  const list = $('profiles'), top = list.getBoundingClientRect().top, was = new Map([...list.children].map(n => [n, n.getBoundingClientRect()]));
  list.classList.toggle('tight', profiles.length > 4); list.replaceChildren(...profiles.map(node), ...(profiles.length < MOST ? [addBtn] : [])); mark(); if (still()) return;
  if (was.size) for (const n of list.children) if (!was.has(n)) n.animate(FADE, { duration: 200, easing: EASE });
  for (const [n, a] of was) {
    if (n.isConnected) {                                  // whatever stays slides to its new place
      const b = n.getBoundingClientRect(), dy = (a.top + a.height / 2 - b.top - b.height / 2) / zoom, s = a.height / b.height; if (Math.abs(dy) > .5) n.animate([{ transform: `translateY(${dy}px) scale(${s})` }, { transform: 'none' }], { duration: 240, easing: EASE });
    } else if (n !== addBtn) {                            // a deleted one fades where it stood, while the others close the gap
      list.append(n); n.classList.add('ghost'); n.style.top = (a.top - top) / zoom + 'px'; n.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.94)' }], { duration: 160, easing: EASE }).onfinish = () => { n.remove(); n.classList.remove('ghost'); n.style.top = ''; };
    }
  }
}
// Changing profile: the planet sets and the new one rises, while the faders, mountains and sky change with it.
function load() { mark(); drawJobs(); $('pName').textContent = mine().name; tell(); play($('plate'), RISE, 220); World.fly(PATCH[mine().patch].world); glide(mine().eq, 640); }
const choose = i => { finishEdit(); if (i !== current) { current = i; load(); keep(); } };
$('profiles').onclick = e => {
  const b = e.target.closest('.prof'); if (!b) return; if (b !== addBtn) return choose(profiles.findIndex(p => p.id === +b.dataset.id));
  finishEdit(); hush(); const free = Object.keys(PATCH).find(k => !profiles.some(p => p.patch === k)), p = { id: ++made, name: PATCH[free].name, patch: free, eq: mine().eq.slice(), jobs: mine().jobs.slice() };
  profiles.push(p); current = profiles.length - 1; drawProfiles(); if (!still()) node(p).classList.add('new'); load(); keep(); edit(true);
};

let editing = null;
function edit(fresh) {
  const p = mine(); editing = { p, name: p.name, patch: p.patch, fresh }; $('view').hidden = true; $('edit').hidden = false; $('delBtn').hidden = profiles.length < 2;
  $('pats').innerHTML = Object.entries(PATCH).map(([k, { name }]) => `<button type="button" role="radio" data-k="${k}" aria-checked="${k === p.patch}" tabindex="${k === p.patch ? 0 : -1}" aria-label="${name}" title="${name}">${patch(k)}</button>`).join('');
  play($('edit'), FADE, 160); $('eName').value = p.name; $('eName').focus(); $('eName').select();
}
function wear(p, k) { if (p.patch === k) return; p.patch = k; play(node(p).firstChild, [{ opacity: .2, transform: 'scale(.93)' }, { opacity: 1, transform: 'none' }], 200); World.fly(PATCH[k].world); }
function finishEdit(good = true) {
  if (!editing) return; const { p, name, patch: look, fresh } = editing; editing = null;
  if (good) p.name = $('eName').value.trim() || p.name; else { p.name = name; wear(p, look); }
  node(p); $('pName').textContent = p.name; $('edit').hidden = true; $('view').hidden = false; play($('view'), FADE, 160); keep(); if (good && (fresh || p.name !== name || p.patch !== look)) World.comet();
}
$('editBtn').onclick = () => edit();
$('eName').oninput = () => { node(mine()).querySelector('b').textContent = $('eName').value.trim() || mine().name; };
$('edit').onsubmit = e => { e.preventDefault(); finishEdit(); $('editBtn').focus(); };
$('edit').onkeydown = e => { if (e.key === 'Escape') { finishEdit(false); $('editBtn').focus(); } };
$('pats').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; const p = mine(), old = PATCH[p.patch].name; if ($('eName').value.trim() === old) $('eName').value = PATCH[b.dataset.k].name;
  wear(p, b.dataset.k); $('eName').oninput(); [...$('pats').children].forEach(x => { x.setAttribute('aria-checked', x === b); x.tabIndex = x === b ? 0 : -1; });
};
$('pats').onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], all = [...$('pats').children]; if (d) { const b = all.at((all.indexOf(e.target) + d) % all.length); b.focus(); b.click(); } };
$('delBtn').onclick = () => {
  const i = current, p = mine(); editing = null; $('edit').hidden = true; $('view').hidden = false; profiles.splice(i, 1); current = Math.max(0, i - 1); drawProfiles(); load(); keep();
  say(`${p.name} deleted`, { art: patch(p.patch), undo() { profiles.splice(i, 0, p); current = i; drawProfiles(); load(); keep(); } });
};

/* ---------- headphone buttons ---------- */
$('jobs').innerHTML = KEYS.map(([name, sign, ...presses], k) => `<section class="key"><h3><span class="cap">${cap(sign)}<i></i></span>${name}</h3>${presses.map(([press], j) => `<label>${press}<span class="pick"><select aria-label="${name}, ${press.toLowerCase()}" data-n="${k * 2 + j}">${Object.entries(JOBS).map(([g, list]) => `<optgroup label="${g}">${list.map(x => `<option>${x}</option>`).join('')}</optgroup>`).join('')}</select><svg viewBox="0 0 12 12"><path d="M2 4l4 4 4-4"/></svg></span></label>`).join('')}</section>`).join('')
  + `<section class="key fixed"><h3><span class="cap">${cap('M14 24.5v-11l6 7 6-7v11')}</span>Mode</h3><div>Press once<b>Noise cancelling</b></div><div>Hold<b>Spatial Audio</b></div></section><p class="note" id="jobNote"></p><p class="note">Can’t be changed</p>`;
const picks = [...$('jobs').querySelectorAll('select')];
const drawJobs = () => picks.forEach((s, n) => { const j = mine().jobs[n]; s.value = j; s.parentElement.classList.toggle('changed', j !== NORMAL[n]); });
// Next profile goes on that button in every profile. Otherwise you could press your way into a profile and not out again.
$('jobs').onchange = e => {
  const n = e.target.dataset.n, job = e.target.value, all = job === 'Next profile' && profiles.length > 1; (all ? profiles : [mine()]).forEach(p => { p.jobs[n] = job; }); drawJobs(); keep(); if (all) say('Next profile now works in every profile', { art: cap(SIGN.next) });
};
$('normalBtn').onclick = () => { mine().jobs = NORMAL.slice(); drawJobs(); keep(); };
// When a real button is pressed, the drawn one goes down too, so you can see which is which.
function press(n) {
  const box = $('jobs').children[n >> 1].querySelector('.cap'), hold = n === 3 || n === 5, times = n === 1 ? 3 : 1, down = { transform: 'translateY(2px) scale(.92)' }, up = { transform: 'none' };
  if (!still()) { box.firstChild.animate(hold ? [up, { ...down, offset: .15 }, { ...down, offset: .8 }, up] : [up, down, up], { duration: hold ? 560 : 170, iterations: times }); box.lastChild.animate([{ opacity: .9, transform: 'none' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 480, delay: hold ? 80 : times * 170 - 120, easing: EASE }); }
  picks[n].parentElement.animate([{ boxShadow: '0 0 0 3px #efe6ce' }, { boxShadow: '0 0 0 3px #efe6ce', offset: .5 }, { boxShadow: '0 0 0 3px #efe6ce00' }], { duration: 1100, delay: hold ? 0 : times * 170 - 170 });
}

/* ---------- tabs and settings ---------- */
const TABS = { eq: ['tabEq', 'bank', 'eqActs'], jobs: ['tabJobs', 'jobs', 'jobActs'], set: ['tabSet', 'settings', 'setActs'] }; let open = 'eq';
function slide(quiet) { const t = $(TABS[open][0]), row = t.parentElement, x = t.offsetLeft - row.offsetLeft; $('puck').style.transition = quiet ? 'none' : ''; $('puck').style.clipPath = `inset(0 ${row.offsetWidth - x - t.offsetWidth}px 0 ${x}px round 4px)`; }
function tab(name, quiet) {
  if (name !== open) { open = name; if (name !== 'eq') sheet(null); }
  for (const [k, [t, panel, acts]] of Object.entries(TABS)) { const on = k === open; $(t).setAttribute('aria-selected', on); $(t).tabIndex = on ? 0 : -1; $(panel).hidden = $(acts).hidden = !on; }
  slide(quiet); if (!quiet) play($(TABS[open][1]), FADE, 120);
}
$('tabs').onclick = e => { const t = e.target.closest('[role=tab]'); if (t) tab(t.dataset.tab, e.detail === 0); };
$('tabs').onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key], all = Object.keys(TABS); if (d) { tab(all[(all.indexOf(open) + d + 3) % 3], true); $(TABS[open][0]).focus(); } };
$('settings').innerHTML = SWITCHES.map(([k, name, why]) => `<button type="button" class="sw" role="switch" data-k="${k}"><i class="lever"></i><span><b>${name}<i class="lamp"></i></b>${why}</span></button>`).join('') + '<p class="note">Version 1.0, made for the Portronics Muffs A4</p>';
const drawSet = () => { [...$('settings').querySelectorAll('.sw')].forEach(b => b.setAttribute('aria-checked', isOn(b.dataset.k))); pace(); };
$('settings').onclick = e => { const b = e.target.closest('.sw'); if (b) { set[b.dataset.k] = !isOn(b.dataset.k); drawSet(); scene(); keep(); } };
$('resetBtn').onclick = () => {
  const old = { profiles, current, set, eqOn }, use = o => { ({ profiles, current, set, eqOn } = o); drawSet(); drawProfiles(); scene(); load(); keep(); };
  finishEdit(); use({ profiles: starters(), current: 0, set: { ...fresh.set }, eqOn: true }); say('Everything is back to normal', { art: MARK, undo: () => use(old) });
};

/* ---------- volume and microphone ---------- */
$('ticks').innerHTML = Array.from({ length: 31 }, (_, i) => { const a = (-135 + i * 9) * Math.PI / 180, big = i % 3 === 0, s = Math.sin(a), c = -Math.cos(a); return `<line x1="${s * 78}" y1="${c * 78}" x2="${s * (big ? 92 : 86)}" y2="${c * (big ? 92 : 86)}" stroke="#1c2320" stroke-width="${big ? 2.6 : 1.4}"/>`; }).join('');
function showVolume(v) {
  dial = v; const k = $('knob'); k.style.setProperty('--turn', v * 2.7 - 135 + 'deg'); k.setAttribute('aria-valuenow', Math.round(v)); const none = muted.sound || link === 'off'; seg('volSeg', none ? '---' : Math.round(v));
  [...$('ticks').children].forEach((t, i) => { t.style.opacity = !none && i <= v * .3 + .01 ? 1 : .3; });
}
const showMic = () => { seg('micSeg', muted.mic || !hasMic ? '---' : $('mic').value); $('mic').disabled = $('micBtn').disabled = !hasMic; };
let touched = -1e4; const ask = (what, value) => { touched = performance.now(); invoke('sound', { what, value: Math.round(value) }); };
const setVolume = v => { delete running.vol; volume = Math.round(clamp(v, 0, 100)); showVolume(volume); ask('volume', volume); };
const glideVolume = (to, ms = 180) => { volume = clamp(to, 0, 100); const from = dial, end = volume; tween('vol', ms, e => showVolume(from + (end - from) * e)); };
$('knob').onpointerdown = e => {
  const k = e.currentTarget, r = k.getBoundingClientRect(), ang = q => Math.atan2(q.clientX - r.left - r.width / 2, r.top + r.height / 2 - q.clientY) * 180 / Math.PI; k.setPointerCapture(e.pointerId); let a = ang(e), v = volume;
  k.onpointermove = q => { let d = ang(q) - a; if (d > 180) d -= 360; if (d < -180) d += 360; a = ang(q); v = clamp(v + d / 2.7, 0, 100); setVolume(v); }; k.onpointerup = k.onpointercancel = () => { k.onpointermove = null; };
};
$('knob').onwheel = e => { e.preventDefault(); setVolume(volume - Math.sign(e.deltaY) * 2); };
$('knob').onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: -100, End: 100 }[e.key]; if (d) { e.preventDefault(); setVolume(volume + d); } };
function mute(on) { muted.sound = on; $('levels').classList.toggle('quiet', on); $('muteBtn').setAttribute('aria-pressed', on); $('muteBtn').textContent = on ? 'Muted' : 'Mute'; showVolume(dial); scene(); }
function muteMic(on) { muted.mic = on; $('micBtn').setAttribute('aria-pressed', on); $('micBtn').textContent = on ? 'Mic is muted' : 'Mute mic'; showMic(); scene(); }
$('muteBtn').onclick = () => { mute(!muted.sound); ask('mute', +muted.sound); }; $('micBtn').onclick = () => { muteMic(!muted.mic); ask('micMute', +muted.mic); }; $('mic').oninput = () => { showMic(); ask('mic', $('mic').value); };

/* ---------- connection and battery ---------- */
$('cells').innerHTML = [0, 1, 2, 3, 4].map(i => `<i style="--i:${i}"></i>`).join('');
function battery(v, fill) {
  charge = v; const none = v === null, c = $('cells'), n = none ? 0 : Math.max(1, Math.round(v / 20)), low = !none && v <= 20; if (fill) { [...c.children].forEach(i => { i.className = ''; }); c.offsetWidth; }
  [...c.children].forEach((e, i) => { e.className = i < n ? 'on' : ''; }); c.classList.toggle('low', low); $('battText').textContent = low ? 'Battery low' : 'Battery'; seg('battSeg', none ? '---' : v);
}
function connect(kind) {
  const same = link === kind; link = kind; $('linkText').textContent = { bt: 'Connected by Bluetooth', usb: 'Connected by USB dongle', off: 'Not connected' }[kind]; $('linkLamp').classList.toggle('on', kind !== 'off');
  $('batt').hidden = kind === 'off'; $('cells').hidden = $('battSeg').hidden = kind !== 'bt'; if (kind === 'bt') battery(charge, true); else $('battText').textContent = 'Battery shows on Bluetooth only';
  $('levels').classList.toggle('none', kind === 'off'); [...$('levels').children].forEach(e => { e.inert = kind === 'off' && !e.matches('.card'); }); showVolume(dial); showMic(); drawNote(); if (kind === 'off') hush(); if (!same) { play($('linkText'), FADE, 160); play($('batt'), FADE, 160); } scene();
}

// Over Bluetooth the headphones only tell the PC about three of the presses.
function drawNote() {
  $('jobNote').textContent = link === 'bt' ? 'On Bluetooth only Power once, Hold Plus and Hold Minus can change. Plug in the USB dongle to use them all. Orange means you changed its job.' : 'Press a button on the headphones and it lights up here. Orange means you changed its job. Changes only work on this PC.';
  picks.forEach((s, n) => s.closest('label').classList.toggle('far', link === 'bt' && ![0, 3, 5].includes(n)));
}
// News from the headphones. What you are moving right now is left alone for a moment.
function hear(l) {
  const busy = performance.now() - touched < 600; playing = l.playing; hasMic = l.hasMic; charge = l.charge;
  if (!busy) { if (l.muted !== muted.sound) mute(l.muted); if (l.micMuted !== muted.mic) muteMic(l.micMuted); if (+$('mic').value !== l.mic) $('mic').value = l.mic; if (l.volume !== volume) { if (boot) volume = l.volume; else glideVolume(l.volume); } }
  else setTimeout(() => invoke('begin').then(b => { if (performance.now() - touched > 600) hear(b.live); }), 700);
  if (l.link !== link) connect(l.link); else { if (link === 'bt') battery(charge); showMic(); scene(); }
}

/* ---------- messages ---------- */
let sayTimer;
const hush = () => $('say').classList.remove('show');
function say(text, { art = MARK, undo } = {}) {
  if (!set.pop && !undo) return; $('sayIcon').innerHTML = art; $('sayText').textContent = text; $('undoBtn').hidden = !undo; $('undoBtn').onclick = () => { hush(); undo(); };
  $('say').classList.add('show'); clearTimeout(sayTimer); sayTimer = setTimeout(hush, undo ? 6000 : 2200);
}

/* ---------- the window ---------- */
$('minBtn').onclick = () => { finishEdit(); win.minimize(); World.rest(true); }; addEventListener('focus', () => World.rest(false)); $('closeBtn').onclick = () => { finishEdit(); hush(); invoke('close'); };
document.querySelector('.bar').onpointerdown = e => { if (e.button === 0 && !e.target.closest('button')) win.startDragging(); };
addEventListener('contextmenu', e => { if (!e.target.closest('input')) e.preventDefault(); });
addEventListener('keydown', e => { if (e.key === 'F5' || e.key === 'F7' || e.ctrlKey && 'rpfgjus'.includes(e.key.toLowerCase())) e.preventDefault(); });   // browser keys mean nothing here

/* ---------- start ---------- */
let boot = null;
async function start() {
  const me = boot = {}; app.classList.remove('test'); app.classList.add('cold'); $('lost').classList.remove('show'); World.fly(PATCH[mine().patch].world); World.sleep(); delete running.eq; delete running.vol; shown = Array(10).fill(0); showEq(); showVolume(0);
  if (!still()) {
    await wait(220); if (boot !== me) return; app.classList.replace('cold', 'test');
    $('world').animate([{ clipPath: 'inset(49.6% 12%)', filter: 'brightness(4)' }, { clipPath: 'inset(49.2% 0)', filter: 'brightness(3)', offset: .3 }, { clipPath: 'inset(0)', filter: 'none' }], { duration: 320, easing: EASE });
    await wait(480); if (boot !== me) return;
  }
  lights(820);
}
function lights(ms) { boot = null; app.classList.remove('cold', 'test'); scene(); glide(mine().eq, ms); glideVolume(volume, ms); }
app.addEventListener('pointerdown', () => { if (boot) lights(200); }, true);          // never make anyone wait for the show
function layout() { zoom = Math.min(innerWidth / 1120, innerHeight / 708); document.querySelector('.stage').style.zoom = zoom; World.fit(HZ.map((_, i) => (52 + 64 * i) / 680)); slide(true); }

(async () => {
  const b = await invoke('begin'); ({ profiles, current, eqOn, set } = b.store); fresh = b.fresh; made = Math.max(...profiles.map(p => p.id));
  step = b.eq; ready = step === null; ({ playing, volume, charge, hasMic } = b.live); $('mic').value = b.live.mic; muted.sound = b.live.muted; muted.mic = b.live.micMuted;
  World.start($('world')); drawSet(); drawProfiles(); drawJobs(); $('pName').textContent = mine().name; tab('eq', true); connect(b.live.link); mute(muted.sound); muteMic(muted.mic); layout();
  await Promise.all([
    listen('live', e => hear(e.payload)), listen('press', e => press(e.payload)), listen('seen', e => World.rest(!e.payload)), listen('eq', e => progress(e.payload)), listen('say', e => say(e.payload.text, { art: picture(e.payload) })),
    listen('changed', e => {                                 // a headphone button or the menu next to the clock changed something
      const s = e.payload; if (s.eqOn !== eqOn) { eqOn = s.eqOn; scene(); }
      if (s.current !== current && s.current < profiles.length) { finishEdit(); current = s.current; load(); }
    }),
  ]);
  const now = await invoke('begin'); hear(now.live); if (now.eq !== step) progress(now.eq);   // anything that happened while the page was opening
  World.rest(!await invoke('ready')); start();
  addEventListener('resize', layout); document.fonts?.ready.then(() => slide(true)); calmly.addEventListener('change', () => { drawSet(); scene(); });
})();

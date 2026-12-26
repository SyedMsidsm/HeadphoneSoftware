// Clickable preview of the app. Nothing here touches the real headphones yet.
const $ = id => document.getElementById(id), root = document.documentElement, app = $('app');
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- everything that can be chosen ---------- */
const HZ = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
const JOBS = { Music: ['Play or pause', 'Next track', 'Previous track'], Sound: ['Volume up', 'Volume down', 'Mute sound', 'Mute microphone', 'Equaliser on/off', 'Next profile'], 'This PC': ['Voice assistant', 'Take a screenshot', 'Open this app'], Off: ['Do nothing'] };
// What each press does before any change, straight from the manual. Mode works inside the headphones, so it cannot be changed.
const KEYS = [['Power', 'M20 11v8M14.6 13.6a8 8 0 1 0 10.8 0', ['Press once', 'Play or pause'], ['Press 3 times', 'Voice assistant']], ['Plus', 'M20 12.5v13M13.5 19h13', ['Press once', 'Volume up'], ['Hold', 'Next track']], ['Minus', 'M13.5 19h13', ['Press once', 'Volume down'], ['Hold', 'Previous track']]];
const NORMAL = KEYS.flatMap(k => [k[2][1], k[3][1]]);
const SWITCHES = [['boot', 'Start with Windows', 'So your buttons always work'], ['pop', 'Show pop-ups', 'When you press a headphone button'], ['stay', 'Keep running when closed', 'Find it next to the clock'], ['move', 'Full movement', 'Turn off for a calmer screen']];
const STEPS = [['It needs Equalizer APO, a free sound tool. Windows will ask for your permission.', 'Install it'], ['A list opens. Tick your headphones, then press OK.', 'Open the list'], ['Restart your PC to finish. Your profiles are saved.', 'Restart now']];

/* ---------- mission patches, each with its own planet ---------- */
const SHIP = ['.....aa.....', '.....aa.....', '....aaaa....', '....abba....', '....abba....', '...aaaaaa...', '.c.aaaaaa.c.', '.c.aaaaaa.c.', 'aaaaaaaaaaaa', 'aa.aaaaaa.aa', 'a...aaaa...a', '.....cc.....', '.....cc.....'];
const stars = p => p.map(([x, y, r = 1.3]) => `<rect x="${x}" y="${y}" width="${r * 2}" height="${r * 2}" fill="#efe6ce"/>`).join('');
const PATCH = Object.fromEntries([
  ['music', 'Music', 'jupiter', '#c4461a', '#ea8f55', '#12323b', stars([[20, 26], [58, 52], [52, 60, .9], [24, 36, .9]]) + '<path d="M45 50V18c2 9 15 9 13 21-2-7-9-6-10-8v19z" fill="#efe6ce"/><circle cx="36" cy="51" r="11.5" fill="#e9a13b"/><path d="M25.6 46.5q10 4 21-1.5M24.7 53q11 4.5 22.5-1" stroke="#b9531f" stroke-width="3" fill="none"/><ellipse cx="36" cy="51" rx="19" ry="4.6" transform="rotate(-16 36 51)" fill="none" stroke="#f6dda6" stroke-width="2.8" stroke-dasharray="43 16 60"/>'],
  ['calls', 'Calls', 'earth', '#2a6a92', '#7fb8d4', '#0d1b2c', stars([[22, 22], [30, 17, .9], [60, 50], [56, 60, .9]]) + '<path d="M31 52l-7 14h20l-7-12z" fill="#8b9487"/><path d="M22 30a18 18 0 0 0 26 26z" fill="#e6e8e0"/><path d="M22 30a18 18 0 0 0 26 26z" fill="#1c3d5b" opacity=".25" transform="translate(-1 1)"/><path d="M22 30l26 26" stroke="#a9b3b4" stroke-width="3" stroke-linecap="round"/><path d="M35 43l10-10" stroke="#e6e8e0" stroke-width="2.6"/><circle cx="46" cy="32" r="3" fill="#ee5a1d"/><path d="M47 22a9 9 0 0 1 9 9M47 14a17 17 0 0 1 17 17" stroke="#f0ae55" stroke-width="3" fill="none" stroke-linecap="round"/>'],
  ['gaming', 'Gaming', 'mars', '#4f7d3c', '#a5d67c', '#171d13', stars([[19, 34], [57, 24], [24, 22, .9], [60, 44, .9]]) + SHIP.map((row, y) => [...row].map((k, x) => k === '.' ? '' : `<rect x="${(19.6 + x * 3.4).toFixed(1)}" y="${(17 + y * 3.4).toFixed(1)}" width="3.5" height="3.5" fill="${{ a: '#efe6ce', b: '#4aa7a0', c: '#ee5a1d' }[k]}"/>`).join('')).join('')],
  ['star', 'My sound', 'ice', '#d3922a', '#f6d38a', '#4a2418', stars([[22, 24], [54, 58], [30, 18, .9]]) + '<g fill="none" stroke-width="5"><path d="M14 52Q34 52 46 34" stroke="#ee5a1d"/><path d="M17 57.5Q38 57 50 37" stroke="#f0ae55"/><path d="M21 62.5Q42 62 54 40" stroke="#efe6ce"/></g><path d="M52 18l3.8 8.6 9.3.9-7 6.2 2 9.2-8.1-4.8-8.1 4.8 2-9.2-7-6.2 9.3-.9z" fill="#fff4d6"/>'],
  ['sleep', 'Sleep', 'moon', '#4b5a66', '#a9b9c2', '#141b24', stars([[54, 24], [60, 40, .9], [50, 34, .9], [57, 54], [24, 20, .9]]) + '<circle cx="38" cy="42" r="19" fill="#e9e2c6"/><circle cx="26" cy="46" r="3" fill="#c3bb9c"/><circle cx="34" cy="55" r="2.4" fill="#c3bb9c"/><circle cx="25" cy="37" r="1.8" fill="#c3bb9c"/><circle cx="46.5" cy="35" r="16" fill="#141b24"/>' + stars([[54, 24], [50, 34, .9]])],
  ['movies', 'Movies', 'neptune', '#8c2f35', '#e59a86', '#1d1412', stars([[56, 20], [18, 46, .9], [60, 34, .9]]) + '<rect x="22" y="38" width="37" height="23" rx="2" fill="#efe6ce"/><path d="M22 44.5h37" stroke="#1d1412" stroke-width="2"/><path d="M37 48.5l9 4.7-9 4.7z" fill="#ee5a1d"/><g transform="rotate(-15 22 36)"><rect x="22" y="28.5" width="37" height="7.5" rx="1" fill="#efe6ce"/><path d="M27 28.5l5 7.5h6l-5-7.5zM38 28.5l5 7.5h6l-5-7.5zM49 28.5l5 7.5h5v-1.5l-4-6z" fill="#8c2f35"/></g>'],
  ['podcasts', 'Podcasts', 'venus', '#8a7a24', '#e6d87a', '#1d1c10', stars([[20, 28], [58, 26], [56, 56, .9], [22, 52, .9]]) + '<path d="M26 36v3a14 14 0 0 0 28 0v-3M40 53v8M31 62h18" stroke="#e6d87a" stroke-width="3.4" fill="none" stroke-linecap="round"/><rect x="31.5" y="17" width="17" height="29" rx="8.5" fill="#efe6ce"/><path d="M31.5 25h17M31.5 30.5h17M31.5 36h17" stroke="#8a7a24" stroke-width="1.8"/><circle cx="40" cy="41" r="2" fill="#ee5a1d"/>'],
  ['study', 'Study', 'pluto', '#2f6b57', '#93cdb3', '#13201b', stars([[20, 28], [58, 24], [55, 32, .9]]) + '<circle cx="40" cy="22" r="5.5" fill="#ee5a1d"/><ellipse cx="40" cy="22" rx="10" ry="2.6" transform="rotate(-18 40 22)" fill="none" stroke="#f6dda6" stroke-width="1.8"/><path d="M40 36c-6-4-13-5-20-4v25c7-1 14 0 20 4 6-4 13-5 20-4V32c-7-1-14 0-20 4z" fill="#efe6ce"/><path d="M40 36v25" stroke="#2f6b57" stroke-width="2"/><path d="M25 39q6 0 10 2M25 45q6 0 10 2M25 51q6 0 10 2M55 39q-6 0-10 2M55 45q-6 0-10 2M55 51q-6 0-10 2" stroke="#a39d84" stroke-width="1.8" fill="none"/>'],
].map(([key, name, world, edge, thread, sky, art]) => [key, { name, world, edge, thread, sky, art }]));
const patch = k => { const p = PATCH[k]; return `<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="41.5" r="38.5" fill="#00000038"/><circle cx="40" cy="40" r="38.5" fill="${p.edge}"/><circle cx="40" cy="40" r="35.6" fill="none" stroke="${p.thread}" stroke-width="5.2" stroke-dasharray="1.5 1.7" opacity=".75"/><circle cx="40" cy="40" r="32.4" fill="${p.sky}"/>${p.art}<circle cx="40" cy="40" r="32.4" fill="url(#stitch)"/></svg>`; };
const SLOT = '<svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="36" fill="none" stroke="#3f4841" stroke-width="2.5" stroke-dasharray="6 5"/><path d="M40 28v24M28 40h24" stroke="#3f4841" stroke-width="3.5" stroke-linecap="round"/></svg>';
const cap = d => `<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#070a09"/><circle cx="20" cy="19" r="16" fill="#39423d" stroke="#5f6b63"/><path d="${d}" fill="none" stroke="#efe6ce" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const MARK = '<img src="icon.svg" alt="" width="40" height="40" style="display:block">';
const SIGN = { mic: 'M20 10.5a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0v-5a3 3 0 0 1 3-3zM14 18.5a6 6 0 0 0 12 0M20 24.5v3', sound: 'M12.5 16.5v5h3.5l4.5 4v-13l-4.5 4zM24 15.5a5 5 0 0 1 0 7', eq: 'M10.5 24.5l5-9 4 6 3-4 6.5 7', shot: 'M13 16.5v-4h4M23 12.5h4v4M27 21.5v4h-4M17 25.5h-4v-4', batt: 'M12 14.5h13v9H12zM28 17.5v3M15 17.5v3', next: 'M13.5 13.5l6 5.5-6 5.5M21 13.5l6 5.5-6 5.5' }, SLASH = 'M12.5 11.5l15 15';

/* ---------- what is set right now ---------- */
let made = 0;
const profile = (name, look, eq, jobs = NORMAL) => ({ id: ++made, name, patch: look, eq: eq.slice(), jobs: jobs.slice() });
const starters = () => [profile('Music', 'music', [5, 5, 4, 2, 0, -1, 0, 2, 3, 3]), profile('Calls', 'calls', [-8, -6, -4, -1, 2, 4, 5, 3, -1, -4], NORMAL.with(1, 'Mute microphone')), profile('Gaming', 'gaming', [4, 4, 2, 0, -2, 0, 2, 5, 4, 2], NORMAL.with(1, 'Mute microphone'))];
let profiles = starters(), current = 0, eqOn = true, ready = true, link = 'bt', playing = true, volume = 62, charge = 80, zoom = 1;
let shown = Array(10).fill(0), dial = 0;                  // where the faders and the knob are drawn while they glide
const calmly = matchMedia('(prefers-reduced-motion: reduce)'), usual = () => ({ boot: true, pop: true, stay: true, move: !calmly.matches }); let set = usual();
const muted = { sound: false, mic: false }, mine = () => profiles[current], MOST = 6;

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
const pace = () => { root.classList.toggle('calm', !set.move); World.calm(!set.move); };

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
  f.oninput = () => { delete running.eq; shown = mine().eq.slice(); shown[i] = mine().eq[i] = +f.value; showEq(); tell(); };
  f.ondblclick = () => { mine().eq[i] = 0; glide(mine().eq); tell(); };
});
$('flatBtn').onclick = () => { mine().eq = Array(10).fill(0); glide(mine().eq); tell(); };
$('eqBtn').onclick = () => { if (!ready) return sheet(0); eqOn = !eqOn; scene(); };

/* ---------- setting up the equaliser ---------- */
let step = 0;
function sheet(n) {
  step = n; const s = $('sheet'), first = s.hidden; s.hidden = n === null; if (n === null) return;
  [...$('steps').children].forEach((li, i) => { li.className = i === n ? 'now' : ''; li.firstChild.classList.toggle('on', i < n); }); $('stepText').textContent = STEPS[n][0]; $('stepBtn').textContent = STEPS[n][1]; $('stepBtn').disabled = false; $('laterBtn').textContent = n === 2 ? 'Later' : 'Not now';
  if (first) play(s, RISE, 220);
}
$('laterBtn').onclick = () => sheet(null);
$('stepBtn').onclick = async () => {
  if (step === 2) { sheet(null); ready = true; scene(); return say('The equaliser is ready', { art: cap(SIGN.eq) }); }
  const n = step; $('steps').children[n].classList.add('busy'); $('stepBtn').disabled = true; $('stepBtn').textContent = n ? 'Waiting for you' : 'Installing'; await wait(n ? 900 : 1500); if (step === n) sheet(n + 1);
};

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
const choose = i => { finishEdit(); if (i !== current) { current = i; load(); } };
$('profiles').onclick = e => {
  const b = e.target.closest('.prof'); if (!b) return; if (b !== addBtn) return choose(profiles.findIndex(p => p.id === +b.dataset.id));
  finishEdit(); hush(); const free = Object.keys(PATCH).find(k => !profiles.some(p => p.patch === k)), p = profile(PATCH[free].name, free, mine().eq, mine().jobs);
  profiles.push(p); current = profiles.length - 1; drawProfiles(); if (!still()) node(p).classList.add('new'); load(); edit(true);
};

let editing = null;
function edit(fresh) {
  const p = mine(); editing = { p, name: p.name, patch: p.patch, fresh }; $('view').hidden = true; $('edit').hidden = false; $('delBtn').hidden = profiles.length < 2;
  $('pats').innerHTML = Object.entries(PATCH).map(([k, { name }]) => `<button type="button" role="radio" data-k="${k}" aria-checked="${k === p.patch}" tabindex="${k === p.patch ? 0 : -1}" aria-label="${name}" title="${name}">${patch(k)}</button>`).join('');
  play($('edit'), FADE, 160); $('eName').value = p.name; $('eName').focus(); $('eName').select();
}
function wear(p, k) { if (p.patch === k) return; p.patch = k; play(node(p).firstChild, [{ opacity: .2, transform: 'scale(.93)' }, { opacity: 1, transform: 'none' }], 200); World.fly(PATCH[k].world); }
function finishEdit(keep = true) {
  if (!editing) return; const { p, name, patch: look, fresh } = editing; editing = null;
  if (keep) p.name = $('eName').value.trim() || p.name; else { p.name = name; wear(p, look); }
  node(p); $('pName').textContent = p.name; $('edit').hidden = true; $('view').hidden = false; play($('view'), FADE, 160); if (keep && (fresh || p.name !== name || p.patch !== look)) World.comet();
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
  const i = current, p = mine(); editing = null; $('edit').hidden = true; $('view').hidden = false; profiles.splice(i, 1); current = Math.max(0, i - 1); drawProfiles(); load();
  say(`${p.name} deleted`, { art: patch(p.patch), undo() { profiles.splice(i, 0, p); current = i; drawProfiles(); load(); } });
};

/* ---------- headphone buttons ---------- */
$('jobs').innerHTML = KEYS.map(([name, sign, ...presses], k) => `<section class="key"><h3><span class="cap">${cap(sign)}<i></i></span>${name}</h3>${presses.map(([press], j) => `<label>${press}<span class="pick"><select aria-label="${name}, ${press.toLowerCase()}" data-n="${k * 2 + j}">${Object.entries(JOBS).map(([g, list]) => `<optgroup label="${g}">${list.map(x => `<option>${x}</option>`).join('')}</optgroup>`).join('')}</select><svg viewBox="0 0 12 12"><path d="M2 4l4 4 4-4"/></svg></span></label>`).join('')}</section>`).join('')
  + `<section class="key fixed"><h3><span class="cap">${cap('M14 24.5v-11l6 7 6-7v11')}</span>Mode</h3><div>Press once<b>Noise cancelling</b></div><div>Hold<b>Spatial Audio</b></div></section><p class="note">Press a button on the headphones and it lights up here. Orange means you changed its job. Changes only work on this PC.</p><p class="note">Can’t be changed</p>`;
const picks = [...$('jobs').querySelectorAll('select')];
const drawJobs = () => picks.forEach((s, n) => { const j = mine().jobs[n]; s.value = j; s.parentElement.classList.toggle('changed', j !== NORMAL[n]); });
// Next profile goes on that button in every profile. Otherwise you could press your way into a profile and not out again.
$('jobs').onchange = e => {
  const n = e.target.dataset.n, job = e.target.value, all = job === 'Next profile' && profiles.length > 1; (all ? profiles : [mine()]).forEach(p => { p.jobs[n] = job; }); drawJobs(); if (all) say('Next profile now works in every profile', { art: cap(SIGN.next) });
};
$('normalBtn').onclick = () => { mine().jobs = NORMAL.slice(); drawJobs(); };
// When a real button is pressed, the drawn one goes down too, so you can see which is which.
function press(n) {
  if (link === 'off') return; const box = $('jobs').children[n >> 1].querySelector('.cap'), hold = n === 3 || n === 5, times = n === 1 ? 3 : 1, down = { transform: 'translateY(2px) scale(.92)' }, up = { transform: 'none' };
  if (!still()) { box.firstChild.animate(hold ? [up, { ...down, offset: .15 }, { ...down, offset: .8 }, up] : [up, down, up], { duration: hold ? 560 : 170, iterations: times }); box.lastChild.animate([{ opacity: .9, transform: 'none' }, { opacity: 0, transform: 'scale(1.6)' }], { duration: 480, delay: hold ? 80 : times * 170 - 120, easing: EASE }); }
  picks[n].parentElement.animate([{ boxShadow: '0 0 0 3px #efe6ce' }, { boxShadow: '0 0 0 3px #efe6ce', offset: .5 }, { boxShadow: '0 0 0 3px #efe6ce00' }], { duration: 1100, delay: hold ? 0 : times * 170 - 170 });
  setTimeout(() => DO[mine().jobs[n]]?.(), hold ? 450 : times * 170 - 40);
}
const DO = {
  'Play or pause'() { playing = $('sound').checked = !playing; scene(); }, 'Volume up'() { glideVolume(volume + 6); }, 'Volume down'() { glideVolume(volume - 6); },
  'Mute sound'() { mute(!muted.sound); say(muted.sound ? 'Sound muted' : 'Sound on', { art: cap(SIGN.sound + (muted.sound ? SLASH : '')) }); }, 'Mute microphone'() { muteMic(!muted.mic); say(muted.mic ? 'Mic muted' : 'Mic on', { art: cap(SIGN.mic + (muted.mic ? SLASH : '')) }); },
  'Equaliser on/off'() { if (!ready) say('The equaliser is not set up yet', { art: cap(SIGN.eq + SLASH) }); else { eqOn = !eqOn; scene(); say('Equaliser ' + (eqOn ? 'on' : 'off'), { art: cap(SIGN.eq + (eqOn ? '' : SLASH)) }); } }, 'Next profile'() { choose((current + 1) % profiles.length); say(mine().name, { art: patch(mine().patch) }); },
  'Take a screenshot'() { say('Screenshot saved in Pictures', { art: cap(SIGN.shot) }); }, 'Open this app'() { back(); },
};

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
const drawSet = () => { [...$('settings').querySelectorAll('.sw')].forEach(b => b.setAttribute('aria-checked', set[b.dataset.k])); pace(); };
$('settings').onclick = e => { const b = e.target.closest('.sw'); if (b) { set[b.dataset.k] = !set[b.dataset.k]; drawSet(); scene(); } };
$('resetBtn').onclick = () => {
  const old = { profiles, current, set, eqOn }, use = o => { ({ profiles, current, set, eqOn } = o); drawSet(); drawProfiles(); scene(); load(); };
  finishEdit(); use({ profiles: starters(), current: 0, set: usual(), eqOn: true }); say('Everything is back to normal', { art: MARK, undo: () => use(old) });
};

/* ---------- volume and microphone ---------- */
$('ticks').innerHTML = Array.from({ length: 31 }, (_, i) => { const a = (-135 + i * 9) * Math.PI / 180, big = i % 3 === 0, s = Math.sin(a), c = -Math.cos(a); return `<line x1="${s * 78}" y1="${c * 78}" x2="${s * (big ? 92 : 86)}" y2="${c * (big ? 92 : 86)}" stroke="#1c2320" stroke-width="${big ? 2.6 : 1.4}"/>`; }).join('');
function showVolume(v) {
  dial = v; const k = $('knob'); k.style.setProperty('--turn', v * 2.7 - 135 + 'deg'); k.setAttribute('aria-valuenow', Math.round(v)); const none = muted.sound || link === 'off'; seg('volSeg', none ? '---' : Math.round(v));
  [...$('ticks').children].forEach((t, i) => { t.style.opacity = !none && i <= v * .3 + .01 ? 1 : .3; });
}
const showMic = () => seg('micSeg', muted.mic || link === 'off' ? '---' : $('mic').value);
const setVolume = v => { delete running.vol; volume = Math.round(clamp(v, 0, 100)); showVolume(volume); };
const glideVolume = (to, ms = 180) => { volume = clamp(to, 0, 100); const from = dial, end = volume; tween('vol', ms, e => showVolume(from + (end - from) * e)); };
$('knob').onpointerdown = e => {
  const k = e.currentTarget, r = k.getBoundingClientRect(), ang = q => Math.atan2(q.clientX - r.left - r.width / 2, r.top + r.height / 2 - q.clientY) * 180 / Math.PI; k.setPointerCapture(e.pointerId); let a = ang(e), v = volume;
  k.onpointermove = q => { let d = ang(q) - a; if (d > 180) d -= 360; if (d < -180) d += 360; a = ang(q); v = clamp(v + d / 2.7, 0, 100); setVolume(v); }; k.onpointerup = k.onpointercancel = () => { k.onpointermove = null; };
};
$('knob').onwheel = e => { e.preventDefault(); setVolume(volume - Math.sign(e.deltaY) * 2); };
$('knob').onkeydown = e => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10, Home: -100, End: 100 }[e.key]; if (d) { e.preventDefault(); setVolume(volume + d); } };
function mute(on) { muted.sound = on; $('levels').classList.toggle('quiet', on); $('muteBtn').setAttribute('aria-pressed', on); $('muteBtn').textContent = on ? 'Muted' : 'Mute'; showVolume(dial); scene(); }
function muteMic(on) { muted.mic = on; $('micBtn').setAttribute('aria-pressed', on); $('micBtn').textContent = on ? 'Mic is muted' : 'Mute mic'; showMic(); scene(); }
$('muteBtn').onclick = () => mute(!muted.sound); $('micBtn').onclick = () => muteMic(!muted.mic); $('mic').oninput = showMic;

/* ---------- connection and battery ---------- */
$('cells').innerHTML = [0, 1, 2, 3, 4].map(i => `<i style="--i:${i}"></i>`).join('');
function battery(v, fill) {
  charge = v; const c = $('cells'), n = Math.max(1, Math.round(v / 20)), low = v <= 20; if (fill) { [...c.children].forEach(i => { i.className = ''; }); c.offsetWidth; }
  [...c.children].forEach((e, i) => { e.className = i < n ? 'on' : ''; }); c.classList.toggle('low', low); $('battText').textContent = low ? 'Battery low' : 'Battery'; seg('battSeg', v);
}
function connect(kind) {
  const same = link === kind; link = kind; $('linkText').textContent = { bt: 'Connected by Bluetooth', usb: 'Connected by USB dongle', off: 'Not connected' }[kind]; $('linkLamp').classList.toggle('on', kind !== 'off');
  $('batt').hidden = kind === 'off'; $('cells').hidden = $('battSeg').hidden = kind !== 'bt'; if (kind === 'bt') battery(charge, true); else $('battText').textContent = 'Battery shows on Bluetooth only';
  $('levels').classList.toggle('none', kind === 'off'); [...$('levels').children].forEach(e => { e.inert = kind === 'off' && !e.matches('.card'); }); showVolume(dial); showMic(); if (kind === 'off') hush(); if (!same) { play($('linkText'), FADE, 160); play($('batt'), FADE, 160); } scene();
}

/* ---------- messages ---------- */
let sayTimer;
const hush = () => $('say').classList.remove('show');
function say(text, { art = MARK, undo } = {}) {
  if (!set.pop && !undo) return; $('sayIcon').innerHTML = art; $('sayText').textContent = text; $('undoBtn').hidden = !undo; $('undoBtn').onclick = () => { hush(); undo(); };
  $('say').classList.add('show'); clearTimeout(sayTimer); sayTimer = setTimeout(hush, undo ? 6000 : 2200);
}

/* ---------- next to the clock ---------- */
// Closing hides the window. The app keeps running, so the headphone buttons keep their jobs. The real app says so the first time only.
const TICK = '<svg viewBox="0 0 12 12"><path d="M1.5 6.5l3 3 6-7"/></svg>', MENU = [['Open', back], ...Array.from({ length: MOST }, (_, i) => [i, () => { choose(i); say(mine().name, { art: patch(mine().patch) }); }]), ['Mute mic', () => DO['Mute microphone']()], ['Equaliser on', () => DO['Equaliser on/off']()], ['Quit', () => leave(false, start)]];
function drawMenu() {
  const on = { 'Mute mic': muted.mic, 'Equaliser on': eqOn && ready };
  $('menu').innerHTML = MENU.map(([name], n) => typeof name === 'number' ? !profiles[name] ? '' : `<button type="button" role="menuitemradio" data-n="${n}" aria-checked="${name === current}">${name === current ? TICK : ''}</button>` : `${['Mute mic', 'Quit'].includes(name) ? '<hr>' : ''}<button type="button" role="menuitem" data-n="${n}">${on[name] ? TICK : ''}${name}</button>${name === 'Open' ? '<hr>' : ''}`).join('');
  [...$('menu').querySelectorAll('[role=menuitemradio]')].forEach((b, i) => b.append(profiles[i].name));
}
let backTimer;
function back() { clearTimeout(backTimer); $('frame').classList.remove('away'); $('tray').hidden = true; }
function leave(stays, then) {
  finishEdit(); hush(); $('frame').classList.add('away'); $('tray').hidden = !stays; clearTimeout(backTimer); if (!stays) { backTimer = setTimeout(() => { back(); then?.(); }, 1500); return; }
  drawMenu(); $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); play($('tray'), RISE, 220); say('Still running, next to the clock');
}
$('menu').onclick = e => { const b = e.target.closest('button'); if (b) { MENU[b.dataset.n][1](); drawMenu(); } }; $('trayBtn').onclick = back;
$('minBtn').onclick = () => leave(false); $('closeBtn').onclick = () => set.stay ? leave(true) : leave(false, start);

/* ---------- start ---------- */
let boot = null;
async function start() {
  const me = boot = {}; app.classList.remove('test'); app.classList.add('cold'); $('lost').classList.remove('show'); World.sleep(); delete running.eq; delete running.vol; shown = Array(10).fill(0); showEq(); showVolume(0);
  if (!still()) {
    await wait(220); if (boot !== me) return; app.classList.replace('cold', 'test');
    $('world').animate([{ clipPath: 'inset(49.6% 12%)', filter: 'brightness(4)' }, { clipPath: 'inset(49.2% 0)', filter: 'brightness(3)', offset: .3 }, { clipPath: 'inset(0)', filter: 'none' }], { duration: 320, easing: EASE });
    await wait(480); if (boot !== me) return;
  }
  lights(820);
}
function lights(ms) { boot = null; app.classList.remove('cold', 'test'); scene(); glide(mine().eq, ms); glideVolume(volume, ms); }
app.addEventListener('pointerdown', () => { if (boot) lights(200); }, true);          // never make anyone wait for the show
function layout() { zoom = Math.min(1, innerWidth / 1152, innerHeight / 884); document.querySelector('.stage').style.zoom = zoom; World.fit(HZ.map((_, i) => (52 + 64 * i) / 680)); slide(true); }

World.start($('world')); drawSet(); drawProfiles(); drawJobs(); $('pName').textContent = mine().name; tab('eq', true); connect('bt'); layout(); start();
addEventListener('resize', layout); document.fonts?.ready.then(() => slide(true)); calmly.addEventListener('change', () => { set.move = !calmly.matches; drawSet(); scene(); });

/* ---------- the preview controls under the window ---------- */
$('try').onsubmit = e => e.preventDefault();
$('try').onchange = e => { if (e.target.name === 'link') connect(e.target.value); else { playing = $('sound').checked; scene(); } };
$('try').onclick = e => {
  const b = e.target.closest('button'); if (!b) return; if (b.dataset.press) return press(+b.dataset.press);
  ({ start, low() { document.querySelector('[value=bt]').checked = true; connect('bt'); const low = charge > 20; battery(low ? 15 : 80); if (low) say('Battery low, 15%', { art: cap(SIGN.batt) }); }, setup() { tab('eq'); ready = false; scene(); sheet(0); } })[b.dataset.show]();
};

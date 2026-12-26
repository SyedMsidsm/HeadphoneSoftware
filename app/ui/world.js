// The screen: a pixel planet wearing headphones, above mountains whose heights are the equaliser bands.
// Everything is drawn pixel by pixel into a small picture and scaled up, so it stays crisp and light on the PC.
// It only draws while something moves: sound is playing, or a planet or mountain is on its way somewhere.
const World = (() => {
  const BAYER = [0,32,8,40,2,34,10,42,48,16,56,24,50,18,58,26,12,44,4,36,14,46,6,38,60,28,52,20,62,30,54,22,3,35,11,43,1,33,9,41,51,19,59,27,49,17,57,25,15,47,7,39,13,45,5,37,63,31,55,23,61,29,53,21].map(v => (v + .5) / 64);
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const pack = c => (255 << 24 | c[2] << 16 | c[1] << 8 | c[0]) >>> 0;
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hash = (x, y) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
  const noise = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), s = t => t * t * (3 - 2 * t), u = s(x - X), v = s(y - Y), a = hash(X, Y), b = hash(X + 1, Y), c = hash(X, Y + 1), d = hash(X + 1, Y + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };
  const fbm = (x, y) => noise(x, y) * .55 + noise(x * 2.1 + 7, y * 2.1 + 3) * .3 + noise(x * 4.3 + 1, y * 4.3 + 9) * .15;
  const ramp = (...hex) => hex.map(h => pack(rgb(h)));

  const CRATERS = [[-.3, -.35, .2], [.25, -.1, .26], [-.15, .3, .17], [.45, .42, .15], [-.55, .12, .13], [.1, -.62, .12], [.02, .68, .13], [.62, -.38, .1]];
  const WORLDS = {
    jupiter: { px: .6, sky: '#12323b', haze: '#1f5a63', ground: '#0a1d23', far: '#3f8583', near: '#c4eed9', star: '#efe6ce',
      skin: ramp('#3a1710', '#8e3518', '#d9702a', '#f0ae55', '#fbe3ae'),
      tex(x, y, l) { const v = y * .94 + x * .34 + .05 * noise(x * 4 + 9, y * 4); const spot = ((x - .3) / .27) ** 2 + ((y - .3) / .13) ** 2 < 1; return [this.skin, l * .95 + .05 + Math.sin(v * 11 + Math.sin(v * 5) * 1.3) * .13 - (spot ? .24 : 0)]; } },
    earth: { px: .235, sky: '#0d1b2c', haze: '#1c3d5b', ground: '#15191d', far: '#5f6b74', near: '#e6e8e0', star: '#f1ebdc', mic: true,
      skin: ramp('#0a1f3f', '#164b80', '#2f82b0', '#86c6d2'), land: ramp('#16321f', '#2f6b3a', '#6fa552', '#c7c98a'), cloud: ramp('#4a6275', '#a9bfc6', '#edefe6', '#fffdf2'),
      tex(x, y, l) { if (fbm(x * 2.6 + 20, y * 5.4 + 4) > .6) return [this.cloud, l + .12]; return [fbm(x * 2.1 + 3.4, y * 2.1 + 8.1) > .52 ? this.land : this.skin, l]; } },
    mars: { px: .47, sky: '#171d13', haze: '#32461f', ground: '#0d120b', far: '#4f7d3c', near: '#b9ee88', star: '#dde8c4',
      skin: ramp('#35100d', '#7e2517', '#c4492a', '#ee8648', '#fbc489'), cap: ramp('#7c6a62', '#d9cfc0', '#fff8ea'),
      tex(x, y, l) { if (y < -.84 + .1 * noise(x * 6, 2)) return [this.cap, l + .1]; return [this.skin, l + .04 - (fbm(x * 2.7 + 11, y * 2.7 + 2) > .54 ? .2 : 0)]; } },
    ice: { px: .72, sky: '#4a2418', haze: '#8a4a26', ground: '#24110c', far: '#a8683b', near: '#fbe3ae', star: '#fce9c4',
      skin: ramp('#2c4448', '#5e8a8a', '#a3c8be', '#ddebdc', '#fffbea'),
      tex(x, y, l) { return [this.skin, l + .12 * (fbm(x * 3, y * 3) - .5) - (Math.abs(noise(x * 3.2 + 5, y * 3.2 + 1) - .5) < .035 ? .22 : 0)]; } },
    moon: { px: .62, sky: '#141b24', haze: '#33434f', ground: '#0b0f14', far: '#5d6d78', near: '#e9e2c6', star: '#efe6ce',
      skin: ramp('#23272b', '#565a5a', '#8f8f88', '#c7c3b4', '#f4efdf'),
      tex(x, y, l) { let d = .12 * (fbm(x * 3 + 2, y * 3 + 6) - .5); for (const [a, b, r] of CRATERS) { const q = Math.hypot(x - a, y - b) / r; if (q < 1) d = -.2 + .17 * ((x - a) * .56 + (y - b) * .52) / r; else if (q < 1.24) d += .1; } return [this.skin, l + d]; } },
    neptune: { px: .3, sky: '#3a1418', haze: '#7d3230', ground: '#1c0a0c', far: '#a4524a', near: '#ffd0b4', star: '#fbe0cc',
      skin: ramp('#0b2338', '#1d5273', '#3f8fa8', '#86c9cf', '#e2f4ea'),
      tex(x, y, l) { const streak = Math.abs(y + .3 - x * .12 - .04 * Math.sin(x * 6)) < .035 && x > -.55 && x < .35, spot = ((x + .15) / .27) ** 2 + ((y - .24) / .13) ** 2 < 1; return [this.skin, l + Math.sin(y * 9 + Math.sin(x * 2 + y * 3) * .6) * .06 + (streak ? .3 : 0) - (spot ? .22 : 0)]; } },
    venus: { px: .5, sky: '#26240f', haze: '#6a5f22', ground: '#12110a', far: '#8f8236', near: '#fbeea0', star: '#f4ecc4',
      skin: ramp('#4a2a10', '#9a6a1e', '#d3a63c', '#efd47a', '#fff6cf'),
      tex(x, y, l) { return [this.skin, l + Math.sin(y * 8 + x * 1.5 + fbm(x * 2 + 3, y * 2 + 1) * 6) * .13]; } },
    pluto: { px: .42, sky: '#13201b', haze: '#2d5c4b', ground: '#0a120f', far: '#4a8a72', near: '#d6f3df', star: '#e6efdc',
      skin: ramp('#3a211d', '#84503f', '#c48d6c', '#e9c7a0', '#fff3da'),
      tex(x, y, l) { const X = (x - .1) / .44, Y = (-.06 - y) / .44, heart = (X * X + Y * Y - 1) ** 3 - X * X * Y ** 3 < 0; return [this.skin, heart ? l * .7 + .34 : l - (fbm(x * 2.4 + 5, y * 2.4 + 9) > .54 ? .15 : 0)]; } },
  };
  const PHONES = ramp('#08090a', '#1d2224', '#434b4e', '#8d9896', '#e4e8df');
  const PAD = ramp('#141718', '#30373a', '#5a6467');
  const LIVE = pack(rgb('#ff7a3a'));

  // One planet with headphones, R pixels in radius. 0 means see-through.
  function sprite(w, R) {
    const S = Math.ceil(R * 2.9) | 1, c = S >> 1, px = new Uint32Array(S * S), L = [-.56, -.52, .645];
    const boom = []; if (w.mic) for (let i = 0; i <= 30; i++) { const t = i / 30, u = 1 - t; boom.push([u * u * -1.18 + 2 * u * t * -1.02 + t * t * -.4, u * u * .4 + 2 * u * t * .84 + t * t * .54]); }
    for (let py = 0; py < S; py++) for (let qx = 0; qx < S; qx++) {
      const x = (qx - c) / R, y = (py - c) / R, r = Math.hypot(x, y); let hit = null;
      if (r <= 1) hit = w.tex(x, y, Math.max(0, x * L[0] + y * L[1] + Math.sqrt(1 - r * r) * L[2]));
      if (r > 1.06 && r < 1.24 && y < .02) { const e = (r - 1.15) / .09, lit = Math.max(0, (-x * .6 - y * .8) / r); hit = [PHONES, .16 + lit * .62 * Math.max(0, 1 - Math.abs(e - .25) * 1.15)]; }
      for (const s of [-1, 1]) {
        const ax = (s * x - 1.02) / .1, ay = (y - .1) / .36; if (Math.abs(ax) ** 4 + Math.abs(ay) ** 4 < 1) hit = [PAD, .55 - ay * .35 - (s > 0 ? .2 : 0)];
        const ex = (s * x - 1.21) / .16, ey = (y - .1) / .44; if (Math.abs(ex) ** 3 + Math.abs(ey) ** 3 < 1) hit = [PHONES, .24 + .42 * Math.max(0, 1 - Math.hypot(s * ex + .35, ey + .55)) + (s < 0 ? .12 : 0) - ey * .1];
      }
      if (w.mic) { let d = 9; for (const p of boom) d = Math.min(d, Math.hypot(x - p[0], y - p[1])); if (d < .045) hit = [PHONES, .5]; if (Math.hypot((x + .36) / .14, (y - .53) / .095) < 1) hit = [PHONES, .3 - (y - .53) * 3]; }
      if (!hit) continue;
      const pal = hit[0], v = clamp(hit[1], 0, .999) * (pal.length - 1), i = Math.floor(v);
      px[py * S + qx] = pal[i + (v - i > BAYER[(py & 7) * 8 + (qx & 7)] ? 1 : 0)];
    }
    return { px, S, c };
  }

  let cv, cx2, img, buf, sky, W = 0, H = 0, R = 0, centres = [], cache = {}, skyKey = '', last = 0, dirty = true;
  const TINTS = ['sky', 'haze', 'ground', 'far', 'near', 'star'], tints = n => Object.fromEntries(TINTS.map(k => [k, rgb(WORLDS[n][k])]));
  // rise: planet height. lift: how far the mountains are up. pace: how fast they move. All from 0 to 1.
  const st = { planet: 'jupiter', rise: 0, lift: 0, pace: 0, shift: 1, comet: 1, heights: Array(10).fill(.33), clock: 0, mic: true, calm: false };
  let goal = 'jupiter', base = tints(goal), here = false;

  /* ---------- movement: one move per value, and a new one carries on from what is on screen ---------- */
  const out = t => 1 - (1 - t) ** 3, drop = t => t * t, even = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2, T = {};
  const move = (k, to, ms, ease, then) => { T[k] = { from: st[k], to, t0: performance.now(), ms: st.calm ? 1 : ms, ease, then }; };
  const head = (k, to, ms, ease) => { if ((T[k] ? T[k].to : st[k]) !== to) move(k, to, ms, ease); };
  const step = now => { for (const k of Object.keys(T)) { const m = T[k], t = clamp((now - m.t0) / m.ms, 0, 1); st[k] = m.from + (m.to - m.from) * m.ease(t); if (t === 1) { delete T[k]; m.then?.(); } } };
  const LOW = .22;                                        // this low, a planet is fully behind the mountains
  function settle() {                                     // the old planet sets first, then the right one goes to the right height
    if (st.planet !== goal) {
      if (st.rise > LOW) { if (T.rise?.to !== LOW) move('rise', LOW, 90 + 130 * st.rise, drop, settle); return; }
      st.planet = goal;
    }
    head('rise', here ? 1 : 0, here ? 520 : 320, here ? out : even);
  }

  function resize() {
    const r = cv.parentElement.getBoundingClientRect(), k = devicePixelRatio, p = Math.max(1, Math.round(2 * k * r.width / 680));
    W = Math.round(r.width * k / p); H = Math.round(r.height * k / p); cv.width = W; cv.height = H;
    cx2 = cv.getContext('2d'); img = cx2.createImageData(W, H); buf = new Uint32Array(img.data.buffer); sky = new Uint32Array(W * H);
    R = Math.round(H * .31); cache = {}; skyKey = ''; dirty = true;
    const mine = cache, ready = () => { const n = Object.keys(WORLDS).find(k => !mine[k]); if (n && mine === cache) { mine[n] = sprite(WORLDS[n], R); requestIdleCallback(ready); } }; requestIdleCallback(ready);
  }
  const colours = () => { const g = tints(goal), o = {}; for (const k of TINTS) o[k] = mix(base[k], g[k], st.shift); return o; };
  function paintSky(c) {
    const key = JSON.stringify([c.sky, c.haze]); if (key === skyKey) return; skyKey = key;
    const a = pack(c.sky), b = pack(c.haze), s1 = pack(c.star), s2 = pack(mix(c.sky, c.star, .5));
    for (let y = 0; y < H; y++) { const t = clamp((y / H - .16) / .5, 0, 1) ** 1.7 * .92; for (let x = 0; x < W; x++) sky[y * W + x] = t > BAYER[(y & 7) * 8 + (x & 7)] ? b : a; }
    for (let i = 0; i < 90; i++) { const x = 2 + Math.floor(hash(i, 5) * (W - 4)), y = 2 + Math.floor(hash(i, 17) * H * .55), big = hash(i, 29); sky[y * W + x] = big > .45 ? s1 : s2; if (big > .93) sky[y * W + x - 1] = sky[y * W + x + 1] = sky[(y - 1) * W + x] = sky[(y + 1) * W + x] = s2; }
  }
  function draw(now) {
    const c = colours(); paintSky(c); buf.set(sky);
    // a shooting star when a profile is saved
    if (st.comet < 1) { const n = 26, hx = W * (.1 + .62 * st.comet), hy = H * (.05 + .3 * st.comet), s = pack(c.star); for (let i = 0; i < n; i++) { const x = Math.round(hx - i), y = Math.round(hy - i * H * .3 / (W * .62)); if (x > 0 && x < W && y >= 0 && i / n < BAYER[(y & 7) * 8 + (x & 7)] + .25) { buf[y * W + x] = s; if (i < 4) buf[(y + 1) * W + x] = s; } } }
    // planet, nodding one or two pixels to the beat
    const w = WORLDS[st.planet], sp = cache[st.planet] || (cache[st.planet] = sprite(w, R));
    const nod = Math.round(Math.max(0, Math.sin(now / 1000 * Math.PI * 2 * .9)) * 2 * st.pace);
    const ox = Math.round(W * w.px) - sp.c, oy = Math.round(H * .405 + (1 - st.rise) * H * .95) - sp.c + nod;
    const dot = (x, y, v) => { if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = v; };
    if (st.rise > .02) {
      for (let y = Math.max(0, -oy); y < sp.S && y + oy < H; y++) for (let x = 0; x < sp.S; x++) { const v = sp.px[y * sp.S + x]; if (v) dot(x + ox, y + oy, v); }
      if (w.mic && st.mic) { const x = ox + sp.c + Math.round(-.36 * R), y = oy + sp.c + Math.round(.53 * R); dot(x, y, LIVE); dot(x + 1, y, LIVE); dot(x, y + 1, LIVE); dot(x + 1, y + 1, LIVE); }   // the mic has a light while it is on
    }
    // mountains, back to front
    const N = 14, hz = H * .69, gap = centres.length > 1 ? centres[1] - centres[0] : W / 10;
    for (let i = 0; i < N; i++) {
      const d = i / (N - 1), floor = hz + (H - hz) * d ** 1.2, amp = H * .46 * (1 - .66 * d) * st.lift, line = pack(mix(c.far, c.near, Math.round(d * 4) / 4)), fill = pack(mix(c.ground, c.haze, (1 - d) * .3)); let prev = null;
      for (let x = 0; x < W; x++) {
        let v = 0; if (amp) for (let b = 0; b < 10; b++) { const q = (x - centres[b] - (hash(i, b) - .5) * gap * .24) / (gap * .5); if (q > -2.4 && q < 2.4) v += st.heights[b] * Math.exp(-q * q * 1.5); }
        const n = noise(x * .3 + i * 31, i * 3.7 + st.clock * (.5 + .5 * hash(i, 3))), y = clamp(Math.round(floor - v * amp * (.76 + .44 * n) - n * 2), 0, H - 1);
        for (let Y = y; Y < H; Y++) buf[Y * W + x] = fill;
        const a = prev === null ? y : prev; for (let Y = Math.min(a, y); Y <= Math.max(a, y); Y++) buf[Y * W + x] = line; prev = y;
      }
    }
    cx2.putImageData(img, 0, 0);
  }
  let resting = false, looping = false;
  const loop = now => {
    looping = !resting; if (resting) return; requestAnimationFrame(loop); const busy = Object.keys(T).length;
    if (!busy && (now - last < 64 || !dirty && !st.pace)) return;       // every frame while moving, 15 a second to the music, none when still
    const dt = clamp(now - last, 0, 100); last = now; dirty = false; step(now); st.clock += dt * st.pace / 128; draw(now);
  };
  return {
    start(canvas) { cv = canvas; resize(); looping = true; requestAnimationFrame(loop); },
    rest(on) { resting = on; if (!on && !looping) { looping = true; requestAnimationFrame(loop); } },   // nobody can see it: draw nothing
    fit(places) { resize(); centres = places.map(p => p * W); },          // where each fader stands, as a share of the width
    heights(gains) { st.heights = gains.map(g => ((g + 12) / 24) ** 1.6); dirty = true; },
    fly(name) { if (name === goal) return; base = colours(); goal = name; st.shift = 0; move('shift', 1, 440, t => Math.round(t * 6) / 6); settle(); },
    show(on) { here = on; settle(); },
    lift(on) { head('lift', on ? 1 : 0, on ? 760 : 320, on ? out : even); },
    play(on) { head('pace', on && !st.calm ? 1 : 0, 500, out); },
    comet() { if (!st.calm) { st.comet = 0; move('comet', 1, 640, t => t); } },
    mic(on) { st.mic = on; dirty = true; },
    calm(on) { st.calm = on; },
    sleep() { for (const k of Object.keys(T)) delete T[k]; st.planet = goal; st.shift = 1; st.rise = st.lift = st.pace = 0; here = false; dirty = true; },
  };
})();

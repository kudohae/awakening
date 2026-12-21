// 효과음: 파일 없이 코드로 합성한다(웹 오디오). 첫 클릭/키 입력 뒤에 소리가 켜진다.
let ctx = null, bus, lp, master, white, brown, cam = null;
let vol = null, volWant = 1;
// 설정의 소리 크기(0~1). 소리가 아직 켜지지 않았으면 켤 때 쓴다
export function setVolume(v) { volWant = v; if (vol) vol.gain.setTargetAtTime(v, ctx.currentTime, 0.05); }
let paused = false, under = false, slow = false;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);

function init() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
  lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = 0.5;
  master = ctx.createGain(); master.gain.value = 0.9;
  bus = ctx.createGain();
  vol = ctx.createGain(); vol.gain.value = volWant;
  bus.connect(lp); lp.connect(comp); comp.connect(master); master.connect(vol); vol.connect(ctx.destination);
  const n = ctx.sampleRate * 2;
  white = ctx.createBuffer(1, n, ctx.sampleRate);
  brown = ctx.createBuffer(1, n, ctx.sampleRate);
  const w = white.getChannelData(0), b = brown.getChannelData(0);
  let last = 0;
  for (let i = 0; i < n; i++) { w[i] = Math.random() * 2 - 1; last = (last + 0.02 * w[i]) / 1.02; b[i] = last * 3.5; }
  startBed();
}
export function unlock() {
  if (!ctx) { try { init(); } catch { return; } }
  if (ctx.state !== 'running') ctx.resume();
}
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, unlock, { capture: true }));
export function setCamera(c) { cam = c; }
const ok = () => ctx && ctx.state === 'running';

// ---------- 재료 ----------
// 거리와 좌우: 카메라 기준. pos가 없으면 귀 바로 앞.
function place(pos, ref = 25) {
  if (!pos || !cam) return { g: 1, pan: 0, d: 0 };
  const dx = pos.x - cam.position.x, dy = pos.y - cam.position.y, dz = pos.z - cam.position.z;
  const d = Math.hypot(dx, dy, dz);
  const e = cam.matrixWorld.elements;          // 카메라 오른쪽 벡터 = 첫 열
  const side = (dx * e[0] + dy * e[1] + dz * e[2]) / (d + 1);
  return { g: clamp(ref / (d + ref * 0.4), 0, 1.6), pan: clamp(side, -0.85, 0.85), d };
}
function out(pan, g, t) {
  const gn = ctx.createGain(); gn.gain.value = g;
  if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; gn.connect(p); p.connect(bus); }
  else gn.connect(bus);
  return gn;
}
function env(param, t, peak, a, d) {
  param.setValueAtTime(0.0001, t);
  param.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.max(0.001, a));
  param.exponentialRampToValueAtTime(0.0001, t + a + d);
}
// 걸러낸 잡음 한 덩이
function noise(t, o) {
  const src = ctx.createBufferSource(); src.buffer = o.brown ? brown : white; src.loop = true;
  src.playbackRate.value = o.rate || 1;
  const f = ctx.createBiquadFilter(); f.type = o.type || 'lowpass'; f.Q.value = o.q ?? 0.8;
  f.frequency.setValueAtTime(o.f0, t);
  if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + (o.a || 0.01) + o.d);
  const g = ctx.createGain(); env(g.gain, t, o.g, o.a || 0.005, o.d);
  src.connect(f); f.connect(g); g.connect(o.out);
  src.start(t, Math.random() * 1.5); src.stop(t + (o.a || 0.005) + o.d + 0.05);
}
function tone(t, o) {
  const s = ctx.createOscillator(); s.type = o.wave || 'sine';
  s.frequency.setValueAtTime(o.f0, t);
  if (o.f1) s.frequency.exponentialRampToValueAtTime(o.f1, t + (o.a || 0.005) + o.d);
  const g = ctx.createGain(); env(g.gain, t, o.g, o.a || 0.005, o.d);
  let node = s;
  if (o.lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; s.connect(f); node = f; }
  node.connect(g); g.connect(o.out);
  s.start(t); s.stop(t + (o.a || 0.005) + o.d + 0.05);
}
// 자잘한 부스러기 소리(돌, 종이, 유리)
function grains(t, outN, n, span, fLo, fHi, g, dLo = 0.01, dHi = 0.04) {
  for (let i = 0; i < n; i++) noise(t + Math.random() * span, { type: 'bandpass', f0: rnd(fLo, fHi), q: 2.5, g: g * rnd(0.4, 1), d: rnd(dLo, dHi), out: outN });
}

// ---------- 마법 ----------
let humO = null;
// 검지로 선을 긋는 동안 낮게 차오르는 울림
export function hum(on) {
  if (!ok()) return;
  const t = ctx.currentTime;
  if (on && !humO) {
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(bus);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300; f.Q.value = 6; f.connect(g);
    const a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = 82;
    const b = ctx.createOscillator(); b.type = 'sine'; b.frequency.value = 165.6;
    const c = ctx.createOscillator(); c.type = 'triangle'; c.frequency.value = 1320;
    const cg = ctx.createGain(); cg.gain.value = 0.05; c.connect(cg); cg.connect(g);
    a.connect(f); b.connect(f);
    [a, b, c].forEach(o => o.start(t));
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.15);
    f.frequency.exponentialRampToValueAtTime(2400, t + 2.5);
    humO = { g, f, oscs: [a, b, c] };
  } else if (!on && humO) {
    const h = humO; humO = null;
    h.g.gain.cancelScheduledValues(t); h.g.gain.setValueAtTime(h.g.gain.value, t);
    h.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    h.oscs.forEach(o => o.stop(t + 0.15));
  }
}
export function slice() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 1, t);
  noise(t, { type: 'bandpass', f0: 600, f1: 5000, q: 1.2, g: 0.7, a: 0.02, d: 0.22, out: o });
  [2210, 3340, 5120, 7400].forEach((f, i) => tone(t + 0.01, { f0: f * rnd(0.98, 1.02), g: 0.12 / (i + 1), d: 0.9 - i * 0.15, out: o }));
  tone(t, { f0: 90, f1: 40, g: 0.5, d: 0.25, out: o });
}
export function crunch(pos, size = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 40), o = out(p.pan, p.g, t);
  grains(t, o, Math.round(26 * Math.min(2, size)), 0.7, 700, 4200, 0.45, 0.01, 0.05);
  noise(t, { type: 'lowpass', f0: 900, f1: 150, g: 0.5 * Math.min(1.5, size), a: 0.03, d: 0.8, out: o, brown: true });
  tone(t, { wave: 'sawtooth', f0: 70, f1: 38, g: 0.25, a: 0.05, d: 0.9, lp: 300, out: o });
}
export function boom(pos, size = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 60), o = out(p.pan, p.g, t);
  noise(t, { type: 'highpass', f0: 2500, g: 0.6, d: 0.05, out: o });
  noise(t, { type: 'lowpass', f0: 2200, f1: 90, g: 1.1, a: 0.008, d: 1.8 * Math.min(1.4, size), out: o, brown: true });
  tone(t, { f0: 75, f1: 28, g: 0.9, a: 0.01, d: 1.2, out: o });
  grains(t + 0.15, o, 30, 1.4, 800, 3500, 0.22);
}
export function ash(pos) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 50), o = out(p.pan, p.g, t);
  noise(t, { type: 'highpass', f0: 2500, f1: 6000, g: 0.28, a: 0.5, d: 1.6, out: o });
  noise(t, { type: 'bandpass', f0: 300, f1: 900, q: 0.7, g: 0.35, a: 0.4, d: 1.8, out: o, brown: true });
  grains(t + 0.2, o, 40, 2, 3000, 8000, 0.08, 0.005, 0.015);
}
export function rumble(pos, dur = 2.5) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 60), o = out(p.pan, p.g, t);
  noise(t, { type: 'lowpass', f0: 160, f1: 60, g: 1.2, a: 0.15, d: dur, out: o, brown: true });
  grains(t, o, 16, dur * 0.8, 300, 1500, 0.35, 0.02, 0.08);
  noise(t, { type: 'highpass', f0: 1800, g: 0.4, d: 0.08, out: o });
}
export function whump() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 1, t);
  tone(t, { f0: 140, f1: 38, g: 0.8, a: 0.01, d: 0.55, out: o });
  noise(t, { type: 'bandpass', f0: 200, f1: 1600, q: 0.8, g: 0.5, a: 0.06, d: 0.6, out: o });
}

// ---------- 무너짐 ----------
let lastImpact = 0, impactsThisSec = 0;
export function impact(pos, energy) {
  if (!ok()) return;
  const t = ctx.currentTime;
  if (t - lastImpact > 1) impactsThisSec = 0;
  if (impactsThisSec > 7) return;
  const p = place(pos, 45), s = clamp(energy, 0.1, 3);
  if (p.g * s < 0.03) return;
  lastImpact = t; impactsThisSec++;
  const o = out(p.pan, p.g * Math.min(1.4, 0.35 + s * 0.4), t);
  const dist = clamp(p.d / 200, 0, 1);          // 멀수록 고음이 깎이고 꼬리가 길다
  noise(t, { type: 'lowpass', f0: 2600 - 1900 * dist, f1: 80, g: 0.9, a: 0.006, d: 0.5 + s * 0.6, out: o, brown: true });
  tone(t, { f0: 62, f1: 30, g: 0.7, d: 0.4 + s * 0.2, out: o });
  if (dist < 0.7) grains(t + 0.05, o, Math.round(8 + s * 10), 0.6 + s * 0.3, 600, 3200, 0.3);
}
export function creak(pos) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 50), o = out(p.pan, p.g, t);
  const s = ctx.createOscillator(); s.type = 'sawtooth';
  s.frequency.setValueAtTime(48, t); s.frequency.linearRampToValueAtTime(34, t + 1.6);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 6; lfo.connect(lg); lg.connect(s.frequency);
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 220; f.Q.value = 3;
  const g = ctx.createGain(); env(g.gain, t, 0.35, 0.25, 1.4);
  s.connect(f); f.connect(g); g.connect(o); s.start(t); lfo.start(t); s.stop(t + 1.8); lfo.stop(t + 1.8);
  grains(t, o, 14, 1.4, 400, 2200, 0.3, 0.02, 0.06);
}
export function glass(pos, n = 10) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 35), o = out(p.pan, p.g * 0.8, t);
  if (p.g < 0.05) return;
  for (let i = 0; i < n; i++) tone(t + Math.random() * 0.6, { f0: rnd(2600, 7500), g: rnd(0.04, 0.12), d: rnd(0.05, 0.3), out: o });
  noise(t, { type: 'highpass', f0: 4000, g: 0.25, d: 0.25, out: o });
}
export function splash(pos, size = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 40), o = out(p.pan, p.g, t);
  noise(t, { type: 'bandpass', f0: 1800, f1: 500, q: 0.6, g: 0.6 * Math.min(1.5, size), a: 0.01, d: 0.6 + size * 0.4, out: o });
  for (let i = 0; i < 6; i++) tone(t + 0.1 + Math.random() * 0.5, { f0: rnd(300, 700), f1: rnd(900, 1500), g: 0.05, d: 0.06, out: o });
}
export function step() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(rnd(-0.1, 0.1), 0.5, t);
  noise(t, { type: 'lowpass', f0: rnd(500, 800), g: 0.35, d: 0.07, out: o });
  noise(t, { type: 'bandpass', f0: rnd(2000, 3500), q: 2, g: 0.06, d: 0.02, out: o });
}

// ---------- 도시 ----------
let bed = null, alarm = 0, sirens = [];
function startBed() {
  const t = ctx.currentTime;
  const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(bus);
  const src = ctx.createBufferSource(); src.buffer = brown; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 420;
  src.connect(f); f.connect(g); src.start(t);
  const wsrc = ctx.createBufferSource(); wsrc.buffer = white; wsrc.loop = true; wsrc.playbackRate.value = 0.5;
  const wf = ctx.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 600; wf.Q.value = 0.4;
  const wg = ctx.createGain(); wg.gain.value = 0.015;
  const wl = ctx.createOscillator(); wl.frequency.value = 0.07; const wlg = ctx.createGain(); wlg.gain.value = 0.012;
  wl.connect(wlg); wlg.connect(wg.gain); wsrc.connect(wf); wf.connect(wg); wg.connect(g); wsrc.start(t); wl.start(t);
  bed = { g, level: 0 };
  setInterval(horn, 4000);
}
// 도시 소음의 크기(0: 조용, 1: 거리 한복판). 제목 화면이나 실내에서는 낮춘다.
export function city(level) {
  if (!ctx || !bed || bed.level === level) return;
  bed.level = level;
  bed.g.gain.setTargetAtTime(Math.max(0.0001, 0.12 * level), ctx.currentTime, 0.8);
}
function horn() {
  if (!ok() || !bed || bed.level < 0.3 || paused || Math.random() < 0.55) return;
  const t = ctx.currentTime, o = out(rnd(-0.8, 0.8), rnd(0.04, 0.12) * bed.level, t);
  const f = rnd(330, 460), d = rnd(0.15, 0.5);
  [1, 1.26].forEach(k => tone(t, { wave: 'square', f0: f * k, g: 0.5, a: 0.01, d, lp: 1400, out: o }));
  if (Math.random() < 0.4) [1, 1.26].forEach(k => tone(t + d + 0.12, { wave: 'square', f0: f * k, g: 0.5, a: 0.01, d: d * 0.6, lp: 1400, out: o }));
}
// 부서진 것이 늘수록 멀리서 사이렌이 늘어나고 다가온다(0~1)
export function setAlarm(level) {
  if (!ok() || !bed) return;
  level = clamp(level, 0, 1);
  const want = level <= 0 ? 0 : 1 + Math.floor(level * 2.99);
  while (sirens.length < want) {
    const t = ctx.currentTime;
    const s = ctx.createOscillator(); s.type = 'triangle'; s.frequency.value = 760;
    const l = ctx.createOscillator(); l.frequency.value = 1 / rnd(3.5, 5); const lg = ctx.createGain(); lg.gain.value = 170;
    l.connect(lg); lg.connect(s.frequency);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
    const g = ctx.createGain(); g.gain.value = 0.0001;
    const p = ctx.createStereoPanner(); p.pan.value = rnd(-0.8, 0.8);
    s.connect(f); f.connect(g); g.connect(p); p.connect(bus); s.start(t); l.start(t);
    sirens.push({ g, p, phase: Math.random() * 6 });
  }
  alarm = level;
}
// 매 프레임: 사이렌이 천천히 오가며 커졌다 작아진다
export function tick(now) {
  if (!ok()) return;
  const t = ctx.currentTime;
  sirens.forEach((s, i) => {
    const sway = 0.5 + 0.5 * Math.sin(now / 9000 + s.phase);
    s.g.gain.setTargetAtTime(paused ? 0.0001 : (0.008 + 0.03 * alarm * sway) * (bed ? bed.level : 1), t, 0.5);
    s.p.pan.setTargetAtTime(Math.sin(now / 13000 + s.phase * 2) * 0.8, t, 1);
  });
}

// ---------- 상태 ----------
function filt() {
  if (!ctx) return;
  const f = under ? 500 : slow ? 1600 : 20000;
  lp.frequency.setTargetAtTime(f, ctx.currentTime, slow ? 0.05 : 0.15);
}
export function setUnder(v) { if (v !== under) { under = v; filt(); } }
export function setSlow(v) { if (v !== slow) { slow = v; filt(); } }
export function setPaused(v) {
  paused = v;
  if (ctx) master.gain.setTargetAtTime(v ? 0.0001 : 0.9, ctx.currentTime, 0.08);
}

// ---------- 오프닝 컷신 ----------
export function clink() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(rnd(-0.4, 0.4), 0.5, t);
  [1, 2.76, 5.4].forEach((k, i) => tone(t, { f0: rnd(2300, 3100) * k / (i ? 1.6 : 1), g: 0.09 / (i + 1), d: 0.25, out: o }));
}
export function bang() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.5, 1, t);
  tone(t, { f0: 110, f1: 45, g: 1, d: 0.35, out: o });
  noise(t, { type: 'lowpass', f0: 1800, f1: 120, g: 1, d: 0.5, out: o, brown: true });
  grains(t, o, 10, 0.4, 800, 3000, 0.3);
}
export function scream(pan = 0, pitch = 1, dur = 1.3) {
  if (!ok()) return;
  const t = ctx.currentTime + Math.random() * 0.15, o = out(pan, 0.22, t);
  const s = ctx.createOscillator(); s.type = 'sawtooth';
  const f0 = 520 * pitch;
  s.frequency.setValueAtTime(f0 * 0.8, t); s.frequency.exponentialRampToValueAtTime(f0 * 1.35, t + 0.25); s.frequency.exponentialRampToValueAtTime(f0 * 0.9, t + dur);
  const v = ctx.createOscillator(); v.frequency.value = 6.5; const vg = ctx.createGain(); vg.gain.value = f0 * 0.035; v.connect(vg); vg.connect(s.frequency);
  const g = ctx.createGain(); env(g.gain, t, 0.9, 0.06, dur);
  [[950, 6, 1], [1650, 8, 0.6], [2900, 10, 0.35]].forEach(([fq, q, k]) => {
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = fq * (0.9 + pitch * 0.1); f.Q.value = q;
    const fg = ctx.createGain(); fg.gain.value = k * 3; s.connect(f); f.connect(fg); fg.connect(g);
  });
  g.connect(o);
  noise(t, { type: 'bandpass', f0: 2500, q: 1, g: 0.05, a: 0.06, d: dur, out: o });
  s.start(t); v.start(t); s.stop(t + dur + 0.1); v.stop(t + dur + 0.1);
}
let heart = null;
export function heartbeat(on, ms = 820) {
  if (!ctx) return;
  if (on && !heart) {
    const beat = () => { if (!ok()) return; const t = ctx.currentTime, o = out(0, 0.9, t);
      tone(t, { f0: 58, f1: 40, g: 0.6, d: 0.14, out: o }); tone(t + 0.22, { f0: 52, f1: 38, g: 0.4, d: 0.16, out: o }); };
    beat(); heart = setInterval(beat, ms);
  } else if (!on && heart) { clearInterval(heart); heart = null; }
}
export function paper(pos) {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 1, t);
  grains(t, o, 60, 0.9, 1500, 6500, 0.5, 0.006, 0.03);
  noise(t, { type: 'highpass', f0: 1200, f1: 4000, g: 0.35, a: 0.3, d: 0.6, out: o });
  tone(t + 0.85, { f0: 160, f1: 40, g: 1, d: 0.5, out: o });
  noise(t + 0.85, { type: 'lowpass', f0: 3000, f1: 200, g: 0.9, d: 0.7, out: o });
  grains(t + 0.9, o, 40, 1.2, 2000, 7000, 0.18, 0.005, 0.02);
}
let ring = null;
export function tinnitus(on) {
  if (!ctx) return;
  const t = ctx.currentTime;
  if (on && !ring) {
    const s = ctx.createOscillator(); s.frequency.value = 4100;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.3);
    s.connect(g); g.connect(master); s.start(t); ring = { s, g };
  } else if (!on && ring) { ring.g.gain.setTargetAtTime(0.0001, t, 0.3); ring.s.stop(t + 1.5); ring = null; }
}
// 갑자기 모든 소리가 끊긴다(암전)
export function cut(sec) {
  if (!ctx) return;
  const t = ctx.currentTime;
  master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(0.0001, t);
  master.gain.setTargetAtTime(0.9, t + sec, 0.4);
}
export function birds() {
  if (!ok()) return;
  const t0 = ctx.currentTime;
  for (let k = 0; k < 4; k++) {
    const o = out(rnd(-0.7, 0.7), 0.12, t0), t = t0 + k * rnd(0.6, 1.4);
    for (let i = 0; i < 3 + (Math.random() * 3 | 0); i++) tone(t + i * 0.11, { f0: rnd(3000, 4200), f1: rnd(4500, 6000), g: 0.5, d: 0.07, out: o });
  }
}
export function sheets() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 0.6, t);
  noise(t, { type: 'bandpass', f0: 1500, f1: 700, q: 0.5, g: 0.25, a: 0.2, d: 0.8, out: o });
}
export function door() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 0.7, t);
  tone(t, { wave: 'sawtooth', f0: 300, f1: 180, g: 0.08, a: 0.1, d: 0.6, lp: 900, out: o });
  tone(t + 0.7, { f0: 90, f1: 50, g: 0.6, d: 0.25, out: o });
}

// ---------- 버스 ----------
export function busBell() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 0.6, t);
  [[0, 988], [0.28, 784]].forEach(([d, f]) => { tone(t + d, { f0: f, g: 0.35, d: 0.5, out: o }); tone(t + d, { f0: f * 2, g: 0.1, d: 0.3, out: o }); });
}
// 교통카드
export function busBeep(pos) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 12), o = out(p.pan, Math.min(0.5, p.g), t);
  tone(t + 0.15, { wave: 'square', f0: 1900, g: 0.12, d: 0.12, lp: 4000, out: o });
}
// 문: 공기 빠지는 소리와 덜컹
export function busDoor(pos, open) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 14);
  if (p.g < 0.04) return;
  const o = out(p.pan, Math.min(1, p.g), t);
  noise(t, { type: 'highpass', f0: open ? 2200 : 3000, f1: open ? 4500 : 1800, g: 0.3, a: 0.03, d: 0.55, out: o });
  tone(t + 0.75, { f0: 120, f1: 60, g: 0.35, d: 0.12, out: o });
  if (!open) [0, 0.22, 0.44].forEach(d => tone(t + d, { wave: 'square', f0: 1250, g: 0.05, d: 0.1, lp: 3000, out: o }));
}
let eng = null;
// 가장 가까운 버스의 엔진: 크기(0~1)와 속도
export function busEngine(level, speed, pos) {
  if (!ok()) return;
  const t = ctx.currentTime;
  if (!eng) {
    if (!level) return;
    const g = ctx.createGain(); g.gain.value = 0.0001; const pan = ctx.createStereoPanner(); g.connect(pan); pan.connect(bus);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; f.connect(g);
    const a = ctx.createOscillator(); a.type = 'sawtooth'; a.frequency.value = 38; a.connect(f); a.start(t);
    const n = ctx.createBufferSource(); n.buffer = brown; n.loop = true; n.connect(f); n.start(t);
    eng = { g, f, a, pan };
  }
  eng.g.gain.setTargetAtTime(Math.max(0.0001, 0.16 * level * (0.6 + speed / 20)), t, 0.12);
  eng.a.frequency.setTargetAtTime(34 + (speed % 4.5) * 5 + speed * 1.6, t, 0.15);
  eng.f.frequency.setTargetAtTime(220 + speed * 40, t, 0.2);
  eng.pan.pan.setTargetAtTime(level >= 1 || !pos ? 0 : place(pos).pan, t, 0.1);
}

// ---------- 컷신: 강도 ----------
// 주먹으로 문을 세 번 내리친다
export function knock() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.45, 1, t);
  [0, 0.24, 0.5].forEach((d, i) => { tone(t + d, { f0: 120, f1: 55, g: 0.7 + i * 0.15, d: 0.16, out: o }); noise(t + d, { type: 'lowpass', f0: 1100, f1: 160, g: 0.6, d: 0.14, out: o, brown: true }); });
}
// 잠긴 손잡이를 마구 돌린다
export function rattle() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.45, 0.8, t);
  for (let i = 0; i < 12; i++) { const d = i * 0.07 + rnd(0, 0.03); noise(t + d, { type: 'bandpass', f0: rnd(1500, 3200), q: 5, g: 0.6, d: 0.04, out: o }); tone(t + d, { f0: rnd(180, 260), g: 0.12, d: 0.04, out: o }); }
}
// 발로 문을 찬다. broke면 문틀째 터져 나간다
export function kick(broke) {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.4, 1.3, t);
  tone(t, { f0: 95, f1: 30, g: 1.2, d: 0.55, out: o });
  noise(t, { type: 'lowpass', f0: 2600, f1: 90, g: 1.3, a: 0.003, d: 0.6, out: o, brown: true });
  grains(t, o, broke ? 46 : 10, broke ? 0.9 : 0.25, 500, 3200, 0.6, 0.01, 0.05);
  if (broke) { tone(t + 0.16, { f0: 70, f1: 26, g: 1, d: 0.9, out: o }); noise(t + 0.16, { type: 'highpass', f0: 1800, f1: 500, g: 0.5, d: 0.35, out: o }); }
}
// 날카롭게 찢어지는 불협화음
export function stinger() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, 0.5, t);
  [196, 207.6, 293.7, 311.1, 880, 932].forEach((f, i) => tone(t, { wave: 'sawtooth', f0: f * 0.94, f1: f * 1.04, g: 0.2, a: 0.02, d: 1.9 - i * 0.12, lp: 2600, out: o }));
}
// 칼이 식탁에 꽂히고 그릇이 튄다
export function stab(k = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.25, k, t);
  tone(t, { f0: 150, f1: 42, g: 1.1, d: 0.3, out: o });
  noise(t, { type: 'lowpass', f0: 2400, f1: 200, g: 1, a: 0.002, d: 0.22, out: o, brown: true });
  [1870, 2790, 4130].forEach((f, i) => tone(t + 0.01, { f0: f, g: 0.1 / (i + 1), d: 0.7, out: o }));
  grains(t + 0.04, o, 14, 0.5, 2500, 7000, 0.28, 0.01, 0.05);
}
let dread = null;
// 낮게 깔려 점점 차오르는 울림
export function drone(on) {
  if (on && !dread) {
    if (!ok()) return;
    const t = ctx.currentTime, g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 1.5); g.gain.exponentialRampToValueAtTime(0.42, t + 5.5); g.connect(bus);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(120, t); f.frequency.linearRampToValueAtTime(520, t + 12); f.connect(g);
    const os = [36.7, 38.9, 55, 77.8].map(q => { const s = ctx.createOscillator(); s.type = 'sawtooth'; s.frequency.setValueAtTime(q, t); s.frequency.linearRampToValueAtTime(q * 1.12, t + 14); s.connect(f); s.start(t); return s; });
    dread = { g, os };
  } else if (!on && dread) {
    const d = dread, t = ctx.currentTime; dread = null;
    d.g.gain.cancelScheduledValues(t); d.g.gain.setTargetAtTime(0.0001, t, 0.03); d.os.forEach(s => s.stop(t + 0.3));
  }
}

// ---------- 총 ----------
// 사격: 짧은 파열음(crack) + 몸통 울림(thump) + 기계음 + 바깥으로 퍼지는 꼬리
export function shot(indoor = false, loud = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0, Math.min(1.3, loud), t);
  noise(t, { type: 'highpass', f0: 2600, q: 0.6, g: 1.2, a: 0.001, d: 0.035, out: o });
  noise(t, { type: 'lowpass', f0: 2400, f1: 140, g: 1.3, a: 0.002, d: 0.22, out: o, brown: true });
  tone(t, { f0: 150, f1: 48, g: 1, a: 0.002, d: 0.16, out: o });
  noise(t + 0.012, { type: 'bandpass', f0: rnd(2600, 3400), q: 4, g: 0.16, d: 0.02, out: o });
  noise(t + 0.03, { type: 'lowpass', f0: indoor ? 1400 : 900, f1: 90, g: indoor ? 0.5 : 0.32, a: 0.04, d: indoor ? 0.7 : 1.4, out: o, brown: true });
}
// 빈 약실에서 공이만 떨어지는 소리
export function dry() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.15, 0.6, t);
  noise(t, { type: 'bandpass', f0: 3200, q: 5, g: 0.35, d: 0.012, out: o });
  tone(t, { f0: 1900, g: 0.05, d: 0.03, out: o });
}
function clack(t, o, f, g, d = 0.03) {
  noise(t, { type: 'bandpass', f0: f, q: 3.5, g, d, out: o });
  tone(t, { f0: f * 0.42, g: g * 0.25, d: d * 1.5, out: o });
}
export function magOut() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.2, 0.7, t);
  clack(t, o, 2400, 0.3);
  noise(t + 0.05, { type: 'bandpass', f0: 900, q: 1.5, g: 0.12, d: 0.12, out: o });
}
export function magIn() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.2, 0.7, t);
  noise(t, { type: 'bandpass', f0: 1100, q: 1.5, g: 0.1, d: 0.15, out: o });
  clack(t + 0.62, o, 1900, 0.55, 0.04);
}
export function charge() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.1, 0.75, t);
  clack(t, o, 1500, 0.3, 0.06);
  noise(t + 0.02, { type: 'bandpass', f0: 2200, q: 2, g: 0.12, d: 0.12, out: o });
  clack(t + 0.24, o, 2700, 0.6, 0.035);
  tone(t + 0.24, { f0: 420, f1: 300, g: 0.08, d: 0.1, out: o });
}
export function selector() {
  if (!ok()) return;
  const t = ctx.currentTime, o = out(0.1, 0.5, t);
  clack(t, o, 3600, 0.25, 0.015);
}
// 탄이 벽, 땅, 차에 맞는 소리
export function hit(pos, metal = false) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 18);
  if (p.g < 0.04) return;
  const o = out(p.pan, p.g * 0.8, t);
  if (metal) { tone(t, { f0: rnd(1800, 2600), g: 0.12, d: 0.2, out: o }); clack(t, o, 3000, 0.3, 0.02); }
  else { noise(t, { type: 'bandpass', f0: rnd(900, 1500), q: 1.2, g: 0.35, d: 0.05, out: o }); grains(t + 0.01, o, 4, 0.12, 1500, 4000, 0.15); }
}

// 멀리서 들리는 총성(적). 거리에 따라 작아지고 고음이 깎인다
export function shotFar(pos, loud = 1) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 30);
  if (p.g < 0.02) return;
  const o = out(p.pan, Math.min(1, p.g * loud), t), far = clamp(p.d / 150, 0, 1);
  noise(t, { type: 'highpass', f0: 2400 - 1600 * far, q: 0.6, g: 0.9 * (1 - far * 0.7), a: 0.001, d: 0.03, out: o });
  noise(t, { type: 'lowpass', f0: 1800 - 1000 * far, f1: 120, g: 1.1, a: 0.003, d: 0.25 + far * 0.6, out: o, brown: true });
  tone(t, { f0: 130, f1: 45, g: 0.6, a: 0.003, d: 0.15, out: o });
}
// 귀 옆을 스치는 탄
export function whiz(pos) {
  if (!ok()) return;
  const t = ctx.currentTime, p = place(pos, 8), o = out(p.pan, p.g * 0.7, t);
  noise(t, { type: 'bandpass', f0: 3500, f1: 1800, q: 6, g: 0.5, a: 0.01, d: 0.12, out: o });
}

// 지하 아지트: 물길이 흐르는 소리와 가끔 떨어지는 물방울
let cellarN = null, cellarOn = false;
export function cellar(on) {
  if (!ok() || on === cellarOn) return;
  cellarOn = on;
  const t = ctx.currentTime;
  if (!cellarN) {
    const g = ctx.createGain(); g.gain.value = 0.0001; g.connect(bus);
    const src = ctx.createBufferSource(); src.buffer = white; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.31; const lg = ctx.createGain(); lg.gain.value = 260;
    lfo.connect(lg); lg.connect(f.frequency);
    const low = ctx.createBufferSource(); low.buffer = brown; low.loop = true;
    const lf = ctx.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 180;
    const lgain = ctx.createGain(); lgain.gain.value = 1.6;
    src.connect(f); f.connect(g); low.connect(lf); lf.connect(lgain); lgain.connect(g);
    src.start(t); low.start(t); lfo.start(t);
    cellarN = { g };
    setInterval(() => {
      if (!cellarOn || paused || !ok() || Math.random() < 0.45) return;
      const t = ctx.currentTime, o = out(rnd(-0.7, 0.7), rnd(0.05, 0.12), t);
      tone(t, { f0: rnd(1400, 2200), f1: rnd(500, 800), g: 0.6, a: 0.002, d: 0.09, out: o });
    }, 1300);
  }
  cellarN.g.gain.setTargetAtTime(on ? 0.05 : 0.0001, t, 0.6);
}

// 오프닝: 경보음, 출입 거부음, 휴대폰 진동
export function beep(f = 1200, d = 0.12, g = 0.22) {
  if (!ok()) return;
  const t = ctx.currentTime;
  tone(t, { wave: 'square', f0: f, g, a: 0.004, d, lp: 3200, out: out(0, 1, t) });
}
export function buzz() {
  if (!ok()) return;
  const t = ctx.currentTime;
  for (const k of [0, 0.28]) tone(t + k, { wave: 'sawtooth', f0: 150, g: 0.18, a: 0.01, d: 0.2, lp: 400, out: out(0.3, 1, t) });
}

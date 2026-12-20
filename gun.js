// 총의 규칙: 탄창, 약실, 노리쇠, 조정간, 연발, 반동, 탄도. 화면과 소리는 모른다.
// 사격장 게임(GunFeel)의 Core/Simulation을 옮겼다. 다른 점: 탄창을 하나씩 따로 세고(무한 탄창 없음),
// 낱알을 탄창에 한 발씩 채우는 일은 아지트에서만 한다(누가 아지트인지는 부르는 쪽이 정한다).

export const SPECS = {
  rifle: { id: 'rifle', name: '소총', cal: '5.56', cap: 30, rpm: 800, v0: 900, drag: 0.00084, modes: ['safe', 'semi', 'auto'],
    times: { magOut: 0.35, magIn: 0.85, charge: 0.5 } },
  pistol: { id: 'pistol', name: '권총', cal: '9mm', cap: 15, rpm: 600, v0: 360, drag: 0.0012, modes: ['semi'],
    times: { magOut: 0.3, magIn: 0.7, charge: 0.4 } },
};

// 사격장 게임의 기본 조율값(TuningProfile)
export const TUNING = {
  aimPitch: 0.35, aimJitter: 0.05, aimYaw: 0.15,          // 탄 방향을 실제로 바꾸는 반동(도)
  kickPitch: 1.8, kickYaw: 0.6, kickBack: 0.035,         // 화면만 튀는 반동(도, m)
  shock: 2.5, shockTime: 0.09,                            // 어깨 충격(도, 초)
  fovPunch: 3, fovRecover: 18,
  stiffness: 260, damping: 22, sway: 1,
  tinnitusPerShot: 0.15, tinnitusDecay: 0.5,
};

export const makeMag = (cal, cap, rounds = 0) => ({ cal, cap, rounds: Math.max(0, Math.min(cap, rounds)) });

// ---------- 총 한 자루 ----------
// 명령은 즉시 적용한다. 손이 바쁜 시간(spec.times) 동안 들어온 조작과 사격은 거절한다.
export function makeGun(spec, mag = null) {
  const s = { mag, chambered: false, locked: false, mode: spec.modes.includes('semi') ? 'semi' : spec.modes[0], held: false, shots: 0, busy: 0 };
  const interval = 60 / spec.rpm;
  let auto = null;   // 연발: 시작 시각과 쏜 발수로 다음 발 시각을 정해서 오차가 쌓이지 않게 한다
  const ev = [];
  const emit = (type, t, extra) => ev.push({ type, shot: s.shots, t, ...extra });
  const canFire = () => s.mode !== 'safe' && s.chambered && !s.locked;
  const busy = t => t < s.busy - 1e-9;
  function hold(t, k) { s.busy = t + (spec.times[k] || 0); }

  function fire(t) {
    emit('fired', t);
    s.shots++;
    s.chambered = false;
    if (s.mag && s.mag.rounds > 0) { s.mag.rounds--; s.chambered = true; }
    else if (s.mag) { s.locked = true; emit('lockedBack', t); }   // 빈 탄창의 멈치가 노리쇠를 잡는다
  }
  function chamberFromMag(t) {
    if (s.chambered || !s.mag || s.mag.rounds <= 0) return;
    s.mag.rounds--;
    s.chambered = true;
    emit('chambered', t);
  }

  return {
    spec, state: s,
    canFire,
    // 쌓인 사건을 꺼내 간다
    drain() { return ev.splice(0); },
    press(t) {
      if (s.held) return;
      s.held = true;
      if (busy(t)) { emit('rejected', t); return; }
      if (s.mode === 'safe') { emit('safe', t); return; }
      if (!canFire()) { emit('dry', t); return; }
      fire(t);
      if (s.mode === 'auto') auto = { start: t, n: 1 };
    },
    release() { s.held = false; auto = null; },
    tick(t) {
      while (auto) {
        if (!s.held || s.mode !== 'auto' || !canFire()) { auto = null; return; }
        const next = auto.start + auto.n * interval;
        if (next > t + 1e-9) return;
        fire(next);
        auto.n++;
      }
    },
    selector(t) {
      if (spec.modes.length < 2 || busy(t)) { emit('rejected', t); return; }
      s.mode = spec.modes[(spec.modes.indexOf(s.mode) + 1) % spec.modes.length];
      if (s.mode !== 'auto') auto = null;
      emit('selector', t, { mode: s.mode });
    },
    // 탄창을 뺀다. 뺀 탄창(남은 탄 그대로)을 돌려준다
    magOut(t) {
      if (!s.mag || busy(t)) { emit('rejected', t); return null; }
      const m = s.mag;
      s.mag = null;
      hold(t, 'magOut');
      emit('magOut', t, { rounds: m.rounds });
      return m;
    },
    magIn(m, t) {
      if (s.mag || !m || m.cal !== spec.cal || busy(t)) { emit('rejected', t); return false; }
      s.mag = m;
      hold(t, 'magIn');
      emit('magIn', t, { rounds: m.rounds });
      return true;
    },
    // 장전손잡이: 약실의 탄은 튀어 나가 사라지고, 잡혀 있던 노리쇠는 풀리며, 탄창에서 새 탄이 들어온다
    charge(t) {
      if (busy(t)) { emit('rejected', t); return; }
      hold(t, 'charge');
      emit('charge', t);
      if (s.chambered) { s.chambered = false; emit('ejected', t); }
      if (s.locked) { s.locked = false; emit('boltReleased', t); }
      chamberFromMag(t);
    },
    boltRelease(t) {
      if (!s.locked || busy(t)) { emit('rejected', t); return; }
      s.locked = false;
      emit('boltReleased', t);
      chamberFromMag(t);
    },
    total() { return (s.mag ? s.mag.rounds : 0) + (s.chambered ? 1 : 0); },
  };
}

// ---------- 몸에 지닌 것: 예비 탄창과 낱알 ----------
export function makeKit(o = {}) { return { mags: [], loose: {}, parts: {}, maxMags: o.maxMags ?? 8 }; }

// 같은 구경에서 가장 많이 찬 탄창을 꺼낸다(빈 것밖에 없으면 빈 것이라도)
export function takeMag(kit, cal) {
  let best = -1;
  kit.mags.forEach((m, i) => { if (m.cal === cal && (best < 0 || m.rounds > kit.mags[best].rounds)) best = i; });
  return best < 0 ? null : kit.mags.splice(best, 1)[0];
}
export function stowMag(kit, m) {
  if (!m || kit.mags.length >= kit.maxMags) return false;
  kit.mags.push(m);
  return true;
}
// 아지트에서: 낱알 한 발을 탄창에 결합한다. 덜 찬 것 중 가장 많이 찬 탄창부터 채운다
export function loadOne(kit, cal) {
  if (!(kit.loose[cal] > 0)) return null;
  let m = null;
  for (const x of kit.mags) if (x.cal === cal && x.rounds < x.cap && (!m || x.rounds > m.rounds)) m = x;
  if (!m) return null;
  m.rounds++;
  kit.loose[cal]--;
  return m;
}
// 시체, 군용 차량, 탄약 상자에서 줍기. 주머니가 차서 못 가져간 탄창은 돌려준다
export function loot(kit, from) {
  const got = { rounds: {}, mags: 0 }, left = [];
  for (const [cal, n] of Object.entries(from.loose || {})) {
    if (!(n > 0)) continue;
    kit.loose[cal] = (kit.loose[cal] || 0) + n;
    got.rounds[cal] = n;
  }
  for (const m of from.mags || []) (stowMag(kit, m) ? got.mags++ : left.push(m));
  for (const [id, n] of Object.entries(from.parts || {})) kit.parts[id] = (kit.parts[id] || 0) + n;
  return { got, left };
}
export function roundsOf(kit, cal) {
  let inMags = 0;
  for (const m of kit.mags) if (m.cal === cal) inMags += m.rounds;
  return { inMags, loose: kit.loose[cal] || 0 };
}

// 탄창 무게로 짐작하는 정도: 세어 보지 않고는 정확히 모른다
export function feel(m) {
  if (!m) return '없음';
  const f = m.rounds / m.cap;
  return m.rounds === 0 ? '빔' : f >= 0.9 ? '가득' : f >= 0.5 ? '절반 넘게' : f >= 0.2 ? '절반 아래' : '몇 발';
}

// ---------- 반동 ----------
// (seed, 몇 번째 탄)만으로 정해진다. 방장과 손님이 같은 값을 계산할 수 있다
function mix(x) {
  x = (x ^ (x >>> 16)) >>> 0; x = Math.imul(x, 0x7FEB352D) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0; x = Math.imul(x, 0x846CA68B) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}
export function recoil(seed, shot, pitch = TUNING.aimPitch, jitter = TUNING.aimJitter, yaw = TUNING.aimYaw) {
  let st = mix((seed >>> 0) ^ mix(((shot >>> 0) + 0x9E3779B9) >>> 0));
  if (st === 0) st = 0x6D2B79F5;
  const next = () => { st ^= st << 13; st >>>= 0; st ^= st >>> 17; st ^= st << 5; st >>>= 0; return (st >>> 8) / 16777216; };
  const r1 = next(), r2 = next();
  return { pitch: pitch + (r1 * 2 - 1) * jitter, yaw: (r2 * 2 - 1) * yaw };
}

// ---------- 용수철(화면 반동, 흔들림) ----------
export class Spring {
  constructor(k = TUNING.stiffness, c = TUNING.damping) { this.v = 0; this.vel = 0; this.target = 0; this.k = k; this.c = c; }
  step(dt) {
    if (!(dt > 0)) return;
    const n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) { this.vel += (this.k * (this.target - this.v) - this.c * this.vel) * h; this.v += this.vel * h; }
  }
  kick(v) { this.vel += v; }
}

// ---------- 탄도 ----------
// 중력과 속도 제곱 공기저항: a = g − drag·|v|·v. b = { p:[x,y,z], v:[x,y,z], age, dist }
export function stepBullet(b, dt, drag) {
  const [vx, vy, vz] = b.v, sp = Math.hypot(vx, vy, vz);
  const nx = vx + (-drag * sp * vx) * dt, ny = vy + (-9.81 - drag * sp * vy) * dt, nz = vz + (-drag * sp * vz) * dt;
  const dx = nx * dt, dy = ny * dt, dz = nz * dt;
  return { p: [b.p[0] + dx, b.p[1] + dy, b.p[2] + dz], v: [nx, ny, nz], age: b.age + dt, dist: b.dist + Math.hypot(dx, dy, dz) };
}

// ---------- 탄 옮기기 ----------
// 한 발씩: 낱알이 있으면 낱알부터, 없으면 가장 덜 찬 탄창에서 빼서 가장 많이 찬(덜 찬) 탄창에 넣는다.
// 작업대에서도, 길에서 숨어서도 한다. 돌려주는 값: { from: 'loose' | 탄창, to: 탄창 } 또는 옮길 게 없으면 null
export function transferOne(kit, cal) {
  let to = null;
  for (const m of kit.mags) if (m.cal === cal && m.rounds < m.cap && (!to || m.rounds > to.rounds)) to = m;
  if (!to) return null;
  if (kit.loose[cal] > 0) { kit.loose[cal]--; to.rounds++; return { from: 'loose', to }; }
  let from = null;
  for (const m of kit.mags) if (m !== to && m.cal === cal && m.rounds > 0 && m.rounds <= to.rounds && (!from || m.rounds < from.rounds)) from = m;
  if (!from) return null;
  from.rounds--; to.rounds++;
  return { from, to };
}

// ---------- 부착물 ----------
// 군인·요원에게서 빼앗은 것만 쓴다. 레일 칸에는 레일 부착물이면 무엇이든 달 수 있다(조준경 두 개, 손잡이 세 개도).
// kick: 반동 배율, hip: 허리 사격 퍼짐 배율, loud: 소리 배율, zoom: 조준 배율(위 레일에서만), adsTime: 조준 드는 시간 배율
export const ATTACH = {
  suppressor: { name: '소음기', fits: 'muzzle', loud: 0.3, flash: 0, kick: 0.92, v0: 0.97 },
  compensator: { name: '보정기', fits: 'muzzle', kick: 0.75, loud: 1.2 },
  reddot: { name: '도트 조준경', fits: 'rail', zoom: 1.4 },
  scope4: { name: '4배율 조준경', fits: 'rail', zoom: 4, adsTime: 1.6 },
  grip: { name: '수직 손잡이', fits: 'rail', kick: 0.82, adsTime: 1.08 },
  laser: { name: '레이저', fits: 'rail', hip: 0.5 },
  light: { name: '전술 손전등', fits: 'rail', light: 1 },
  stock: { name: '충격 흡수 개머리', fits: 'stock', kick: 0.8, adsTime: 1.1 },
};
export const SLOTS = [
  { id: 'muzzle', name: '총구', fits: 'muzzle' }, { id: 'top1', name: '위 레일 앞', fits: 'rail', top: true }, { id: 'top2', name: '위 레일 뒤', fits: 'rail', top: true },
  { id: 'left', name: '왼쪽 레일', fits: 'rail' }, { id: 'right', name: '오른쪽 레일', fits: 'rail' }, { id: 'under', name: '아래 레일', fits: 'rail' }, { id: 'stock', name: '개머리', fits: 'stock' },
];
export const emptyBuild = () => Object.fromEntries(SLOTS.map(s => [s.id, null]));
export function gunStats(build) {
  const st = { kick: 1, hip: 1, loud: 1, flash: 1, zoom: 1, adsTime: 1, v0: 1, light: 0 };
  for (const s of SLOTS) {
    const a = ATTACH[build[s.id]];
    if (!a) continue;
    for (const k of ['kick', 'hip', 'loud', 'adsTime', 'v0']) if (a[k] != null) st[k] *= a[k];
    if (a.flash != null) st.flash = Math.min(st.flash, a.flash);
    if (a.zoom && s.top) st.zoom = Math.max(st.zoom, a.zoom);
    if (a.light) st.light += a.light;
  }
  st.kick = Math.max(0.35, st.kick); st.hip = Math.max(0.25, st.hip);
  return st;
}
// 주머니(kit.parts: 이름 → 개수)에서 꺼내 끼운다. 원래 있던 것은 주머니로
export function fit(kit, build, slot, id) {
  const s = SLOTS.find(x => x.id === slot);
  if (!s) return false;
  if (id && (!ATTACH[id] || ATTACH[id].fits !== s.fits || !(kit.parts[id] > 0))) return false;
  if (build[slot]) kit.parts[build[slot]] = (kit.parts[build[slot]] || 0) + 1;
  build[slot] = id || null;
  if (id) kit.parts[id]--;
  return true;
}

// ---------- 얻는 곳 ----------
// 군인·요원은 덜 찬 탄창을, 군용 차량은 낱알 상자를 준다. rand: () => [0,1)
export function enemyDrop(rand, kind = 'soldier', spec = SPECS.rifle) {
  const n = kind === 'agent' ? 1 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2);
  const mags = [];
  for (let i = 0; i < n; i++) mags.push(makeMag(spec.cal, spec.cap, Math.floor(spec.cap * (0.1 + rand() * 0.75))));
  const keys = Object.keys(ATTACH), parts = {};
  if (rand() < (kind === 'agent' ? 0.5 : 0.2)) parts[keys[Math.floor(rand() * keys.length)]] = 1;
  return { mags, parts };
}
export function crateDrop(rand, spec = SPECS.rifle) {
  return { loose: { [spec.cal]: 60 + Math.floor(rand() * 90) }, mags: rand() < 0.5 ? [makeMag(spec.cal, spec.cap, 0)] : [] };
}

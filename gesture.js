// 손 인식 결과(MediaPipe 랜드마크)를 손 상태와 마법 발동으로 바꾼다.
// 세계(물리·카메라·화면)는 모른다. 마법을 쓸 때와 손을 놓칠 때는 main.js가 넘겨준 함수를 부른다.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// 손 모양은 넷: 주먹, 편 손, 검지, 엄지척. 마법은 손 모양이 "바뀌는 순간" 또는 손이 "얼마나 움직였나"로 나간다.
// 빠르기는 보지 않는다(빠르게 움직이면 카메라가 손을 놓치기 때문).
// 오른손은 부순다. 왼손은 붙잡는다(물체를 쥐면 염력, 허공을 쥐면 시간). 왼손을 펴 들고 있으면 시간이 느려진다.
export const FIST = 0, OPEN = 1, INDEX = 2, THUMB = 3, MIDDLE = 4, HORN = 5;
export const POSE_NAMES = ['주먹', '편 손', '검지', '엄지척', '중지', '뿔'];
const CRUMPLE_WAIT = 180;   // 편 손→주먹이 사실은 엄지척으로 가는 중일 수 있어 잠깐 지켜본다(ms)
const TIP_TRIM = 180;       // 검지를 접는 동안 손끝이 휘는 부분은 절단선에서 뺀다(ms)
export const CHARGE_MIN = 0.4, CHARGE_FULL = 2.0;   // 주먹을 쥐고 있으면 힘이 모인다(초)
const QUAKE_DROP = 0.16, WAVE_GROW = 1.35, TWO_HAND_DIST = 0.2, CUT_MIN = 0.05;
export const HAND_SCALE = 0.05;    // 화면에 그리는 손 크기(화면 높이 대비)
const AIM_GAIN = 1.6;

export function classify(w, lm) {
  const d = (a, b) => Math.hypot(w[a].x - w[b].x, w[a].y - w[b].y, w[a].z - w[b].z);
  const ext = (tip, pip) => d(tip, 0) > d(pip, 0) * 1.15;
  const i = ext(8, 6), m = ext(12, 10), r = ext(16, 14), p = ext(20, 18);
  const n = i + m + r + p, size = d(0, 9);
  if (n >= 3) return OPEN;
  if (i && p && !m && !r) return HORN;   // 검지와 새끼만 편 뿔 손: 시간을 늦춘다(main.js)
  if (i && !r && !p) return INDEX;
  if (m && !i && !r && !p) return MIDDLE;
  if (n === 0) {
    const thumbOut = d(4, 9) > size * 0.6 && d(4, 5) > size * 0.42;
    if (thumbOut && lm) {
      const s = Math.hypot(lm[0].x - lm[9].x, lm[0].y - lm[9].y);
      if (lm[2].y - lm[4].y > s * 0.35) return THUMB;   // 엄지 끝이 엄지 뿌리보다 위
    }
    return FIST;   // 엄지를 옆이나 아래로 뺀 것은 주먹으로 본다
  }
  return -1;
}
export function palmOf(lm) {
  let x = 0, y = 0;
  for (const k of [0, 5, 9, 13, 17]) { x += lm[k].x / 5; y += lm[k].y / 5; }
  return { x: 1 - x, y, size: Math.hypot((lm[0].x - lm[9].x) * 4 / 3, lm[0].y - lm[9].y) };
}
export const toNdc = q => ({ x: q.x * 2 - 1, y: -(q.y * 2 - 1) });
function moved(hist, now, ms) {
  const last = hist[hist.length - 1], old = hist.find(e => now - e.t <= ms);
  if (!last || !old) return 0;
  return Math.hypot(last.x - old.x, last.y - old.y);
}
const pathLen = pts => pts.reduce((a, p, i) => (i ? a + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);
function newHand(now, side) {
  return { side, born: now, seen: now, settled: false, anchor: null, trail: [], tips: [], candidate: -1, candN: 0, pose: -1, poseAt: now,
    x: 0.5, y: 0.5, rx: 0.5, ry: 0.5, size: 0, baseSize: 0, lm: null, tip: { x: 0.5, y: 0.5 },
    chargeAt: now, top: 0, minSize: 0, stroke: null, pendCrumple: 0, flash: 0, flashKind: '', grab: null, timeHold: false };
}

// 화면에 그릴 손: 카메라 속 손 모양을 그대로, 손바닥 중심이 커서 위치에 오도록
export function handScreen(h, W, H, ox, oy) {
  const lm = h.lm;
  let cx = 0, cy = 0;
  for (const k of [0, 5, 9, 13, 17]) { cx += lm[k].x / 5; cy += lm[k].y / 5; }
  const palm = Math.hypot((lm[0].x - lm[9].x) * 640, (lm[0].y - lm[9].y) * 480) || 1;
  const grow = h.baseSize ? clamp(h.size / h.baseSize, 0.7, 1.7) : 1;
  const k = H * HAND_SCALE / palm * grow;
  return { pts: lm.map(q => [ox - (q.x - cx) * 640 * k, oy + (q.y - cy) * 480 * k]), grow };
}

// 손 떨림 거르기(원 유로 필터): 손이 거의 멈춰 있으면 강하게 걸러 떨림을 없애고, 빨리 움직이면 거의 안 걸러 늦지 않게 한다.
// 손 전체가 같은 세기로 걸러져야 손 모양이 일그러지지 않으므로, 세기는 손바닥 중심의 빠르기 하나로 정한다.
const OE = { minCut: 0.7, beta: 6, dCut: 1.0 };
const oeAlpha = (cut, dt) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
function smoothLm(h, lm, now) {
  const f = h.oe, cx = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5, cy = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
  const dt = f ? (now - f.t) / 1000 : 0;
  if (!f || dt <= 0 || dt > 0.3) {
    h.oe = { t: now, pts: lm.map(q => ({ x: q.x, y: q.y, z: q.z })), cx, cy, v: 0 };
    return h.oe.pts.map(q => ({ ...q }));
  }
  const sp = Math.hypot(cx - f.cx, cy - f.cy) / dt;
  f.v += oeAlpha(OE.dCut, dt) * (sp - f.v);
  const a = oeAlpha(OE.minCut + OE.beta * f.v, dt);
  f.t = now; f.cx = cx; f.cy = cy;
  f.pts.forEach((q, k) => { q.x += a * (lm[k].x - q.x); q.y += a * (lm[k].y - q.y); q.z += a * (lm[k].z - q.z); });
  return f.pts.map(q => ({ ...q }));
}

// ctx:
//   canAct()                 지금 마법을 쓸 수 있나(마법 모드, 살아 있음, 멈춤 아님)
//   cast(kind, o)            마법 발동
//   leftMagic                왼손 기능을 쓰나
//   leftPose(h, prev, p, now) 왼손 모양이 바뀜(leftMagic일 때만)
//   letGo(h)                 손을 놓침(붙잡은 것을 놓는다)
export function makeHands(ctx) {
  const hands = new Map();
  let swapped = false;   // 왼손·오른손이 반대로 잡히면 바꾼다
  let twoHand = null;
  const activeHands = now => [...hands.values()].filter(h => h.settled && now - h.seen < 400);

  // 어느 손인지: 두 손이 보이면 화면 위치(거울로 본 오른쪽 = 오른손).
  // 한 손이면 방금까지 보이던 손을 이어 보고, 처음 보는 손이면 인식 모델의 판단을 쓴다(카메라 영상은 거울상이 아니라서 모델 판단과 반대).
  function sidesOf(lms, hd, now) {
    if (lms.length >= 2) return palmOf(lms[0]).x > palmOf(lms[1]).x ? ['R', 'L'] : ['L', 'R'];
    const pm = palmOf(lms[0]);
    let best = null, bd = 0.22;
    for (const h of hands.values()) {
      if (now - h.seen > 400) continue;
      const d = Math.hypot(h.rx - pm.x, h.ry - pm.y);
      if (d < bd) { bd = d; best = h; }
    }
    if (best) return [best.side];
    if (!ctx.leftMagic) return ['R'];   // 한 손이면 어느 손이든 부수는 손
    const lab = hd[0]?.[0]?.categoryName;
    let s = lab === 'Left' ? 'R' : lab === 'Right' ? 'L' : (pm.x > 0.5 ? 'R' : 'L');
    if (swapped) s = s === 'R' ? 'L' : 'R';
    return [s];
  }

  function process(res, now, W, H) {
    const lms = (res.landmarks || []).slice(0, 2), wl = res.worldLandmarks || [], hd = res.handedness || [];
    const sides = lms.length ? sidesOf(lms, hd, now) : [];
    const seen = new Set();
    lms.forEach((lm, i) => {
      const side = sides[i];
      if (seen.has(side)) return;
      seen.add(side);
      let h = hands.get(side);
      if (!h) { h = newHand(now, side); hands.set(side, h); }
      const sl = smoothLm(h, lm, now), pm = palmOf(sl);   // 위치·크기·그리기는 떨림을 걸러낸 손으로, 손 모양 판정은 원래 손으로
      h.seen = now; h.rx = pm.x; h.ry = pm.y; h.size = pm.size; h.lm = sl; h.wl = wl[i] || null;
      const raw = classify(wl[i] || lm, lm);
      if (raw >= 0) { if (raw === h.candidate) h.candN++; else { h.candidate = raw; h.candN = 1; } }
      h.trail.push({ t: now, x: pm.x, y: pm.y });
      while (h.trail.length && now - h.trail[0].t > 500) h.trail.shift();
      if (!h.settled) {
        // 손을 들어 올리는 중: 멈출 때까지(최대 0.45초) 기다린다. 그 손이 멈춘 자리가 그 손의 화면 중앙이 된다.
        if (now - h.born > 450 || (now - h.born > 120 && moved(h.trail, now, 100) < 0.02)) {
          h.settled = true; h.baseSize = pm.size; h.anchor = { x: pm.x, y: pm.y };
        } else return;
      }
      h.x = clamp(0.5 + (pm.x - h.anchor.x) * AIM_GAIN, 0, 1);
      h.y = clamp(0.5 + (pm.y - h.anchor.y) * AIM_GAIN, 0, 1);
      const sp = handScreen(h, W, H, h.x * W, h.y * H).pts[8];
      h.tip = { x: sp[0] / W, y: sp[1] / H };
      if (h.stroke) { h.stroke.push({ t: now, x: h.tip.x, y: h.tip.y }); if (h.stroke.length > 900) h.stroke.shift(); }
      // 같은 모양이 두 번 연달아 보여야 손 모양이 바뀐 걸로 친다(떨림 방지)
      if (h.candN >= 2 && h.candidate !== h.pose) changePose(h, h.candidate, now);
    });
    for (const [k, h] of hands) if (!seen.has(k) && now - h.seen > 350) { ctx.letGo(h); hands.delete(k); }
    if (ctx.canAct()) gestures(now);
    return lms.length;
  }
  function fire(kind, h, o, now) {
    ctx.cast(kind, o);
    h.flash = now; h.flashKind = kind;
  }
  function changePose(h, p, now) {
    const prev = h.pose, held = (now - h.poseAt) / 1000, charge = (now - h.chargeAt) / 1000;
    const stroke = h.stroke;
    h.pose = p; h.poseAt = now; h.stroke = null; h.pendCrumple = 0; h.ashDone = false;
    if (p === FIST) { h.chargeAt = now; h.top = h.ry; }
    if (p === OPEN) h.minSize = h.size;
    if (!ctx.canAct()) return;
    if (h.side === 'L') { if (ctx.leftMagic) ctx.leftPose(h, prev, p, now); return; }   // 꺼져 있으면 왼쪽 손은 두 손 마법에만 쓰인다
    const at = toNdc(h);
    if (p === INDEX) h.stroke = [{ t: now, x: h.tip.x, y: h.tip.y }];                        // 검지를 세우면 그 자리가 시작점
    else if (prev === INDEX && stroke) {                                                       // 검지가 아닌 모양이 되는 순간 그린 선대로 지워진다
      const pts = stroke.filter(s => now - s.t > TIP_TRIM);
      if (pts.length >= 2 && pathLen(pts) > CUT_MIN) fire('cut', h, { path: pts.map(toNdc) }, now);
    }
    else if (prev === OPEN && p === FIST && held >= 0.15) h.pendCrumple = now;               // 편 손을 꽉 쥐면 구겨진다(잠깐 뒤 확정)
    else if (prev === FIST && p === OPEN && charge >= CHARGE_MIN) {                          // 모은 주먹을 쫙 펴면 터진다
      fire('explode', h, { at, s: 0.4 + 0.6 * clamp((charge - CHARGE_MIN) / (CHARGE_FULL - CHARGE_MIN), 0, 1) }, now);
    }
  }
  function gestures(now) {
    const act = activeHands(now);
    if (act.length >= 2 || [...hands.values()].filter(h => now - h.seen < 200).length >= 2) {
      // 두 손이 보이는 동안은 아무 마법도 나가지 않는다(곧 이동 모드로 바뀐다). 긋던 선과 쥐던 동작도 버린다.
      for (const h of hands.values()) { h.stroke = null; h.pendCrumple = 0; }
      return;
    }
    const R = act.find(h => h.side === 'R');
    if (!R || R.seen !== now) return;
    const h = R;
    // 검지인데 아직 선이 없으면(손을 처음부터 검지로 들어 마법 모드보다 먼저 검지가 된 경우 등) 지금 자리에서 시작
    if (h.pose === INDEX && !h.stroke) h.stroke = [{ t: now, x: h.tip.x, y: h.tip.y }];
    if (h.pose === FIST) {
      if (h.pendCrumple && now - h.pendCrumple >= CRUMPLE_WAIT) { fire('crumple', h, { at: toNdc(h) }, now); h.pendCrumple = 0; }
      // 주먹을 쥔 채 아래로 내려치면 땅이 갈라진다(얼마나 내렸나로 판단, 빠르기는 안 봄)
      h.top = Math.min(h.top, h.ry);
      if (h.ry - h.top > QUAKE_DROP && h.ry < 0.88 && now - h.poseAt > 150) {
        fire('quake', h, { at: toNdc(h) }, now);
        h.top = h.ry; h.chargeAt = now;
      }
    } else if (h.pose === MIDDLE) {
      // 중지를 세워 들이대면(잠깐 유지) 노린 것이 재가 된다
      if (!h.ashDone && now - h.poseAt >= 250) { fire('ash', h, { at: toNdc(h) }, now); h.ashDone = true; }
    } else if (h.pose === OPEN) {
      // 편 손을 카메라 쪽으로 밀면(손이 커 보이면) 충격파
      h.minSize = Math.min(h.minSize || h.size, h.size);
      if (h.size > h.minSize * WAVE_GROW) { fire('wave', h, { at: toNdc(h) }, now); h.minSize = h.size; }
    }
  }
  // 두 손: 손 사이가 얼마나 벌어졌나/좁아졌나(카메라 속 실제 위치 기준). 지금은 두 손이 이동 모드라 부르는 곳이 없다
  function twoHands(L, R, now) {
    const d = Math.hypot(L.rx - R.rx, L.ry - R.ry);
    if (!twoHand) { twoHand = { min: d, max: d, at: now }; return; }
    twoHand.min = Math.min(twoHand.min, d);
    twoHand.max = Math.max(twoHand.max, d);
    if (now - twoHand.at < 250) return;
    const o = { A: toNdc(L), B: toNdc(R) };
    if (d - twoHand.min > TWO_HAND_DIST) { fire('apart', R, o, now); L.flash = now; twoHand = { min: d, max: d, at: now }; }
    else if (twoHand.max - d > TWO_HAND_DIST) { fire('together', R, o, now); L.flash = now; twoHand = { min: d, max: d, at: now }; }
  }
  // 왼손·오른손을 바꿔 본다. 쥐고 있던 것은 놓는다
  function swap() {
    swapped = !swapped;
    for (const h of hands.values()) ctx.letGo(h);
    hands.clear();
    return swapped;
  }
  return { hands, process, activeHands, twoHands, swap };
}

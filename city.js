// 섬의 뼈대를 시드 하나로 만든다: 해안선, 언덕, 길, 구획, 건물 자리. (그리기·물리는 main.js)
// 길은 "방향장"을 따라 자란다: 동네마다 격자 방향이 다르고, 바닷가와 언덕 둘레에서는 그 모양을 따라 휜다.
// 평면 좌표는 [x, z].
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const lerpP = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

export const CELL = 4, CURB = 0.15, WALK = 3.2;

function rng(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// ---------- 꺾은선 / 다각형 도구 ----------
export function polyLen(p) { let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); return L; }
export function pointAt(p, s) {
  for (let i = 1; i < p.length; i++) { const L = dist(p[i - 1], p[i]); if (s <= L) return lerpP(p[i - 1], p[i], L > 1e-9 ? Math.max(0, s) / L : 0); s -= L; }
  return p[p.length - 1].slice();
}
// 길이 s0~s1 구간만 잘라 낸다
export function slicePoly(p, s0, s1) {
  const out = [pointAt(p, s0)];
  let s = 0;
  for (let i = 1; i < p.length - 1; i++) { s += dist(p[i - 1], p[i]); if (s > s0 + 1e-6 && s < s1 - 1e-6) out.push(p[i]); }
  out.push(pointAt(p, s1));
  return out;
}
// 진행 방향의 왼쪽([-dz, dx])으로 d만큼 민 꺾은선
export function offsetPoly(p, d) {
  const nrm = [];
  for (let i = 1; i < p.length; i++) { const L = dist(p[i - 1], p[i]) || 1e-9; nrm.push([-(p[i][1] - p[i - 1][1]) / L, (p[i][0] - p[i - 1][0]) / L]); }
  return p.map((q, i) => {
    const a = nrm[Math.max(0, i - 1)], b = nrm[Math.min(nrm.length - 1, i)];
    const k = d / Math.max(0.5, (1 + a[0] * b[0] + a[1] * b[1]));
    return [q[0] + (a[0] + b[0]) * k, q[1] + (a[1] + b[1]) * k];
  });
}
export function area(p) { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; }
export function inside(p, x, z) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
function segHit(a, b, c, d) {
  const rx = b[0] - a[0], rz = b[1] - a[1], sx = d[0] - c[0], sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t < 1 && u >= 0 && u < 1 ? { t, u } : null;
}
function isSimple(p) {
  const n = p.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segHit(p[i], p[(i + 1) % n], p[j], p[(j + 1) % n])) return false;
  }
  return true;
}
function bbox(p) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, z] of p) { a = Math.min(a, x); b = Math.min(b, z); c = Math.max(c, x); d = Math.max(d, z); } return [a, b, c, d]; }

export function makeCity(seed) {
  let best = null;
  for (let k = 0; k < 12; k++) {
    const c = build(seed + k * 7919);
    if (!best || c.bad < best.bad) best = c;
    if (!best.bad) break;
  }
  return best;
}

function build(seed) {
  const r = rng(seed + 101);
  // ---------- 해안선 ----------
  const waves = [[2, 20], [3, 17], [4, 9], [5, 7], [7, 3.5]].map(([f, a]) => [f, a * (0.6 + r() * 0.6), r() * TAU]);
  const coast = th => { let R = 312; for (const [f, a, ph] of waves) R += a * Math.sin(th * f + ph); return R; };
  const ringR = th => coast(th) - 34;
  const isleRadius = (x, z) => coast(Math.atan2(z, x));
  const onIsland = (x, z) => Math.hypot(x, z) < isleRadius(x, z);

  // ---------- 언덕 ----------
  const ha = r() * TAU, hd = 95 + r() * 25;
  const hill = { x: Math.cos(ha) * hd, z: Math.sin(ha) * hd, h: 22 + r() * 5, s: 120, R: 42 };
  const downtown = { x: -Math.cos(ha) * 75, z: -Math.sin(ha) * 75 };
  const a2 = ha + (r() < 0.5 ? 1 : -1) * (1.5 + r() * 0.5), d2 = 165 + r() * 25;
  const hills = [hill, { x: Math.cos(a2) * d2, z: Math.sin(a2) * d2, h: 8 + r() * 4, s: 92 }];
  const roll = [0, 1, 2, 3].map(() => { const a = r() * TAU, L = 150 + r() * 130; return [Math.cos(a) / L * TAU, Math.sin(a) / L * TAU, r() * TAU]; });
  function rawH(x, z) {
    let h = 4;
    for (const [kx, kz, ph] of roll) h += 0.8 * Math.sin(kx * x + kz * z + ph);
    for (const H of hills) h += H.h * Math.exp(-((x - H.x) ** 2 + (z - H.z) ** 2) / (2 * H.s * H.s));
    const inl = isleRadius(x, z) - Math.hypot(x, z);
    return Math.max(0, h * (0.5 + 0.5 * smooth((inl - 10) / 160)));
  }

  // ---------- 방향장 (90도마다 같은 십자장) ----------
  const base = r() * TAU / 4;
  const zones = [0, 1, 2, 3].map(i => { const a = ha + 0.8 + i * TAU / 4 + r() * 0.5, d = i ? 150 : 90; return { x: Math.cos(a) * d, z: Math.sin(a) * d, a: base + (r() - 0.5) * 1.1 }; });
  function cross(x, z) {
    let c = 0, s = 0;
    const add = (a, w) => { c += Math.cos(4 * a) * w; s += Math.sin(4 * a) * w; };
    add(base, 0.15);
    for (const q of zones) add(q.a, Math.exp(-((x - q.x) ** 2 + (z - q.z) ** 2) / (2 * 85 * 85)));
    const th = Math.atan2(z, x), rr = Math.hypot(x, z), R = ringR(th), dR = (ringR(th + 0.01) - ringR(th - 0.01)) / 0.02;
    add(Math.atan2(dR * Math.sin(th) + R * Math.cos(th), dR * Math.cos(th) - R * Math.sin(th)), 4 * Math.exp(-(((R - rr) / 55) ** 2)));
    const dh = Math.hypot(x - hill.x, z - hill.z);
    add(Math.atan2(z - hill.z, x - hill.x), 4 * Math.exp(-((Math.max(0, dh - hill.R) / 45) ** 2)));
    return Math.atan2(s, c) / 4;
  }
  function heading(x, z, h) { const a = cross(x, z); return a + Math.round((h - a) / (TAU / 4)) * (TAU / 4); }
  const sepAt = (x, z) => 48 + 15 * smooth((Math.hypot(x - downtown.x, z - downtown.z) - 70) / 160);

  // ---------- 길 ----------
  const STEP = 4;
  const roads = [];   // { pts, w, closed }
  const loop = (n, f) => { const p = []; for (let i = 0; i <= n; i++) p.push(f(i % n / n * TAU)); return p; };
  roads.push({ pts: loop(420, t => [Math.cos(t) * ringR(t), Math.sin(t) * ringR(t)]), w: 12, ring: true });
  roads.push({ pts: loop(64, t => [hill.x + Math.cos(t) * hill.R, hill.z + Math.sin(t) * hill.R]), w: 9, ring: true, hill: true });
  // 나란한 길이 d보다 가까운가
  function crowded(x, z, h, d, skip) {
    for (const R of roads) {
      if (R === skip) continue;
      if (R.hill) {                                          // 작은 고리라서 점마다 재지 않고 원으로 본다
        if (Math.abs(Math.hypot(x - hill.x, z - hill.z) - hill.R) < d && Math.abs(Math.sin(h - Math.atan2(z - hill.z, x - hill.x))) > 0.72) return true;
        continue;
      }
      const p = R.pts;
      for (let i = 1; i < p.length; i++) {
        const dx = p[i][0] - x, dz = p[i][1] - z;
        if (dx * dx + dz * dz > d * d) continue;
        if (Math.abs(Math.cos(Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]) - h)) > 0.72) return true;
      }
    }
    return false;
  }
  function crossing(a, b) {
    let hit = null;
    for (const R of roads) for (let i = 1; i < R.pts.length; i++) {
      const q = R.pts[i];
      if (Math.abs(q[0] - a[0]) > 14 || Math.abs(q[1] - a[1]) > 14) continue;
      const h = segHit(a, b, R.pts[i - 1], q);
      if (h && (!hit || h.t < hit.t)) hit = { t: h.t, R, ang: Math.abs(Math.sin(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(q[1] - R.pts[i - 1][1], q[0] - R.pts[i - 1][0]))) };
    }
    return hit;
  }
  // 한쪽으로 자란다. 마지막으로 다른 길과 만난 곳까지만 남긴다(막다른 길 없음).
  function grow(x, z, h, wide, first) {
    const pts = [[x, z]];
    let keep = 0;
    for (let k = 0; k < 220; k++) {
      const [px, pz] = pts[pts.length - 1];
      const h1 = heading(px, pz, h), h2 = heading(px + Math.cos(h1) * STEP / 2, pz + Math.sin(h1) * STEP / 2, h1);
      if (Math.abs(angDiff(h2, h)) > 0.35 && k) break;
      h = h2;
      const n = [px + Math.cos(h) * STEP, pz + Math.sin(h) * STEP];
      const hit = k || !first ? crossing([px, pz], n) : null;
      if (hit) {
        if (hit.ang < 0.6) break;
        pts.push(n); keep = pts.length;
        if (hit.R.ring || (!wide && r() < 0.3)) break;      // 바닷가·언덕 길에서는 끝나고, 골목은 가끔 세 갈래로 끝난다
        continue;
      }
      if (crowded(n[0], n[1], h, sepAt(n[0], n[1]) * 0.62)) break;
      let self = false;
      for (let i = 0; i < pts.length - 12; i++) if (dist(pts[i], n) < 40) { self = true; break; }
      if (self) break;
      pts.push(n);
    }
    return pts.slice(0, keep);
  }
  function tryRoad(x, z, h, w) {
    if (Math.hypot(x, z) > ringR(Math.atan2(z, x)) - 20 || Math.hypot(x - hill.x, z - hill.z) < hill.R + 12) return;
    h = heading(x, z, h);
    if (crowded(x, z, h, sepAt(x, z) * 0.85)) return;
    const a = grow(x, z, h, w > 10, true), b = grow(x, z, h + Math.PI, w > 10, true);
    if (!a.length || !b.length) {                            // 한쪽만 이어지면, 그쪽에서 두 번 만나야 길이 된다
      return;
    }
    const pts = b.reverse().concat(a.slice(1));
    if (polyLen(pts) < 55) return;
    roads.push({ pts, w });
  }
  // 큰길: 도심을 가로지르는 둘, 언덕에서 내려오는 길들
  tryRoad(downtown.x, downtown.z, base, 14);
  tryRoad(downtown.x, downtown.z, base + Math.PI / 2, 14);
  for (let i = 0, off = r() * 6; i < 4; i++) { const a = off + i * TAU / 4; tryRoad(hill.x + Math.cos(a) * (hill.R + 30), hill.z + Math.sin(a) * (hill.R + 30), a, i % 2 ? 9 : 12); }
  // 나머지: 있는 길 옆으로 한 구획씩 띄워 가며 채운다
  for (let pass = 0; pass < 2; pass++) for (let n = 0; n < roads.length; n++) {
    const p = roads[n].pts, step = pass ? 4 : 9;
    for (let i = 2; i < p.length; i += step) {
      const h = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]);
      for (const sg of [1, -1]) {
        const d = sepAt(p[i][0], p[i][1]) * (0.9 + r() * 0.25);
        const x = p[i][0] - Math.sin(h) * d * sg, z = p[i][1] + Math.cos(h) * d * sg;
        tryRoad(x, z, h, 9);
        tryRoad(x, z, h + Math.PI / 2, 9);
      }
    }
  }

  // ---------- 길 → 교차로와 구간 ----------
  const cuts = roads.map(() => []);
  const nodes = [];
  const nodeAt = (x, z) => { for (let i = 0; i < nodes.length; i++) if (Math.hypot(nodes[i].x - x, nodes[i].z - z) < 1.5) return i; nodes.push({ x, z, out: [] }); return nodes.length - 1; };
  const cum = roads.map(R => { const c = [0]; for (let i = 1; i < R.pts.length; i++) c.push(c[i - 1] + dist(R.pts[i - 1], R.pts[i])); return c; });
  for (let a = 0; a < roads.length; a++) for (let b = a + 1; b < roads.length; b++) {
    const A = roads[a].pts, B = roads[b].pts;
    for (let i = 1; i < A.length; i++) for (let j = 1; j < B.length; j++) {
      if (Math.abs(A[i][0] - B[j][0]) > 14 || Math.abs(A[i][1] - B[j][1]) > 14) continue;
      const h = segHit(A[i - 1], A[i], B[j - 1], B[j]);
      if (!h) continue;
      const p = lerpP(A[i - 1], A[i], h.t), id = nodeAt(p[0], p[1]);
      cuts[a].push([cum[a][i - 1] + h.t * (cum[a][i] - cum[a][i - 1]), id]);
      cuts[b].push([cum[b][j - 1] + h.u * (cum[b][j] - cum[b][j - 1]), id]);
    }
  }
  let edges = [];
  roads.forEach((R, k) => {
    const c = cuts[k].sort((p, q) => p[0] - q[0]), L = cum[k][cum[k].length - 1];
    const put = (pts, u, v) => { pts[0] = [nodes[u].x, nodes[u].z]; pts[pts.length - 1] = [nodes[v].x, nodes[v].z]; edges.push({ a: u, b: v, pts, w: R.w }); };
    for (let i = 1; i < c.length; i++) if (c[i][0] - c[i - 1][0] > 1) put(slicePoly(R.pts, c[i - 1][0], c[i][0]), c[i - 1][1], c[i][1]);
    if (R.ring && c.length) put(slicePoly(R.pts, c[c.length - 1][0], L).concat(slicePoly(R.pts, 0, c[0][0]).slice(1)), c[c.length - 1][1], c[0][1]);
  });
  // 막다른 구간을 걷어 내고, 두 갈래뿐인 점은 이어 붙인다
  for (let again = true; again;) {
    again = false;
    const deg = nodes.map(() => 0);
    for (const e of edges) { deg[e.a]++; deg[e.b]++; }
    const n0 = edges.length;
    edges = edges.filter(e => deg[e.a] > 1 && deg[e.b] > 1);
    if (edges.length !== n0) { again = true; continue; }
    for (let n = 0; n < nodes.length; n++) {
      if (deg[n] !== 2) continue;
      const [e, f] = edges.filter(q => q.a === n || q.b === n);
      if (!f || e.a === e.b) continue;
      const p = e.b === n ? e.pts : e.pts.slice().reverse(), q = f.a === n ? f.pts : f.pts.slice().reverse();
      const g = { a: e.b === n ? e.a : e.b, b: f.a === n ? f.b : f.a, pts: p.concat(q.slice(1)), w: Math.max(e.w, f.w) };
      edges = edges.filter(k => k !== e && k !== f); edges.push(g);
      again = true; break;
    }
  }
  // 반쪽 구간(방향 있는 길): edges[i] → 2i(앞으로), 2i+1(거꾸로)
  const half = [];
  edges.forEach((e, i) => { e.len = polyLen(e.pts); half.push({ e, from: e.a, to: e.b, pts: e.pts }, { e, from: e.b, to: e.a, pts: e.pts.slice().reverse() }); });
  half.forEach((h, i) => { const p = pointAt(h.pts, 6); h.i = i; h.ang = Math.atan2(p[1] - h.pts[0][1], p[0] - h.pts[0][0]); nodes[h.from].out.push(i); });
  for (const n of nodes) n.out.sort((p, q) => half[p].ang - half[q].ang);
  // 교차로에서 물러나는 거리: 옆 길의 폭만큼
  for (const h of half) {
    let t = 0;
    for (const o of nodes[h.from].out) {
      if (o === h.i) continue;
      const d = Math.abs(angDiff(half[o].ang, h.ang));
      if (d > 2.7) continue;
      t = Math.max(t, (half[o].e.w / 2 + h.e.w / 2 * Math.cos(d)) / Math.max(0.5, Math.sin(d)));
    }
    h.trim = clamp(t + 1.5, 4, Math.max(4, h.e.len * 0.35));
  }

  // ---------- 구획: 길로 둘러싸인 면 ----------
  let bad = 0;
  const seen = new Set(), faces = [];
  for (const h0 of half) {
    if (seen.has(h0.i)) continue;
    const sides = [];
    let h = h0;
    do { seen.add(h.i); sides.push(h); const o = nodes[h.to].out; h = half[o[(o.indexOf(h.i ^ 1) - 1 + o.length) % o.length]]; } while (h !== h0 && sides.length < 400);
    const a = area(sides.flatMap(s => s.pts.slice(0, -1)));
    faces.push({ sides, a });
  }
  // 면의 안쪽으로 (길 폭/2 + extra)만큼 들여 만든 테두리. 모서리는 rad만큼 둥글게. 변마다 나눠 돌려준다.
  function inset(sides, extra, rad) {
    const n = sides.length, off = sides.map(s => offsetPoly(s.pts, s.e.w / 2 + extra));
    const s0 = off.map(() => 0), s1 = off.map(polyLen), corner = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, A = off[i], B = off[j];
      const da = sides[i].pts, db = sides[j].pts, p = da[da.length - 2], q = da[da.length - 1], t = db[1];
      const turn = angDiff(Math.atan2(t[1] - q[1], t[0] - q[0]), Math.atan2(q[1] - p[1], q[0] - p[0]));
      let bestC = null;
      if (turn > 0.1 && n > 1) {
        let ca = polyLen(A);
        for (let k = A.length - 1; k > 0; k--) {
          ca -= dist(A[k - 1], A[k]);
          let cb = 0;
          for (let m = 1; m < B.length; m++) {
            const lb = dist(B[m - 1], B[m]), hit = segHit(A[k - 1], A[k], B[m - 1], B[m]);
            if (hit) { const sa = ca + hit.t * dist(A[k - 1], A[k]), sb = cb + hit.u * lb, cost = polyLen(A) - sa + sb; if (!bestC || cost < bestC.cost) bestC = { cost, sa, sb, p: lerpP(B[m - 1], B[m], hit.u) }; }
            cb += lb;
            if (cb > 60) break;
          }
        }
        if (bestC) { s1[i] = bestC.sa; s0[j] = bestC.sb; }
      }
      corner[i] = bestC && bestC.p;
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const L = s1[i] - s0[i];
      if (L < 1) return null;
      const c = Math.min(rad, L * 0.4), pc = corner[(i - 1 + n) % n], nc = corner[i];
      out.push({ pts: slicePoly(off[i], s0[i] + (pc ? c : 0), s1[i] - (nc ? c : 0)), corner: nc });
    }
    const poly = [];
    for (let i = 0; i < n; i++) {
      const a = out[i].pts, b = out[(i + 1) % n].pts;
      for (const p of a) if (!poly.length || dist(poly[poly.length - 1], p) > 0.3) poly.push(p);
      if (out[i].corner && rad > 0) {
        const p = a[a.length - 1], q = b[0], m = out[i].corner;
        for (let k = 1; k < 6; k++) { const t = k / 6; poly.push(lerpP(lerpP(p, m, t), lerpP(m, q, t), t)); }
      }
    }
    while (poly.length > 3 && dist(poly[0], poly[poly.length - 1]) < 0.3) poly.pop();
    return { poly, sides: out.map(o => o.pts) };
  }
  const blocks = [];
  let outer = null;
  for (const f of faces) {
    if (f.a <= 0) { if (!outer || f.a < outer.a) outer = f; continue; }
    const curb = inset(f.sides, 0, 6), lot = inset(f.sides, WALK, 2.5);
    if (!curb || area(curb.poly) < 60 || !isSimple(curb.poly)) { if (f.a > 500) bad++; continue; }
    const b = { curb: curb.poly, lot: null, sides: null, bb: bbox(curb.poly), park: false, builds: [] };
    if (lot && area(lot.poly) > 60 && isSimple(lot.poly)) { b.lot = lot.poly; b.sides = lot.sides; }
    const bb = b.bb;
    b.x = (bb[0] + bb[2]) / 2; b.z = (bb[1] + bb[3]) / 2; b.area = area(curb.poly);
    b.park = inside(b.curb, hill.x, hill.z);
    b.hilltop = b.park;
    blocks.push(b);
  }
  // 바닷가 산책로: 해안 도로 바깥 연석 ~ 해안선
  const promInner = loop(420, t => { const R = ringR(t) + 6; return [Math.cos(t) * R, Math.sin(t) * R]; }).slice(0, -1);
  const promOuter = loop(420, t => { const R = coast(t); return [Math.cos(t) * R, Math.sin(t) * R]; }).slice(0, -1);
  if (blocks.length < 42 || !blocks.some(b => b.hilltop)) bad += 10;
  for (const b of blocks) if (b.area > (b.hilltop ? 7500 : 11000) || (b.area > 900 && !b.lot)) bad++;

  // ---------- 땅 높이: CELL 간격 그물. 길은 가로 방향으로 평평하게 다진다 ----------
  const N = Math.ceil(372 / CELL) * 2, O = -N / 2 * CELL, W = N + 1;
  const hgt = new Float32Array(W * W), lift = new Float32Array(W * W);
  const bins = new Map(), BIN = 24;
  for (const e of edges) for (let i = 1; i < e.pts.length; i++) {
    const s = { a: e.pts[i - 1], b: e.pts[i], hw: e.w / 2, e, ha: rawH(...e.pts[i - 1]), hb: rawH(...e.pts[i]) };
    const k = Math.floor((s.a[0] + s.b[0]) / 2 / BIN) + ',' + Math.floor((s.a[1] + s.b[1]) / 2 / BIN);
    if (!bins.has(k)) bins.set(k, []);
    bins.get(k).push(s);
  }
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = O + i * CELL, z = O + j * CELL, h0 = rawH(x, z);
    const near = new Map();
    const bi = Math.floor(x / BIN), bj = Math.floor(z / BIN);
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) for (const s of bins.get((bi + u) + ',' + (bj + v)) || []) {
      const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], t = clamp(((x - s.a[0]) * dx + (z - s.a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const d = Math.hypot(x - s.a[0] - dx * t, z - s.a[1] - dz * t), o = near.get(s.e);
      if (!o || d < o.d) near.set(s.e, { d, h: s.ha + (s.hb - s.ha) * t, hw: s.hw });
    }
    let ws = 0, hs = 0, pull = 0;
    for (const { d, h, hw } of near.values()) { const w = 1 / (d + 1) ** 3; ws += w; hs += w * h; pull = Math.max(pull, 1 - smooth((d - hw - 1) / 13)); }
    hgt[j * W + i] = ws ? h0 + (hs / ws - h0) * pull : h0;
    const rr = Math.hypot(x, z);
    if (rr > ringR(Math.atan2(z, x)) + 6) lift[j * W + i] = CURB;
    else for (const b of blocks) if (x > b.bb[0] && x < b.bb[2] && z > b.bb[1] && z < b.bb[3] && inside(b.curb, x, z)) { lift[j * W + i] = CURB; break; }
  }
  function sample(A, x, z) {
    const gx = clamp((x - O) / CELL, 0, N - 1e-6), gz = clamp((z - O) / CELL, 0, N - 1e-6), i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * W + i;
    const a = A[k], b = A[k + 1], c = A[k + W], d = A[k + W + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  const groundH = (x, z) => sample(hgt, x, z);

  // ---------- 건물 자리: 길가를 따라 늘어서고, 앞면이 길을 본다 ----------
  const rb = rng(seed + 202);
  const corners = (b, m = 0) => { const c = Math.cos(b.a), s = Math.sin(b.a), w = b.w / 2 + m, d = b.d / 2 + m; return [[-w, -d], [w, -d], [w, d], [-w, d]].map(([p, q]) => [b.x + p * c - q * s, b.z + p * s + q * c]); };
  function overlap(p, q) {
    for (const P of [p, q]) for (let i = 0; i < 2; i++) {
      const nx = P[i + 1][0] - P[i][0], nz = P[i + 1][1] - P[i][1];
      const A = p.map(v => v[0] * nx + v[1] * nz), B = q.map(v => v[0] * nx + v[1] * nz);
      if (Math.max(...A) <= Math.min(...B) || Math.max(...B) <= Math.min(...A)) return false;
    }
    return true;
  }
  for (const b of blocks) {
    if (!b.lot) continue;
    const dt = Math.hypot(b.x - downtown.x, b.z - downtown.z), down = Math.exp(-((dt / 125) ** 2));
    if (!b.hilltop && rb() < 0.05 + dt / 300 * 0.06) b.park = true;
    if (b.park) continue;
    const fit = B => {
      const c = corners(B);
      for (let i = 0; i < 4; i++) { const m = lerpP(c[i], c[(i + 1) % 4], 0.5); if (!inside(b.lot, c[i][0], c[i][1]) || !inside(b.lot, m[0], m[1])) return false; }
      const g = corners(B, 0.45);
      return !b.builds.some(q => overlap(g, corners(q, 0.45)));
    };
    const put = B => {
      let top = -Infinity, low = Infinity;
      const c = corners(B, 0.3);
      for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) { const p = lerpP(lerpP(c[0], c[1], i / 4), lerpP(c[3], c[2], i / 4), j / 4), h = groundH(p[0], p[1]); top = Math.max(top, h); low = Math.min(low, h); }
      B.floor = top + CURB + 0.12; B.low = low;             // 1층 바닥은 가장 높은 땅에 맞추고, 낮은 쪽은 축대가 받친다
      B.floors = 2 + Math.floor(rb() * 4);
      if (rb() < 0.15 + down * 0.75) B.floors += Math.floor(down * (6 + rb() ** 2.2 * 46));
      b.builds.push(B);
    };
    for (const side of b.sides) {
      const L = polyLen(side);
      for (let s = 0.2; s < L - 6;) {
        if (rb() < 0.05) { s += 5; continue; }
        let done = false;
        const want = 8.5 + rb() * 5, deep = 9 + rb() * 4;
        for (const [w, d] of [[want, deep], [want * 0.8, deep], [want * 0.8, deep * 0.75], [6.5, 7]]) {
          if (s + w > L - 0.1) continue;
          const p = pointAt(side, s), q = pointAt(side, s + w), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
          const B = { x: (p[0] + q[0]) / 2 - Math.sin(a) * (d / 2 + 0.35), z: (p[1] + q[1]) / 2 + Math.cos(a) * (d / 2 + 0.35), a, w: dist(p, q), d };
          if (!fit(B)) continue;
          put(B); s += w + 0.95 + rb() * 1.6; done = true; break;
        }
        if (!done) s += 1.5;
      }
    }
    // 큰 구획의 안쪽에도 몇 채
    const dir = b.sides[0], a0 = Math.atan2(dir[dir.length - 1][1] - dir[0][1], dir[dir.length - 1][0] - dir[0][0]);
    for (let k = 0; k < b.area / 350; k++) {
      const B = { x: b.bb[0] + rb() * (b.bb[2] - b.bb[0]), z: b.bb[1] + rb() * (b.bb[3] - b.bb[1]), a: a0, w: 11 + rb() * 3, d: 10 + rb() * 3 };
      if (fit({ ...B, w: B.w + 4, d: B.d + 4 })) put(B);
    }
  }

  // ---------- 시작 자리: 큰길 가, 도심 쪽을 보고 선다 ----------
  let start = null, sc = -Infinity;
  for (const h of half) {
    if (h.e.len < 34) continue;
    const p = pointAt(h.pts, h.e.len / 2), q = pointAt(h.pts, h.e.len / 2 + 4), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    const D = Math.hypot(downtown.x - p[0], downtown.z - p[1]), look = Math.cos(a - Math.atan2(downtown.z - p[1], downtown.x - p[0]));
    const s = look * 3 - Math.abs(D - 150) / 40 + (h.e.w > 12 ? 1 : 0);
    if (s > sc) { sc = s; const k = h.e.w / 2 + 1.4; start = { x: p[0] + Math.sin(a) * -k, z: p[1] + Math.cos(a) * k, yaw: -a - Math.PI / 2 }; }
  }

  return { seed, bad, coast, ringR, isleRadius, onIsland, hill, downtown, nodes, edges, half, blocks, promInner, promOuter, grid: { N, W, O, hgt, lift }, groundH, rawH, start };
}

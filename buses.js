// 시내버스 노선과 정거장 자리(그리기·움직임은 main.js). 좌표는 [x, z].
import { polyLen, pointAt, slicePoly, offsetPoly } from './city.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const BUS_W = 2.5, DOOR_AHEAD = 8.3;    // 뒷바퀴 축에서 표지판까지. 앞문이 표지판 기둥 바로 뒤에 오게 선다
const NAMES = {
  sea: ['해안공원', '방파제', '등대앞', '수산시장', '갈매기마을', '해변입구', '선착장', '노을광장', '몽돌해안', '바닷길', '횟집거리', '파도소리길'],
  down: ['시청앞', '중앙사거리', '금융가', '백화점앞', '중앙시장', '극장앞'],
  hill: ['언덕공원', '전망대입구', '윗동네', '산복도로', '돌계단앞'],
  town: ['은행나무길', '벽돌마을', '초등학교앞', '우체국앞', '아랫동네', '느티나무', '주민센터', '도서관앞', '파출소앞', '세탁소골목', '약수터', '목욕탕앞'],
};

export function planBuses(plan, rand) {
  const { half, nodes } = plan;
  const dirEnd = h => { const p = h.pts, n = p.length; return Math.atan2(p[n - 1][1] - p[n - 2][1], p[n - 1][0] - p[n - 2][0]); };
  const bend = (a, b) => { let d = Math.abs(b.ang - dirEnd(a)) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
  const ring = half.map(h => { const m = pointAt(h.pts, h.e.len / 2); return Math.abs(Math.hypot(m[0], m[1]) - plan.ringR(Math.atan2(m[1], m[0]))) < 2; });

  // 해안 순환: 바다 쪽 인도를 오른쪽에 끼고 돈다
  function coastLoop() {
    const first = half.find(h => { const m = pointAt(h.pts, h.e.len / 2), o = pointAt(offsetPoly(h.pts, 3), h.e.len / 2); return ring[h.i] && Math.hypot(o[0], o[1]) > Math.hypot(m[0], m[1]); });
    if (!first) return null;
    const out = [first];
    for (let h = first; out.length < 200;) {
      const n = nodes[h.to].out.map(i => half[i]).find(k => ring[k.i] && k.i !== (h.i ^ 1));
      if (!n) return null;
      if (n === first) return out;
      out.push(h = n);
    }
    return null;
  }
  // a 다음부터 goal을 만족하는 구간까지 가장 나은 길(되돌아가기 없음)
  function travel(a, goal) {
    const cost = new Map([[a.i, 0]]), from = new Map(), done = new Set();
    for (;;) {
      let h = null, c = Infinity;
      for (const [i, v] of cost) if (!done.has(i) && v < c) { c = v; h = half[i]; }
      if (!h) return null;
      done.add(h.i);
      if (h !== a && goal(h)) { const out = []; for (let i = h.i; i !== a.i; i = from.get(i)) out.unshift(half[i]); return out; }
      for (const i of nodes[h.to].out) {
        const n = half[i], b = bend(h, n);
        if (i === (h.i ^ 1) || b > 2.1) continue;
        const v = c + n.e.len * (ring[i] ? 2 : n.e.w < 10 ? 1.25 : 1) + b * 15;
        if (!done.has(i) && v < (cost.get(i) ?? Infinity)) { cost.set(i, v); from.set(i, h.i); }
      }
    }
  }
  // 시내 순환: 도심 → 옆 동네 → 언덕 → 반대쪽 동네 → 도심
  function cityLoop() {
    const a = Math.atan2(plan.hill.z, plan.hill.x), near = (x, z) => { let b = 0; nodes.forEach((n, i) => { if (n.out.length && Math.hypot(n.x - x, n.z - z) < Math.hypot(nodes[b].x - x, nodes[b].z - z)) b = i; }); return b; };
    const at = t => near(Math.cos(a + t) * 165, Math.sin(a + t) * 165);
    const wp = [at(Math.PI / 2), near(plan.hill.x, plan.hill.z), at(-Math.PI / 2)], c = nodes[near(plan.downtown.x, plan.downtown.z)];
    let best = null;
    for (const i of c.out) {
      let path = [half[i]], ok = true;
      for (const w of wp) { if (path[path.length - 1].to === w) continue; const t = travel(path[path.length - 1], h => h.to === w); if (!t) { ok = false; break; } path.push(...t); }
      const back = ok && travel(path[path.length - 1], h => h === half[i]);
      if (!back) continue;
      path.push(...back); path.pop();
      const L = path.reduce((s, h) => s + h.e.len, 0);
      if (!best || L < best.L) best = { L, path };
    }
    return best && best.path;
  }

  const stops = [], byHalf = new Map(), used = new Set();
  const pick = kind => { const l = NAMES[kind].filter(n => !used.has(n)); const n = l.length ? l[Math.floor(rand() * l.length)] : NAMES[kind][Math.floor(rand() * NAMES[kind].length)] + ' ' + (stops.length + 1); used.add(n); return n; };
  function stopOn(h) {
    if (byHalf.has(h.i)) return byHalf.get(h.i);
    const lo = h.trim + 24, hi = h.e.len - half[h.i ^ 1].trim - 7;
    if (hi < lo) return null;
    const s = clamp(h.e.len * 0.6, lo, hi), c = pointAt(h.pts, s), q = pointAt(h.pts, s + 1), a = Math.atan2(q[1] - c[1], q[0] - c[0]), k = h.e.w / 2;
    const x = c[0] - Math.sin(a) * k, z = c[1] + Math.cos(a) * k;
    const kind = ring[h.i] ? 'sea' : Math.hypot(x - plan.downtown.x, z - plan.downtown.z) < 95 ? 'down' : Math.hypot(x - plan.hill.x, z - plan.hill.z) < 110 ? 'hill' : 'town';
    const st = { h, s, x, z, a, name: pick(kind), routes: [], P: null };
    stops.push(st); byHalf.set(h.i, st);
    return st;
  }
  // 정거장에서는 차선에서 연석 쪽으로 붙는다
  function lane(h) {
    const o = offsetPoly(h.pts, h.e.w / 4), L = polyLen(o), p = slicePoly(o, h.trim, L - half[h.i ^ 1].trim), st = byHalf.get(h.i), len = polyLen(p);
    const out = [], n = Math.ceil(len / 2), pull = h.e.w / 4 - BUS_W / 2 - 0.3;
    let sAt = null, best = Infinity;
    const base = []; for (let i = 0; i <= n; i++) base.push(pointAt(p, len * i / n));
    if (st) for (let s = 0; s < len; s += 0.25) { const d = dist(pointAt(p, s), [st.x, st.z]); if (d < best) { best = d; sAt = s; } }
    for (let i = 0; i <= n; i++) {
      const a = base[Math.max(0, i - 1)], b = base[Math.min(n, i + 1)], l = dist(a, b) || 1, s = len * i / n;
      const k = st ? pull * Math.min(smooth((s - (sAt - 22)) / 13), smooth((sAt + 15 - s) / 13)) : 0;
      out.push([base[i][0] - (b[1] - a[1]) / l * k, base[i][1] + (b[0] - a[0]) / l * k]);
    }
    return out;
  }
  function route(no, color, path) {
    if (!path) return null;
    let since = 60;
    const here = [];
    for (const h of path) { since += h.e.len; if (since < 105) continue; const st = stopOn(h); if (st && !here.includes(st)) { here.push(st); st.routes.push(no); since = h.e.len - st.s; } }
    return { no, color, path, here };
  }
  function trace(R) {
    const pts = [], lanes = R.path.map(lane), unit = (a, b) => { const l = dist(a, b) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
    lanes.forEach((p, i) => {
      pts.push(...p);
      const n = lanes[(i + 1) % lanes.length], a = p[p.length - 1], b = n[0], d1 = unit(p[p.length - 2], a), d2 = unit(b, n[1]);
      const den = d1[0] * d2[1] - d1[1] * d2[0], g = [b[0] - a[0], b[1] - a[1]], t = Math.abs(den) > 0.25 ? (g[0] * d2[1] - g[1] * d2[0]) / den : -1;
      const c = t > 0 && t < dist(a, b) * 1.2 ? [a[0] + d1[0] * t, a[1] + d1[1] * t] : [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      for (let k = 1; k < 10; k++) { const u = k / 10; pts.push([0, 1].map(j => a[j] * (1 - u) ** 2 + c[j] * 2 * u * (1 - u) + b[j] * u * u)); }
    });
    const clean = pts.filter((p, i) => i === 0 || dist(p, pts[i - 1]) > 0.05);
    clean.push(clean[0].slice());
    const cum = [0]; for (let i = 1; i < clean.length; i++) cum.push(cum[i - 1] + dist(clean[i - 1], clean[i]));
    R.pts = clean; R.cum = cum; R.len = cum[cum.length - 1];
    R.at = s => {
      s = ((s % R.len) + R.len) % R.len;
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
      const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1);
      return [clean[lo][0] + (clean[hi][0] - clean[lo][0]) * t, clean[lo][1] + (clean[hi][1] - clean[lo][1]) * t];
    };
    // 노선 위에서 정거장의 위치(연석에 붙은 곳이라 가장 가까운 점)
    R.stops = R.here.map(stop => { let b = Infinity, at = 0; for (let s = 0; s < R.len; s += 0.25) { const p = R.at(s), d = dist(p, [stop.x, stop.z]); if (d < b && Math.cos(stop.a) * (R.at(s + 1)[0] - p[0]) + Math.sin(stop.a) * (R.at(s + 1)[1] - p[1]) > 0.5) { b = d; at = s; } } return { stop, s: at }; }).sort((a, b) => a.s - b.s);
    return R;
  }
  const routes = [route('7', 0x55b84e, coastLoop()), route('100', 0x3b82e0, cityLoop())].filter(R => R && R.here.length > 1).map(trace);
  // 정거장 기준 좌표: along = 버스가 가는 방향, out = 연석에서 인도 안쪽
  const local = (st, x, z) => { const dx = x - st.x, dz = z - st.z, c = Math.cos(st.a), s = Math.sin(st.a); return { along: dx * c + dz * s, out: -dx * s + dz * c }; };
  const clear = (x, z) => !stops.some(st => { const p = local(st, x, z); return p.along > -10 && p.along < 3 && p.out > -1 && p.out < 4.5; });
  return { routes, stops, local, clear };
}

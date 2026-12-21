// 각성 — 손동작 마법 시험판 (버리는 시험용 코드)
// 물리: Rapier (진짜 강체 물리). 건물은 볼록 다면체 조각이고, 어떤 각도로든 잘린다.
import * as THREE from 'three';
import { ConvexHull } from 'three/addons/math/ConvexHull.js';
import { loadKit, facadeMaterial, STYLES } from './kit.js';
import * as sfx from './sfx.js?v=7';
import { makeOpening } from './opening.js?v=6';
import { makeCity, CELL, CURB, polyLen, pointAt, slicePoly, offsetPoly, inside } from './city.js';
import { planBuses, DOOR_AHEAD } from './buses.js?v=3';
import { makeNet, randomCode, CODE_RE } from './net.js?v=5';
import { makeHandLog } from './handlog.js';
import { makeGunplay } from './gunplay.js?v=4';
import { makeWorkbench } from './workbench.js?v=2';
import { makeEnemies } from './enemies.js?v=4';
import { makeStory } from './story.js?v=9';
import { makeHideout } from './hideout.js?v=2';
import { ATTACH, enemyDrop, crateDrop } from './gun.js';
import { makeHands, classify, handScreen, toNdc, FIST, OPEN, INDEX, THUMB, MIDDLE, HORN, POSE_NAMES, CHARGE_MIN, CHARGE_FULL } from './gesture.js?v=2';
import RAPIER from 'https://cdn.jsdelivr.net/npm/@dimforge/rapier3d-compat@0.14.0/rapier.es.js';

await RAPIER.init();

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- 시드 ----------
const qs = new URLSearchParams(location.search);
let seed = Number.parseInt(qs.get('seed'), 10);
if (!Number.isFinite(seed)) seed = Math.floor(Math.random() * 999999);
function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(seed);
$('seed').textContent = '#' + seed;

// ---------- 멀티플레이: 방장의 세계가 진짜다. 손님은 마법·승하차를 방장에게 부탁하고, 바뀐 것을 받아 그대로 따라 그린다 ----------
const r2 = x => Math.round(x * 100) / 100, r4 = x => Math.round(x * 1e4) / 1e4;
const arr = (v, f = r4) => [f(v.x), f(v.y), f(v.z)], vec = a => new V3(a[0], a[1], a[2]);
const qarr = q => [r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
// 방장이 낸 효과(먼지, 소리, 흔들림)를 모아 손님에게도 보낸다
const SHARED = {
  dust: (...a) => spawnDust(...a), debris: (...a) => spawnDebris(...a), dring: (...a) => dustRing(...a),
  ring: (x, y, z, R, c, inward) => ringFx({ x, y, z }, R, c, inward), shake: (k, x, y, z) => addShake(k, { x, y, z }),
  boom: (x, y, z, s) => blastFx(new V3(x, y, z), s), impact: (x, y, z, e) => sfx.impact({ x, y, z }, e),
  splash: (x, z, R, vol) => splashFx(x, z, R, vol),
};
let fxOut = [];
function share(k, ...a) { SHARED[k](...a); if (net.host && net.peers && fxOut.length < 90) fxOut.push([k, ...a.map(v => (typeof v === 'number' ? r2(v) : v))]); }
const shakeAll = (k, p) => share('shake', k, p.x, p.y, p.z), ringAll = (p, R, c, i) => share('ring', p.x, p.y, p.z, R, c, i);
function tell(m) { if (live && net.host && net.peers) net.send(m); }

// 단면 자리 목록은 조각들이 나눠 쓰므로 번호를 붙여 한 번만 보낸다
const cutIds = new WeakMap(), cutTab = new Map(); let nextCut = 1;
function cutId(cuts, out) {
  if (!cuts.length) return 0;
  let id = cutIds.get(cuts);
  const m = () => ({ t: 'cuts', id, l: cuts.map(c => [...arr(c.n, x => Math.round(x * 1e6) / 1e6), ...arr(c.p)]) });
  if (!id) { id = nextCut++; cutIds.set(cuts, id); if (!out) tell(m()); }
  if (out && !out.has(id)) out.set(id, m());
  return id;
}
function putCuts(m) { if (cutTab.has(m.id)) return; const c = m.l.map(a => ({ n: vec(a), p: new V3(a[3], a[4], a[5]) })); cutTab.set(m.id, c); cutIds.set(c, m.id); nextCut = Math.max(nextCut, m.id + 1); }
function packPiece(P, cutsOut) {
  const m = { t: 'new', id: P.id, k: P.kind, m: matId(P.mats), ci: P.cutIdx, off: arr(P.off), c: cutId(P.cuts, cutsOut), o: P.orig, by: r4(P.baseY), bf: P.breakForce, p: arr(P.mesh.position), q: qarr(P.mesh.quaternion), d: P.dynamic ? 1 : 0,
    parts: P.parts.map(pt => [pt.hull.verts.flatMap(v => arr(v)), pt.side, pt.top, pt.uv === 'bld' ? 1 : 0, pt.cut ?? -1]) };
  if (P.custom && cutsOut) {     // 구겨진 모양은 나중에 온 사람에게 통째로 보낸다
    const g = P.mesh.geometry;
    m.g = { p: Array.from(g.attributes.position.array, x => Math.round(x * 1e3) / 1e3), u: Array.from(g.attributes.uv.array, x => Math.round(x * 1e3) / 1e3), i: g.index ? Array.from(g.index.array) : null, gr: g.groups.map(q => [q.start, q.count, q.materialIndex]) };
  }
  return m;
}
function putPiece(m) {
  if (byId.has(m.id)) return;
  const parts = [];
  for (const [v, side, top, bld, cut] of m.parts) {
    const pts = []; for (let i = 0; i < v.length; i += 3) pts.push(new V3(v[i], v[i + 1], v[i + 2]));
    const h = hullOf(pts); if (h) parts.push({ hull: h, side, top, uv: bld ? 'bld' : 'obj', cut: cut < 0 ? undefined : cut });
  }
  if (!parts.length) return;
  let geo;
  if (m.g) {
    geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(m.g.p, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(m.g.u, 2));
    if (m.g.i) geo.setIndex(m.g.i);
    for (const q of m.g.gr) geo.addGroup(...q);
    geo.computeVertexNormals(); geo.computeBoundingSphere();
  }
  markBroken(m.o);
  createPiece({ id: m.id, parts, geo, off: vec(m.off), cuts: cutTab.get(m.c) || [], mats: matList[m.m], cutIdx: m.ci, kind: m.k, orig: m.o, baseY: m.by, breakForce: m.bf, pos: vec(m.p), rot: new THREE.Quaternion(...m.q), dynamic: !!m.d });
}
// 구겨지는 중이라 아직 없는 조각을 찾으면, 그 구김을 바로 끝내고 돌려준다
const pending = new Map(), gone = new Set();
function pieceOf(id) { if (!byId.has(id)) pending.get(id)?.rush?.(); return byId.get(id); }

function snapshot() {
  const cuts = new Map(), fresh = [], dyn = [], have = [];
  for (const P of pieces) { if (P.id >= DYN_ID) fresh.push(packPiece(P, cuts)); else { if (P.id < LAMP_ID) have.push(P.id); if (P.dynamic) dyn.push([P.id, arr(P.mesh.position), qarr(P.mesh.quaternion)]); } }
  const set = new Set(have);
  return { t: 'snap', lost: initial.filter(o => !set.has(o.id)).map(o => o.id), lamps: lamps.filter(L => L.P).map(L => [L.i, pieces.includes(L.P) ? 1 : 0]), cuts: [...cuts.values()], fresh, dyn,
    anims: pieces.filter(P => P.anim).map(P => P.anim), cracks: cracks.map(C => C.def), broken: [...broken] };
}
function applySnapshot(m) {
  const lost = new Set(m.lost), keep = new Set(m.fresh.map(f => f.id));
  // 방장에게는 있는데 내게는 없는 원래 건물이 있으면 섬을 다시 연다
  const missing = initial.filter(o => !lost.has(o.id) && !byId.has(o.id));
  if (missing.length) { console.warn('방장 섬에는 있고 내 섬에는 없는 건물', missing.length, '개 — 섬을 다시 연다', missing.slice(0, 5).map(o => o.id + ':' + (o.kind || ''))); reopen(seed); return; }
  for (const [i] of m.lamps) promoteLamp(lamps[i]);
  for (const P of pieces.slice()) if (P.id >= DYN_ID ? !keep.has(P.id) : lost.has(P.id)) removePiece(P);
  for (const [i, alive] of m.lamps) if (!alive && pieces.includes(lamps[i].P)) removePiece(lamps[i].P);
  m.cuts.forEach(putCuts); m.fresh.forEach(putPiece);
  for (const [id, p, q] of m.dyn) { const P = byId.get(id); if (!P) continue; makeDynamic(P); P.mesh.position.fromArray(p); P.mesh.quaternion.fromArray(q); P.body.setTranslation(P.mesh.position, true); P.body.setRotation(P.mesh.quaternion, true); }
  for (const o of m.broken) markBroken(o);
  for (const c of m.cracks) if (!cracks.some(C => C.def.id === c.id)) crack(null, null, c.s, { ...c, instant: true });
  for (const a of m.anims) if (!byId.get(a.id)?.anim) onMessage(0, a);
}

// ---------- 다른 사람들 ----------
const players = new Map(), otherCols = new Map();      // 번호 → 사람, 충돌 모양 → 사람(방장만)
const WEAR = [0x2f8f7a, 0xc4553d, 0x4468b8, 0xc99a2e, 0x8a4fa8, 0x3f7d3a, 0xb84f7d, 0x55606b];
const nameOf = n => `플레이어 ${n}`;
// 손: 웹캠이 읽은 관절 21개를 그대로 쓴다. 좌표는 그 사람 기준(오른쪽 +x, 위 +y, 앞 -z), 손바닥 가운데가 원점
const HAND_BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [9, 10], [10, 11], [11, 12], [13, 14], [14, 15], [15, 16], [17, 18], [18, 19], [19, 20], [0, 5], [0, 9], [0, 13], [0, 17], [5, 9], [9, 13], [13, 17], [1, 5]];
const PALM = [0, 5, 9, 13, 17], HAND_SIZE = 1.9, SIDES = ['L', 'R'];
// 웹캠이 없거나 손이 안 보일 때 쓸 손 모양. curl: 엄지부터 새끼까지 굽힌 정도(0~1), tilt: 앞으로 숙인 각도
function handShape(side, curl, tilt) {
  const m = side === 'R' ? 1 : -1, pts = [new V3(0, -0.055, 0)], c0 = curl[0];
  let q = new V3(-0.026, -0.03, -0.006); pts.push(q);
  for (const [len, k] of [[0.034, 0], [0.028, 0.6], [0.022, 1]]) { const a = 0.75 - c0 * (0.6 + k), f = c0 * 0.9; q = q.clone().add(new V3(-Math.sin(a) * len, Math.cos(a) * len * (1 - c0 * 0.4), -f * len)); pts.push(q); }
  [[-0.028, 0.036, 1], [-0.009, 0.04, 1.1], [0.011, 0.037, 1.02], [0.029, 0.029, 0.82]].forEach(([x, y, l], f) => {
    let o = new V3(x, y, 0), a = 0; pts.push(o);
    for (const len of [0.04, 0.026, 0.02]) { a += curl[f + 1] * 1.5 + 0.06; o = o.clone().add(new V3(x * 0.12 * (1 - curl[f + 1]), Math.cos(a) * len * l, -Math.sin(a) * len * l)); pts.push(o); }
  });
  for (const v of pts) { v.x *= m; v.applyAxisAngle(new V3(1, 0, 0), -tilt); }
  return pts;
}
const SHAPE = { rest: [0.35, 0.3, 0.34, 0.38, 0.42], open: [0, 0, 0, 0, 0], fist: [1, 1, 1, 1, 1], index: [1, 0, 1, 1, 1], middle: [1, 1, 0, 1, 1] };
const KIND_SHAPE = { cut: 'index', explode: 'open', crumple: 'fist', quake: 'fist', wave: 'open', ash: 'middle' };
const shapes = {};
const shapeOf = (side, name) => (shapes[side + name] ||= handShape(side, SHAPE[name], name === 'rest' ? 1.25 : 0.15));
// 관절 좌표를 짧은 글자열로 줄여 보낸다(한 값에 한 글자)
const pack = (v, R) => String.fromCharCode(0x100 + clamp(Math.round((v / R + 1) * 511), 0, 1022)), unpack = (c, R) => ((c - 0x100) / 511 - 1) * R;
function handState(side) {
  const h = hands.get(side);
  if (!h || !h.lm || performance.now() - h.seen > 400) return 0;
  const k = h.wl ? 1 : 0.095 / Math.max(0.02, h.size), src = h.wl || h.lm, ax = h.wl ? 1 : 4 / 3;
  let cx = 0, cy = 0, cz = 0;
  for (const i of PALM) { cx += src[i].x / 5; cy += src[i].y / 5; cz += src[i].z / 5; }
  // 웹캠은 마주 보므로 좌우와 위아래를 뒤집는다. 카메라 쪽이 그 사람의 앞이다
  let t = pack((h.rx - 0.5) * 1.3, 1.5) + pack(1.2 - (h.ry - 0.5) * 0.9, 2) + pack(-0.42 - clamp(h.size - 0.15, 0, 0.4) * 0.7, 1.5);
  for (const q of src) t += pack((cx - q.x) * ax * k, 0.25) + pack((cy - q.y) * k, 0.25) + pack((q.z - cz) * ax * k, 0.25);
  return t;
}
function readHand(t) {
  if (typeof t !== 'string' || t.length !== 66) return null;
  const c = i => t.charCodeAt(i), pts = [];
  for (let i = 3; i < 66; i += 3) pts.push(new V3(unpack(c(i), 0.25), unpack(c(i + 1), 0.25), unpack(c(i + 2), 0.25)));
  return { at: new V3(unpack(c(0), 1.5), unpack(c(1), 2), unpack(c(2), 1.5)), pts };
}
const jointGeo = new THREE.SphereGeometry(1, 12, 9), boneGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
const _hm = new THREE.Matrix4(), _hq = new THREE.Quaternion(), _hd = new V3(), _hc = new V3(), _hs = new V3();
function makeHand(side, parent) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xe0b494, roughness: 0.75, emissive: 0x59f0d0, emissiveIntensity: 0 });
  const joints = new THREE.InstancedMesh(jointGeo, mat, 22), bones = new THREE.InstancedMesh(boneGeo, mat, HAND_BONES.length);
  for (const m of [joints, bones]) { m.frustumCulled = false; m.castShadow = true; parent.add(m); }
  return { side, mat, joints, bones, at: new V3(side === 'R' ? 0.34 : -0.34, 0.98, -0.2), pts: shapeOf(side, 'rest').map(v => v.clone()) };
}
function poseHand(H, at, pts, k) {
  H.at.lerp(at, k);
  H.pts.forEach((v, i) => v.lerp(pts[i], k));
  const P = H.pts.map(v => _hc.copy(v).multiplyScalar(HAND_SIZE).add(H.at).clone());
  const rad = i => (i === 0 ? 0.035 : PALM.includes(i) || i === 1 ? 0.027 : i % 4 === 0 ? 0.0185 : 0.021);
  P.forEach((v, i) => H.joints.setMatrixAt(i, _hm.makeScale(rad(i), rad(i), rad(i)).setPosition(v)));
  H.joints.setMatrixAt(21, _hm.makeScale(0.05, 0.05, 0.05).setPosition(H.at));       // 손바닥 살
  HAND_BONES.forEach(([a, b], i) => {
    _hd.copy(P[b]).sub(P[a]); const len = _hd.length() || 1e-4, w = i < 16 ? Math.min(rad(a), rad(b)) : 0.027;
    _hq.setFromUnitVectors(UP, _hd.multiplyScalar(1 / len));
    H.bones.setMatrixAt(i, _hm.compose(_hc.copy(P[a]).add(P[b]).multiplyScalar(0.5), _hq, _hs.set(w, len, w)));
  });
  H.joints.instanceMatrix.needsUpdate = H.bones.instanceMatrix.needsUpdate = true;
}
// 몸통 덩어리 하나, 머리 덩어리 하나, 몸 앞에 떠 있는 두 손
function makeAvatar(n) {
  const g = new THREE.Group(), col = WEAR[(n - 1) % WEAR.length];
  const part = (geo, color) => { const o = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.8 })); o.castShadow = true; g.add(o); return o; };
  const body = part(new THREE.LatheGeometry([[0, 0], [0.13, 0.01], [0.2, 0.06], [0.235, 0.2], [0.25, 0.5], [0.26, 0.85], [0.25, 1.08], [0.21, 1.24], [0.13, 1.34], [0, 1.37]].map(([x, y]) => new THREE.Vector2(x, y)), 28), col);
  body.scale.z = 0.78;
  const head = part(new THREE.SphereGeometry(0.165, 26, 20), 0xe0b494); head.position.y = 1.58; head.scale.y = 1.12;
  const hd = { L: makeHand('L', g), R: makeHand('R', g) };
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d');
  x.font = `700 34px ${KFONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineWidth = 7; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(nameOf(n), 128, 34); x.fillStyle = hex(new THREE.Color(col).lerp(new THREE.Color(0xffffff), 0.45).getHex()); x.fillText(nameOf(n), 128, 34);
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthWrite: false, sizeAttenuation: false })); tag.scale.set(0.2, 0.05, 1); tag.position.y = 2.0; g.add(tag);
  g.visible = false; scene.add(g);
  return { g, body, head, hd };
}
function playerOf(n) {
  let r = players.get(n);
  if (!r) players.set(n, r = { n, on: false, dead: false, magic: false, bus: -1, seat: null, p: new V3(), cur: new V3(), yaw: 0, pitch: 0, ph: 0, act: 0, kind: '', hand: { L: null, R: null }, fall: 0, fresh: true, body: null, col: null, av: makeAvatar(n) });
  return r;
}
function dropPlayer(n) {
  const r = players.get(n); if (!r) return;
  players.delete(n); scene.remove(r.av.g);
  r.av.g.traverse(o => { if (o.geometry !== jointGeo && o.geometry !== boneGeo) o.geometry?.dispose(); o.dispose?.(); o.material?.map?.dispose(); o.material?.dispose(); });
  if (r.body) { otherCols.delete(r.col.handle); world.removeRigidBody(r.body); }
}
const myState = () => {
  const p = player.body.translation(), s = player.seat, b = player.aboard, up = !onTitle() && !opening.active;
  return [r2(p.x), r2(p.y), r2(p.z), r2(baseYaw + head.yawOff), r2(basePitch + head.pitchOff), (up ? 1 : 0) | (player.dead ? 2 : 0) | (mode === 'magic' ? 4 : 0), b ? b.i : -1, ...(b ? [r2(s.x), r2(s.y), r2(s.z)] : [0, 0, 0]), handState('L'), handState('R')];
};
function putState(n, s) {
  const r = playerOf(n), was = r.dead;
  r.p.set(s[0], s[1], s[2]); r.yaw = s[3]; r.pitch = s[4]; r.on = !!(s[5] & 1); r.dead = !!(s[5] & 2); r.magic = !!(s[5] & 4); r.bus = s[6]; r.seat = s[6] >= 0 ? { x: s[7], y: s[8], z: s[9] } : null; r.hand.L = readHand(s[10]); r.hand.R = readHand(s[11]); r.raw = s;
  if (r.dead && !was && r.on) toast(`${nameOf(n)} 쓰러짐`);
}
// 지금 섬 위에 살아 있는 모든 사람(나 포함)
function crowd() {
  const l = [];
  if (!(player.dead || onTitle() || opening.active)) l.push({ n: net.n, p: player.body.translation(), bus: player.aboard, h: player.collider.handle });
  for (const r of players.values()) if (r.on && !r.dead) l.push({ n: r.n, p: r.p, bus: r.bus >= 0 ? buses.find(b => b.i === r.bus) || null : null, h: r.col?.handle });
  return l;
}
function updatePlayers(dt) {
  for (const r of players.values()) {
    const { g, body, head: hd, hd: two } = r.av, b = r.bus >= 0 ? buses.find(q => q.i === r.bus) : null;
    g.visible = r.on;
    if (net.host) {          // 방장 쪽에는 몸이 있어야 차가 멈추고 잔해가 부딪힌다
      if (!r.body) { r.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(r.p.x, r.p.y, r.p.z)); r.col = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GR.player), r.body); otherCols.set(r.col.handle, r); }
      const solid = r.on && !r.dead && !b; if (r.col.isEnabled() !== solid) r.col.setEnabled(solid);
      r.body.setNextKinematicTranslation(r.p);
    }
    if (!r.on) { r.fresh = true; continue; }
    const from = r.cur.clone();
    if (b && r.seat) r.cur.set(r.seat.x, BUS_FLOOR + 0.86 + r.seat.y, r.seat.z).applyQuaternion(b.q).add(b.o);
    else if (r.fresh || r.cur.distanceToSquared(r.p) > 150) r.cur.copy(r.p); else r.cur.lerp(r.p, 1 - Math.exp(-13 * dt));
    r.fresh = false;
    const sp = b ? 0 : Math.hypot(r.cur.x - from.x, r.cur.z - from.z) / Math.max(dt, 1e-3), amp = Math.min(0.9, sp * 0.1);
    r.ph += Math.min(sp, 14) * dt * 1.9; r.act = Math.max(0, r.act - dt); r.fall += ((r.dead ? 1 : 0) - r.fall) * Math.min(1, dt * 6);
    g.visible = r.cur.distanceToSquared(camera.position) > 0.6;
    g.position.copy(r.cur).y -= 0.87; g.rotation.set(0, r.yaw, 0, 'YXZ'); g.rotateX(r.fall * Math.PI / 2); g.position.y += r.fall * 0.2;
    hd.rotation.x = clamp(r.pitch, -0.9, 0.9);
    const bob = Math.abs(Math.sin(r.ph)) * amp * 0.09; body.position.y = bob; hd.position.y = 1.58 + bob * 1.2;
    for (const side of SIDES) {
      const H = two[side], live = r.hand[side], m = side === 'R' ? 1 : -1;
      H.mat.emissiveIntensity = r.act > 0 ? r.act * 0.9 : 0;
      if (live) { poseHand(H, live.at, live.pts, 1 - Math.exp(-18 * dt)); continue; }
      // 손이 안 보이는 사람: 걸을 때 앞뒤로 흔들고, 마법을 쓰면 오른손을 들어 그 모양을 짓는다
      const up = side === 'R' && !r.hand.L && r.act > 0, sw = Math.sin(r.ph) * amp * 0.22 * m;
      poseHand(H, up ? _hd.set(0.16, 1.32 + clamp(r.pitch, -0.6, 0.6) * 0.3, -0.52).clone() : new V3(0.34 * m, 0.98 + bob, -0.2 + sw), shapeOf(side, up ? KIND_SHAPE[r.kind] || 'open' : 'rest'), 1 - Math.exp(-14 * dt));
    }
  }
}

// ---------- 보내기 / 받기 ----------
const mirrored = new Set(); let restTurn = 0;
const REC = 32;
function sendPieces() {
  const list = [], rest = [];
  for (const P of pieces) {
    if (P.dynamic) {
      const z = P.body.isSleeping();
      if (!z || P.sentAwake) { list.push(P); P.sentAwake = !z; } else rest.push(P);
    } else if (P.kinematic && P.car && !P.car.route) { const m = P.car.speed > 0.02; if (m || P.sentAwake) { list.push(P); P.sentAwake = m; } }
  }
  for (let k = 0; k < 6 && rest.length; k++) list.push(rest[restTurn++ % rest.length]);      // 멈춘 것도 조금씩 다시 알려 어긋남을 없앤다
  if (!list.length) return;
  const buf = new ArrayBuffer(Math.min(list.length, 1500) * REC), d = new DataView(buf);
  list.slice(0, 1500).forEach((P, i) => {
    const o = i * REC, t = P.mesh.position, q = P.mesh.quaternion, v = P.dynamic ? (P.body.isSleeping() ? { x: 0, y: 0, z: 0 } : P.body.linvel()) : P.car.vel, s = x => clamp(Math.round(x * 100), -32767, 32767);
    d.setUint32(o, P.id); d.setFloat32(o + 4, t.x); d.setFloat32(o + 8, t.y); d.setFloat32(o + 12, t.z);
    [q.x, q.y, q.z, q.w].forEach((x, k) => d.setInt16(o + 16 + k * 2, Math.round(x * 32767))); [v.x, v.y, v.z].forEach((x, k) => d.setInt16(o + 24 + k * 2, s(x)));
  });
  net.bin(buf);
}
function onBinary(n, buf) {
  if (net.host || !(buf instanceof ArrayBuffer)) return;
  const d = new DataView(buf), now = performance.now();
  for (let o = 0; o + REC <= buf.byteLength; o += REC) {
    const P = byId.get(d.getUint32(o));
    if (!P || !(P.dynamic || P.kinematic)) continue;
    const m = P.mir ||= { p: new V3(), q: new THREE.Quaternion(), v: new V3(), at: 0 };
    m.p.set(d.getFloat32(o + 4), d.getFloat32(o + 8), d.getFloat32(o + 12)); m.q.set(d.getInt16(o + 16), d.getInt16(o + 18), d.getInt16(o + 20), d.getInt16(o + 22)).normalize();
    m.v.set(d.getInt16(o + 24), d.getInt16(o + 26), d.getInt16(o + 28)).multiplyScalar(0.01); m.at = now;
    mirrored.add(P);
  }
}
const _m = new V3();
function followPieces(dt) {
  const now = performance.now(), k = 1 - Math.exp(-16 * dt);
  for (const P of mirrored) {
    if (!P.body || byId.get(P.id) !== P) { mirrored.delete(P); continue; }
    const m = P.mir, age = Math.min(0.2, (now - m.at) / 1000), still = m.v.lengthSq() < 1e-4;
    _m.copy(m.p).addScaledVector(m.v, age);
    if (still && P.mesh.position.distanceToSquared(m.p) < 1e-5) { P.mesh.position.copy(m.p); P.mesh.quaternion.copy(m.q); mirrored.delete(P); } else if (P.mesh.position.distanceToSquared(_m) > 400) { P.mesh.position.copy(_m); P.mesh.quaternion.copy(m.q); } else { P.mesh.position.lerp(_m, k); P.mesh.quaternion.slerp(m.q, k); }
    P.body.setNextKinematicTranslation(P.mesh.position); P.body.setNextKinematicRotation(P.mesh.quaternion);
    if (P.car && P.car.pos) P.car.pos.copy(P.mesh.position);
  }
}
const BUS_ST = ['drive', 'open', 'close'];
function sendBuses() {
  const at = st => (st ? busPlan.stops.indexOf(st) : -1);
  net.send({ t: 'bus', l: buses.map(b => [b.i, r2(b.s), r2(b.speed), BUS_ST.indexOf(b.state), b.want[0] ? 1 : 0, b.want[1] ? 1 : 0, at(b.target), at(b.served), b.bell ? 1 : 0, r2(b.since)]) });
}
function putBuses(l) {
  for (const [i, s, speed, st, w0, w1, tg, sv, bell, since] of l) {
    const b = buses.find(q => q.i === i); if (!b) continue;
    const was = b.state, stop = busPlan.stops;
    b.net = { s, at: performance.now() }; b.speed = speed; b.state = BUS_ST[st]; b.want = [!!w0, !!w1]; b.target = stop[tg] || null; b.served = stop[sv] || null; b.since = since;
    if (b.state !== was && b.state !== 'drive') sfx.busDoor(b.P.mesh.position, b.state === 'open');
    if (b.state === 'close' && was === 'open' && b.target && atStop(b.target) && performance.now() - player.leftAt > 4000) toast('버스가 그냥 떠난다');
    if (bell && !b.bell && player.aboard === b && performance.now() - player.rangAt > 1500) sfx.busBell();
    if (bell || performance.now() - player.rangAt > 600) b.bell = !!bell;
    b.bellMat.emissiveIntensity = b.bell ? 1.6 : 0;
  }
}
function followBuses(dt) {
  for (let n = buses.length - 1; n >= 0; n--) {
    const b = buses[n];
    if (b.dead || b.P.dynamic || !pieces.includes(b.P)) { buses.splice(n, 1); continue; }
    b.s += b.speed * dt;
    if (b.net) {
      const L = b.route.len, goal = b.net.s + b.speed * Math.min(0.4, (performance.now() - b.net.at) / 1000), err = mod(goal - b.s + L / 2, L) - L / 2;
      b.s += Math.abs(err) > 12 ? err : err * Math.min(1, dt * 5);
    }
    b.s = mod(b.s, b.route.len);
    placeBus(b, dt);
  }
}
let nAt = 0, pAt = 0, bAt = 0;
function netTick(now) {
  if (!net.on) return;
  if (now - nAt > 50) {
    nAt = now;
    if (net.host) {
      if (net.peers) { net.send({ t: 'pl', l: [[net.n, ...myState()], ...[...players.values()].filter(r => r.raw).map(r => [r.n, ...r.raw])] }); if (fxOut.length) net.send({ t: 'fx', l: fxOut }); }
      fxOut = [];
    } else net.send({ t: 'me', s: myState() });
  }
  if (!net.host || !net.peers) return;
  if (now - pAt > 66) { pAt = now; sendPieces(); }
  if (now - bAt > 120) { bAt = now; sendBuses(); }
}
function onMessage(n, m) {
  if (net.host) {
    // 손님이 보낸 부탁
    const b = m.i !== undefined ? buses.find(q => q.i === m.i) : null;
    if (m.t === 'me') putState(n, m.s);
    else if (m.t === 'cast' && EFFECT_NAMES[m.kind]) runCast(m.kind, m.o, n, m.v);
    else if (m.t === 'bell' && b && b.state === 'drive' && !b.bell) { b.bell = true; b.bellMat.emissiveIntensity = 1.6; if (player.aboard === b) sfx.busBell(); }
    else if (m.t === 'board' && b) { b.boarded = b.t; b.left = null; }
    else if (m.t === 'alight' && b) b.left = b.t;
    return;
  }
  switch (m.t) {
    case 'snap': applySnapshot(m); break;
    case 'pl': for (const [k, ...s] of m.l) if (k !== net.n) putState(k, s); break;
    case 'fx': if (performance.now() - drawnAt < 500) for (const [k, ...a] of m.l) SHARED[k]?.(...a); break;
    case 'bus': putBuses(m.l); break;
    case 'cuts': putCuts(m); break;
    case 'new': putPiece(m); break;
    case 'lamp': promoteLamp(lamps[m.i]); break;
    case 'rm': { const P = pieceOf(m.id); if (P) removePiece(P); else gone.add(m.id); break; }
    case 'dyn': { const P = pieceOf(m.id); if (P) makeDynamic(P, m.v ? vec(m.v) : null); break; }
    case 'crumple': { const P = pieceOf(m.id); if (P && !P.anim) crumplePiece(P, vec(m.F), m.k, m.ph, m.nid); break; }
    case 'ash': { const P = pieceOf(m.id); if (P && !P.anim) ashPiece(P, vec(m.w)); break; }
    case 'crack': crack(null, null, m.s, m); break;
    case 'act': if (m.n !== net.n) { const r = playerOf(m.n); r.act = 0.9; r.kind = m.kind; castSfx(m.kind, r.cur); } break;
    case 'log': logLine(GESTURE_NAMES[m.kind], EFFECT_NAMES[m.kind], m.c, m.x, 'R'); break;
  }
}
// 따라 그리기만 하던 세계를 내가 직접 굴리기 시작한다(방장이 나갔거나 연결이 끊겼을 때)
function takeOver() {
  nextId = Math.max(DYN_ID, ...byId.keys(), ...pending.keys()) + 1;
  mirrored.clear();
  for (const P of pieces) if (P.dynamic) attachBody(P, 'dynamic', P.mir ? P.mir.v.clone() : null);
  for (const car of cars.slice()) {
    if (car.dead || car.P.dynamic || !pieces.includes(car.P)) continue;
    const pos = car.P.mesh.position, f = new V3(1, 0, 0).applyQuaternion(car.P.mesh.quaternion);
    let best = null;
    for (const h of plan.half) { const l = laneOf(h); for (let k = 0; k < l.length - 1; k++) { const q = distSeg(pos.x, pos.z, l[k], l[k + 1]), fit = q.d + (dirAt(l[k], l[k + 1]).dot(f) > 0.3 ? 0 : 60); if (!best || fit < best.fit) best = { fit, h, l, k, u: Math.hypot(q.qx - l[k].x, q.qz - l[k].z) }; } }
    Object.assign(car, { h: best.h, pts: best.l.slice(), k: best.k, u: best.u, speed: car.P.mir ? car.P.mir.v.length() : 0 });
  }
}

// ---------- 방 ----------
let known = [], joinStage = '';
// 방에 맞춰 섬을 다시 연다. 짧은 사이에 세 번째면 되풀이에 빠진 것이므로 멈추고 알린다
function reopen(s) {
  const now = Date.now(), hist = JSON.parse(sessionStorage.getItem('reopen') || '[]').filter(t => now - t < 90000);
  if (hist.length >= 2) {
    sessionStorage.removeItem('reopen'); net.leave(); joining = false;
    console.warn('섬을 다시 여는 일이 되풀이되어 멈춤');
    drawCode('방의 섬과 내 섬이 계속 어긋나 멈췄어요. 새로 고침해서 다시 들어가 보세요.', true);
    return;
  }
  hist.push(now); sessionStorage.setItem('reopen', JSON.stringify(hist));
  location.search = `?seed=${s}&room=${net.code}`;
}
const roomLabel = () => `참여코드 ${net.code} · ${net.roster.length}명`;
const net = makeNet({
  stage: t => { joinStage = t; if (joining) drawCode(t); },
  seed: () => seed,
  reseed: s => { console.warn('방의 섬 번호가 달라 다시 연다:', seed, '→', s); reopen(s); },
  welcome: () => {},
  become: over => { if (over) { takeOver(); toast('이제 내가 방장이다'); } },
  joined: n => { if (live) net.sendTo(n, snapshot()); },
  left: () => {},
  roster: list => {
    const ids = list.map(r => r.n);
    for (const n of ids) if (n !== net.n && !known.includes(n)) { playerOf(n); if (known.length) toast(`${nameOf(n)} 들어옴`); }
    for (const n of known) if (!ids.includes(n)) { dropPlayer(n); if (n !== net.n) toast(`${nameOf(n)} 나감`); }
    known = ids; showRoom();
  },
  message: onMessage, binary: onBinary,
  lost: why => { takeOver(); for (const n of [...players.keys()]) dropPlayer(n); known = []; showRoom(); toast(why + ' — 혼자 이어서 한다'); },
});
const mirror = () => net.on && !net.host;

// ---------- 렌더러 / 장면 ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// 설정: 마우스 감도, 상하 반전, 소리 크기, 그림 선명도(픽셀 배율 상한). 이 브라우저에 남는다
const settings = Object.assign({ sens: 1, invY: false, vol: 1, gfx: 2 }, (() => { try { return JSON.parse(localStorage.getItem('awakening.settings')) || {}; } catch { return {}; } })());
renderer.setPixelRatio(Math.min(devicePixelRatio, settings.gfx));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
const sky = new THREE.Color(0xa9bccb);
scene.background = sky;
scene.fog = new THREE.Fog(sky, 180, 820);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 2500);
camera.rotation.order = 'YXZ';
let baseYaw = 0, basePitch = 0.08;

const hemi = new THREE.HemisphereLight(0xe4ecf5, 0x3b352f, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffe0bb, 2.4);
sun.position.set(-220, 320, 140);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -360, right: 360, top: 360, bottom: -360, near: 10, far: 1000 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.4;
scene.add(sun);

// 하늘과 빛의 분위기: 자유 모드는 섬마다(시드), 이야기 모드는 날마다 다르다
const MOODS = {
  day: { sky: 0xa9bccb, fog: [180, 820], hemi: [0xe4ecf5, 0x3b352f, 1.1], sun: [0xffe0bb, 2.4], pos: [-220, 320, 140], exp: 1.05 },
  morning: { sky: 0xc3ccd4, fog: [140, 700], hemi: [0xdfe8f0, 0x3b352f, 1.0], sun: [0xffcf9a, 2.1], pos: [300, 150, -140], exp: 1.05 },
  overcast: { sky: 0x8e979f, fog: [110, 560], hemi: [0xc9d0d6, 0x3a3836, 1.35], sun: [0xdfe4ea, 0.7], pos: [-120, 400, 60], exp: 1.0 },
  dusk: { sky: 0xcf8f6a, fog: [150, 740], hemi: [0xf0c2a4, 0x2e2530, 0.8], sun: [0xff9450, 2.7], pos: [-380, 85, 140], exp: 1.0 },
};
function setMood(name) {
  const m = MOODS[name] || MOODS.day;
  sky.set(m.sky); scene.fog.color.set(m.sky); scene.fog.near = m.fog[0]; scene.fog.far = m.fog[1];
  hemi.color.set(m.hemi[0]); hemi.groundColor.set(m.hemi[1]); hemi.intensity = m.hemi[2];
  sun.color.set(m.sun[0]); sun.intensity = m.sun[1]; sun.position.set(...m.pos);
  renderer.toneMappingExposure = m.exp;
}
if (settings.legend) document.body.classList.add('nolegend');
setMood(qs.get('mood') || ['day', 'day', 'morning', 'overcast', 'dusk'][seed % 5]);

const kit = await loadKit(renderer, mulberry32(seed + 5));

// ---------- 물리 세계 ----------
const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
const events = new RAPIER.EventQueue(true);
const G = { GROUND: 1, LIP: 2, BODY: 4, PLAYER: 8, PROP: 16 };
const grp = (member, filter) => (member << 16) | filter;
const GR = {
  ground: grp(G.GROUND, G.BODY | G.PLAYER),
  lip: grp(G.LIP, G.BODY | G.PLAYER),
  body: grp(G.BODY, G.GROUND | G.LIP | G.BODY | G.PLAYER),
  bodyGap: grp(G.BODY, G.LIP | G.BODY | G.PLAYER),          // 균열 위: 평평한 땅을 무시하고 균열 가장자리만 딛는다
  player: grp(G.PLAYER, G.GROUND | G.LIP | G.BODY | G.PROP),
  playerGap: grp(G.PLAYER, G.LIP | G.BODY | G.PROP),
  prop: grp(G.PROP, G.PLAYER),
};
const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());

// ---------- 재질 ----------
// 건물 재질: [외벽(키트에서 구운 그림), 지붕, 잘린 단면(콘크리트)]
const STYLE_N = STYLES.length, GLASS = 3;
const cutMat = new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0x9c968c, roughness: 1 });   // 잘린 단면: 콘크리트 속
const roofMat = new THREE.MeshStandardMaterial({ map: kit.tex.roof, color: 0x8c8c8c, roughness: 0.95 });
const matSets = kit.facades.map(t => [facadeMaterial(t), roofMat, cutMat]);

// ---------- 볼록 다면체 ----------
const _hull = new ConvexHull();
function hullOf(points) {
  if (points.length < 4) return null;
  try { _hull.setFromPoints(points); } catch { return null; }
  const faces = [], vs = new Set();
  for (const f of _hull.faces) {
    const pts = [];
    let e = f.edge;
    do { pts.push(e.head().point); vs.add(e.head().point); e = e.next; } while (e !== f.edge);
    faces.push({ pts: pts.map(p => p.clone()), n: f.normal.clone() });
  }
  if (faces.length < 4) return null;
  return { faces, verts: [...vs].map(p => p.clone()) };
}
function hullCentroid(h) { const c = new V3(); h.verts.forEach(v => c.add(v)); return c.divideScalar(h.verts.length); }
function hullVolume(h, c) {
  let v = 0;
  const a = new V3(), b = new V3(), d = new V3();
  for (const f of h.faces) for (let i = 1; i < f.pts.length - 1; i++) {
    a.copy(f.pts[0]).sub(c); b.copy(f.pts[i]).sub(c); d.copy(f.pts[i + 1]).sub(c);
    v += a.dot(b.cross(d)) / 6;
  }
  return Math.abs(v);
}
function shiftHull(h, c) {
  h.faces.forEach(f => f.pts.forEach(p => p.sub(c)));
  h.verts.forEach(p => p.sub(c));
  return h;
}
// 조각 하나 = 몸체 하나 + 볼록 덩어리(part) 여러 개. 덩어리마다 옆면/윗면 재질 번호가 있고, 잘린 면은 cutIdx 재질.
// uv: 'bld'면 건물 외벽(가로 m, 높이 m)·지붕, 'obj'면 면 방향대로 평면 투영
// 구겨진 조각은 uvMap(휜 꼭짓점 → 휘기 전 자리, 건물 좌표)으로 휘기 전 모습 기준의 무늬와 면 종류를 쓴다. 그래서 무늬가 주름을 따라 휜다
const uvKey = (p, off) => `${Math.round((p.x + off.x) * 500)},${Math.round((p.y + off.y) * 500)},${Math.round((p.z + off.z) * 500)}`;
function buildGeo(parts, off, cuts, cutIdx, uvMap) {
  const groups = new Map();
  const c = new V3(), tmp = new V3(), e1 = new V3(), e2 = new V3();
  for (const part of parts) for (const f of part.hull.faces) {
    c.set(0, 0, 0); f.pts.forEach(p => c.add(p)); c.divideScalar(f.pts.length).add(off);
    let src = uvMap ? f.pts.map(p => uvMap.get(uvKey(p, off))) : null, fn = f.n;
    if (src && src.every(Boolean)) {
      const m = new V3().crossVectors(e1.subVectors(src[1], src[0]), e2.subVectors(src[2], src[0]));
      if (m.lengthSq() > 1e-10) { fn = m.normalize(); if (fn.dot(f.n) < 0) fn.negate(); } else src = null;
    } else src = null;
    let g, k;
    if (cuts.some(cp => Math.abs(f.n.dot(cp.n)) > 0.995 && Math.abs(tmp.copy(c).sub(cp.p).dot(cp.n)) < 0.08)) { g = part.cut ?? cutIdx; k = 'cut'; src = null; fn = f.n; }
    else if (Math.abs(fn.y) > 0.7) { g = part.top; k = part.uv === 'bld' ? 'roof' : 'obj'; }
    else { g = part.side; k = part.uv === 'bld' ? 'facade' : 'obj'; }
    if (!groups.has(g)) groups.set(g, []);
    const list = groups.get(g);
    for (let i = 1; i < f.pts.length - 1; i++) list.push([f.pts[0], f.pts[i], f.pts[i + 1], f.n, k, fn, src && [src[0], src[i], src[i + 1]]]);
  }
  const pos = [], nor = [], uv = [];
  const geo = new THREE.BufferGeometry();
  let start = 0;
  for (const g of [...groups.keys()].sort((a, b) => a - b)) {
    const list = groups.get(g);
    for (const [p0, p1, p2, n0, k, n, src] of list) [p0, p1, p2].forEach((p, j) => {
      pos.push(p.x, p.y, p.z); nor.push(n0.x, n0.y, n0.z);
      const q = src ? src[j] : null;
      const bx = q ? q.x : p.x + off.x, by = q ? q.y : p.y + off.y, bz = q ? q.z : p.z + off.z;
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      if (k === 'facade') uv.push(ax > az ? bz : bx, by - BASE_Y);
      else if (k === 'roof') uv.push(bx / 8, bz / 8);
      else { const s = k === 'cut' ? 4 : 1.5; uv.push((ay > ax && ay > az ? bx : ax > az ? bz : bx) / s, (ay > ax && ay > az ? bz : by) / s); }
    });
    geo.addGroup(start, list.length * 3, g);
    start += list.length * 3;
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  return geo;
}
function cloneHull(h) { return { faces: h.faces.map(f => ({ pts: f.pts.map(p => p.clone()), n: f.n.clone() })), verts: h.verts.map(v => v.clone()) }; }
function hullApply(h, m) {
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  return { faces: h.faces.map(f => ({ pts: f.pts.map(p => p.clone().applyMatrix4(m)), n: f.n.clone().applyMatrix3(nm).normalize() })), verts: h.verts.map(v => v.clone().applyMatrix4(m)) };
}
function partsHull(parts) { return parts.length === 1 ? parts[0].hull : hullOf(parts.flatMap(p => p.hull.verts)); }
function hullBox(h) { return new THREE.Box3().setFromPoints(h.verts); }

// 두 덩어리가 "면으로" 맞닿았나(또는 겹쳤나): 서로의 면을 상대 덩어리로 잘라 보고, 남은 접촉 영역이 넓이를 가지면 붙은 것
function clipPoly(poly, n, p, eps) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = n.x * (a.x - p.x) + n.y * (a.y - p.y) + n.z * (a.z - p.z) - eps;
    const db = n.x * (b.x - p.x) + n.y * (b.y - p.y) + n.z * (b.z - p.z) - eps;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) out.push(a.clone().lerp(b, da / (da - db)));
  }
  return out;
}
function touching(A, B, eps = 0.02) {
  const pts = [];
  for (const [X, Y] of [[A, B], [B, A]]) for (const f of X.faces) {
    let poly = f.pts;
    for (const g of Y.faces) { poly = clipPoly(poly, g.n, g.pts[0], eps); if (!poly.length) break; }
    pts.push(...poly);
  }
  if (pts.length < 3) return false;
  let a = pts[0], b = pts[0], best = 0;
  for (const p of pts) { const d = p.distanceToSquared(a); if (d > best) { best = d; b = p; } }
  if (best < 0.04) return false;
  const ab = b.clone().sub(a).normalize(), t = new V3();
  for (const p of pts) { t.copy(p).sub(a); if (t.clone().sub(ab.clone().multiplyScalar(t.dot(ab))).lengthSq() > 0.01) return true; }
  return false;
}
// 맞닿은 덩어리끼리 묶어 "한 몸"들로 나눈다. 약한 다리(weak)는 아무것도 잇지 못한다.
function components(parts) {
  const n = parts.length, up = [...Array(n).keys()];
  const find = i => (up[i] === i ? i : (up[i] = find(up[i])));
  const boxes = parts.map(p => hullBox(p.hull).expandByScalar(0.05));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (parts[i].weak || parts[j].weak) continue;
    if (find(i) === find(j) || !boxes[i].intersectsBox(boxes[j])) continue;
    if (touching(parts[i].hull, parts[j].hull)) up[find(i)] = find(j);
  }
  const groups = new Map();
  parts.forEach((p, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(p); });
  return [...groups.values()];
}

// ---------- 조각 (건물, 가로등, 나무, 차, 그리고 그 파편) ----------
const BASE_Y = 0.15;
const pieces = [];
const byCollider = new Map();
let meshesDirty = true, pieceMeshes = [];
const broken = new Set();
function markBroken(o) { if (o == null) return; broken.add(o); $('broken').textContent = broken.size; }
const DENSITY = { bld: 1, lamp: 60, tree: 25, car: 30, bus: 70, stop: 40 };
// 조각 번호: 처음부터 있던 것은 만든 순서, 가로등은 LAMP_ID부터, 나중에 생긴 것은 DYN_ID부터. 누구의 화면에서든 같은 번호가 같은 물체다.
const byId = new Map(), initial = [], matList = [], LAMP_ID = 100000, DYN_ID = 200000;
let nextId = 1, live = false, vehicleId = 0, vehicleMat = 0;
function matId(mats) { let i = matList.indexOf(mats); if (i < 0) { i = matList.length; matList.push(mats); } return i; }
const breakOf = P => P.breakForce ?? 9.81 * Math.max(20, P.foot) * 80;

function createPiece(o) {
  const parts = o.parts || [{ hull: o.hull, side: 0, top: 1, uv: 'bld' }];
  const hull = o.hull || partsHull(parts);
  const mats = o.mats || matSets[o.pal], id = o.id ?? nextId++;
  matId(mats);
  const cutIdx = o.cutIdx ?? 2;
  const mesh = new THREE.Mesh(o.geo || buildGeo(parts, o.off, o.cuts, cutIdx, o.uvMap), mats);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.copy(o.pos); mesh.quaternion.copy(o.rot);
  scene.add(mesh);
  mesh.updateMatrixWorld();
  let r = 0, r3 = 0, minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const v of hull.verts) { r = Math.max(r, Math.hypot(v.x, v.z)); r3 = Math.max(r3, v.length()); minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x); minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z); }
  const P = { id, custom: !!o.geo, uvMap: o.uvMap || null, anim: null, mir: null, mesh, parts, hull, off: o.off, cuts: o.cuts, pal: o.pal, orig: o.orig ?? null, baseY: o.baseY ?? BASE_Y, box: o.box || null,
    kind: o.kind || 'bld', mats, cutIdx, breakForce: o.breakForce, car: null,
    dynamic: false, kinematic: false, body: null, colliders: [], collider: null, r, r3, foot: (maxX - minX) * (maxZ - minZ),
    vol: parts.reduce((a, p) => a + hullVolume(p.hull, hullCentroid(p.hull)), 0), floatT: 0, gap: false, wet: false, prevVel: new V3(), born: performance.now() };
  mesh.userData.P = P;
  attachBody(P, o.dynamic ? 'dynamic' : o.kinematic ? 'kinematic' : 'fixed', o.linvel, o.angvel);
  pieces.push(P); byId.set(id, P);
  if (!live && id < LAMP_ID) initial.push({ ...o, id });
  if (live && !o.quiet && net.host && net.peers) tell(packPiece(P));
  if (o.dynamic) breakFx(P);
  meshesDirty = true;
  return P;
}
function attachBody(P, type, linvel, angvel) {
  if (typeof type === 'boolean') type = type ? 'dynamic' : 'fixed';
  if (P.body) { for (const c of P.colliders) byCollider.delete(c.handle); world.removeRigidBody(P.body); }
  const t = P.mesh.position, q = P.mesh.quaternion;
  // 손님 쪽에서는 움직이는 조각도 스스로 구르지 않고 방장이 알려 준 자리를 따라간다
  const follow = type === 'dynamic' && mirror();
  const bd = (follow ? RAPIER.RigidBodyDesc.kinematicPositionBased() : type === 'dynamic' ? RAPIER.RigidBodyDesc.dynamic() : type === 'kinematic' ? RAPIER.RigidBodyDesc.kinematicPositionBased() : RAPIER.RigidBodyDesc.fixed())
    .setTranslation(t.x, t.y, t.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
  if (type === 'dynamic' && !follow) {
    if (linvel) bd.setLinvel(linvel.x, linvel.y, linvel.z);
    if (angvel) bd.setAngvel({ x: angvel.x, y: angvel.y, z: angvel.z });
  }
  const body = world.createRigidBody(bd);
  const descs = [];
  if (P.box && P.parts.length === 1) descs.push(RAPIER.ColliderDesc.cuboid(P.box.x, P.box.y, P.box.z));
  else for (const verts of collHulls(P)) {
    let cd = RAPIER.ColliderDesc.convexHull(new Float32Array(verts.flatMap(v => [v.x, v.y, v.z])));
    if (!cd) {
      const bb = new THREE.Box3().setFromPoints(verts);
      const s = bb.getSize(new V3()).multiplyScalar(0.5).max(new V3(0.03, 0.03, 0.03)), c = bb.getCenter(new V3());
      cd = RAPIER.ColliderDesc.cuboid(s.x, s.y, s.z).setTranslation(c.x, c.y, c.z);
    }
    descs.push(cd);
  }
  P.colliders = [];
  for (const cd of descs) {
    cd.setFriction(0.8).setRestitution(0.02).setDensity(DENSITY[P.kind] || 1).setCollisionGroups(P.gap ? GR.bodyGap : GR.body);
    // 고정된 것(건물·가로등·나무)과 달리는 차는 큰 힘을 받으면 그때부터 그냥 물리를 따르는 덩어리가 된다
    if (type !== 'dynamic') cd.setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(breakOf(P));
    const col = world.createCollider(cd, body);
    P.colliders.push(col);
    byCollider.set(col.handle, P);
  }
  P.collider = P.colliders[0];
  P.body = body; P.dynamic = type === 'dynamic'; P.kinematic = type === 'kinematic';
  if (linvel) P.prevVel.copy(linvel); else P.prevVel.set(0, 0, 0);
}
// 덩어리가 많은 조각(구겨진 건물은 수백 개)은 이웃한 덩어리끼리 묶어 몸체 수를 줄인다. 보이는 모양과 자르기는 덩어리 그대로
const MAX_COLL = 16;
function collHulls(P) {
  if (P.parts.length <= MAX_COLL) return P.parts.map(pt => pt.hull.verts);
  return P.collHulls ||= clusterParts(P.parts, MAX_COLL).map(g => g.flatMap(pt => pt.hull.verts));
}
// 덩어리들을 중심점 기준으로 반씩 갈라 n묶음으로 나눈다(가까운 것끼리)
function clusterParts(parts, n) {
  const groups = [parts.map(pt => ({ pt, c: hullCentroid(pt.hull) }))];
  while (groups.length < n) {
    groups.sort((a, b) => b.length - a.length);
    const g = groups[0];
    if (g.length < 2) break;
    const s = new THREE.Box3().setFromPoints(g.map(e => e.c)).getSize(new V3());
    const ax = s.x >= s.y && s.x >= s.z ? 'x' : s.y >= s.z ? 'y' : 'z';
    g.sort((a, b) => a.c[ax] - b.c[ax]);
    groups.splice(0, 1, g.slice(0, g.length >> 1), g.slice(g.length >> 1));
  }
  return groups.map(g => g.map(e => e.pt));
}
function setGroups(P, g) { for (const c of P.colliders) c.setCollisionGroups(g); }
// 건물이 떨어져 나가는 순간: 삐걱임, 유리 깨짐, 유리 조각과 돌 부스러기
let lastBreakFx = 0;
function breakFx(P) {
  if (P.kind !== 'bld' || P.vol < 40 || P.busy) return;
  const now = performance.now();
  if (now - lastBreakFx < 250) return;
  lastBreakFx = now;
  const c = P.mesh.position, h = Math.max(4, P.r3 * 0.8);
  sfx.creak(c); sfx.glass(c, 8 + Math.min(14, Math.cbrt(P.vol)));
  const n = Math.min(160, 20 + Math.cbrt(P.vol) * 8);
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, rr = P.r * (0.7 + Math.random() * 0.4);
    const x = c.x + Math.cos(a) * rr, z = c.z + Math.sin(a) * rr, y = c.y + (Math.random() - 0.5) * h;
    (k % 3 ? glassP : debrisP).spawn(x, y, z, Math.cos(a) * (1 + Math.random() * 4), Math.random() * 3, Math.sin(a) * (1 + Math.random() * 4), 1.5 + Math.random() * 2);
  }
}
function makeDynamic(P, linvel, angvel) {
  markBroken(P.orig);
  if (!P.dynamic) {
    tell({ t: 'dyn', id: P.id, v: linvel ? arr(linvel) : null });
    if (P.car) { if (!linvel) linvel = P.car.vel.clone(); P.car.dead = true; }
    attachBody(P, 'dynamic', linvel, angvel);
    breakFx(P);
    return;
  }
  if (linvel) P.body.setLinvel({ x: linvel.x, y: linvel.y, z: linvel.z }, true);
  if (angvel) P.body.setAngvel({ x: angvel.x, y: angvel.y, z: angvel.z }, true);
  P.body.wakeUp();
}
function removePiece(P, quiet) {
  const i = pieces.indexOf(P);
  if (i < 0) return;
  pieces.splice(i, 1); byId.delete(P.id);
  if (!quiet) tell({ t: 'rm', id: P.id });
  for (const c of P.colliders) byCollider.delete(c.handle);
  world.removeRigidBody(P.body);
  scene.remove(P.mesh);
  P.mesh.geometry.dispose();
  for (const ch of P.mesh.children) ch.geometry?.dispose();
  if (P.car) P.car.dead = true;
  meshesDirty = true;
}
// 버스 안에서는 내 버스를 겨누지 않는다(창밖으로 마법)
function aimMeshes() { const b = viewBus(); return b ? getMeshes().filter(m => m !== b.P.mesh) : getMeshes(); }
function getMeshes() {
  if (meshesDirty) { pieceMeshes = pieces.map(p => p.mesh); pieceMeshes.push(...groundMeshes); meshesDirty = false; }
  return pieceMeshes;
}

// 나뉜 덩어리 묶음들(원래 조각의 좌표계)로 새 조각들을 만든다. 속도는 원래 조각에서 물려받는다.
// 땅에 박혀 있던 것(건물·가로등·나무)은 땅에 닿은 묶음이 너무 가늘지 않으면 그대로 서 있는다.
function respawn(P, comps, cuts) {
  const wasDynamic = P.dynamic, wasKin = P.kinematic;
  const lv = wasDynamic ? new V3().copy(P.body.linvel()) : P.car ? P.car.vel.clone() : new V3();
  const av = wasDynamic ? new V3().copy(P.body.angvel()) : new V3();
  const com = wasDynamic ? new V3().copy(P.body.translation()) : P.mesh.position.clone();
  const pos0 = P.mesh.position.clone(), q = P.mesh.quaternion.clone();
  removePiece(P);
  markBroken(P.orig);
  const anchored = !wasDynamic && !wasKin;
  const minVol = P.kind === 'bld' ? 0.3 : 0.002;
  const made = [];
  for (const parts of comps) {
    let vol = 0;
    const c = new V3();
    for (const pt of parts) { const cc = hullCentroid(pt.hull), v = hullVolume(pt.hull, cc); vol += v; c.addScaledVector(cc, v); }
    if (vol < minVol) continue;
    c.divideScalar(vol);
    const shifted = parts.map(pt => ({ hull: shiftHull(cloneHull(pt.hull), c), side: pt.side, top: pt.top, uv: pt.uv, cut: pt.cut }));
    const pos = c.clone().applyQuaternion(q).add(pos0);
    let dyn = true, tilt = null;
    if (anchored) {
      const wpts = shifted.flatMap(pt => pt.hull.verts).map(v => v.clone().applyQuaternion(q).add(pos));
      const minY = Math.min(...wpts.map(p => p.y)), maxY = Math.max(...wpts.map(p => p.y));
      if (minY < P.baseY + 0.3) {
        const base = wpts.filter(p => p.y < minY + 0.4);
        const bx = Math.max(...base.map(p => p.x)) - Math.min(...base.map(p => p.x));
        const bz = Math.max(...base.map(p => p.z)) - Math.min(...base.map(p => p.z));
        const slender = (maxY - minY) / Math.max(0.1, Math.min(bx, bz));
        if (slender <= (P.kind === 'bld' ? 7 : 12)) dyn = false;
        else tilt = new V3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(0.06);
      }
    }
    const r = pos.clone().sub(com);
    made.push(createPiece({ parts: shifted, off: P.off.clone().add(c), cuts, pal: P.pal, orig: P.orig, baseY: P.baseY, mats: P.mats, cutIdx: P.cutIdx, kind: P.kind, breakForce: P.breakForce, uvMap: P.uvMap,
      pos, rot: q, dynamic: dyn, linvel: dyn ? lv.clone().add(av.clone().cross(r)) : null, angvel: dyn ? (tilt || av.clone()) : null }));
  }
  return made;
}

// 조각을 임의의 평면으로 둘로 나눈다. 나뉜 조각은 각자 물리를 따른다.
function splitPiece(P, nW, pW) {
  P.mesh.updateMatrixWorld();
  const inv = P.mesh.matrixWorld.clone().invert();
  const pL = pW.clone().applyMatrix4(inv), nL = nW.clone().transformDirection(inv);
  const all = P.hull.verts.map(v => v.clone().sub(pL).dot(nL));
  if (all.every(x => x > -0.3) || all.every(x => x < 0.3)) return false;
  const pos = [], neg = [];
  for (const part of P.parts) {
    const d = part.hull.verts.map(v => v.clone().sub(pL).dot(nL));
    if (d.every(x => x >= -1e-4)) { pos.push(part); continue; }
    if (d.every(x => x <= 1e-4)) { neg.push(part); continue; }
    const [a, b] = cutPoints(part.hull.verts, nL, pL);
    const ha = hullOf(a), hb = hullOf(b);
    if (ha) pos.push({ ...part, hull: ha });
    if (hb) neg.push({ ...part, hull: hb });
  }
  if (!pos.length || !neg.length) return false;
  respawn(P, [...components(pos), ...components(neg)], P.cuts.concat([{ n: nL.clone(), p: pL.clone().add(P.off) }]));
  return true;
}

// ---------- 절단: 선과 겹치는 것은 지운다 ----------
// 손가락이 그린 선(화면 위 꺾은선)에 굵기를 주고, 눈에서 그 띠를 지나는 모든 것을 거리와 상관없이 도려낸다.
// 띠가 건물을 다 가로지르면 둘로 나뉘고, 일부만 지나가면 그만큼 구멍만 뚫린다. 남은 다리가 너무 가늘면 버티지 못한다.
const CUT_PX = 9;
const scrW = () => (actor ? actor.w : innerWidth), scrH = () => (actor ? actor.h : innerHeight);
const ndcToPx = p => ({ x: (p.x + 1) / 2 * scrW(), y: (1 - p.y) / 2 * scrH() });
const pxToNdc = p => ({ x: p.x / scrW() * 2 - 1, y: 1 - p.y / scrH() * 2 });
function simplifyPath(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop();
    const a = pts[i], b = pts[j], L = Math.hypot(b.x - a.x, b.y - a.y) || 1e-6;
    let md = 0, mk = -1;
    for (let k = i + 1; k < j; k++) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[k].y) - (a.x - pts[k].x) * (b.y - a.y)) / L;
      if (d > md) { md = d; mk = k; }
    }
    if (md > eps) { keep[mk] = 1; stack.push([i, mk], [mk, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
function swathsOf(pathNdc) {
  camera.updateMatrixWorld();
  const E = camera.position.clone();
  const px = simplifyPath(pathNdc.map(ndcToPx), 2).slice(0, 60);
  const h = CUT_PX / 2, out = [];
  const ray = p => rayDir(pxToNdc(p));
  for (let i = 0; i < px.length - 1; i++) {
    const A = px[i], B = px[i + 1], L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 0.5) continue;
    const u = { x: (B.x - A.x) / L, y: (B.y - A.y) / L }, v = { x: -u.y, y: u.x };
    const a = { x: A.x - u.x * h, y: A.y - u.y * h }, b = { x: B.x + u.x * h, y: B.y + u.y * h };
    const c1 = ray({ x: a.x + v.x * h, y: a.y + v.y * h }), c2 = ray({ x: b.x + v.x * h, y: b.y + v.y * h });
    const c3 = ray({ x: b.x - v.x * h, y: b.y - v.y * h }), c4 = ray({ x: a.x - v.x * h, y: a.y - v.y * h });
    const mid = ray({ x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 });
    // 옆 두 면을 먼저, 끝 두 면을 나중에 (그래야 칼날 밖 덩어리가 깔끔하게 위/아래로 나뉜다)
    const planes = [[c1, c2], [c3, c4], [c4, c1], [c2, c3]].map(([p, q]) => {
      const n = new V3().crossVectors(p, q).normalize();
      if (n.dot(mid) > 0) n.negate();
      return { n, d: n.dot(E) };
    });
    out.push({ planes, A, B });
  }
  return { E, swaths: out, px };
}
function carvePart(K, sw) {
  const vs = K.hull.verts;
  for (const pl of sw.planes) if (vs.every(v => pl.n.dot(v) - pl.d > -1e-4)) return null;
  let rest = vs;
  const out = [], bridges = [];
  for (let i = 0; i < 4; i++) {
    const pl = sw.planes[i];
    const [outside, inside] = cutPoints(rest, pl.n, pl.n.clone().multiplyScalar(pl.d));
    const ho = outside.length >= 4 ? hullOf(outside) : null;
    if (ho) {
      const v = hullVolume(ho, hullCentroid(ho));
      if (v > 1e-3) { const part = { ...K, hull: ho }; out.push(part); if (i >= 2) bridges.push([part, v]); }
    }
    const hi = inside.length >= 4 ? hullOf(inside) : null;
    rest = hi ? hi.verts : [];
    if (!rest.length) break;
  }
  const hr = rest.length >= 4 ? hullOf(rest) : null;
  const removed = hr ? hullVolume(hr, hullCentroid(hr)) : 0;
  if (removed < 1e-3) return null;
  const bv = bridges.reduce((a, [, v]) => a + v, 0);
  if (bridges.length && bv < 0.4 * (bv + removed)) bridges.forEach(([p]) => (p.weak = true));
  return { parts: out, removed, center: hullCentroid(hr) };
}
const SEE_GROUPS = grp(G.PLAYER, G.GROUND | G.LIP | G.BODY);   // 눈에 보이는지 검사: 땅·턱·물체가 시선을 막는다
function carve(pathNdc) {
  // 선과 "내 눈에 보이는 부분"이 겹치는 것만 지운다. 건물 뒤에 가려 안 보이는 것은 건드리지 않는다.
  camera.updateMatrixWorld();
  const E = camera.position.clone();
  const res = { hit: 0, parts: 0 };
  // 1) 선을 따라 3px마다 시선을 쏘아, 그 자리에서 가장 앞에 보이는 물체를 찾는다
  const src = pathNdc.map(ndcToPx), samp = [];
  for (let i = 0; i < src.length - 1; i++) {
    const A = src[i], B = src[i + 1], n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.y - A.y) / 3));
    for (let k = 0; k < n; k++) samp.push({ x: A.x + (B.x - A.x) * k / n, y: A.y + (B.y - A.y) * k / n });
  }
  if (src.length) samp.push(src[src.length - 1]);
  if (samp.length < 2) return res;
  const who = samp.map(sp => {
    const hit = world.castRay(new RAPIER.Ray(E, rayDir(pxToNdc(sp))), 3000, true, undefined, SEE_GROUPS, undefined, viewBus()?.P.body);
    if (!hit) return null;
    const hd = hit.collider.handle;
    return byCollider.get(hd) || lampByCollider.get(hd) || null;
  });
  // 보이던 가로등은 (시선 검사가 다 끝난 뒤) 진짜 물체로 깨운다
  for (let i = 0; i < who.length; i++) if (who[i] && !who[i].mesh) who[i] = promoteLamp(who[i]);
  // 2) 물체마다 "그 물체가 보였던 구간"만 칼날로 만든다(구간 양끝은 한 칸씩 늘려 가장자리까지 깔끔하게)
  const spans = new Map();
  for (let i = 0; i < who.length; i++) {
    const P = who[i];
    if (!P || P.busy) continue;
    let list = spans.get(P);
    if (!list) spans.set(P, list = []);
    const last = list[list.length - 1];
    if (last && i - last[1] <= 2) last[1] = i; else list.push([i, i]);
  }
  for (const [P, list] of spans) {
    if (!pieces.includes(P)) continue;
    const swaths = [];
    for (const [a, b] of list) {
      const sub = samp.slice(Math.max(0, a - 1), Math.min(samp.length, b + 2));
      if (sub.length >= 2) swaths.push(...swathsOf(sub.map(pxToNdc)).swaths);
    }
    if (!swaths.length) continue;
    P.mesh.updateMatrixWorld();
    const M = P.mesh.matrixWorld;
    let parts = P.parts.map(pt => ({ ...pt, hull: hullApply(pt.hull, M), weak: false }));
    let changed = false, removed = 0;
    const used = new Set();
    for (const sw of swaths) {
      const next = [];
      for (const K of parts) {
        const r = carvePart(K, sw);
        if (!r) { next.push(K); continue; }
        changed = true; used.add(sw); removed += r.removed;
        next.push(...r.parts);
        if (Math.random() < 0.7) share('dust', r.center.x, r.center.y - 1, r.center.z, Math.min(10, 2 + Math.ceil(r.removed / 6)), 2);
      }
      parts = next;
    }
    if (!changed) continue;
    const inv = M.clone().invert();
    const local = parts.map(pt => ({ ...pt, hull: hullApply(pt.hull, inv) }));
    const pL = E.clone().applyMatrix4(inv).add(P.off);
    const cuts = P.cuts.slice();
    for (const sw of used) for (const pl of sw.planes) cuts.push({ n: pl.n.clone().transformDirection(inv), p: pL.clone() });
    respawn(P, components(local), cuts);
    res.hit++;
    if (P.kind === 'bld') shakeAll(Math.min(0.6, removed / 400), P.mesh.position);
  }
  return res;
}

// ---------- 섬: 해안선·언덕·길·구획은 city.js가 시드로 정한다. 그 밖은 바다(빠지면 죽는다) ----------
const plan = makeCity(seed);
const { groundH, onIsland } = plan;
const busPlan = planBuses(plan, mulberry32(seed + 41));
const SEA_Y = -2.6, ISLE_N = 192;
const GROUND_ONLY = grp(G.PLAYER, G.GROUND);
// 그 자리의 실제 바닥(연석·축대 포함) 높이
function surfaceY(x, z) {
  const hit = world.castRay(new RAPIER.Ray({ x, y: 150, z }, { x: 0, y: -1, z: 0 }), 200, true, undefined, GROUND_ONLY);
  return hit ? 150 - (hit.timeOfImpact ?? hit.toi) : groundH(x, z);
}
// 손이 가리킨 땅은 화면용 삼각형 대신 물리 바닥에 물어본다(훨씬 빠르다)
const groundMeshes = [new THREE.Object3D()];
groundMeshes[0].raycast = (rc, out) => {
  const o = rc.ray.origin, d = rc.ray.direction;
  const hit = world.castRay(new RAPIER.Ray(o, d), 3000, true, undefined, GROUND_ONLY);
  if (!hit) return;
  const t = hit.timeOfImpact ?? hit.toi;
  out.push({ distance: t, point: o.clone().addScaledVector(d, t), object: groundMeshes[0] });
};
function groundNormal(x, z, out = new V3()) { return out.set(groundH(x - 2, z) - groundH(x + 2, z), 4, groundH(x, z - 2) - groundH(x, z + 2)).normalize(); }
// 같은 재질끼리 한 덩어리로 모으는 그릇
function bag() {
  const pos = [], nor = [], uv = [], n = new V3();
  return {
    vert(x, y, z, nx, ny, nz, u, v) { pos.push(x, y, z); nor.push(nx, ny, nz); uv.push(u, v); },
    // 땅 위에 덮는 삼각형: 잘게 나눠 땅의 굴곡을 따라가게 한다. 가장 긴 변부터 반으로 나누므로 옆 삼각형과 틈이 없다.
    drape(a, b, c, lift, s) {
      const ab = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2, bc = (b[0] - c[0]) ** 2 + (b[1] - c[1]) ** 2, ca = (c[0] - a[0]) ** 2 + (c[1] - a[1]) ** 2;
      const m = Math.max(ab, bc, ca);
      if (m > 20) {
        if (m === ab) { const q = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; this.drape(a, q, c, lift, s); this.drape(q, b, c, lift, s); }
        else if (m === bc) { const q = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2]; this.drape(a, b, q, lift, s); this.drape(a, q, c, lift, s); }
        else { const q = [(c[0] + a[0]) / 2, (c[1] + a[1]) / 2]; this.drape(a, b, q, lift, s); this.drape(q, b, c, lift, s); }
        return;
      }
      const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      for (const [x, z] of up > 0 ? [a, b, c] : [a, c, b]) { groundNormal(x, z, n); this.vert(x, groundH(x, z) + lift, z, n.x, n.y, n.z, x / s, z / s); }
    },
    area(outer, holes, lift, s) {
      const v2 = p => p.map(q => new THREE.Vector2(q[0], q[1])), all = [outer, ...holes].flat();
      for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v2(outer), holes.map(v2))) this.drape(all[i], all[j], all[k], lift, s);
    },
    // 길 위 띠(차선, 횡단보도)
    ribbon(p, w, lift) {
      const l = offsetPoly(p, -w / 2), r = offsetPoly(p, w / 2);
      for (let i = 1; i < p.length; i++) { this.drape(l[i - 1], r[i - 1], l[i], lift, 1); this.drape(r[i - 1], r[i], l[i], lift, 1); }
    },
    quad(a, b, c, d, n, uvs) { for (const i of [0, 1, 2, 0, 2, 3]) { const p = [a, b, c, d][i]; this.vert(p[0], p[1], p[2], n[0], n[1], n[2], uvs[i][0], uvs[i][1]); } },
    mesh(mat) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      scene.add(m);
      return m;
    },
  };
}
{
  // 땅 그물을 해안선에 맞춰 잘라 내고, 잘린 자리에는 방파제 벽을 세운다. 물리 바닥도 같은 삼각형을 쓴다.
  const { N, W, O, hgt, lift } = plan.grid;
  const land = bag(), wall = bag(), pv = [], pi = [];
  const P = [];
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const x = O + i * CELL, z = O + j * CELL, k = j * W + i;
    P.push({ x, z, y: hgt[k], c: lift[k], f: plan.isleRadius(x, z) - Math.hypot(x, z) });
  }
  const ids = new Map();
  const vid = p => { const k = p.x.toFixed(3) + ',' + p.z.toFixed(3); let i = ids.get(k); if (i === undefined) { i = pv.length / 3; pv.push(p.x, p.y + p.c, p.z); ids.set(k, i); } return i; };
  const n = new V3();
  const tri = (a, b, c) => {
    if (a.f <= 0 && b.f <= 0 && c.f <= 0) return;
    const v = [a, b, c], poly = [], edge = [];
    for (let i = 0; i < 3; i++) {
      const p = v[i], q = v[(i + 1) % 3];
      if (p.f > 0) poly.push(p);
      if ((p.f > 0) !== (q.f > 0)) {
        const [s, e] = p.f > 0 ? [p, q] : [q, p], t = s.f / (s.f - e.f), mix = k => s[k] + (e[k] - s[k]) * t;
        const m = { x: mix('x'), y: mix('y'), z: mix('z'), c: mix('c') };
        poly.push(m); edge.push(m);
      }
    }
    for (let i = 1; i < poly.length - 1; i++) {
      for (const p of [poly[0], poly[i], poly[i + 1]]) { groundNormal(p.x, p.z, n); land.vert(p.x, p.y, p.z, n.x, n.y, n.z, p.x / 9, p.z / 9); }
      const t = [vid(poly[0]), vid(poly[i]), vid(poly[i + 1])];
      if (t[0] !== t[1] && t[1] !== t[2] && t[2] !== t[0]) pi.push(...t);
    }
    if (edge.length === 2) {
      const [p, q] = edge, L = Math.hypot(p.x - q.x, p.z - q.z), y1 = SEA_Y - 2, r = Math.hypot(p.x, p.z) || 1;
      if (L < 1e-3) return;
      const u0 = Math.atan2(p.z, p.x) * 78, u1 = u0 + Math.sign(p.x * q.z - p.z * q.x) * L / 4;
      wall.quad([p.x, p.y + CURB, p.z], [p.x, y1, p.z], [q.x, y1, q.z], [q.x, q.y + CURB, q.z], [p.x / r, 0, p.z / r], [[u0, p.y / 4], [u0, y1 / 4], [u1, y1 / 4], [u1, q.y / 4]]);
    }
  };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = P[j * W + i], b = P[j * W + i + 1], c = P[(j + 1) * W + i], d = P[(j + 1) * W + i + 1];
    tri(a, c, b); tri(b, c, d);
  }
  land.mesh(new THREE.MeshStandardMaterial({ map: kit.tex.asphalt, color: 0xbdbdbd, roughness: 0.95 }));
  wall.mesh(new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0x8f8a82, roughness: 1, side: THREE.DoubleSide }));
  const flags = RAPIER.TriMeshFlags ? RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES : undefined;
  world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(pv), new Uint32Array(pi), flags).setCollisionGroups(GR.ground).setFriction(0.9), groundBody);
  // 빠른 파편이 얇은 땅을 뚫고 나가지 않도록, 조금 낮게 두꺼운 받침을 깐다
  const B = 3;
  for (let j = 0; j + B < W; j += B) for (let i = 0; i + B < W; i += B) {
    let low = Infinity, f = Infinity;
    for (let v = 0; v <= B; v++) for (let u = 0; u <= B; u++) { const p = P[(j + v) * W + i + u]; low = Math.min(low, p.y); f = Math.min(f, p.f); }
    if (f < 0.5) continue;
    const h = B * CELL / 2;
    world.createCollider(RAPIER.ColliderDesc.cuboid(h, 4, h).setTranslation(O + i * CELL + h, low - 4.6, O + j * CELL + h).setCollisionGroups(GR.ground).setFriction(0.9), groundBody);
  }
}
// 바다: 잔물결(노멀맵)이 흘러가고, 해가 반짝인다
const seaNormal = (() => {
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S);
  const hgt = new Float32Array(S * S), r = mulberry32(seed + 11);
  const waves = Array.from({ length: 14 }, () => [Math.floor(r() * 8) - 4 || 1, Math.floor(r() * 8) - 4 || 2, r() * 6.28, 0.3 + r()]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let h = 0;
    for (const [kx, ky, ph, a] of waves) h += a * Math.sin((kx * x + ky * y) / S * Math.PI * 2 + ph);
    hgt[y * S + x] = h;
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = hgt[y * S + (x + 1) % S] - hgt[y * S + (x - 1 + S) % S], dy = hgt[((y + 1) % S) * S + x] - hgt[((y - 1 + S) % S) * S + x];
    const n = new V3(-dx * 0.6, -dy * 0.6, 1).normalize(), k = (y * S + x) * 4;
    img.data[k] = (n.x * 0.5 + 0.5) * 255; img.data[k + 1] = (n.y * 0.5 + 0.5) * 255; img.data[k + 2] = (n.z * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(160, 160);
  return t;
})();
const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x2b6a80, roughness: 0.12, metalness: 0.1, normalMap: seaNormal, normalScale: new THREE.Vector2(0.55, 0.55) }));
sea.rotation.x = -Math.PI / 2;
sea.position.y = SEA_Y;
scene.add(sea);

// ---------- 가로등: 평소엔 한꺼번에 그리고, 무언가 닿거나 마법이 닿는 순간 진짜 물체가 된다 ----------
const lamps = [], lampByCollider = new Map();
const lampInst = {};
const poleMat = new THREE.MeshStandardMaterial({ color: 0x3c4146, roughness: 0.55, metalness: 0.4 });
const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd98a, emissiveIntensity: 0.8 });
const metalCut = new THREE.MeshStandardMaterial({ color: 0xa7abb0, roughness: 0.4, metalness: 0.5 });
const lampMats = [poleMat, lampMat, metalCut];
function boxHull(x0, y0, z0, x1, y1, z1) {
  const pts = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) pts.push(new V3(x, y, z));
  return hullOf(pts);
}
function prismHull(r0, r1, h, n, y0 = 0) {
  const pts = [];
  for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; pts.push(new V3(Math.cos(a) * r0, y0, Math.sin(a) * r0), new V3(Math.cos(a) * r1, y0 + h, Math.sin(a) * r1)); }
  return hullOf(pts);
}
const LAMP_PARTS = [
  { hull: prismHull(0.14, 0.09, 7.05, 8), side: 0, top: 0, uv: 'obj' },
  { hull: boxHull(-0.05, 6.85, -0.05, 1.65, 6.95, 0.05), side: 0, top: 0, uv: 'obj' },
  { hull: boxHull(1.15, 6.72, -0.16, 1.85, 6.88, 0.16), side: 1, top: 1, uv: 'obj' },
];
// 덩어리들을 무게중심 기준으로 옮긴다
function centerParts(parts) {
  let vol = 0;
  const c = new V3();
  for (const pt of parts) { const cc = hullCentroid(pt.hull), v = hullVolume(pt.hull, cc); vol += v; c.addScaledVector(cc, v); }
  c.divideScalar(vol || 1);
  return { parts: parts.map(pt => ({ ...pt, hull: shiftHull(cloneHull(pt.hull), c) })), c };
}
const lampBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
const lampCollider = L => world.createCollider(RAPIER.ColliderDesc.cuboid(0.15, 3.6, 0.15).setTranslation(L.x, L.y + 3.6, L.z).setCollisionGroups(GR.body)
  .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(9.81 * 250), lampBody);
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
function promoteLamp(L) {
  if (L.P) return L.P;
  tell({ t: 'lamp', i: L.i });
  lampByCollider.delete(L.collider.handle);
  world.removeCollider(L.collider, true);
  for (const m of [lampInst.poles, lampInst.arms, lampInst.heads]) { m.setMatrixAt(L.i, ZERO_M); m.instanceMatrix.needsUpdate = true; }
  const rot = new THREE.Quaternion().setFromAxisAngle(UP, -Math.atan2(L.dz, L.dx));
  const { parts, c } = centerParts(LAMP_PARTS);
  L.P = createPiece({ id: LAMP_ID + L.i, quiet: true, parts, off: c.clone(), cuts: [], mats: lampMats, cutIdx: 2, kind: 'lamp', baseY: L.y, pos: new V3(L.x, L.y, L.z).add(c.clone().applyQuaternion(rot)), rot, breakForce: 9.81 * 250 });
  return L.P;
}
function promoteNear(C, R) { for (const L of lamps) if (!L.P && Math.hypot(L.x - C.x, L.z - C.z) < R) promoteLamp(L); }

// ---------- 나무: 줄기 하나에 잎 덩어리 여럿. 베면 베인 대로, 부딪히면 쓰러진다 ----------
const barkMat = new THREE.MeshStandardMaterial({ color: 0x584430, roughness: 1 });
const woodCut = new THREE.MeshStandardMaterial({ color: 0xc8a57a, roughness: 0.9 });
const treeMatSets = [0x3e6a34, 0x4b783a, 0x35592f, 0x5a7d3b, 0x6b7f3a].map(c => [barkMat, new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }), woodCut,
  new THREE.MeshStandardMaterial({ color: new THREE.Color(c).offsetHSL(0.01, 0.05, 0.1), roughness: 1 })]);   // 마지막: 잎 덩어리 단면(초록)
const ICO = (() => { const g = new THREE.IcosahedronGeometry(1, 1), p = g.attributes.position, out = []; for (let i = 0; i < p.count; i++) out.push(new V3(p.getX(i), p.getY(i), p.getZ(i))); return out; })();
function blobHull(cx, cy, cz, R, r) {
  return hullOf(ICO.map(v => new V3(cx + v.x * R * (0.82 + 0.3 * r()), cy + v.y * R * 0.78 * (0.85 + 0.3 * r()), cz + v.z * R * (0.82 + 0.3 * r()))));
}
function makeTree(x, z, r, y0 = BASE_Y) {
  const H = 2.3 + r() * 1.7, R = 1.5 + r() * 0.9;
  const parts = [{ hull: prismHull(0.24 + r() * 0.06, 0.12, H + 1.3, 7), side: 0, top: 0, uv: 'obj' },
    { hull: blobHull(0, H + 1.0, 0, R, r), side: 1, top: 1, uv: 'obj', cut: 3 }];
  const n = 2 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) {
    const a = r() * 6.283, d = R * (0.45 + r() * 0.35);
    parts.push({ hull: blobHull(Math.cos(a) * d, H + 0.7 + r() * R * 0.9, Math.sin(a) * d, R * (0.55 + r() * 0.3), r), side: 1, top: 1, uv: 'obj', cut: 3 });
  }
  const cp = centerParts(parts);
  const rot = new THREE.Quaternion().setFromAxisAngle(UP, r() * 6.283);
  return createPiece({ parts: cp.parts, off: cp.c.clone(), cuts: [], mats: treeMatSets[Math.floor(r() * treeMatSets.length)], cutIdx: 2, kind: 'tree', baseY: y0,
    pos: new V3(x, y0, z).add(cp.c.clone().applyQuaternion(rot)), rot, breakForce: 9.81 * 400 });
}

{
  const walkMat = new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0xd2cdc4, roughness: 0.95 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0x77746e, roughness: 1, side: THREE.DoubleSide });
  const lotMat = new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0xb0aca4, roughness: 1 });
  const parkMat = new THREE.MeshStandardMaterial({ color: 0x55744a, roughness: 1 });
  const promMat = new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0xe8dfcf, roughness: 0.95 });
  const plinthMat = new THREE.MeshStandardMaterial({ map: kit.tex.concrete, color: 0x9d978c, roughness: 1 });
  const walk = bag(), curb = bag(), lot = bag(), parks = bag(), prom = bag(), plinth = bag();
  const propBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const lampSpots = [], treeRand = mulberry32(seed + 31), prand = mulberry32(seed + 9);
  const placed = { Prop_Bollard: [], Prop_Planter_Single: [], Prop_ManholeCover: [], Prop_Drain: [] };
  let orig = 0;
  // 연석: 둘레를 따라 도는 낮은 벽. sign은 바깥쪽 방향
  function curbAround(poly, sign) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 3));
      if (L < 1e-6) continue;
      const nx = (b[1] - a[1]) / L * sign, nz = -(b[0] - a[0]) / L * sign;
      for (let k = 0; k < n; k++) {
        const x0 = a[0] + (b[0] - a[0]) * k / n, z0 = a[1] + (b[1] - a[1]) * k / n, x1 = a[0] + (b[0] - a[0]) * (k + 1) / n, z1 = a[1] + (b[1] - a[1]) * (k + 1) / n;
        const y0 = groundH(x0, z0), y1 = groundH(x1, z1);
        curb.quad([x0, y0 + CURB, z0], [x0, y0 - 0.15, z0], [x1, y1 - 0.15, z1], [x1, y1 + CURB, z1], [nx, 0, nz], [[0, 0], [0, 0], [0, 0], [0, 0]]);
      }
    }
  }
  // 축대: 비탈에 선 건물의 평평한 기초. 건물이 사라져도 남는다.
  function addPlinth(B) {
    const c = Math.cos(B.a), s = Math.sin(B.a), w = B.w / 2 + 0.3, d = B.d / 2 + 0.3, y0 = B.low - 0.6, y1 = B.floor;
    const at = (p, q) => [B.x + p * c - q * s, B.z + p * s + q * c];
    const k = [at(-w, -d), at(w, -d), at(w, d), at(-w, d)];
    for (let i = 0; i < 4; i++) {
      const a = k[i], b = k[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      plinth.quad([a[0], y0, a[1]], [a[0], y1, a[1]], [b[0], y1, b[1]], [b[0], y0, b[1]], [(b[1] - a[1]) / L, 0, -(b[0] - a[0]) / L], [[0, y0 / 4], [0, y1 / 4], [L / 4, y1 / 4], [L / 4, y0 / 4]]);
    }
    plinth.quad([k[0][0], y1, k[0][1]], [k[3][0], y1, k[3][1]], [k[2][0], y1, k[2][1]], [k[1][0], y1, k[1][1]], [0, 1, 0], [[0, 0], [0, d / 2], [w / 2, d / 2], [w / 2, 0]]);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, -B.a);
    world.createCollider(RAPIER.ColliderDesc.cuboid(w, (y1 - y0) / 2, d).setTranslation(B.x, (y0 + y1) / 2, B.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(GR.ground).setFriction(0.9), groundBody);
  }
  for (const b of plan.blocks) {
    curbAround(b.curb, 1);
    walk.area(b.curb, b.lot ? [b.lot] : [], CURB, 3);
    if (b.lot) (b.park ? parks : lot).area(b.lot, [], CURB, 7);
    // 가로등(둘레를 따라, 길 쪽으로 팔을 뻗는다)과 배수구
    const ring = b.curb.concat([b.curb[0]]), per = polyLen(ring), nl = Math.max(3, Math.round(per / 16));
    for (let k = 0; k < nl; k++) {
      const s = (k + 0.5) / nl * per, p = pointAt(ring, s), q = pointAt(ring, Math.min(per, s + 0.5)), L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const dx = (q[1] - p[1]) / L, dz = -(q[0] - p[0]) / L;
      const at = [p[0] - dx * 0.9, p[1] - dz * 0.9];
      if (busPlan.clear(at[0], at[1])) lampSpots.push([...at, dx, dz]);   // 정거장 자리는 비운다
      if (k % 2) { const g = pointAt(ring, s - 4); placed.Prop_Drain.push([g[0] + dx * 0.45, g[1] + dz * 0.45, -Math.atan2(-dx, dz)]); }
    }
    if (!b.lot) continue;
    for (const side of b.sides) {
      const L = polyLen(side);
      const on = (s, out) => { const p = pointAt(side, s), q = pointAt(side, Math.min(L, s + 0.5)), o = pointAt(side, Math.min(L, s + 0.5) - 0.5), a = Math.atan2(q[1] - o[1], q[0] - o[0]); return [p[0] + Math.sin(a) * out, p[1] - Math.cos(a) * out, -a]; };
      if (L > 14) for (const s of [1, 2.4]) placed.Prop_Bollard.push(on(s, 2.5), on(L - s, 2.5));
      for (let s = 9; s < L - 8; s += 14) if (prand() < 0.6) placed.Prop_Planter_Single.push(on(s, 0.95));
    }
    if (b.park) {
      const spots = [];
      for (let t = 0, want = Math.min(b.hilltop ? 26 : 18, 4 + b.area / 130); t < 200 && spots.length < want; t++) {
        const x = b.bb[0] + rand() * (b.bb[2] - b.bb[0]), z = b.bb[1] + rand() * (b.bb[3] - b.bb[1]);
        if (!inside(b.lot, x, z) || spots.some(p => Math.hypot(p[0] - x, p[1] - z) < 3.5)) continue;
        spots.push([x, z]);
        makeTree(x, z, treeRand, groundH(x, z) + CURB);
      }
      continue;
    }
    for (const B of b.builds) {
      addPlinth(B);
      let pal = Math.floor(rand() * STYLE_N);
      if (B.floors > 15 && rand() < 0.6) pal = GLASS;
      else if (B.floors <= 15 && pal === GLASS && rand() < 0.7) pal = 0;
      const hx = B.w / 2, hy = B.floors * 1.5, hz = B.d / 2;
      const corners = [];
      for (const a of [-1, 1]) for (const c of [-1, 1]) for (const d of [-1, 1]) corners.push(new V3(a * hx, c * hy, d * hz));
      // off는 건물 기준 좌표: 높이는 1층 바닥이 BASE_Y가 되게 두어 외벽 그림이 층에 맞는다
      createPiece({ hull: hullOf(corners), off: new V3(B.x, BASE_Y + hy, B.z), cuts: [], pal, orig: orig++, pos: new V3(B.x, B.floor + hy, B.z), baseY: B.floor,
        rot: new THREE.Quaternion().setFromAxisAngle(UP, -B.a), box: new V3(hx, hy, hz) });
    }
  }
  // 바닷가 산책로와 나무
  curbAround(plan.promInner, -1);
  prom.area(plan.promOuter, [plan.promInner], CURB, 6);
  for (let i = 0; i < ISLE_N; i += 3) {
    const th = i / ISLE_N * Math.PI * 2, R = plan.ringR(th) + 6 + 28 * (0.4 + treeRand() * 0.2), x = Math.cos(th) * R, z = Math.sin(th) * R;
    if (busPlan.clear(x, z)) makeTree(x, z, treeRand, groundH(x, z) + CURB);
  }
  walk.mesh(walkMat); curb.mesh(curbMat); lot.mesh(lotMat); parks.mesh(parkMat); prom.mesh(promMat);
  plinth.mesh(plinthMat).castShadow = true;
  // 가로등(평소엔 한꺼번에 그리고, 충돌 상자만 따로 둔다)
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new V3(1, 1, 1);
  lampInst.poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.14, 7, 8), poleMat, lampSpots.length);
  lampInst.arms = new THREE.InstancedMesh(new THREE.BoxGeometry(1.7, 0.1, 0.1), poleMat, lampSpots.length);
  lampInst.heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.16, 0.32), lampMat, lampSpots.length);
  lampSpots.forEach(([x, z, dx, dz], i) => {
    const rot = q.setFromAxisAngle(UP, -Math.atan2(dz, dx)), y = groundH(x, z) + CURB;
    lampInst.poles.setMatrixAt(i, mtx.compose(new V3(x, y + 3.5, z), new THREE.Quaternion(), one));
    lampInst.arms.setMatrixAt(i, mtx.compose(new V3(x + dx * 0.8, y + 6.9, z + dz * 0.8), rot, one));
    lampInst.heads.setMatrixAt(i, mtx.compose(new V3(x + dx * 1.5, y + 6.8, z + dz * 1.5), rot, one));
    const L = { i, x, y, z, dx, dz, P: null, collider: null, m: [lampInst.poles, lampInst.arms, lampInst.heads].map(m => { const o = new THREE.Matrix4(); m.getMatrixAt(i, o); return o; }) };
    L.collider = lampCollider(L);
    lamps.push(L);
    lampByCollider.set(L.collider.handle, L);
  });
  for (const m of [lampInst.poles, lampInst.arms, lampInst.heads]) { m.castShadow = true; scene.add(m); }
  // 차선과 횡단보도: 길을 따라 휘고 비탈을 따라 기운다
  const dashes = bag(), stripes = bag();
  for (const e of plan.edges.keys()) {
    const E = plan.edges[e], s1 = E.len - plan.half[e * 2 + 1].trim - 5;
    for (let s = plan.half[e * 2].trim + 5; s + 3 < s1; s += 6) dashes.ribbon(slicePoly(E.pts, s, s + 3), 0.15, 0.02);
    const g = pointAt(E.pts, E.len * (0.3 + prand() * 0.4)), g2 = pointAt(E.pts, E.len * 0.5), k = (prand() < 0.5 ? 1 : -1) * E.w / 4, a = Math.atan2(g2[1] - g[1], g2[0] - g[0]);
    placed.Prop_ManholeCover.push([g[0] - Math.sin(a) * k, g[1] + Math.cos(a) * k, prand() * 6]);
  }
  for (const h of plan.half) {
    const c = slicePoly(h.pts, h.trim + 0.4, h.trim + 3.4);
    for (let o = -h.e.w / 2 + 1.1; o <= h.e.w / 2 - 1; o += 1.2) stripes.ribbon(offsetPoly(c, o), 0.55, 0.02);
  }
  const paint = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  dashes.mesh(paint(0xe8e2c8)); stripes.mesh(paint(0xe9e6dc));
  for (const k of ['Prop_Bollard', 'Prop_Planter_Single']) placed[k] = placed[k].filter(([x, z]) => busPlan.clear(x, z));
  // 키트 소품: 인도 모서리 볼라드, 인도 화분, 차도 맨홀, 연석 배수구
  const liftOf = { Prop_Bollard: CURB, Prop_Planter_Single: CURB, Prop_ManholeCover: 0.015, Prop_Drain: 0.012 };
  const tilt = new THREE.Quaternion();
  for (const [name, list] of Object.entries(placed)) {
    const stand = name === 'Prop_Bollard' || name === 'Prop_Planter_Single';
    for (const part of kit.props[name]) {
      const im = new THREE.InstancedMesh(part.geometry, part.material, list.length);
      list.forEach(([x, z, r], i) => {
        q.setFromAxisAngle(UP, r);
        if (!stand) q.premultiply(tilt.setFromUnitVectors(UP, groundNormal(x, z)));
        im.setMatrixAt(i, mtx.compose(new V3(x, groundH(x, z) + liftOf[name], z), q, one));
      });
      im.castShadow = stand;
      im.receiveShadow = true;
      scene.add(im);
    }
    if (stand) for (const [x, z, r] of list) {
      const [w, h] = name === 'Prop_Bollard' ? [0.12, 0.5] : [0.95, 0.35];
      q.setFromAxisAngle(UP, r);
      world.createCollider(RAPIER.ColliderDesc.cuboid(w, h, w).setTranslation(x, groundH(x, z) + CURB + h, z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(GR.prop), propBody);
    }
  }
}

// ---------- 버스 정거장: 표지판과 쉼터 한 벌이 한 덩어리(베이고 구겨지고 날아간다) ----------
const KFONT = '"IBM Plex Sans KR","Malgun Gothic",sans-serif', hex = c => '#' + c.toString(16).padStart(6, '0');
function label(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map: t });
}
{
  const mats = [new THREE.MeshStandardMaterial({ color: 0x4a5258, roughness: 0.5, metalness: 0.4 }), new THREE.MeshStandardMaterial({ color: 0xa9c4cf, roughness: 0.1, transparent: true, opacity: 0.3, depthWrite: false }),
    metalCut, new THREE.MeshStandardMaterial({ color: 0x8a6443, roughness: 0.9 })];
  const add = (m, ...b) => ({ hull: boxHull(...b), side: m, top: m, uv: 'obj' });
  // x: 버스가 가는 방향, z: 연석에서 인도 안쪽
  const shape = centerParts([add(0, -0.04, 0, 0.46, 0.04, 2.9, 0.54), add(0, -0.45, 2.2, 0.47, 0.45, 2.95, 0.53),
    add(0, -7, 0, 2.82, -6.9, 2.5, 2.92), add(0, -2.1, 0, 2.82, -2, 2.5, 2.92), add(0, -7.2, 2.5, 1.45, -1.8, 2.6, 3), add(1, -6.9, 0.3, 2.85, -2.1, 2.4, 2.89), add(1, -7, 0.3, 1.9, -6.96, 2.4, 2.82),
    add(3, -6.2, 0.45, 2.35, -2.8, 0.53, 2.75), add(0, -6, 0, 2.5, -5.9, 0.45, 2.6), add(0, -3.1, 0, 2.5, -3, 0.45, 2.6)]);
  for (const st of busPlan.stops) {
    const rot = new THREE.Quaternion().setFromAxisAngle(UP, -st.a), c0 = Math.cos(st.a), s0 = Math.sin(st.a);
    // 비탈에서 낮은 쪽 기둥이 뜨지 않게 가장 낮은 발에 맞춘다
    const low = Math.min(...[[-7, 2.9], [-2, 2.9], [0, 0.5]].map(([u, v]) => groundH(st.x + u * c0 - v * s0, st.z + u * s0 + v * c0) + CURB));
    st.P = createPiece({ parts: shape.parts, off: shape.c.clone(), cuts: [], mats, cutIdx: 2, kind: 'stop', baseY: low, pos: new V3(st.x, low, st.z).add(shape.c.clone().applyQuaternion(rot)), rot, breakForce: 9.81 * 900 });
    const cols = st.routes.map(n => busPlan.routes.find(R => R.no === n));
    const sign = label(256, 214, (g, w, h) => {
      g.fillStyle = '#f4f6f4'; g.fillRect(0, 0, w, h); g.fillStyle = hex(cols[0].color); g.fillRect(0, 0, w, 74);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.font = `700 40px ${KFONT}`; g.fillText('버스정류장', w / 2, 39, 236);
      g.fillStyle = '#161a1c'; g.font = `700 44px ${KFONT}`; g.fillText(st.name, w / 2, 112, 240);
      cols.forEach((R, i) => { const x = w / 2 + (i - (cols.length - 1) / 2) * 96; g.fillStyle = hex(R.color); g.fillRect(x - 42, 148, 84, 48); g.fillStyle = '#fff'; g.font = `700 36px ${KFONT}`; g.fillText(R.no, x, 174); });
    });
    const roof = label(512, 64, (g, w, h) => { g.fillStyle = '#23292d'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 42px ${KFONT}`; g.fillText(st.name, w / 2, h / 2 + 3, 480); });
    const stick = (w, h, mat, x, yy, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(x - shape.c.x, yy - shape.c.y, z - shape.c.z); m.rotation.y = ry; st.P.mesh.add(m); };
    stick(0.88, 0.73, sign, 0, 2.575, 0.46, Math.PI); stick(0.88, 0.73, sign, 0, 2.575, 0.54, 0); stick(2.4, 0.3, roof, -4.5, 2.6, 1.44, Math.PI);
  }
}

// ---------- 차: 정해진 길(오른쪽 차선)을 따라 달린다. 물리가 끼어드는 순간부터는 길과 상관없는 그냥 덩어리 ----------
const cars = [];
const carGlass = new THREE.MeshStandardMaterial({ color: 0x1a222a, roughness: 0.12, metalness: 0.4 });
const carTire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
const carCut = new THREE.MeshStandardMaterial({ color: 0x8d9196, roughness: 0.5, metalness: 0.3 });
const carHead = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff1cc, emissiveIntensity: 0.5 });
const carTail = new THREE.MeshStandardMaterial({ color: 0x5a0b0b, emissive: 0x900f0f, emissiveIntensity: 0.45 });
const paintMats = [0xe6e6e3, 0xe6e6e3, 0x15171a, 0x15171a, 0x9ea3a8, 0x5d6166, 0x1f3550, 0x7a1c1c, 0xb4a993, 0x2f4a3a]
  .map(c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.3, metalness: 0.2 }));
function wheelHull(cx, cz, R) {
  const pts = [];
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; for (const dz of [-0.12, 0.12]) pts.push(new V3(cx + Math.cos(a) * R, R + Math.sin(a) * R, cz + dz)); }
  return hullOf(pts);
}
function carParts(suv) {
  const lift = suv ? 0.08 : 0, R = suv ? 0.38 : 0.33;
  const body = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) body.push(new V3(sx * 2.15, 0.3 + lift, sz * 0.88), new V3(sx * 2.25, 0.62 + lift, sz * 0.87), new V3(sx * 2.08, 0.98 + lift, sz * 0.84));
  const yb = 0.98 + lift, yt = (suv ? 1.68 : 1.46) + lift;
  const cab = suv ? [[-2.0, 1.05], [-1.9, 0.6]] : [[-1.35, 1.0], [-0.95, 0.55]];
  const cabin = [];
  for (const sz of [-1, 1]) cabin.push(new V3(cab[0][0], yb, sz * 0.8), new V3(cab[0][1], yb, sz * 0.8), new V3(cab[1][0], yt, sz * 0.7), new V3(cab[1][1], yt, sz * 0.7));
  const parts = [{ hull: hullOf(body), side: 0, top: 0, uv: 'obj' }, { hull: hullOf(cabin), side: 1, top: 0, uv: 'obj' }];
  for (const wx of [-1.38, 1.38]) for (const wz of [-0.8, 0.8]) parts.push({ hull: wheelHull(wx, wz, R), side: 2, top: 2, uv: 'obj' });
  for (const sz of [-1, 1]) {
    parts.push({ hull: boxHull(2.15, 0.6 + lift, sz > 0 ? 0.5 : -0.8, 2.27, 0.74 + lift, sz > 0 ? 0.8 : -0.5), side: 4, top: 4, uv: 'obj' });
    parts.push({ hull: boxHull(-2.27, 0.62 + lift, sz > 0 ? 0.55 : -0.82, -2.15, 0.76 + lift, sz > 0 ? 0.82 : -0.55), side: 5, top: 5, uv: 'obj' });
  }
  return parts;
}
const CAR_SHAPES = [carParts(false), carParts(true)].map(centerParts);
const rightOf = d => new V3(-d.z, 0, d.x);
// 구간마다 오른쪽 차선의 길(교차로에서 물러난 만큼 양끝을 뺀다)
const laneCache = new Map();
function laneOf(h) {
  let p = laneCache.get(h.i);
  if (!p) {
    const o = offsetPoly(h.pts, h.e.w / 4);
    p = slicePoly(o, h.trim, polyLen(o) - plan.half[h.i ^ 1].trim).map(([x, z]) => new V3(x, 0, z));
    laneCache.set(h.i, p);
  }
  return p;
}
const dirAt = (a, b) => b.clone().sub(a).normalize();
let carRand = mulberry32(seed + 21);
// 지금 향하는 교차로에서 다음 길을 고르고, 회전 곡선과 다음 차선을 이어 붙인다
function extendPath(car) {
  const lane = laneOf(car.h), pin = lane[lane.length - 1], d1 = dirAt(lane[lane.length - 2], pin);
  const all = plan.nodes[car.h.to].out.map(i => plan.half[i]);
  const opts = all.length > 1 ? all.filter(h => h.i !== (car.h.i ^ 1)) : all;
  // 출동 트럭: 갈림길마다 목표에 가까워지는 길을 고른다(가끔 다른 길로 빠져 막다른 곳을 벗어난다)
  if (car.goal && carRand() > 0.12) {
    const g = car.goal(), far = h => { const p = laneOf(h); return p[p.length - 1].distanceTo(g); };
    opts.sort((a, b) => far(a) - far(b));
    opts.length = 1;
  }
  const w = opts.map(h => { const p = laneOf(h); return dirAt(p[0], p[1]).dot(d1) > 0.8 ? 2.2 : 1; });                      // 직진을 조금 더 자주
  let pick = carRand() * w.reduce((a, b) => a + b, 0), h2 = opts[0];
  for (let k = 0; k < opts.length; k++) { pick -= w[k]; if (pick <= 0) { h2 = opts[k]; break; } }
  const next = laneOf(h2), pout = next[0], d2 = dirAt(pout, next[1]);
  // 회전 곡선의 꺾이는 점: 두 차선을 늘여 만나는 곳
  const den = d1.x * d2.z - d1.z * d2.x, gap = pout.clone().sub(pin);
  const t1 = Math.abs(den) > 0.25 ? (gap.x * d2.z - gap.z * d2.x) / den : -1;
  const ctrl = t1 > 0 && t1 < gap.length() * 1.2 ? pin.clone().addScaledVector(d1, t1) : pin.clone().lerp(pout, 0.5);
  for (let k = 1; k <= 8; k++) {
    const t = k / 8;
    car.pts.push(pin.clone().multiplyScalar((1 - t) ** 2).addScaledVector(ctrl, 2 * (1 - t) * t).addScaledVector(pout, t * t));
  }
  car.pts.push(...next.slice(1));
  car.h = h2;
}
function pathPoint(car, ahead) {
  let k = car.k, u = car.u + ahead;
  while (k < car.pts.length - 1) {
    const L = car.pts[k].distanceTo(car.pts[k + 1]);
    if (u <= L) return car.pts[k].clone().lerp(car.pts[k + 1], L > 1e-6 ? u / L : 0);
    u -= L; k++;
  }
  return car.pts[car.pts.length - 1].clone();
}
const RAY_GROUPS = grp(G.BODY, G.BODY | G.PLAYER);
function carSees(col) {
  if (col.handle === player.collider.handle || otherCols.has(col.handle)) return true;
  const P = byCollider.get(col.handle);
  return !!P && (P.dynamic || P.kinematic);   // 길 위에 굴러다니는 것, 다른 차, 사람만 신경 쓴다
}
// 비탈에 선 차: 앞뒤 바퀴 높이로 차 높이와 기울기를 정한다
const _p = new THREE.Quaternion(), Z_AXIS = new V3(0, 0, 1);
function carPose(p, fwd, q) {
  const a = groundH(p.x + fwd.x * 1.4, p.z + fwd.z * 1.4), b = groundH(p.x - fwd.x * 1.4, p.z - fwd.z * 1.4);
  q.setFromAxisAngle(UP, Math.atan2(-fwd.z, fwd.x)).multiply(_p.setFromAxisAngle(Z_AXIS, Math.atan2(a - b, 2.8)));
  return (a + b) / 2;
}
function spawnCars(n) {
  const start = player.body.translation();
  let guard = 0;
  while (cars.length < n && guard++ < n * 30) {
    const h = plan.half[Math.floor(carRand() * plan.half.length)], lane = laneOf(h);
    let len = 0; for (let k = 1; k < lane.length; k++) len += lane[k].distanceTo(lane[k - 1]);
    const along = carRand() * Math.max(0, len - 6), path = { pts: lane.slice(), k: 0, u: along };
    const p = pathPoint(path, 0);
    if (Math.hypot(p.x - start.x, p.z - start.z) < 30 || cars.some(c => c.pos.distanceTo(p) < 14) || buses.some(b => Math.hypot(b.o.x - p.x, b.o.z - p.z) < 16)) continue;
    const shape = CAR_SHAPES[carRand() < 0.3 ? 1 : 0];
    const dir = dirAt(p, pathPoint(path, 2)), rot = new THREE.Quaternion(), y = carPose(p, dir, rot);
    const mats = [paintMats[Math.floor(carRand() * paintMats.length)], carGlass, carTire, carCut, carHead, carTail];
    const P = createPiece({ parts: shape.parts, off: shape.c.clone(), cuts: [], mats, cutIdx: 3, kind: 'car', pos: p.clone().setY(y).add(shape.c.clone().applyQuaternion(rot)), rot, kinematic: true, breakForce: 400 });
    const car = { P, c: shape.c.clone(), pts: path.pts, k: 0, u: along, h, dir,
      speed: 0, cruise: 8 + carRand() * 4.5, vel: new V3(), pos: p, free: Infinity, blocked: 0, tick: cars.length, dead: false };
    P.car = car;
    cars.push(car);
  }
}
const _q = new THREE.Quaternion();
function updateCars(dt) {
  if (dt <= 0) return;
  for (let n = cars.length - 1; n >= 0; n--) {
    const car = cars[n], P = car.P;
    if (car.dead || !pieces.includes(P) || P.dynamic) { if (car.drop && !car.parked && pieces.includes(P)) unload(car); cars.splice(n, 1); continue; }
    if (car.parked) continue;
    if (car.drop && arrive(car, dt)) continue;
    while (car.pts.length - car.k < 6) extendPath(car);
    const p = pathPoint(car, 0), ahead = pathPoint(car, 2.5);
    const fwd = ahead.clone().sub(p).setY(0);
    if (fwd.lengthSq() < 1e-6) fwd.copy(car.dir); else fwd.normalize();
    // 앞을 본다: 길을 따라 조금 앞(곡선이면 그 방향)과 똑바로 앞
    if ((car.tick++ & 3) === 0) {
      const look = 6 + car.speed * 1.6, front = p.clone().addScaledVector(fwd, 2.3);
      front.y = groundH(front.x, front.z) + 0.75;
      const chordT = pathPoint(car, 9); chordT.y = groundH(chordT.x, chordT.z) + 0.75;
      const chord = chordT.sub(front), flat = fwd.clone().setY((groundH(front.x + fwd.x * 5, front.z + fwd.z * 5) + 0.75 - front.y) / 5).normalize();
      const cl = chord.length(); chord.normalize();
      let free = Infinity;
      const ignoreCars = car.blocked > 3;
      const pred = col => (ignoreCars && byCollider.get(col.handle)?.kinematic && !byCollider.get(col.handle).car?.route ? false : carSees(col));
      for (const [dir, len] of [[chord, cl], [flat, chord.dot(flat) > 0.985 ? look : 0]]) {
        if (len <= 0) continue;
        for (const lat of [0, 0.8, -0.8]) {
          const o = front.clone().addScaledVector(rightOf(dir), lat);
          const hit = world.castRay(new RAPIER.Ray(o, dir), len, true, undefined, RAY_GROUPS, undefined, P.body, pred);
          if (hit) free = Math.min(free, hit.timeOfImpact ?? hit.toi);
        }
      }
      car.free = free;
    }
    const target = car.free < 3.5 ? 0 : Math.min(car.cruise, (car.free - 3.5) * 1.3);
    car.speed += clamp(target - car.speed, -9 * dt, 2.6 * dt);
    if (car.speed < 0.3 && target === 0) car.blocked += dt; else car.blocked = Math.max(0, car.blocked - dt * 2);
    if (car.blocked > 5) car.blocked = 0;
    car.u += car.speed * dt;
    while (car.k < car.pts.length - 1) {
      const L = car.pts[car.k].distanceTo(car.pts[car.k + 1]);
      if (car.u < L) break;
      car.u -= L; car.k++;
    }
    if (car.k > 24) { car.pts.splice(0, car.k); car.k = 0; }
    const np = pathPoint(car, 0);
    car.pos.copy(np);
    const gy = carPose(np, fwd, _q);
    car.vel.set(1, 0, 0).applyQuaternion(_q).multiplyScalar(car.speed);
    const bp = np.clone().setY(gy).add(car.c.clone().applyQuaternion(_q));
    P.body.setNextKinematicTranslation(bp);
    P.body.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w });
    P.mesh.position.copy(bp); P.mesh.quaternion.copy(_q);
    // 땅이 갈라진 곳에 들어서면 그대로 빠진다
    if (cracks.length && overGap(np.x, np.z, 0.4)) makeDynamic(P, car.vel.clone());
  }
}

// ---------- 시내버스: 정해진 노선을 돌며, 정거장에 사람이 있거나 벨이 눌리면 선다 ----------
const buses = [];
const BUS_FLOOR = 0.5, REAR_AXLE = -3, WHEELBASE = 5.6;
const BUS_DOORS = [[3.35, 4.65], [-0.9, 0.5]];             // 앞문, 뒷문(차 앞쪽이 +x, 오른쪽이 +z)
const busGlass = new THREE.MeshStandardMaterial({ color: 0x9fb8c4, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false });
const busInner = new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.8 });
const busPole = new THREE.MeshStandardMaterial({ color: 0xe2b52c, roughness: 0.4 });
const busSeat = new THREE.MeshStandardMaterial({ color: 0x2f5f9a, roughness: 0.9 });
const busLamp = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4dc, emissiveIntensity: 0.9 });
const busSkin = new THREE.MeshStandardMaterial({ color: 0xd9a884, roughness: 0.9 });
const doorMat = new THREE.MeshStandardMaterial({ color: 0x33424c, roughness: 0.2, metalness: 0.3, transparent: true, opacity: 0.55 });
// 재질 번호: 0 차체 1 유리 2 검정 3 단면 4 전조등 5 후미등 6 내장 7 손잡이 기둥 8 좌석 9 벨 10 실내등 11 살색
function busParts() {
  const out = [], add = (m, ...b) => out.push({ hull: boxHull(...b), side: m, top: m, uv: 'obj' });
  add(6, -5.2, 0.3, -1.22, 5.2, BUS_FLOOR, 1.22);
  add(0, -5.2, 2.75, -1.25, 5.2, 2.98, 1.25);
  add(0, -5.2, 0.3, -1.25, 5.2, 1.3, -1.19); add(1, -5.1, 1.3, -1.24, 5.1, 2.35, -1.21); add(0, -5.2, 2.35, -1.25, 5.2, 2.75, -1.19);
  for (const [a, b] of [[-5.2, -0.9], [0.5, 3.35], [4.65, 5.2]]) { add(0, a, 0.3, 1.19, b, 1.3, 1.25); add(1, a, 1.3, 1.21, b, 2.35, 1.24); }
  add(0, -5.2, 2.35, 1.19, 5.2, 2.75, 1.25);
  for (const x of [-5.16, -3.4, -1.7, 0.9, 3.2, 5.16]) add(2, x - 0.04, 1.3, -1.25, x + 0.04, 2.35, -1.18);
  for (const x of [-5.16, -3.4, -0.94, 0.54, 3.31, 5.16]) add(2, x - 0.04, 1.3, 1.18, x + 0.04, 2.35, 1.25);
  add(0, 5.14, 0.3, -1.19, 5.2, 1.1, 1.19); add(1, 5.15, 1.1, -1.19, 5.18, 2.45, 1.19); add(0, 5.14, 2.45, -1.19, 5.2, 2.75, 1.19);
  add(0, -5.2, 0.3, -1.19, -5.14, 1.5, 1.19); add(1, -5.18, 1.5, -1.19, -5.15, 2.35, 1.19); add(0, -5.2, 2.35, -1.19, -5.14, 2.75, 1.19);
  for (const x of [REAR_AXLE, REAR_AXLE + WHEELBASE]) for (const s of [-1, 1]) {
    const pts = []; for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; for (const z of [0.98, 1.28]) pts.push(new V3(x + Math.cos(a) * 0.47, 0.47 + Math.sin(a) * 0.47, s * z)); }
    out.push({ hull: hullOf(pts), side: 2, top: 2, uv: 'obj' });
    add(6, x - 0.5, BUS_FLOOR, s > 0 ? 0.72 : -1.19, x + 0.5, 0.98, s > 0 ? 1.19 : -0.72);
  }
  for (const s of [-1, 1]) { add(4, 5.2, 0.65, s * 0.9 - 0.2, 5.24, 0.85, s * 0.9 + 0.2); add(5, -5.24, 0.8, s * 1.0 - 0.12, -5.2, 1.2, s * 1.0 + 0.12); }
  for (const z of [-0.8, 0.8]) for (const x of z < 0 ? [-4.5, -3.5, -2.5, -1.5, 1.1, 2.1] : [-4.5, -3.5, -2.5, -1.5, 1.2, 2.2]) {
    add(8, x - 0.22, 0.98, z - 0.24, x + 0.2, 1.08, z + 0.24); add(8, x - 0.28, 1.08, z - 0.24, x - 0.2, 1.72, z + 0.24);
    if (Math.abs(x - REAR_AXLE) > 0.7 && Math.abs(x - REAR_AXLE - WHEELBASE) > 0.6) add(6, x - 0.12, BUS_FLOOR, z - 0.12, x + 0.12, 0.98, z + 0.12);
  }
  for (const [x, z] of [[-1.05, 0.62], [0.65, 0.62], [3.2, 0.62], [-2.0, -0.52], [0.75, -0.52], [-4.0, 0.52]]) {
    out.push({ hull: shiftHull(prismHull(0.022, 0.022, 2.25, 6, BUS_FLOOR), new V3(-x, 0, -z)), side: 7, top: 7, uv: 'obj' });
    add(9, x - 0.03, 1.74, z - 0.034, x + 0.03, 1.82, z + 0.034);      // 하차벨
  }
  add(10, -4.6, 2.71, -0.5, 4.2, 2.75, -0.38); add(10, -4.6, 2.71, 0.38, 4.2, 2.75, 0.5);
  // 기사님과 운전석
  add(6, 3.15, BUS_FLOOR, -1.19, 3.2, 1.75, -0.25); add(8, 3.5, 0.95, -1.0, 3.95, 1.05, -0.5); add(8, 3.42, 1.05, -1.0, 3.5, 1.7, -0.5);
  add(2, 3.55, 1.05, -0.97, 3.82, 1.62, -0.53); add(11, 3.6, 1.66, -0.85, 3.8, 1.92, -0.65); add(2, 4.75, 1.0, -1.15, 5.12, 1.25, 1.1);
  return out;
}
const BUS_SHAPE = centerParts(busParts());
const doorGeo = new THREE.BoxGeometry(0.64, 2.0, 0.04), mod = (a, n) => ((a % n) + n) % n;
function spawnBuses() {
  const start = player.body.translation();
  for (const R of busPlan.routes) {
    const n = R.no === '7' ? 4 : 3, paint = new THREE.MeshStandardMaterial({ color: R.color, roughness: 0.35, metalness: 0.15 });
    const front = label(512, 80, (g, w, h) => { g.fillStyle = '#0b0d0c'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffb02e'; g.textBaseline = 'middle'; g.font = `700 58px ${KFONT}`; g.fillText(R.no, 24, h / 2 + 3); g.font = `600 42px ${KFONT}`; g.fillText(R.no === '7' ? '해안순환' : '도심 ↔ 언덕', 170, h / 2 + 3, 330); });
    const side = label(128, 64, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = hex(R.color); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `700 50px ${KFONT}`; g.fillText(R.no, w / 2, h / 2 + 3); });
    for (let i = 0; i < n; i++) {
      let s = R.len * i / n;
      for (let k = 0; k < 10; k++) { const p = R.at(s); if (Math.hypot(p[0] - start.x, p[1] - start.z) > 35) break; s += 15; }
      const bell = new THREE.MeshStandardMaterial({ color: 0xb01414, emissive: 0xff1a1a, emissiveIntensity: 0 });
      const c = BUS_SHAPE.c, b = { i: buses.length, route: R, s, speed: 0, cruise: 9.5 + carRand(), vel: new V3(), dead: false, yaw: 0, q: new THREE.Quaternion(), o: new V3(), fwd: new V3(1, 0, 0), right: new V3(0, 0, 1),
        state: 'drive', doors: [0, 0], want: [false, false], target: null, served: null, since: 0, bell: false, bellMat: bell, free: Infinity, blocked: 0, tick: buses.length, t: 0, idle: 0, boarded: null, left: null, forBell: false, lastD: new Map(), hold: 0, net: null };
      busPose(b);
      const P = createPiece({ parts: BUS_SHAPE.parts, off: c.clone(), cuts: [], mats: [paint, busGlass, carTire, carCut, carHead, carTail, busInner, busPole, busSeat, bell, busLamp, busSkin], cutIdx: 3, kind: 'bus',
        pos: b.o.clone().add(c.clone().applyQuaternion(b.q)), rot: b.q, kinematic: true, breakForce: 4000 });
      P.car = b; b.P = P;
      const stick = (geo, mat, x, y, z, ry) => { const m = new THREE.Mesh(geo, mat); m.position.set(x - c.x, y - c.y, z - c.z); m.rotation.y = ry; P.mesh.add(m); return m; };
      stick(new THREE.PlaneGeometry(1.9, 0.28), front, 5.215, 2.6, 0, Math.PI / 2);
      stick(new THREE.PlaneGeometry(0.9, 0.28), side, -5.215, 2.55, 0, -Math.PI / 2);
      stick(new THREE.PlaneGeometry(0.7, 0.32), side, 2.8, 2.55, 1.262, 0);
      b.leaves = BUS_DOORS.map(([x0, x1]) => [-1, 1].map(sg => { const m = stick(doorGeo.clone(), doorMat, (x0 + x1) / 2 + sg * 0.325, 1.32, 1.22, 0); m.userData = { x: m.position.x, z: m.position.z, sg }; return m; }));
      buses.push(b);
    }
  }
}
// 앞뒤 바퀴 축이 모두 노선 위에 놓이게 차를 앉힌다
function busPose(b) {
  const r = b.route.at(b.s), f = b.route.at(b.s + WHEELBASE), hr = groundH(r[0], r[1]), hf = groundH(f[0], f[1]);
  b.fwd.set(f[0] - r[0], 0, f[1] - r[1]).normalize(); b.right.set(-b.fwd.z, 0, b.fwd.x);
  b.yaw = Math.atan2(-b.fwd.z, b.fwd.x);
  b.q.setFromAxisAngle(UP, b.yaw).multiply(_p.setFromAxisAngle(Z_AXIS, Math.atan2(hf - hr, WHEELBASE)));
  b.o.set(r[0], hr, r[1]).sub(new V3(REAR_AXLE, 0, 0).applyQuaternion(b.q));
}
// 버스 기준 좌표(x 앞, z 오른쪽)
function busLocal(b, p) { const dx = p.x - b.o.x, dz = p.z - b.o.z; return { x: dx * b.fwd.x + dz * b.fwd.z, z: dx * b.right.x + dz * b.right.z }; }
const stopAlive = st => !!st.P && !st.P.dynamic && pieces.includes(st.P);
const atStop = st => !(player.dead || player.aboard || onTitle() || opening.active) && inStop(st, player.body.translation());
const anyAt = st => crowd().some(c => !c.bus && inStop(st, c.p));
function inStop(st, p) {
  const l = busPlan.local(st, p.x, p.z);
  return l.along > -12 && l.along < 5 && l.out > -0.6 && l.out < 7;
}
function nextStop(b) {
  let best = null;
  for (const e of b.route.stops) {
    if (e.stop === b.served || !stopAlive(e.stop)) continue;
    const gap = mod(e.s - DOOR_AHEAD - b.s, b.route.len);
    if (!best || gap < best.gap) best = { ...e, gap };
  }
  return best;
}
function busLook(b) {
  const f = b.route.at(b.s + WHEELBASE), front = new V3(f[0], 0, f[1]).addScaledVector(b.fwd, 2.7);
  front.y = groundH(front.x, front.z) + 0.8;
  // 인도에 서 있는 사람은 지나쳐도 된다: 노선에서 차 반 폭 안에 있을 때만 막힌 것으로 본다
  const near = new Map(crowd().filter(c => !c.bus).map(c => {
    let m = Infinity;
    for (let s = 6; s < 34; s += 1) { const q = b.route.at(b.s + s); m = Math.min(m, Math.hypot(q[0] - c.p.x, q[1] - c.p.z)); }
    return [c.h, m];
  }));
  const pred = col => {
    if (near.has(col.handle)) return near.get(col.handle) < 1.5;
    if (b.blocked > 4 && byCollider.get(col.handle)?.kinematic) return false;
    return carSees(col);
  };
  let free = Infinity;
  const c = b.route.at(b.s + WHEELBASE + 13), chord = new V3(c[0], groundH(c[0], c[1]) + 0.8, c[1]).sub(front), cl = chord.length(); chord.normalize();
  const flat = b.fwd.clone().setY((groundH(front.x + b.fwd.x * 5, front.z + b.fwd.z * 5) + 0.8 - front.y) / 5).normalize();
  for (const [dir, len] of [[chord, cl], [flat, chord.dot(flat) > 0.985 ? 8 + b.speed * 2 : 3]]) for (const lat of [0, 1.05, -1.05]) {
    const hit = world.castRay(new RAPIER.Ray(front.clone().addScaledVector(rightOf(dir), lat), dir), len, true, undefined, RAY_GROUPS, undefined, b.P.body, pred);
    if (hit) free = Math.min(free, hit.timeOfImpact ?? hit.toi);
  }
  b.free = free;
}
function updateBuses(dt) {
  if (dt <= 0) return;
  for (let n = buses.length - 1; n >= 0; n--) {
    const b = buses[n], P = b.P;
    if (b.dead || P.dynamic || !pieces.includes(P)) { buses.splice(n, 1); continue; }
    if (b.state === 'drive') driveBus(b, dt);
    else if (b.state === 'open') waitBus(b, dt);
    else if (b.doors[0] <= 0 && b.doors[1] <= 0) { b.state = 'drive'; b.served = b.target; b.target = null; b.since = 0; }
    placeBus(b, dt);
    if (cracks.length && [-3.5, 0, 3.5].some(k => overGap(b.o.x + b.fwd.x * k, b.o.z + b.fwd.z * k, 0.3))) makeDynamic(P, b.vel.clone());
  }
}
// 문과 차체를 지금 상태대로 놓는다
function placeBus(b, dt) {
  const P = b.P;
  b.doors.forEach((d, i) => {
    const e = clamp(d + (b.want[i] ? dt : -dt) / 0.9, 0, 1);
    if (e === d) return;
    b.doors[i] = e;
    for (const m of b.leaves[i]) { m.position.x = m.userData.x + m.userData.sg * 0.6 * e; m.position.z = m.userData.z + 0.07 * Math.min(1, e * 5); }
  });
  busPose(b);
  b.vel.set(1, 0, 0).applyQuaternion(b.q).multiplyScalar(b.speed);
  const bp = b.o.clone().add(BUS_SHAPE.c.clone().applyQuaternion(b.q));
  P.body.setNextKinematicTranslation(bp);
  P.body.setNextKinematicRotation({ x: b.q.x, y: b.q.y, z: b.q.z, w: b.q.w });
  P.mesh.position.copy(bp); P.mesh.quaternion.copy(b.q);
}
function driveBus(b, dt) {
  if ((b.tick++ & 3) === 0) busLook(b);
  if (b.served && b.since > 25) b.served = null;
  const nx = nextStop(b);
  if (nx && nx.gap < 80) {
    const want = b.bell || anyAt(nx.stop);
    if (b.target && b.target !== nx.stop) b.target = null;
    if (!b.target && want && nx.gap > b.speed * b.speed / 8 - 0.3) b.target = nx.stop;    // 이미 너무 가까우면 다음 정거장에서
    else if (b.target && !want && nx.gap > 10) b.target = null;
  } else b.target = null;
  // 굽은 길에서는 천천히
  const dirOf = s => { const p = b.route.at(s), q = b.route.at(s + 3); return Math.atan2(q[1] - p[1], q[0] - p[0]); };
  const turn = Math.abs(angleDiff(dirOf(b.s + 14), dirOf(b.s + 5)));
  let v = Math.min(b.cruise * (1 - 0.6 * clamp((turn - 0.15) / 0.7, 0, 1)), b.free < 3 ? 0 : (b.free - 3) * 1.1);
  if (b.target) v = Math.min(v, Math.max(0.35, Math.sqrt(2 * 2.2 * nx.gap)));
  b.speed += clamp(v - b.speed, -8 * dt, 1.9 * dt);
  if (b.speed < 0.3 && v === 0) b.blocked += dt; else b.blocked = Math.max(0, b.blocked - dt * 2);
  if (b.blocked > 6) b.blocked = 0;
  let go = b.speed * dt;
  if (b.target && nx.gap <= go + 0.05) {
    go = nx.gap; b.speed = 0; b.state = 'open'; b.t = b.idle = 0; b.boarded = b.left = null; b.lastD.clear(); b.hold = 0;
    b.forBell = b.bell; b.want = [true, b.bell]; b.bell = false; b.bellMat.emissiveIntensity = 0;
    sfx.busDoor(b.P.mesh.position, true);
  }
  b.s = mod(b.s + go, b.route.len); b.since += go;
}
function waitBus(b, dt) {
  b.t += dt;
  // 탈 기미: 정거장에 있는 누군가가 앞문 쪽으로 다가오는가
  let near = false, close = 9;
  for (const c of crowd()) {
    if (c.bus || !inStop(b.target, c.p)) { b.lastD.delete(c.n); continue; }
    near = true;
    const l = busLocal(b, c.p), d = Math.hypot(l.x - 4, l.z - 1.6), was = b.lastD.get(c.n);
    close = Math.min(close, d); b.lastD.set(c.n, d);
    if (was !== undefined && (was - d) / dt > 0.6) b.hold = 0.35;       // 남의 움직임은 띄엄띄엄 오므로 잠깐 이어 준다
  }
  b.hold = Math.max(0, b.hold - dt);
  // 탈 사람이 탔거나 내릴 사람이 내렸으면 곧 출발한다(벨을 누른 사람이 아직 안 내렸으면 조금 더 기다린다)
  const last = Math.max(b.left === null ? -1 : b.left + 1.5, b.boarded === null || (b.forBell && b.left === null && b.t < 6) ? -1 : b.boarded + 1.1);
  if (b.hold > 0) b.idle = Math.max(0, b.idle - dt * 2);
  else if (last >= 0) b.idle = b.t > last ? 99 : 0;
  else if (b.forBell) b.idle = b.t > 10 ? 99 : 0;                              // 벨을 눌러 놓고 안 내려도 마냥 기다리진 않는다
  else b.idle += dt * (!near ? 3 : close < 2 ? 0.6 : 1);
  if (b.t > 25) b.idle = 99;
  if (b.idle > 5 && b.t > 1.5) {
    b.state = 'close'; b.want = [false, false]; sfx.busDoor(b.P.mesh.position, false);
    if (atStop(b.target) && b.boarded === null && b.left === null) toast('버스가 그냥 떠난다');
  }
}
function ringBell() {
  const b = player.aboard;
  if (!b || b.state !== 'drive' || b.bell) return;
  b.bell = true; b.bellMat.emissiveIntensity = 1.6;
  sfx.busBell(); player.rangAt = performance.now();
  if (mirror()) net.send({ t: 'bell', i: b.i });
}
// ---------- 타고 내리기: 타고 있는 동안은 버스 안 좌표로 움직인다 ----------
function tryBoard(mv) {
  if (mv.x * mv.x + mv.z * mv.z < 1e-8) return false;
  const p = player.body.translation();
  for (const b of buses) {
    if (b.state !== 'open') continue;
    const l = busLocal(b, p);
    if (l.z < 0.9 || l.z > 1.85 || Math.abs(p.y - b.o.y) > 2 || mv.x * b.right.x + mv.z * b.right.z > -0.25 * Math.hypot(mv.x, mv.z)) continue;
    const i = BUS_DOORS.findIndex(([x0, x1], k) => b.doors[k] > 0.8 && l.x > x0 - 0.1 && l.x < x1 + 0.1);
    if (i < 0) continue;
    player.aboard = b; player.seat = { x: clamp(l.x, BUS_DOORS[i][0] + 0.25, BUS_DOORS[i][1] - 0.25), z: 0.95, y: 0, vy: 0, yaw: b.yaw };
    player.ease.copy(camera.position); player.easing = true; player.easeOff = null;
    player.collider.setEnabled(false); player.grounded = false; player.vy = 0; player.np = null;
    b.boarded = b.t; b.left = null; b.said = null;
    if (mirror()) net.send({ t: 'board', i: b.i });
    sfx.busBeep(b.P.mesh.position);
    toast(`${b.route.no}번 버스를 탔다 — 내리려면 E 키로 벨`);
    return true;
  }
  return false;
}
function leaveBus(spot) {
  const b = player.aboard;
  player.aboard = null;
  player.collider.setEnabled(true);
  player.vy = 0; player.np = null;
  if (!spot) return;
  const t = { x: spot.x, y: surfaceY(spot.x, spot.z) + 0.9, z: spot.z };
  player.body.setTranslation(t, true); player.body.setNextKinematicTranslation(t);
  player.ease.copy(camera.position); player.easing = true; player.easeOff = null;
  camera.position.set(t.x, t.y + EYE_OFF, t.z);
  b.left = b.t; player.leftAt = performance.now();
  if (mirror()) net.send({ t: 'alight', i: b.i });
}
const BUS_ROOM = [[-4.3, 3.1, -0.4, 0.4], [2.9, 4.5, -0.05, 1.0], [-0.75, 0.35, -0.95, 1.0]];   // 통로, 앞문 앞, 뒷문 앞
const inRoom = (x, z) => BUS_ROOM.some(([a, b, c, d]) => x >= a && x <= b && z >= c && z <= d);
function rideBus(dt) {
  const b = player.aboard;
  if (!b) return;
  if (b.dead || b.P.dynamic || !pieces.includes(b.P)) { leaveBus(null); return; }      // 버스가 부서졌다: 이제부터는 그냥 물리
  const s = player.seat;
  baseYaw += angleDiff(b.yaw, s.yaw); s.yaw = b.yaw;
  if (!paused) {
    const mv = walkDir();
    if (mv.lengthSq() > 0) {
      mv.multiplyScalar((running() ? 4 : 2.6) * dt);
      const dx = mv.dot(b.fwd), dz = mv.dot(b.right);
      if (inRoom(s.x + dx, s.z)) s.x += dx;
      if (inRoom(s.x, s.z + dz)) s.z += dz;
      else if (dz > 0 && s.z > 0.85 && b.state === 'open') {
        const i = BUS_DOORS.findIndex(([x0, x1], k) => b.doors[k] > 0.8 && s.x > x0 && s.x < x1);
        if (i >= 0) { leaveBus(b.o.clone().addScaledVector(b.fwd, s.x).addScaledVector(b.right, 1.95)); return; }
      }
    }
    if (mode === 'move' && keys.has('Space') && s.y === 0) s.vy = 2.6;
    s.vy -= 12 * dt; s.y = clamp(s.y + s.vy * dt, 0, 0.35); if (s.y === 0) s.vy = 0;
  }
  const p = new V3(s.x, BUS_FLOOR + 0.86 + s.y, s.z).applyQuaternion(b.q).add(b.o);
  player.body.setNextKinematicTranslation(p);
  camera.position.set(p.x, p.y + EYE_OFF, p.z);
  camera.rotation.y = baseYaw + head.yawOff;
}
// 타고 내리는 순간 시점이 툭 끊기지 않게 잠깐 이어 준다
function easeCamera(dt) {
  if (!player.easing) return;
  if (!player.easeOff) player.easeOff = player.ease.clone().sub(camera.position);
  player.easeOff.multiplyScalar(Math.exp(-9 * dt));
  camera.position.add(player.easeOff);
  if (player.easeOff.length() < 0.01) { player.easing = false; player.easeOff = null; }
}
function angleDiff(a, b) { return Math.atan2(Math.sin(a - b), Math.cos(a - b)); }
// 버스 안내판: 타고 있으면 이번 정류장과 벨, 정거장에 서 있으면 도착 예정
let busHudAt = 0;
function busHud(now) {
  if (now - busHudAt < 200) return;
  busHudAt = now;
  const el = $('bus'), b = player.aboard;
  let html = '';
  const chip = R => `<b style="background:${hex(R.color)}">${R.no}</b>`;
  if (player.dead || onTitle() || opening.active) html = '';
  else if (b) {
    const nx = b.state === 'drive' ? nextStop(b) : null, name = nx ? nx.stop.name : b.target?.name;
    if (nx && b.said !== nx.stop && nx.gap < 70) { b.said = nx.stop; toast(`이번 정류장은 ${name}입니다`); }
    html = `${chip(b.route)}<span>${b.state === 'drive' ? '이번 정류장' : '정차'}<strong>${name || '-'}</strong></span><i class="${b.bell ? 'on' : ''}">${b.bell ? '정차합니다' : b.state === 'open' ? '문이 열렸습니다' : '<kbd>E</kbd> 하차벨'}</i>`;
  } else {
    const st = busPlan.stops.find(q => stopAlive(q) && atStop(q));
    if (st) html = `<span>정류장<strong>${st.name}</strong></span>` + busPlan.routes.filter(R => st.routes.includes(R.no)).map(R => {
      const at = R.stops.find(e => e.stop === st).s - DOOR_AHEAD, here = buses.find(q => q.route === R && q.target === st && q.state !== 'drive');
      const d = Math.min(...buses.filter(q => q.route === R && q.served !== st).map(q => mod(at - q.s, R.len)));
      return `${chip(R)}<span>${here ? (here.state === 'open' ? '도착 — 앞문으로 타세요' : '출발합니다') : !Number.isFinite(d) ? '운행 종료' : d < 45 ? '잠시 후 도착' : `약 ${Math.ceil(d / 8 / 5) * 5}초 후`}</span>`;
    }).join('');
  }
  if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.classList.toggle('on', !!html); }
}

// ---------- 먼지 / 흔들림 ----------
let shake = 0;
function addShake(amount, pos) {
  const d = pos ? eye.position.distanceTo(pos) : 50;
  shake = Math.min(2.5, shake + amount * clamp(90 / d, 0.08, 1));
}
const dustTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
function makeParticles(count, size, color, opacity, additive) {
  const pos = new Float32Array(count * 3).fill(-9999), vel = new Float32Array(count * 3), life = new Float32Array(count);
  let next = 0, live = 0;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size, map: dustTex, color, transparent: true, opacity, depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
  pts.frustumCulled = false;
  scene.add(pts);
  return {
    spawn(x, y, z, vx, vy, vz, l) {
      const i = next; next = (next + 1) % count;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
      vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
      life[i] = l; live = 1;
    },
    update(dt, drag, lift, jitter) {
      if (!live) return;
      const damp = Math.exp(-drag * dt);
      let any = 0;
      for (let i = 0; i < count; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) { pos[i * 3 + 1] = -9999; continue; }
        any = 1;
        vel[i * 3] = vel[i * 3] * damp + (jitter ? (Math.random() - 0.5) * jitter * dt : 0);
        vel[i * 3 + 2] = vel[i * 3 + 2] * damp + (jitter ? (Math.random() - 0.5) * jitter * dt : 0);
        vel[i * 3 + 1] = vel[i * 3 + 1] * damp + lift * dt;
        pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      }
      live = any;
      geo.attributes.position.needsUpdate = true;
    },
  };
}
const dustP = makeParticles(3000, 7, 0xbdb5a8, 0.5);
const ashP = makeParticles(9000, 1.4, 0x2a2624, 0.9);
const fireP = makeParticles(1500, 6, 0xff8a3d, 0.9, true);
const splashP = makeParticles(1500, 1.3, 0xeef7ff, 0.85);
const debrisP = makeParticles(3000, 0.5, 0x6a645d, 1);
const glassP = makeParticles(2500, 0.32, 0xd8efff, 0.95, true);
function spawnDebris(x, y, z, n, spread, up = 6) {
  for (let k = 0; k < n; k++) debrisP.spawn(x + (Math.random() - 0.5) * spread, y + Math.random() * 1.5, z + (Math.random() - 0.5) * spread,
    (Math.random() - 0.5) * 9, Math.random() * up, (Math.random() - 0.5) * 9, 0.8 + Math.random() * 1.4);
}
// 큰 덩어리가 땅에 닿으면 먼지가 땅을 타고 둥글게 밀려 나간다
function dustRing(x, z, R, n) {
  for (let k = 0; k < n; k++) {
    const a = Math.random() * Math.PI * 2, sp = 5 + Math.random() * 9;
    dustP.spawn(x + Math.cos(a) * R * 0.6, groundH(x, z) + 0.6 + Math.random() * 2.5, z + Math.sin(a) * R * 0.6, Math.cos(a) * sp, Math.random() * 1.5, Math.sin(a) * sp, 4 + Math.random() * 4);
  }
}
function spawnDust(x, y, z, n, spread) {
  for (let k = 0; k < n; k++) dustP.spawn(x + (Math.random() - 0.5) * spread, y + Math.random() * 2, z + (Math.random() - 0.5) * spread,
    (Math.random() - 0.5) * 6, Math.random() * 3, (Math.random() - 0.5) * 6, 2 + Math.random() * 3);
}
function updateDust(dt) {
  dustP.update(dt, 1.3, 0.5, 0);
  ashP.update(dt, 0.35, 0.9, 6);
  fireP.update(dt, 2.5, 3, 0);
  splashP.update(dt, 0.3, -16, 0);
  debrisP.update(dt, 0.15, -20, 0);
  glassP.update(dt, 0.2, -17, 0);
}
const fx = [];
function randAxis(scale) { return new V3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(scale); }

// ---------- 마법 ----------
// 마법은 쓴 사람의 눈에서 나간다. 손님이 쓴 마법은 방장이 그 사람의 시점을 잠깐 빌려 부린다.
let actor = null;
const eye = { position: new V3(), matrixWorld: new THREE.Matrix4() };      // 내 눈과 귀(빌린 시점과 상관없이)
const viewBus = () => (actor ? actor.bus : player.aboard);
const myView = () => ({ p: arr(camera.position), q: [camera.quaternion.x, camera.quaternion.y, camera.quaternion.z, camera.quaternion.w], a: camera.aspect, w: innerWidth, h: innerHeight, b: player.aboard ? player.aboard.i : -1 });
function withView(v, fn) {
  const p = camera.position.clone(), q = camera.quaternion.clone(), a = camera.aspect;
  const set = (pp, qq, aa) => { camera.position.copy(pp); camera.quaternion.copy(qq); camera.aspect = aa; camera.updateProjectionMatrix(); camera.updateMatrixWorld(true); };
  scene.updateMatrixWorld();
  actor = { w: v.w, h: v.h, bus: buses.find(b => b.i === v.b) || null };
  set(vec(v.p), new THREE.Quaternion(...v.q), clamp(v.a || 1.6, 0.3, 5));
  try { fn(); } finally { actor = null; set(p, q, a); }
}
const raycaster = new THREE.Raycaster();
function rayDir(ndc) { return new V3(ndc.x, ndc.y, 0.5).unproject(camera).sub(camera.position).normalize(); }
function groundPoint(ndc) {
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hit = raycaster.intersectObjects(aimMeshes(), false)[0];
  if (hit) return hit.point.clone();
  const d = raycaster.ray.direction;
  if (d.y < -0.01) { const t = -camera.position.y / d.y; return camera.position.clone().addScaledVector(d, t).setY(0); }
  return camera.position.clone().addScaledVector(new V3(d.x, 0, d.z).normalize(), 150).setY(0);
}
function worldDir(A, B) {
  const dx = B.x - A.x, dy = B.y - A.y;
  const right = new V3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new V3(0, 1, 0).applyQuaternion(camera.quaternion);
  const w = right.multiplyScalar(dx).add(up.multiplyScalar(dy));
  w.y = 0;
  if (w.lengthSq() < 1e-6) { w.set(0, 0, -1).applyQuaternion(camera.quaternion); w.y = 0; }
  return w.normalize();
}

// 균열: 땅이 실제로 벌어진다. 벌어진 틈 위의 물체(와 플레이어)는 평평한 땅 대신 틈의 가장자리만 딛는다.
const cracks = [];
const crackMat = new THREE.MeshBasicMaterial({ color: 0x050404 });
function distSeg(px, pz, a, b) {
  const abx = b.x - a.x, abz = b.z - a.z, l2 = abx * abx + abz * abz || 1e-6;
  const u = clamp(((px - a.x) * abx + (pz - a.z) * abz) / l2, 0, 1);
  return { d: Math.hypot(px - (a.x + abx * u), pz - (a.z + abz * u)), qx: a.x + abx * u, qz: a.z + abz * u };
}
let nextCrack = 1;
function crack(P0, F, s, given) {
  if (P0) P0 = P0.clone().setY(0);
  const L = 40 + 200 * s, n = Math.ceil(L / 5), speed = 60 + 100 * s;
  const pts = given ? given.pts.map(([x, z]) => new V3(x, 0, z)) : [], perp = given ? null : new V3(-F.z, 0, F.x);
  let off = 0;
  if (!given) for (let i = 0; i <= n; i++) { off += (Math.random() - 0.5) * 2.4; pts.push(P0.clone().addScaledVector(F, i * 5).addScaledVector(perp, off)); }
  const lipBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const def = given ? { t: 'crack', id: given.id, s, pts: given.pts } : { t: 'crack', id: nextCrack, s, pts: pts.map(p => [r4(p.x), r4(p.z)]) };
  nextCrack = Math.max(nextCrack, def.id + 1);
  if (!given) tell(def);
  const C = { segs: [], def, meshes: [], lip: lipBody };
  cracks.push(C);
  const segs = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[i + 1];
    const hw = (1 + 4 * s) * (1 - (i / n) * 0.7);
    segs.push({ a, b, hw, at: (i * 5) / speed, on: false });
  }
  let t = given?.instant ? 1e6 : 0;
  fx.push(dt => {
    t += dt;
    for (const sg of segs) {
      if (sg.on || t < sg.at) continue;
      sg.on = true;
      const len = sg.a.distanceTo(sg.b) + 0.8;
      const mx = (sg.a.x + sg.b.x) / 2, mz = (sg.a.z + sg.b.z) / 2;
      if (!onIsland(mx, mz)) continue;                       // 바다는 갈라지지 않는다
      const sp = new V3(-(sg.b.z - sg.a.z), 0, sg.b.x - sg.a.x).normalize(), al = new V3(sp.z, 0, -sp.x);
      const at = (u, v) => new V3(mx + al.x * u + sp.x * v, 0, mz + al.z * u + sp.z * v);
      // 갈라진 틈: 땅의 굴곡을 따라 덮는 검은 띠
      const geo = new THREE.PlaneGeometry(1, 1, 4, 6), gp = geo.attributes.position;
      for (let i = 0; i < gp.count; i++) { const q = at(gp.getX(i) * len, -gp.getY(i) * sg.hw * 2); gp.setXYZ(i, q.x, surfaceY(q.x, q.z) + 0.2, q.z); }
      geo.computeBoundingSphere();
      const gap = new THREE.Mesh(geo, crackMat); scene.add(gap); C.meshes.push(gap);
      // 틈 가장자리: 비탈을 따라가는 기둥들
      const W = [0, 3, 8, 14, 21];
      for (const side of [-1, 1]) for (let k = 0; k < W.length - 1; k++) {
        const v0 = side * (sg.hw + W[k]), v1 = side * (sg.hw + W[k + 1]), mid = at(0, (v0 + v1) / 2);
        if (!onIsland(mid.x, mid.z)) continue;
        const pts = [];
        for (const u of [-len / 2 - 0.6, len / 2 + 0.6]) for (const v of [v0, v1]) { const q = at(u, v); pts.push(q.x, groundH(q.x, q.z) + 0.05, q.z, q.x, -30, q.z); }
        const cd = RAPIER.ColliderDesc.convexHull(new Float32Array(pts));
        if (cd) world.createCollider(cd.setCollisionGroups(GR.lip).setFriction(0.9), lipBody);
      }
      C.segs.push(sg);
      if (!given?.instant) spawnDust(mx, groundH(mx, mz) + 0.5, mz, 6, 4);
      if (mirror()) continue;                                // 건물이 무너지는 것은 방장이 알려 준다
      // 틈 근처 건물은 기초가 끊어진다
      const reach = 4 + 10 * s;
      promoteNear({ x: mx, z: mz }, sg.hw + reach + 2);
      for (const P of pieces.slice()) {
        const q = distSeg(P.mesh.position.x, P.mesh.position.z, sg.a, sg.b);
        if (q.d > sg.hw + P.r + reach) continue;
        const toward = new V3(q.qx - P.mesh.position.x, 0, q.qz - P.mesh.position.z);
        if (toward.lengthSq() < 0.01) toward.copy(sp); else toward.normalize();
        const f = 1 - q.d / (sg.hw + P.r + reach);
        makeDynamic(P, null, new V3().crossVectors(UP, toward).multiplyScalar(0.05 + 0.25 * f * s));
      }
    }
    if (t < L / speed) shake = Math.max(shake, 0.35 + 0.9 * s);
    return segs.some(sg => !sg.on);
  });
}
function overGap(x, z, extra) {
  for (const C of cracks) for (const sg of C.segs) if (distSeg(x, z, sg.a, sg.b).d < sg.hw + extra) return true;
  return false;
}

function ringFx(P, R, color, inward) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
  m.frustumCulled = false;
  const gp = m.geometry.attributes.position, unit = Float32Array.from(gp.array);
  scene.add(m);
  let t = 0;
  fx.push(dt => {
    t += dt;
    const p = t / 0.6;
    const k = 1 + R * (inward ? 1 - Math.min(1, p) : Math.min(1, p));
    for (let i = 0; i < gp.count; i++) { const x = P.x + unit[i * 3] * k, z = P.z + unit[i * 3 + 1] * k; gp.setXYZ(i, x, groundH(x, z) + 0.6, z); }   // 비탈을 타고 퍼진다
    gp.needsUpdate = true;
    m.material.opacity = 0.9 * (1 - p);
    if (p >= 1) { scene.remove(m); m.geometry.dispose(); m.material.dispose(); return false; }
    return true;
  });
}
function later(sec, fn) { let t = 0; fx.push(dt => { t += dt; if (t >= sec) { fn(); return false; } return true; }); }

// 손이 가리킨 곳: 맞은 조각과 그 지점
function aimAt(ndc, promote = true) {
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hit = raycaster.intersectObjects([...aimMeshes(), lampInst.poles, lampInst.heads], false)[0];
  if (hit && hit.object.userData.P) return { P: hit.object.userData.P, point: hit.point.clone() };
  if (mirror()) promote = false;
  if (hit && (hit.object === lampInst.poles || hit.object === lampInst.heads)) {
    const L = lamps[hit.instanceId];
    if (L && promote) return { P: promoteLamp(L), point: hit.point.clone() };
  }
  // 건물을 살짝 빗나가도(하늘이나 길을 가리켜도) 화면에서 가장 가까운 건물을 노린 걸로 본다
  let best = null, bd = 0.035;
  const q = new V3();
  for (const P of pieces) {
    if (viewBus()?.P === P) continue;
    q.copy(P.mesh.position).project(camera);
    if (q.z > 1) continue;
    const d = Math.hypot(q.x - ndc.x, q.y - ndc.y);
    if (d < bd) { bd = d; best = P; }
  }
  if (best) return { P: best, point: best.mesh.position.clone() };
  return { P: null, point: hit ? hit.point.clone() : groundPoint(ndc) };
}
function piecesNear(C, R, extra) {
  const out = [];
  for (const P of pieces) {
    const dd = Math.hypot(P.mesh.position.x - C.x, P.mesh.position.z - C.z);
    if (dd < R + P.r * 0.5 || P === extra) out.push({ P, dd, f: clamp(1 - dd / (R + P.r * 0.5), 0, 1) });
  }
  return out;
}
const n3 = (x, y, z) => Math.sin(x * 1.7 + y * 3.1) * Math.sin(y * 2.3 + z * 1.3) * Math.sin(z * 2.9 + x * 0.7);

// 구김: 종잇장처럼 눌리고 접히고 휜다. 다 구겨진 뒤에는 그 모양 그대로 물리를 따른다.
function crumple(A, B, s) {
  const { P: hitP, point } = aimAt(A);
  if (!hitP) return;
  const F = camFwd();
  if (!hitP.busy) crumplePiece(hitP, F, clamp(0.35 + 0.55 * s, 0.2, 0.95));
  shakeAll(0.4 + 0.6 * s, point);
}
// 건물 조각을 격자로 잘게 나눈 볼록 덩어리들(조각 좌표). 이미 잘게 나뉘어 있으면 그대로
const CRUMPLE_CELLS = 320;
function gridParts(P) {
  const cur0 = P.parts.map(pt => ({ ...pt, weak: false }));
  if (P.parts.length >= CRUMPLE_CELLS / 2) return cur0;
  const bb = new THREE.Box3().setFromPoints(P.hull.verts), size = bb.getSize(new V3());
  const cell = Math.max(2.2, Math.cbrt(Math.max(1, size.x * size.y * size.z) / CRUMPLE_CELLS));
  let cur = cur0;
  for (const ax of ['x', 'y', 'z']) {
    const n = Math.max(1, Math.round(size[ax] / cell)), nrm = new V3();
    nrm[ax] = 1;
    for (let i = 1; i < n; i++) {
      const at = new V3();
      at[ax] = bb.min[ax] + size[ax] * i / n;
      const next = [];
      for (const pt of cur) {
        const d = pt.hull.verts.map(v => v[ax] - at[ax]);
        if (d.every(x => x >= -1e-4) || d.every(x => x <= 1e-4)) { next.push(pt); continue; }
        const [A, B] = cutPoints(pt.hull.verts, nrm, at);
        const ha = hullOf(A), hb = hullOf(B);
        if (ha) next.push({ ...pt, hull: ha });
        if (hb) next.push({ ...pt, hull: hb });
      }
      cur = next;
    }
  }
  return cur;
}
// 구김: 조각을 작은 볼록 덩어리로 나눈 뒤 모든 꼭짓점을 같은 함수로 휜다. 그래서 구긴 뒤에 자르거나 터뜨려도
// 구겨진 모양 그대로 잘리고 흩어진다(전체를 볼록 껍질 하나로 다시 감싸서 부푸는 일이 없다).
function crumplePiece(P, F, k, ph = Math.random() * 100, nid = nextId++) {
  P.anim = { t: 'crumple', id: P.id, F: arr(F), k, ph, nid };
  tell(P.anim); pending.set(nid, P);
  if (P.kind !== 'bld') return crumpleParts(P, F, k, ph, nid);
  P.busy = true;
  markBroken(P.orig);
  P.mesh.updateMatrixWorld();
  const bb = new THREE.Box3().setFromPoints(P.hull.verts);
  const size = bb.getSize(new V3()), ctr = bb.getCenter(new V3()), bottom = bb.min.y;
  const Fl = F.clone().applyQuaternion(P.mesh.quaternion.clone().invert()); Fl.y = 0;
  if (Fl.lengthSq() < 1e-6) Fl.set(1, 0, 0);
  Fl.normalize();
  const warp = v => {
    const x = v.x - ctr.x, y = v.y, z = v.z - ctr.z;
    const t = (y - bottom) / (size.y || 1);
    const a = x * Fl.x + z * Fl.z;
    let px = x - Fl.x * a * 0.5 * k, pz = z - Fl.z * a * 0.5 * k;                // 휘두른 방향으로 짓눌림
    const pinch = 1 - 0.3 * k * Math.sin(Math.PI * t);
    px *= pinch; pz *= pinch;
    const nz = n3(x * 0.35 + ph, y * 0.22, z * 0.35);                         // 구김 주름(가운데 축 근처는 약하게)
    const rr = Math.hypot(px, pz) || 1, amp = 2.2 * k * Math.min(1, rr / 4);
    px += (px / rr) * nz * amp; pz += (pz / rr) * nz * amp;
    const lean = size.y * 0.18 * k * t * t;                                    // 위쪽이 꺾이며 기운다
    px += Fl.x * lean; pz += Fl.z * lean;
    const py = bottom + (y - bottom) * (1 - 0.6 * k) + Math.sin(x * 0.6 + z * 0.5 + ph) * 1.4 * k * t;
    return new V3(px + ctr.x, py, pz + ctr.z);
  };
  const cells = gridParts(P);
  const uvMap = new Map(), wcells = [];
  for (const pt of cells) {
    const wv = pt.hull.verts.map(v => { const w = warp(v); uvMap.set(uvKey(w, P.off), P.uvMap?.get(uvKey(v, P.off)) || v.clone().add(P.off)); return w; });
    const h = hullOf(wv);
    if (h) wcells.push({ ...pt, hull: h });
  }
  // 구겨지는 동안: 휘기 전 덩어리들을 그리고 꼭짓점만 옮긴다
  const geo = buildGeo(cells, P.off, P.cuts, P.cutIdx, P.uvMap);
  const pos = geo.attributes.position;
  const from = Float32Array.from(pos.array), to = new Float32Array(from.length), tmp = new V3();
  for (let i = 0; i < from.length; i += 3) { const w = warp(tmp.set(from[i], from[i + 1], from[i + 2])); to[i] = w.x; to[i + 1] = w.y; to[i + 2] = w.z; }
  P.mesh.geometry.dispose();
  P.mesh.geometry = geo;
  for (const ch of [...P.mesh.children]) P.mesh.remove(ch);
  spawnDust(P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 1, P.mesh.position.z, 14, P.r * 2);
  let t = 0;
  const dur = 0.9 + size.y / 120;
  let done = false;
  const tick = dt => {
    if (done) return false;
    t += dt;
    const p = Math.min(1, t / dur), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    for (let i = 0; i < pos.array.length; i++) pos.array[i] = from[i] + (to[i] - from[i]) * e;
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    if (Math.random() < 0.3) spawnDust(P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 1 + Math.random() * size.y * (1 - 0.6 * k), P.mesh.position.z, 2, P.r);
    if (p < 1) return true;
    done = true; pending.delete(nid); P.anim = null;
    if (gone.has(nid)) { removePiece(P, true); return false; }
    // 다 구겨진 덩어리들로 새 조각을 만든다(보이는 모양 = 물리 = 다음에 자를 모양)
    if (!pieces.includes(P) || !wcells.length) return false;
    const cp = centerParts(wcells);
    const posW = cp.c.clone().applyQuaternion(P.mesh.quaternion).add(P.mesh.position), rot = P.mesh.quaternion.clone();
    const wasDyn = P.dynamic;
    removePiece(P, true);
    createPiece({ id: nid, quiet: true, parts: cp.parts, off: P.off.clone().add(cp.c), cuts: P.cuts, pal: P.pal, orig: P.orig, kind: P.kind, cutIdx: P.cutIdx, breakForce: P.breakForce, baseY: P.baseY,
      pos: posW, rot, dynamic: true, mats: P.mats, uvMap, linvel: wasDyn ? null : new V3(), angvel: null });
    addShake(Math.min(1, size.y / 80), posW);
    return false;
  };
  P.rush = () => { t = dur; tick(0); };                        // 다음 일이 먼저 도착하면 바로 끝낸다
  fx.push(tick);
}

// 나무·차·가로등: 상자로 바꾸지 않고, 원래 덩어리들을 그대로 짓누르고 비튼다
function crumpleParts(P, F, k, ph, nid) {
  P.busy = true;
  markBroken(P.orig);
  P.mesh.updateMatrixWorld();
  const geo = P.mesh.geometry.clone(), pos = geo.attributes.position;
  const bb = new THREE.Box3().setFromPoints(P.hull.verts);
  const size = bb.getSize(new V3()), ctr = bb.getCenter(new V3()), bottom = bb.min.y;
  const Fl = F.clone().applyQuaternion(P.mesh.quaternion.clone().invert()); Fl.y = 0;
  if (Fl.lengthSq() < 1e-6) Fl.set(1, 0, 0);
  Fl.normalize();
  const big = Math.max(size.x, size.y, size.z), sc = 6 / Math.max(2, big);
  const amp = Math.min(2.2, Math.max(size.x, size.z) * 0.2) * k;
  const warp = v => {
    const x = v.x - ctr.x, y = v.y, z = v.z - ctr.z, t = (y - bottom) / (size.y || 1);
    const a = x * Fl.x + z * Fl.z;
    let px = x - Fl.x * a * 0.45 * k, pz = z - Fl.z * a * 0.45 * k;            // 짓눌림
    const pinch = 1 - 0.3 * k * Math.sin(Math.PI * t);
    px *= pinch; pz *= pinch;
    px += n3(x * sc + ph, y * sc * 0.7, z * sc) * amp;                           // 주름
    pz += n3(z * sc, y * sc * 0.7 + ph, x * sc + 1) * amp;
    const lean = size.y * 0.3 * k * t * t;                                       // 위가 꺾이며 기운다
    px += Fl.x * lean; pz += Fl.z * lean;
    const py = bottom + (y - bottom) * (1 - 0.45 * k) + n3(x * sc, y * sc + ph, z * sc) * amp * 0.5 * t;
    return new V3(px + ctr.x, py, pz + ctr.z);
  };
  const from = Float32Array.from(pos.array), to = new Float32Array(from.length), tmp = new V3();
  for (let i = 0; i < from.length; i += 3) { const w = warp(tmp.set(from[i], from[i + 1], from[i + 2])); to[i] = w.x; to[i + 1] = w.y; to[i + 2] = w.z; }
  P.mesh.geometry.dispose();
  P.mesh.geometry = geo;
  for (const ch of [...P.mesh.children]) P.mesh.remove(ch);
  spawnDust(P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 1, P.mesh.position.z, 5, Math.max(1, P.r));
  let t = 0;
  const dur = 0.5 + size.y / 40;
  let done = false;
  const tick = dt => {
    if (done) return false;
    t += dt;
    const p = Math.min(1, t / dur), e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    for (let i = 0; i < pos.array.length; i++) pos.array[i] = from[i] + (to[i] - from[i]) * e;
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    if (p < 1) return true;
    done = true; pending.delete(nid); P.anim = null;
    if (gone.has(nid)) { removePiece(P, true); return false; }
    if (!pieces.includes(P)) return false;
    // 다 구겨진 모양 그대로, 덩어리마다 물리 몸체를 다시 만든다(잎은 잎, 줄기는 줄기)
    const parts = [];
    for (const pt of P.parts) { const h = hullOf(pt.hull.verts.map(warp)); if (h) parts.push({ ...pt, hull: h, weak: false }); }
    if (!parts.length) return false;
    const cp = centerParts(parts);
    geo.translate(-cp.c.x, -cp.c.y, -cp.c.z);
    const posW = cp.c.clone().applyQuaternion(P.mesh.quaternion).add(P.mesh.position), rot = P.mesh.quaternion.clone();
    const wasDyn = P.dynamic;
    P.mesh.geometry = new THREE.BufferGeometry();
    removePiece(P, true);
    createPiece({ id: nid, quiet: true, parts: cp.parts, off: P.off.clone().add(cp.c), cuts: P.cuts, pal: P.pal, orig: P.orig, kind: P.kind, cutIdx: P.cutIdx, breakForce: P.breakForce,
      pos: posW, rot, dynamic: true, geo, mats: P.mats, linvel: wasDyn ? null : new V3(), angvel: null });
    return false;
  };
  P.rush = () => { t = dur; tick(0); };                        // 다음 일이 먼저 도착하면 바로 끝낸다
  fx.push(tick);
}

// 폭발: 건물 안쪽 한 점에서 터진다. 건물은 여러 조각으로 쪼개져 바깥으로 날아가고, 주변 건물도 밀린다.
function cutPoints(pts, n, p) {
  const d = pts.map(v => v.clone().sub(p).dot(n));
  const inter = [];
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
    if (d[i] * d[j] < 0) inter.push(pts[i].clone().lerp(pts[j], d[i] / (d[i] - d[j])));
  return [pts.filter((_, i) => d[i] > 0).concat(inter), pts.filter((_, i) => d[i] < 0).concat(inter)];
}
function blastFx(center, s) {
  // 섬광과 불꽃
  const flash = new THREE.PointLight(0xffa64d, 0, 200, 1.6);
  flash.position.copy(center);
  scene.add(flash);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: 0xffc27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
  ball.position.copy(center);
  scene.add(ball);
  const Rb = 6 + 14 * s;
  let t = 0;
  fx.push(dt => {
    t += dt;
    const p = t / 0.7;
    flash.intensity = 4000 * (1 - Math.min(1, p)) * (0.5 + s);
    ball.scale.setScalar(1 + Rb * Math.min(1, p * 1.6));
    ball.material.opacity = Math.max(0, 1 - p);
    if (p >= 1) { scene.remove(flash); scene.remove(ball); ball.geometry.dispose(); ball.material.dispose(); return false; }
    return true;
  });
  for (let k = 0; k < 160; k++) {
    const v = randAxis(8 + 25 * s * Math.random());
    fireP.spawn(center.x, center.y, center.z, v.x, v.y, v.z, 0.4 + Math.random() * 0.6);
  }
}
function splashFx(x, z, R, vol) {
  sfx.splash({ x, y: SEA_Y, z }, Math.cbrt(vol) / 4);
  const n = Math.min(60, 6 + Math.cbrt(vol) * 4);
  for (let k = 0; k < n; k++) splashP.spawn(x + (Math.random() - 0.5) * R, SEA_Y + 0.2, z + (Math.random() - 0.5) * R,
    (Math.random() - 0.5) * 6, 4 + Math.random() * 9, (Math.random() - 0.5) * 6, 1 + Math.random() * 1.2);
}
function explode(A, B, s) {
  const { P: hitP, point } = aimAt(A);
  const center = hitP ? hitP.mesh.position.clone() : point.clone().setY(point.y + 3);
  if (hitP) {
    const bb = new THREE.Box3().setFromObject(hitP.mesh);
    center.y = clamp(point.y, bb.min.y + 2, bb.max.y - 2);
  }
  share('boom', center.x, center.y, center.z, s);
  share('dust', center.x, center.y, center.z, 50, 8);
  shakeAll(1 + 1.2 * s, center);
  const speed = 10 + 30 * s;
  enemies.blast(center, 8 + 20 * s, s + 0.2);
  promoteNear(center, 8 + 26 * s);
  const near = piecesNear(center, 8 + 26 * s);
  if (hitP) fragment(hitP, clamp(Math.round(hitP.vol / 300), 6, 26), center, speed);
  for (const { P, f } of near) {
    if (P === hitP || !pieces.includes(P)) continue;
    const dir = P.mesh.position.clone().sub(center).normalize();
    if (f * s > 0.15) makeDynamic(P, dir.multiplyScalar(speed * f * 0.8).add(new V3(0, 3 * f, 0)), randAxis(0.5 * f));
  }
}
// 건물 조각: 덩어리마다 무작위 면으로 갈라 n개 남짓 만들고, 덩어리가 많으면(구겨진 것) 가까운 것끼리 묶어 날린다.
// 조각 전체를 볼록 껍질로 다시 감싸지 않으므로 구겨지거나 구멍 난 모양이 그대로 흩어진다.
function fragment(P, n, center, speed) {
  if (P.kind !== 'bld') return fragmentParts(P, center, speed);
  P.mesh.updateMatrixWorld();
  const parts = P.parts.map(pt => ({ ...pt, weak: false })), cuts = P.cuts.slice();
  const bvol = pt => { const s = hullBox(pt.hull).getSize(new V3()); return s.x * s.y * s.z; };
  let guard = 0;
  while (parts.length < n && guard++ < n * 4) {
    parts.sort((a, b) => bvol(b) - bvol(a));
    const ch = parts.shift();
    const bb = hullBox(ch.hull), sz = bb.getSize(new V3());
    const p = bb.getCenter(new V3()).add(new V3((Math.random() - 0.5) * sz.x * 0.5, (Math.random() - 0.5) * sz.y * 0.5, (Math.random() - 0.5) * sz.z * 0.5));
    // 큰 축을 가로지르는 면을 더 자주 고른다
    const nrm = new V3((Math.random() - 0.5) * sz.x, (Math.random() - 0.5) * sz.y, (Math.random() - 0.5) * sz.z).normalize();
    const [a, b] = cutPoints(ch.hull.verts, nrm, p);
    const ha = hullOf(a), hb = hullOf(b);
    if (!ha || !hb) { parts.push(ch); continue; }
    cuts.push({ n: nrm.clone(), p: p.clone().add(P.off) });
    parts.push({ ...ch, hull: ha }, { ...ch, hull: hb });
  }
  const q = P.mesh.quaternion.clone(), pos0 = P.mesh.position.clone();
  removePiece(P);
  markBroken(P.orig);
  for (const g of clusterParts(parts, n)) {
    const cp = centerParts(g);
    const vol = cp.parts.reduce((a, pt) => a + hullVolume(pt.hull, hullCentroid(pt.hull)), 0);
    if (vol < 0.2) continue;
    const pos = cp.c.clone().applyQuaternion(q).add(pos0);
    const vel = pos.clone().sub(center).normalize().multiplyScalar(speed * (0.5 + 0.8 * Math.random())).add(new V3(0, speed * 0.25, 0));
    createPiece({ parts: cp.parts, off: P.off.clone().add(cp.c), cuts, pal: P.pal, orig: P.orig, mats: P.mats, cutIdx: P.cutIdx, kind: P.kind, breakForce: P.breakForce, baseY: P.baseY, uvMap: P.uvMap,
      pos, rot: q, dynamic: true, linvel: vel, angvel: randAxis(1 + 3 * Math.random()) });
  }
}

// 나무는 줄기와 잎 덩어리로, 차는 차체·바퀴로, 가로등은 기둥·팔·등으로 흩어진다
function fragmentParts(P, center, speed) {
  const q = P.mesh.quaternion.clone(), pos0 = P.mesh.position.clone();
  removePiece(P);
  markBroken(P.orig);
  for (const pt of P.parts) {
    const h = cloneHull(pt.hull), c = hullCentroid(h);
    if (hullVolume(h, c) < 0.002) continue;
    shiftHull(h, c);
    const pos = c.clone().applyQuaternion(q).add(pos0);
    const vel = pos.clone().sub(center).normalize().multiplyScalar(speed * (0.5 + 0.8 * Math.random())).add(new V3(0, speed * 0.25, 0));
    createPiece({ parts: [{ ...pt, hull: h, weak: false }], off: P.off.clone().add(c), cuts: P.cuts, pal: P.pal, orig: P.orig, mats: P.mats, cutIdx: P.cutIdx, kind: P.kind,
      breakForce: P.breakForce, pos, rot: q, dynamic: true, linvel: vel, angvel: randAxis(1 + 3 * Math.random()) });
  }
}

// 재: 위에서부터 재가 되어 바람에 흩날리고, 흔적도 남지 않는다. 다 사라지기 전까지는 아랫부분이 위를 받친다.
function disintegrate(A, B, s) {
  const { P: hitP, point } = aimAt(A);
  const wind = camFwd();
  if (!hitP) return;
  if (!hitP.busy) ashPiece(hitP, wind);
}
function ashPiece(P, wind) {
  P.anim = { t: 'ash', id: P.id, w: arr(wind) };
  tell(P.anim);
  P.busy = true;
  markBroken(P.orig);
  for (const ch of [...P.mesh.children]) P.mesh.remove(ch);
  const bb = new THREE.Box3().setFromObject(P.mesh);
  const plane = new THREE.Plane(new V3(0, -1, 0), bb.max.y);
  const own = P.mesh.material.map(m => { const c = m.clone(); c.onBeforeCompile = m.onBeforeCompile; c.customProgramCacheKey = m.customProgramCacheKey; c.clippingPlanes = [plane]; c.clipShadows = true; c.side = THREE.DoubleSide; return c; });
  P.mesh.material = own;
  const h = bb.max.y - bb.min.y, dur = 1.2 + h / 35;
  const foot = (bb.max.x - bb.min.x) * (bb.max.z - bb.min.z);
  let t = 0;
  fx.push(dt => {
    t += dt;
    const p = Math.min(1, t / dur);
    const y = bb.max.y - h * p;
    plane.constant = y;
    const n = Math.min(120, Math.ceil(foot * dt * 4));
    for (let k = 0; k < n; k++) {
      ashP.spawn(bb.min.x + Math.random() * (bb.max.x - bb.min.x), y + Math.random() * 1.5, bb.min.z + Math.random() * (bb.max.z - bb.min.z),
        wind.x * (1.5 + Math.random() * 3) + (Math.random() - 0.5), 0.5 + Math.random() * 1.5, wind.z * (1.5 + Math.random() * 3) + (Math.random() - 0.5), 3 + Math.random() * 3);
    }
    if (p < 1) return true;
    if (pieces.includes(P)) removePiece(P);
    own.forEach(m => m.dispose());
    return false;
  });
}

function shockwave(C, F, s) {
  const R = 12 + 42 * s;
  enemies.blast(C, R * 0.6, s);
  promoteNear(C, R);
  ringAll(C, R, 0x8fe9ff);
  share('dust', C.x, C.y + 1, C.z, 40, 10);
  shakeAll(0.6 + s, C);
  for (const P of pieces.slice()) {
    const dx = P.mesh.position.x - C.x, dz = P.mesh.position.z - C.z, dd = Math.hypot(dx, dz);
    if (dd > R) continue;
    const f = 1 - dd / R;
    if (f * s < 0.08) continue;
    const radial = dd > 0.1 ? new V3(dx / dd, 0, dz / dd) : F.clone();
    const vel = F.clone().add(radial.multiplyScalar(0.7)).normalize().multiplyScalar(6 + 30 * s * f).add(new V3(0, 2 + 8 * s * f, 0));
    later(dd / 140, () => { if (pieces.includes(P)) makeDynamic(P, vel, randAxis(0.3 + 1.2 * f * s)); });
  }
}
function levitate(C, s) {
  const R = 10 + 28 * s;
  ringAll(C, R, 0xd7a6ff);
  shakeAll(0.4 + 0.6 * s, C);
  for (const P of pieces.slice()) {
    const dd = Math.hypot(P.mesh.position.x - C.x, P.mesh.position.z - C.z);
    if (dd > R) continue;
    const f = 1 - dd / R;
    later(dd / 60, () => {
      if (!pieces.includes(P)) return;
      share('dust', P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 1, P.mesh.position.z, 8, P.r);
      makeDynamic(P, new V3((Math.random() - 0.5) * 2, 6 + 14 * s * f + Math.random() * 3, (Math.random() - 0.5) * 2), randAxis(0.1 + 0.4 * Math.random()));
      P.floatT = 1.2 + Math.random() * 1.3 + s;
      P.body.setGravityScale(0, true);
      P.body.setLinearDamping(1.2);
    });
  }
}
function rift(C, axis, s) {
  const perp = new V3(-axis.z, 0, axis.x);
  crack(C, perp, s * 0.9);
  crack(C, perp.clone().negate(), s * 0.9);
  const R = 15 + 45 * s;
  promoteNear(C, R * 1.2);
  shakeAll(0.8 + s, C);
  for (const P of pieces.slice()) {
    const rx = P.mesh.position.x - C.x, rz = P.mesh.position.z - C.z;
    const along = rx * axis.x + rz * axis.z, side = Math.abs(rx * perp.x + rz * perp.z);
    if (side > R * 1.6 || Math.abs(along) > R) continue;
    const f = 1 - Math.abs(along) / R, sign = Math.sign(along) || 1;
    if (f * s < 0.1) continue;
    later(Math.abs(along) / 120, () => { if (pieces.includes(P)) makeDynamic(P, axis.clone().multiplyScalar(sign * (4 + 14 * s * f)).add(new V3(0, 1 + 3 * s * f, 0)), randAxis(0.2 + 0.6 * f * s)); });
  }
}
function crush(C, s) {
  const R = 12 + 36 * s;
  promoteNear(C, R);
  ringAll(C, R, 0xff9b6b, true);
  share('dust', C.x, C.y + 1, C.z, 40, 12);
  shakeAll(0.8 + s, C);
  for (const P of pieces.slice()) {
    const dx = C.x - P.mesh.position.x, dz = C.z - P.mesh.position.z, dd = Math.hypot(dx, dz);
    if (dd > R) continue;
    const f = 1 - dd / R;
    if (f * s < 0.1) continue;
    const toward = dd > 0.1 ? new V3(dx / dd, 0, dz / dd) : new V3(1, 0, 0);
    later((R - dd) / 100, () => { if (pieces.includes(P)) makeDynamic(P, toward.clone().multiplyScalar(5 + 16 * s * f).add(new V3(0, 2 + 5 * s * f, 0)), randAxis(0.3 + f)); });
  }
}

// ---------- 발동 / 기록 ----------
// 규칙은 정해져 있다. 손동작이 곧 마법의 모양이다.
const EFFECT_NAMES = { cut: '절단', explode: '폭발', crumple: '구김', quake: '균열', wave: '충격파', ash: '재', apart: '찢기', together: '압축' };
const GESTURE_NAMES = { cut: '검지로 그은 선', explode: '쥔 주먹을 쫙 폄', crumple: '편 손을 꽉 쥠', quake: '주먹으로 내려침', wave: '편 손을 앞으로 밂', ash: '중지를 들이댐', apart: '두 손을 벌림', together: '두 손을 모음' };
const slashes = [];
const clockStart = performance.now();
function clockText() {
  const s = Math.floor(played);
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function camFwd() {
  const f = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  f.y = 0;
  return f.lengthSq() < 1e-6 ? new V3(0, 0, -1) : f.normalize();
}
// o: { at } 노린 지점(화면 좌표 -1~1) 또는 { A, B } 선의 두 끝. 세기는 손 속도와 상관없다.
const CAST_SFX = { cut: () => sfx.slice(), explode: p => sfx.boom(p, 1), crumple: p => sfx.crunch(p, 1.2), quake: p => sfx.rumble(p), wave: () => sfx.whump(), ash: p => sfx.ash(p), apart: p => sfx.rumble(p), together: p => sfx.crunch(p, 2) };
function castSfx(kind, pos) { if (pos && !['explode', 'crumple', 'quake', 'ash'].includes(kind) && pos.distanceTo(eye.position) > 45) return; CAST_SFX[kind]?.(pos || null); }
function cast(kind, o) {
  if (player.dead || opening.active || story.overlay) return;
  if (!story.allows(kind)) { toast('몸이 아직 그 힘을 받아들이지 못한다'); return; }
  castSfx(kind);
  if (kind === 'cut') slashes.push({ path: o.path, t0: performance.now() });
  if (!mirror()) { runCast(kind, o, net.n, null); return; }
  const pt = q => q && { x: r4(q.x), y: r4(q.y) };
  net.send({ t: 'cast', kind, o: { at: pt(o.at), A: pt(o.A), B: pt(o.B), path: o.path?.map(pt), s: o.s }, v: myView() });
}
// 마법의 결과는 방장(또는 혼자일 때 나)이 정한다. v: 손님이 썼다면 그 사람의 시점
function runCast(kind, o, n, v) {
  tell({ t: 'act', n, kind });
  if (v) { const r = playerOf(n); r.act = 0.9; r.kind = kind; castSfx(kind, r.cur); withView(v, () => applyCast(kind, o, n)); } else applyCast(kind, o, n);
}
function applyCast(kind, o, n) {
  const before = broken.size;
  let extra = '';
  const at = o.at || (o.path ? o.path[Math.floor(o.path.length / 2)] : { x: (o.A.x + o.B.x) / 2, y: (o.A.y + o.B.y) / 2 });
  const s = o.s ?? 0.7;
  // 사람에게 직접 쓰면 그 사람에게(구김, 재, 자르기, 폭발)
  if (enemies.list.length) {
    const pts = kind === 'cut' ? o.path : [at];
    const hitE = [...new Set(pts.map(enemyAt).filter(Boolean))];
    if (['crumple', 'ash', 'cut', 'explode'].includes(kind) && hitE.length) {
      for (const e of hitE) { enemies.magic(e, kind); if (kind === 'explode') enemies.blast(e.pos, 6, s); }
      if (kind !== 'cut') return;
    }
    enemies.noise(groundPoint(at), 200);
  }
  if (kind === 'cut') {
    const r = carve(o.path);
    if (!r.hit) extra = ' — 빗나감';
  } else if (kind === 'explode') explode(at, at, s);
  else if (kind === 'crumple') crumple(at, at, s);
  else if (kind === 'quake') crack(groundPoint(at), camFwd(), s);
  else if (kind === 'wave') shockwave(groundPoint(at), camFwd(), s);
  else if (kind === 'ash') disintegrate(at, at, s);
  else if (kind === 'apart') rift(groundPoint(at), worldDir(o.A, o.B), s);
  else if (kind === 'together') crush(groundPoint(at), s);
  setTimeout(() => { if (n === net.n) logLine(GESTURE_NAMES[kind], EFFECT_NAMES[kind], broken.size - before, extra, 'R'); else net.sendTo(n, { t: 'log', kind, c: broken.size - before, x: extra }); }, 1200);
}
// 왼쪽 아래 기록: 무엇을 했고 무엇이 무너졌나(잠시 뒤 사라진다)
function logLine(what, effName, n, extra, side) {
  const ol = $('logList');
  const li = document.createElement('li');
  if (side === 'L') li.className = 'l';
  li.append(document.createTextNode(what + ' →'));
  const e = document.createElement('span'); e.className = 'e'; e.textContent = effName;
  li.append(e, document.createTextNode((n ? `건물 ${n}채` : '') + (extra || '')));
  ol.prepend(li);
  while (ol.children.length > 6) ol.lastChild.remove();
  setTimeout(() => li.remove(), 9500);
}

// ---------- 플레이어 (걷기, 충돌, 죽음) ----------
const EYE_OFF = 0.75;
const player = {
  body: world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(plan.start.x, groundH(plan.start.x, plan.start.z) + 1.1, plan.start.z)),
  vy: 0, grounded: false, dead: false, gap: false, deadT: 0, hp: 100, hurtAt: -1e9, crouch: false, eye: 0.75,
  np: null, aboard: null, seat: null, ease: new V3(), easing: false, easeOff: null, rangAt: -1e9, leftAt: -1e9,
};
player.collider = world.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setCollisionGroups(GR.player).setActiveCollisionTypes(RAPIER.ActiveCollisionTypes.ALL), player.body);
const cc = world.createCharacterController(0.02);
cc.enableAutostep(0.45, 0.2, true);
cc.enableSnapToGround(0.3);
cc.setApplyImpulsesToDynamicBodies(true);
cc.setMaxSlopeClimbAngle(50 * Math.PI / 180);
baseYaw = plan.start.yaw;
matId(lampMats);
vehicleId = nextId; vehicleMat = matList.length;
spawnBuses();
spawnCars(36);
live = true; nextId = DYN_ID;
for (const o of initial) o.kids = byId.get(o.id).mesh.children.slice();

function die(msg) {
  if (player.dead) return;
  player.dead = true;
  if (msg.includes('바다')) sfx.splash(null, 2.5); else if (msg.includes('깔렸')) sfx.impact(null, 3);
  setMode('move');
  $('deadMsg').textContent = msg;
  $('deadBroken').textContent = broken.size;
  $('deadTime').textContent = clockText();
  setTimeout(() => { if (player.dead) $('dead').classList.add('on'); }, 900);
  document.exitPointerLock?.();
}
const WALK = 6, RUN = 11.5, JUMP = 7.2;
const running = () => keys.has('ShiftLeft') || keys.has('ShiftRight');
function walkDir() {
  const mv = new V3();
  if (mode !== 'move' || paused) return mv;
  const fwd = new V3(-Math.sin(baseYaw), 0, -Math.cos(baseYaw)), right = new V3(-fwd.z, 0, fwd.x);
  if (keys.has('KeyW')) mv.add(fwd);
  if (keys.has('KeyS')) mv.sub(fwd);
  if (keys.has('KeyD')) mv.add(right);
  if (keys.has('KeyA')) mv.sub(right);
  return mv.lengthSq() > 0 ? mv.normalize() : mv;
}
function updatePlayer(dt) {
  const p = player.body.translation();
  if (player.dead) {
    player.deadT += dt;
    camera.position.set(p.x, p.y + EYE_OFF - Math.min(1.2, player.deadT * 2), p.z);
    return;
  }
  if (player.aboard) return;                                 // 버스 안: rideBus가 맡는다
  const gap = overGap(p.x, p.z, -0.2);
  if (gap !== player.gap) { player.gap = gap; player.collider.setCollisionGroups(gap ? GR.playerGap : GR.player); }
  const mv = walkDir().multiplyScalar((player.crouch ? WALK * 0.45 : running() ? RUN : WALK) * dt);
  player.eye += ((player.crouch ? 0.05 : EYE_OFF) - player.eye) * Math.min(1, dt * 10);
  if (tryBoard(mv)) return;
  // 공중부양: Q를 누르고 있거나 두 손을 펴서 머리 위로 들면 떠오른다(몸이 조금씩 먹힌다)
  const now = performance.now(), lift = !paused && !story.overlay && story.allows('float') && player.hp > 15 &&
    (keys.has('KeyQ') || [...hands.values()].filter(h => h.pose === OPEN && h.ry < 0.22 && now - h.seen < 300).length >= 2);
  if (lift) { player.vy += ((p.y > groundH(p.x, p.z) + 60 ? 0 : 3.2) - player.vy) * Math.min(1, dt * 3); player.grounded = false; player.hp -= dt * 1.2; player.hurtAt = now; player.floatT = (player.floatT || 0) + dt; }
  else player.floatT = 0;
  if (mode === 'move' && !paused && keys.has('Space') && player.grounded) { if (player.crouch) player.crouch = false; else { player.vy = JUMP; player.grounded = false; } }
  if (!lift) player.vy -= 20 * dt;
  mv.y = player.vy * dt;
  // 물리는 1/60초마다만 나아간다. 화면이 더 자주 그려지면 아직 반영되지 않은 움직임을 이어서 더한다(안 그러면 그만큼 느려진다)
  // 다른 사람과 겹치면 서로 비켜선다
  for (const r of players.values()) {
    const dx = p.x - r.cur.x, dz = p.z - r.cur.z, d = Math.hypot(dx, dz);
    if (!r.on || r.dead || r.bus >= 0 || d > 0.6 || Math.abs(p.y - r.cur.y) > 1.6) continue;
    const a = d > 0.02 ? Math.atan2(dz, dx) : net.n * 2.4, k = Math.min(0.6 - d, 3 * dt);
    mv.x += Math.cos(a) * k; mv.z += Math.sin(a) * k;
  }
  if (player.np) { const c = new V3(player.np.x - p.x, player.np.y - p.y, player.np.z - p.z); if (c.lengthSq() < 4) mv.add(c); }
  cc.computeColliderMovement(player.collider, mv, undefined, player.gap ? GR.playerGap : GR.player);
  const m = cc.computedMovement();
  player.grounded = cc.computedGrounded();
  if (player.grounded && player.vy < 0) player.vy = 0;
  const np = { x: p.x + m.x, y: p.y + m.y, z: p.z + m.z };
  player.np = np;
  player.body.setNextKinematicTranslation(np);
  camera.position.set(np.x, np.y + player.eye, np.z);
  if (np.y < SEA_Y + 0.6 && !onIsland(np.x, np.z)) die('바다에 빠졌다');
  else if (onIsland(np.x, np.z) && np.y < groundH(np.x, np.z) - 4) die('균열 속으로 떨어졌다');
}
const ZERO = new V3();
// 처음 자리 둘레에서 비어 있는 땅을 찾아 선다
function standUp(c = plan.start) {
  let spot = null;
  for (let k = 0; k < 60 && !spot; k++) {
    const R = k ? 1 + k * 0.6 : net.on ? 1.1 : 0, a = k ? Math.random() * 6.283 : net.n * 0.785, x = c.x + Math.cos(a) * R, z = c.z + Math.sin(a) * R;
    if (!onIsland(x, z) || overGap(x, z, 1)) continue;
    const y = surfaceY(x, z), hit = world.castRay(new RAPIER.Ray({ x, y: 150, z }, { x: 0, y: -1, z: 0 }), 200, true, undefined, RAY_GROUPS, undefined, player.body), top = hit ? 150 - (hit.timeOfImpact ?? hit.toi) : -99;
    if (top < y + 0.3 || k > 50) spot = { x, y: Math.max(y, top) + 0.95, z };
  }
  spot ||= { x: c.x, y: 30, z: c.z };
  player.aboard = null;
  player.collider.setEnabled(true); player.collider.setCollisionGroups(GR.player);
  Object.assign(player, { dead: false, deadT: 0, vy: 0, np: null, gap: false, grounded: false, easing: false, easeOff: null, hp: 100, hurtAt: -1e9, crouch: false });
  player.body.setTranslation(spot, true); player.body.setNextKinematicTranslation(spot);
  camera.position.set(spot.x, spot.y + EYE_OFF, spot.z);
  baseYaw = c.yaw ?? 0; basePitch = 0.08; shake = 0; played = 0;
  $('dead').classList.remove('on'); setMode('move');
}
// 섬을 처음 모습으로 되돌린다(혼자일 때). 다시 불러오지 않으므로 웹캠도 그대로다
function rebuild() {
  setHighlight('R', null); setHighlight('L', null);
  for (let k = 0; k < 6 && fx.length; k++) for (let i = fx.length - 1; i >= 0; i--) if (!fx[i](1e3)) fx.splice(i, 1);
  fx.length = 0; pending.clear(); gone.clear();
  for (const C of cracks) { for (const m of C.meshes) { scene.remove(m); m.geometry.dispose(); } world.removeRigidBody(C.lip); }
  cracks.length = 0; clearRubble();
  for (const P of pieces.slice()) if (P.id >= vehicleId || P.dynamic || P.busy) removePiece(P);
  for (const L of lamps) if (L.P) {
    L.P = null; L.collider = lampCollider(L); lampByCollider.set(L.collider.handle, L);
    [lampInst.poles, lampInst.arms, lampInst.heads].forEach((m, k) => { m.setMatrixAt(L.i, L.m[k]); m.instanceMatrix.needsUpdate = true; });
  }
  for (const o of initial) {
    if (o.id >= vehicleId || byId.has(o.id)) continue;
    const P = createPiece({ ...o, quiet: true });
    for (const c of o.kids) P.mesh.add(c);
    const st = busPlan.stops.find(q => q.P?.id === o.id); if (st) st.P = P;
  }
  broken.clear(); $('broken').textContent = 0;
  time.punchT = -1; time.punchCd = 0;
  standUp();
  // 차와 버스는 처음 자리에서 다시 출발한다
  buses.length = cars.length = 0; carRand = mulberry32(seed + 21);
  initial.splice(initial.findIndex(o => o.id >= vehicleId)); matList.length = vehicleMat;
  live = false; nextId = vehicleId;
  spawnBuses(); spawnCars(36);
  live = true; nextId = DYN_ID;
}
function restart() {
  if (story.on) { if (paused) setPaused(false); story.retry(); lockMouse(); toast('그날 아침으로'); return; }
  if (net.on) standUp(); else { rebuild(); toast('다시 시작'); }
  gp.reset();
  enemies.clear(); wave = 0;
  if (paused) setPaused(false);
  lockMouse();
}
function toMenu() { net.leave(); location.search = '?seed=' + seed; }
function checkCrushed() {
  if (player.dead) return;
  world.contactPairsWith(player.collider, other => {
    if (player.dead) return;
    const P = byCollider.get(other.handle);
    if (!P || !P.dynamic) return;
    const v = mirror() ? P.mir?.v || ZERO : P.body.linvel(), sp = Math.hypot(v.x, v.y, v.z);
    if (sp < 1.5 || P.vol < 4) return;
    let touching = false;
    world.contactPair(player.collider, other, man => { if (man.numContacts() > 0) touching = true; });
    if (touching) die(P.kind === 'bus' ? '구르는 버스에 깔렸다' : '무너진 건물에 깔렸다');
  });
}

// ---------- 입력 ----------
const keys = new Set();
let mode = 'move';
const TEST_KEYS = { Digit2: 'explode', Digit3: 'crumple', Digit4: 'quake', Digit5: 'wave', Digit6: 'ash' };
addEventListener('keydown', e => {
  keys.add(e.code);
  if (e.repeat) return;
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) lockMouse();
  if (e.code === 'Escape') {
    if (bench.isOpen) { bench.close(); return; }
    if (story.overlay && story.overlay !== 'hideout') { story.skip(); return; }
    if ($('howto').classList.contains('on')) { $('howto').classList.remove('on'); return; }
    if (!onTitle() && !player.dead) setPaused(!paused);
    return;
  }
  if (e.code === 'Backquote') { document.body.classList.toggle('nohud'); return; }
  if (e.code === 'F1') { e.preventDefault(); settings.legend = document.body.classList.toggle('nolegend'); localStorage.setItem('awakening.settings', JSON.stringify(settings)); return; }
  if (e.code === 'Tab') {
    e.preventDefault();
    if (onTitle() || paused || opening.active || player.dead) return;
    if (story.benchHere() || bench.isOpen) bench.toggle(); else toast(story.overlay === 'hideout' ? '작업대 앞에서 쓴다' : '작업대는 아지트에 있다 — 길에서는 G를 누르고 있으면 탄을 옮긴다');
    return;
  }
  if (bench.isOpen) return;
  if (story.overlay === 'sleep') { story.skip(); return; }
  if (story.overlay === 'hideout') { if (e.code === 'KeyF' || e.code === 'KeyE') story.interact(); return; }
  if (story.overlay) return;
  if (onTitle() || paused || opening.active) return;
  if (e.code === 'Digit1') {   // 시험: 화면 가운데를 가로지르는 구불구불한 선
    const path = [];
    for (let i = 0; i <= 24; i++) { const t = i / 24 - 0.5; path.push(e.shiftKey ? { x: 0.04 * Math.sin(t * 9), y: t * 0.7 } : { x: t * 0.9, y: 0.05 + 0.06 * Math.sin(t * 8) }); }
    cast('cut', { path });
  }
  // 웹캠 없이: 7은 느린 시간(뿔 손 하나), 8은 시간 정지(뿔 손 둘)
  if (e.code === 'Digit7' && !net.on) { if (!story.allows('slow')) toast('몸이 아직 그 힘을 받아들이지 못한다'); else { time.test = time.test === SLOW ? null : SLOW; toast(time.test === SLOW ? '시간이 느려진다 — 몸이 먹힌다' : '시간이 다시 흐른다'); } }
  if (e.code === 'Digit8' && !net.on) { if (!story.allows('stop')) toast('몸이 아직 그 힘을 받아들이지 못한다'); else { time.test = time.test === 0 ? null : 0; toast(time.test === 0 ? '시간이 멈춘다 — 몸이 빠르게 먹힌다' : '시간이 다시 흐른다'); } }
  if (LEFT_MAGIC && e.code === 'KeyL') toast('왼손과 오른손을 ' + (handsCtl.swap() ? '바꿔서 봄' : '원래대로 봄'));
  if (e.code === 'KeyE') ringBell();
  if (TEST_KEYS[e.code]) cast(TEST_KEYS[e.code], { at: { x: 0, y: 0 } });
  if (e.code === 'F9') { e.preventDefault(); $('cam').classList.toggle('on'); }
  if (gunReady() && gp.key(e.code)) return;
  if (e.code === 'KeyG' && gunReady()) gp.fill(true);
  if (e.code === 'KeyC' && mode === 'move' && !player.dead && !player.aboard) { player.crouch = !player.crouch; }
  if (e.code === 'KeyX') kick();
  if (e.code === 'KeyF' && mode === 'move' && !player.dead && !story.interact()) lootHere();
  if (e.code === 'F8') {   // 손 인식 녹화(랜드마크만). 끝내면 JSON 파일로 내려받는다
    e.preventDefault();
    if (!vision.ready) toast('웹캠을 켜야 녹화할 수 있다');
    else { const on = handLog.toggleRec({ seed, w: video.videoWidth, h: video.videoHeight, screen: [innerWidth, innerHeight], q: location.search }); $('cam').classList.add('on'); toast(on ? '손 녹화 시작 — F8로 끝내기' : '손 녹화 파일을 내려받았다'); }
  }
  if (e.code === 'KeyH') { head.enabled = !head.enabled; toast('머리 시점 ' + (head.enabled ? '켬' : '끔')); }
  if (e.code === 'KeyJ') { head.neutral = null; head.calib = []; toast('정면을 보세요 — 기준 잡는 중'); }
  if (e.code === 'KeyI') { head.invert = !head.invert; toast('머리 좌우 ' + (head.invert ? '반전' : '원래대로')); }
  if (player.dead && e.code === 'KeyR') restart();
  else if (player.dead && e.code === 'KeyM') toMenu();
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyG') gp.fill(false); });
addEventListener('blur', () => keys.clear());
// 마우스 시점: 시작할 때 바로 잡고, 놓쳤으면 클릭이나 걷기 키로 다시 잡는다. 손이 화면에 있는 동안만 마우스를 무시한다.
function lockMouse() {
  if (player.dead || document.pointerLockElement === canvas || onTitle() || paused) return;
  try { const p = canvas.requestPointerLock?.(); p?.catch?.(() => {}); } catch { /* 브라우저가 거절하면 다음 클릭 때 다시 */ }
}
canvas.addEventListener('mousedown', e => {
  if (story.overlay === 'sleep') { story.skip(); return; }
  if (document.pointerLockElement !== canvas) { lockMouse(); return; }
  if (!gunReady()) return;
  if (e.button === 0) gp.press();
  if (e.button === 2) gp.aim(true);
});
addEventListener('mouseup', e => { if (e.button === 0) gp.release(); if (e.button === 2) gp.aim(false); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (hideout.active) {
    if (document.pointerLockElement === canvas && !paused && !bench.isOpen) { const k = 0.0022 * settings.sens; hideout.look(e.movementX * k, e.movementY * k * (settings.invY ? -1 : 1)); }
    return;
  }
  if (mode !== 'move' || player.dead || paused || onTitle()) return;
  const locked = document.pointerLockElement === canvas;
  if (!locked && !(e.buttons & 1)) return;   // 잠기지 않았으면 끌어서라도 돌릴 수 있게
  const k = 0.0022 * settings.sens;
  baseYaw -= e.movementX * k;
  basePitch = clamp(basePitch - e.movementY * k * (settings.invY ? -1 : 1), -1.45, 1.45);
});
let toastTimer;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('on');
  // 긴 말(무전, 전화)은 읽을 시간만큼 오래 둔다
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), Math.max(1800, msg.length * 85));
}

// ---------- 총 ----------
// 손을 내리고(이동 모드) 있을 때 든다. 좌클릭 쏘기, 우클릭 조준, R 탄창 빼기, T 탄창 넣기, V 장전손잡이, B 조정간
const gunReady = () => mode === 'move' && !player.dead && !paused && !onTitle() && !opening.active && !bench?.isOpen && !story?.overlay && story?.armed !== false;
let gunHud = '';
const gp = makeGunplay({ camera, sfx, seed,
  targets: () => [...aimMeshes(), lampInst.poles, lampInst.heads, ...enemies.hitMeshes()],
  noise: (at, R) => enemies.noise(at, R),
  onHit: bulletHit,
  aim: (dp, dy) => { basePitch = clamp(basePitch + dp, -1.45, 1.45); baseYaw += dy; },
  toast,
  hud: t => { if (t !== gunHud) { gunHud = t; $('gunInfo').textContent = t; } },
  still: () => walkDir().lengthSq() === 0 && player.grounded,
  scope: on => document.body.classList.toggle('scoped', on),
});
// 이야기 모드에서는 아지트에서만 연다. 자유 모드에서는 Tab으로 어디서나
var bench = makeWorkbench({ gp, toast, onClose: () => lockMouse() });

// ---------- 발차기(X) ----------
// 눈앞 2m 안의 조각을 찬다. 작은 덩어리(잘라 낸 벽 조각, 차, 가로등)는 밀려나고, 큰 건물은 꿈쩍하지 않는다
let kickAt = -1e9;
function kick() {
  const now = performance.now();
  if (mode !== 'move' || player.dead || paused || onTitle() || opening.active || player.aboard || now - kickAt < 700) return;
  kickAt = now;
  const fwd = new V3(0, 0, -1).applyQuaternion(camera.quaternion);
  fwd.y = Math.min(fwd.y, 0.15); fwd.normalize();
  const from = camera.position.clone().add(new V3(0, -0.45, 0));
  raycaster.set(from, fwd); raycaster.far = 2.2;
  const hit = raycaster.intersectObjects(aimMeshes(), false).find(h => h.distance <= 2.2);
  raycaster.far = Infinity;
  addShake(0.12, null);
  if (enemies.kick(camera.position.clone().setY(camera.position.y - 0.9), fwd)) { sfx.impact(camera.position.clone().addScaledVector(fwd, 1.2), 0.4); return; }
  if (!hit) { sfx.step(); return; }
  const P = hit.object.userData.P;
  sfx.impact(hit.point, 0.35);
  spawnDebris(hit.point.x, hit.point.y - 0.5, hit.point.z, 6, 0.4, 3);
  if (!P || mirror() || P.vol > 300) { if (P && P.vol > 300) toast('너무 크다 — 먼저 잘라 내야 한다'); return; }
  const sp = clamp(60 / Math.max(0.1, P.vol), 0.4, 6);
  const v = fwd.clone().setY(0).normalize().multiplyScalar(sp).add(new V3(0, sp * 0.25, 0));
  if (P.dynamic) v.add(new V3().copy(P.body.linvel()));
  makeDynamic(P, v, randAxis(0.5));
}

// ---------- 적: 군인과 요원 ----------
const losRay = new THREE.Raycaster();
function rayFree(a, dir, L) {
  losRay.set(a, dir); losRay.far = L;
  return !losRay.intersectObjects(aimMeshes(), false).some(h => h.distance < L - 0.25);
}
const enemies = makeEnemies({ scene, sfx, rand: Math.random, alarm: e => story?.alarm(e),
  groundY: (x, z) => (onIsland(x, z) ? surfaceY(x, z) : null),
  los: (a, b) => { const d = b.clone().sub(a), L = d.length(); return rayFree(a, d.divideScalar(L), L); },
  blocked: (from, dir, L) => !rayFree(from, dir, L),
  overGap: (x, z) => overGap(x, z, 0.2),
  player: () => { const t = player.body.translation(); return { eye: camera.position.clone(), feet: new V3(t.x, t.y - 0.85, t.z), moving: walkDir().lengthSq() > 0, crouch: player.crouch, dead: player.dead }; },
  hurt: (n, why) => { hurt(n, why); document.body.classList.add('hit'); setTimeout(() => document.body.classList.remove('hit'), 160); },
  drop: kind => enemyDrop(Math.random, kind),
  killed: (e, how) => { kills[e.kind] = (kills[e.kind] || 0) + 1; story.killed(e); },
  ash: p => { for (let k = 0; k < 160; k++) ashP.spawn(p.x + (Math.random() - 0.5) * 0.6, p.y + (Math.random() - 0.5) * 1.6, p.z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 2, 0.5 + Math.random(), (Math.random() - 0.5) * 2, 3 + Math.random() * 3); },
});
const kills = {};
// 마법이 사람에게 닿았나: 그 화면 점에서 가장 먼저 맞는 것이 적이면 그 적
function enemyAt(ndc) {
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const e = raycaster.intersectObjects(enemies.hitMeshes(), false)[0];
  if (!e) return null;
  const w = raycaster.intersectObjects(aimMeshes(), false)[0];
  return !w || w.distance > e.distance ? e.object.userData.enemy : null;
}

// 자유 모드: 많이 부술수록 군이 출동한다. 군용 트럭(짐칸에 탄약 상자)을 세우고 병력이 내린다
const PEACE = qs.has('peace');
const WAVES = [3, 10, 22, 40, 70, 110];
let wave = 0;
const truckPaint = new THREE.MeshStandardMaterial({ color: 0x4a5536, roughness: 0.7 });
const TRUCK = (() => { const m = new THREE.Matrix4().makeScale(1.45, 1.35, 1.25); return { parts: CAR_SHAPES[1].parts.map(pt => ({ ...pt, hull: hullApply(pt.hull, m) })), c: CAR_SHAPES[1].c.clone().applyMatrix4(m) }; })();
function roadPoint(minD, maxD) {
  const me = player.body.translation();
  for (let k = 0; k < 80; k++) {
    const h = plan.half[Math.floor(Math.random() * plan.half.length)], lane = laneOf(h);
    const i = Math.floor(Math.random() * (lane.length - 1)), p = lane[i];
    const d = Math.hypot(p.x - me.x, p.z - me.z);
    if (d > minD && d < maxD && onIsland(p.x, p.z)) return { p: p.clone(), dir: lane[i + 1].clone().sub(p).setY(0).normalize(), h, i };
  }
  return null;
}
const vanPaint = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.35, metalness: 0.4 });
function parkTruck(p, dir, black) {
  const rot = new THREE.Quaternion(), y = carPose(p, dir, rot);
  const P = createPiece({ parts: TRUCK.parts, off: TRUCK.c.clone(), cuts: [], mats: [black ? vanPaint : truckPaint, carGlass, carTire, carCut, carHead, carTail], cutIdx: 3, kind: 'car',
    pos: p.clone().setY(y).add(TRUCK.c.clone().applyQuaternion(rot)), rot, breakForce: 900 });
  P.loot = crateDrop(Math.random); P.lootName = '군용 트럭 짐칸';
  return P;
}
function dispatch(n, kind) {
  if (enemies.alive() + cars.reduce((a, c) => a + (c.drop ? c.drop.n : 0), 0) > 14) return;
  // 트럭은 멀리, 보이지 않는 길에서 출발해 길을 따라 달려온다
  let r = null;
  const eye0 = camera.position, fwd = new V3(-Math.sin(baseYaw), 0, -Math.cos(baseYaw));
  for (let k = 0; k < 24 && !r; k++) {
    const c = roadPoint(90, 170); if (!c) continue;
    const to = c.p.clone().setY(surfaceY(c.p.x, c.p.z) + 1.5).sub(eye0), L = to.length(); to.divideScalar(L);
    if (k > 20 || fwd.dot(to) < 0.2 || !rayFree(eye0.clone(), to, L - 2)) r = c;
  }
  if (!r) return;
  const black = kind === 'agent', lane = laneOf(r.h);
  const rot = new THREE.Quaternion(), y = carPose(r.p, r.dir, rot);
  const P = createPiece({ parts: TRUCK.parts, off: TRUCK.c.clone(), cuts: [], mats: [black ? vanPaint : truckPaint, carGlass, carTire, carCut, carHead, carTail], cutIdx: 3, kind: 'car',
    pos: r.p.clone().setY(y).add(TRUCK.c.clone().applyQuaternion(rot)), rot, kinematic: true, breakForce: 900 });
  P.loot = crateDrop(Math.random); P.lootName = black ? '검은 승합차 짐칸' : '군용 트럭 짐칸';
  const car = { P, c: TRUCK.c.clone(), pts: lane.slice(r.i), k: 0, u: 0, h: r.h, dir: r.dir.clone(),
    speed: 0, cruise: 12, vel: new V3(), pos: r.p.clone(), free: Infinity, blocked: 0, tick: 0, dead: false,
    goal: () => { const t = player.body.translation(); return new V3(t.x, 0, t.z); }, drop: { n, kind, t: 0, stuck: 0 } };
  P.car = car;
  cars.push(car);
  toast(black ? '검은 승합차가 이쪽으로 온다' : '군 트럭이 출동했다');
}
// 가까이 오면 서서 병력을 내린다. 오래 막히거나 너무 오래 걸리면 그 자리에서 내린다
function arrive(car, dt) {
  const d = car.drop, t = player.body.translation();
  d.t += dt; d.stuck = car.speed < 0.5 ? d.stuck + dt : 0;
  const near = Math.hypot(car.pos.x - t.x, car.pos.z - t.z) < 42;
  if (!d.stop && (near || d.stuck > 6 || d.t > 50)) { d.stop = true; car.cruise = 0; }
  if (!d.stop || car.speed > 0.15) return false;
  unload(car);
  return true;
}
function unload(car) {
  const d = car.drop, t = player.body.translation();
  car.parked = true; car.speed = 0; car.vel.set(0, 0, 0);
  const fwd = new V3(1, 0, 0).applyQuaternion(car.P.mesh.quaternion).setY(0).normalize(), side = rightOf(fwd);
  const goal = new V3(t.x, t.y - 0.85, t.z);
  for (let i = 0; i < d.n; i++) {
    const q = car.pos.clone().addScaledVector(side, (i % 2 ? -1 : 1) * (2.4 + Math.random() * 1.5)).addScaledVector(fwd, -3 - Math.floor(i / 2) * 1.3);
    enemies.spawn(d.kind, q.setY(surfaceY(q.x, q.z)), { goal: goal.clone().add(new V3((Math.random() - 0.5) * 20, 0, (Math.random() - 0.5) * 20)) });
  }
  sfx.impact?.(car.pos.clone(), 0.2);
}
function heatTick() {
  if (PEACE || net.on || wave >= WAVES.length || broken.size < WAVES[wave] || player.dead || opening.active || onTitle() || story.overlay || (story.on && story.day < 2)) return;
  dispatch(3 + wave, wave >= 3 && wave % 2 === 1 && !(story.on && story.day < 3) ? 'agent' : 'soldier');
  wave++;
}
// F: 가까운 시체나 군용 트럭을 뒤진다
function lootHere() {
  const t = player.body.translation(), me = new V3(t.x, t.y - 0.85, t.z);
  let got = enemies.lootNear(me), src = got && got.who + '의 몸';
  if (!got) {
    const P = pieces.find(q => q.loot && q.mesh.position.distanceTo(me) < q.r + 2.5);
    if (P) { got = P.loot; src = P.lootName; P.loot = null; }
  }
  if (!got) { toast('뒤질 것이 없다'); return; }
  if (got.mags && src.endsWith('의 몸')) story.arm();
  const r = gp.loot(got), bits = [];
  if (r.got.mags) bits.push(`탄창 ${r.got.mags}개`);
  for (const [, n] of Object.entries(r.got.rounds)) bits.push(`낱알 ${n}발`);
  for (const id of Object.keys(got.parts || {})) bits.push(ATTACH[id].name);
  if (r.left.length) bits.push(`주머니가 차서 탄창 ${r.left.length}개는 두고 옴`);
  sfx.clink();
  toast(`${src}: ${bits.join(', ') || '빈손'}`);
}

// ---------- 이야기 모드 ----------
// 가장 가까운 차선 위의 점(선분에 수선을 내려 찾는다)
function nearRoad(x, z) {
  let best = null, bd = Infinity;
  for (const h of plan.half) {
    const lane = laneOf(h);
    for (let k = 0; k < lane.length - 1; k++) {
      const a = lane[k], b = lane[k + 1], dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / L2, 0, 1), px = a.x + dx * t, pz = a.z + dz * t, d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd && onIsland(px, pz)) { bd = d; best = { p: new V3(px, 0, pz), dir: new V3(dx, 0, dz).normalize() }; }
    }
  }
  return best || { p: new V3(plan.start.x, 0, plan.start.z), dir: new V3(1, 0, 0) };
}
// 날 사이 섬 상태: 처음 있던 것 가운데 부서지거나 움직인 것(버스 정류장은 빼고). 다음 날 아침엔 철거된 셈으로 지운다
function goneIds() {
  const out = [];
  for (const o of initial) {
    if (o.id >= vehicleId) continue;
    const P = byId.get(o.id);
    if ((!P || P.dynamic) && !busPlan.stops.some(q => q.P?.id === o.id)) out.push(o.id);
  }
  return out;
}
function clearIds(ids) {
  const lots = [];
  for (const id of ids) { const P = byId.get(id); if (!P) continue; if (P.kind === 'bld' && P.foot > 12) lots.push(rubbleAt(P)); removePiece(P, true); }
  for (const L of lots) fenceAround(L, lots);
}
// 군이 밤새 헐어 낸 자리: 낮은 잔해 더미와 공사 펜스. 그 위로 걸어 다닐 수 있다
const rubbleGroup = new THREE.Group(); scene.add(rubbleGroup);
const rubbleMats = [new THREE.MeshStandardMaterial({ color: 0x8a8781, roughness: 0.95 }), new THREE.MeshStandardMaterial({ color: 0x6d6a64, roughness: 0.95 })];
const fenceMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.8 }), fenceStripe = new THREE.MeshStandardMaterial({ color: 0x2f6b3a, roughness: 0.8 });
const rubbleBox = new THREE.BoxGeometry(1, 1, 1), rubbleBodies = [];
function rubbleAt(P) {
  const g = P.mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox, q = P.mesh.quaternion, o = P.mesh.position, rnd = mulberry32(P.id * 7 + 3);
  const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z, cx = (bb.max.x + bb.min.x) / 2, cz = (bb.max.z + bb.min.z) / 2;
  const at = (lx, lz) => new V3(lx, 0, lz).applyQuaternion(q).add(o);
  const n = Math.min(90, Math.round(sx * sz / 6) + 8);
  for (const k of [0, 1]) {
    const im = new THREE.InstancedMesh(rubbleBox, rubbleMats[k], n);
    const m = new THREE.Matrix4(), e = new THREE.Euler(), s3 = new V3(), rq = new THREE.Quaternion();
    for (let i = 0; i < n; i++) {
      const lx = cx + (rnd() - 0.5) * sx * 0.9, lz = cz + (rnd() - 0.5) * sz * 0.9, w = at(lx, lz);
      // 가운데가 조금 높은 더미
      const mid = 1 - Math.max(Math.abs(lx - cx) / (sx / 2), Math.abs(lz - cz) / (sz / 2));
      s3.set(0.6 + rnd() * 2.2, 0.25 + rnd() * (0.4 + mid * 0.9), 0.6 + rnd() * 2.2);
      rq.setFromEuler(e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI, (rnd() - 0.5) * 0.5));
      m.compose(w.setY(groundH(w.x, w.z) + s3.y * 0.3), rq, s3);
      im.setMatrixAt(i, m);
    }
    im.castShadow = im.receiveShadow = true;
    rubbleGroup.add(im);
  }
  const c = at(cx, cz), body = world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(c.x, groundH(c.x, c.z) + 0.2, c.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
  world.createCollider(RAPIER.ColliderDesc.cuboid(sx * 0.45, 0.2, sz * 0.45).setCollisionGroups(GR.body), body);
  rubbleBodies.push(body);
  return { q: q.clone(), o: o.clone(), sx, sz, cx, cz, rnd };
}
// 펜스: 테두리를 1m 밖으로 두르고, 한 칸은 비워 둔다. 이웃한 철거지 안으로 들어가는 칸은 빼서 한 울타리로 묶는다
function fenceAround(L, lots) {
  const { q, o, sx, sz, cx, cz, rnd } = L, at = (lx, lz) => new V3(lx, 0, lz).applyQuaternion(q).add(o);
  const inside = (w, M) => { const l = w.clone().sub(M.o).applyQuaternion(M.q.clone().invert()); return Math.abs(l.x - M.cx) < M.sx / 2 + 1.6 && Math.abs(l.z - M.cz) < M.sz / 2 + 1.6; };
  const gapSide = Math.floor(rnd() * 4);
  for (let side = 0; side < 4; side++) {
    const along = side % 2 ? sz + 2 : sx + 2, segs = Math.max(1, Math.round(along / 2.4));
    for (let i = 0; i < segs; i++) {
      if (side === gapSide && Math.abs(i - segs / 2) < 1) continue;
      const t = (i + 0.5) / segs - 0.5;
      const lx = side === 0 ? cx + t * (sx + 2) : side === 1 ? cx + sx / 2 + 1 : side === 2 ? cx - t * (sx + 2) : cx - sx / 2 - 1;
      const lz = side === 0 ? cz - sz / 2 - 1 : side === 1 ? cz + t * (sz + 2) : side === 2 ? cz + sz / 2 + 1 : cz - t * (sz + 2);
      const w = at(lx, lz), y = groundH(w.x, w.z);
      if (lots.some(M => M !== L && inside(w, M))) continue;
      const panel = new THREE.Mesh(rubbleBox, i % 2 ? fenceMat : fenceStripe);
      panel.scale.set(along / segs - 0.05, 2, 0.06);
      panel.position.set(w.x, y + 1, w.z);
      panel.quaternion.copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(UP, side % 2 ? Math.PI / 2 : 0));
      panel.castShadow = panel.receiveShadow = true;
      rubbleGroup.add(panel);
    }
  }
}
function clearRubble() {
  for (const ch of rubbleGroup.children.slice()) { rubbleGroup.remove(ch); if (ch.isInstancedMesh) ch.dispose(); }
  for (const b of rubbleBodies) world.removeRigidBody(b);
  rubbleBodies.length = 0;
}
function buildingsInfo() {
  const out = [], b = new THREE.Box3();
  for (const P of pieces) {
    if (P.kind !== 'bld' || P.dynamic) continue;
    const g = P.mesh.geometry; if (!g.boundingBox) g.computeBoundingBox();
    b.copy(g.boundingBox).applyMatrix4(P.mesh.matrixWorld);
    const x = (b.min.x + b.max.x) / 2, z = (b.min.z + b.max.z) / 2;
    out.push({ x, z, h: b.max.y - groundH(x, z), area: (b.max.x - b.min.x) * (b.max.z - b.min.z) });
  }
  return out;
}
var hideout = makeHideout({ sfx });
var story = makeStory({ plan, scene, sfx, toast, enemies, gp, bench, hideout,
  me: () => { const t = player.body.translation(); return new V3(t.x, t.y - 0.85, t.z); },
  place: (x, z, yaw) => standUp({ x, z, yaw }),
  resetWorld: () => { if (!net.on) rebuild(); enemies.clear(); wave = 0; },
  surfaceY, nearRoad, buildings: buildingsInfo, parkTruck, goneIds, clearIds, dispatch,
  broken: () => broken.size, heal: () => { player.hp = 100; },
  lock: () => lockMouse(), unlock: () => document.exitPointerLock?.(), onEnd: () => toMenu(), mood: setMood });
// 제목 화면의 갈래: 이야기(저장된 날부터) 또는 자유(오프닝 없이 섬 전체, 작업대는 어디서나)
let playMode = qs.has('free') ? 'free' : 'story', newGame = false;
function showModes() {
  for (const b of document.querySelectorAll('#modes button')) b.classList.toggle('on', b.dataset.m === playMode);
  const sv = story.saved();
  $('storyInfo').innerHTML = playMode !== 'story' ? '파괴할수록 군이 출동한다. 부착물은 모두 주어진다.'
    : sv && !newGame ? `${sv.day}일차 아침부터 이어서 · 증거 ${sv.evidence}/3 <a href="#" id="storyNew">처음부터</a>`
    : story.elsewhere() && !newGame ? `섬 #${story.elsewhere().seed}에서 ${story.elsewhere().day}일차까지 했다 <a href="?seed=${story.elsewhere().seed}">그 섬으로</a> · 여기서 새로 하면 그 저장은 지워진다`
    : '누명을 쓴 연구원 한재윤의 엿새. 오프닝부터 시작한다.';
  $('storyNew')?.addEventListener('click', e => { e.preventDefault(); newGame = true; showModes(); });
}
for (const b of document.querySelectorAll('#modes button')) b.addEventListener('click', () => { playMode = b.dataset.m; showModes(); });
showModes();
function enterGame(after) {
  if (net.on || playMode === 'free') { if (story.on) story.stop(); enterCity(); gp.reset(); after?.(); return; }
  const sv = story.saved();
  if (sv && !newGame) { enterCity(); story.start(false); after?.(); return; }
  startOpening(() => { story.start(true); after?.(); });
}

// ---------- 체력 ----------
// 일정 수준(60)까지만 저절로 차오르고, 나머지는 잠으로 채운다(이야기 모드)
const HP_REGEN_TO = 60;
function hurt(n, why) {
  if (player.dead) return;
  player.hp = Math.max(0, player.hp - n); player.hurtAt = performance.now();
  if (player.hp <= 0) die(why || '쓰러졌다');
}
let hpShown = -1;
function updateHp(dt) {
  if (!player.dead && player.hp < HP_REGEN_TO && performance.now() - player.hurtAt > 5000) player.hp = Math.min(HP_REGEN_TO, player.hp + 4 * dt);
  const v = Math.round(player.hp);
  if (v !== hpShown) { hpShown = v; $('hpBar').style.width = v + '%'; $('hp').classList.toggle('low', v < 30); }
}
function bulletHit(hit, vel) {
  const p = hit.point, P = hit.object.userData.P, n = vel.clone().normalize().negate();
  const foe = hit.object.userData.enemy;
  if (foe) { enemies.damage(foe, 34, vel, !!hit.object.userData.head); sfx.hit(p, false); document.body.classList.add('hitmark'); clearTimeout(bulletHit.t); bulletHit.t = setTimeout(() => document.body.classList.remove('hitmark'), 110); for (let k = 0; k < 4; k++) dustP.spawn(p.x, p.y, p.z, -n.x + (Math.random() - 0.5), Math.random(), -n.z + (Math.random() - 0.5), 0.4); return; }
  for (let k = 0; k < 5; k++) debrisP.spawn(p.x + n.x * 0.05, p.y + n.y * 0.05, p.z + n.z * 0.05, n.x * 3 + (Math.random() - 0.5) * 4, n.y * 3 + Math.random() * 3, n.z * 3 + (Math.random() - 0.5) * 4, 0.3 + Math.random() * 0.4);
  for (let k = 0; k < 3; k++) dustP.spawn(p.x, p.y, p.z, n.x * 1.5 + (Math.random() - 0.5), n.y * 1.5 + Math.random() * 0.6, n.z * 1.5 + (Math.random() - 0.5), 0.6 + Math.random() * 0.8);
  sfx.hit(p, !!(P && (P.car || P.kind === 'bus')));
  // 이미 떨어져 나온 조각과 차는 탄을 맞으면 조금 밀린다(탄 4g × 900m/s를 조금 부풀림)
  if (P && P.dynamic && P.body && !mirror()) { const j = vel.clone().multiplyScalar(0.012); P.body.applyImpulseAtPoint({ x: j.x, y: j.y, z: j.z }, { x: p.x, y: p.y, z: p.z }, true); }
}

// ---------- 웹캠: 손 / 얼굴 (별도 일꾼에서 인식) ----------
const vision = { worker: null, ready: false, busy: false, sentAt: 0, streamed: false };
const handLog = makeHandLog();
const video = $('video');
let lastVT = -1, faceTick = 0;
const SLOW = 0.25;
const LEFT_MAGIC = false;   // 왼손 기능(시간·염력). 왼손/오른손 구분이 불안정해 꺼 둔다
// 손 모양 판정과 마법 발동은 gesture.js. 여기서는 세계에 닿는 일(마법, 붙잡기)만 넘겨준다
const handsCtl = makeHands({
  canAct: () => mode === 'magic' && !player.dead && !paused,
  cast: (kind, o) => cast(kind, o),
  leftMagic: LEFT_MAGIC,
  leftPose: (h, prev, p, now) => leftPose(h, prev, p, now),
  letGo: h => letGo(h),
});
const hands = handsCtl.hands, activeHands = handsCtl.activeHands;
const processHands = (res, now) => handsCtl.process(res, now, innerWidth, innerHeight);

// ---------- 왼손: 붙잡기 ----------
// 물체 위에서 쥐면 그 물체를, 허공에서 쥐면 시간을 붙잡는다. 펴면 놓는다.
function grabTarget(ndc, promote = true) {
  raycaster.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), camera);
  const hits = raycaster.intersectObjects([...aimMeshes(), lampInst.poles, lampInst.heads], false);
  for (const hit of hits) {
    if (hit.object.userData.P) return { P: hit.object.userData.P, point: hit.point.clone() };
    if (hit.object === lampInst.poles || hit.object === lampInst.heads) {
      const L = lamps[hit.instanceId];
      if (L && !L.P) return promote ? { P: promoteLamp(L), point: hit.point.clone() } : null;
    }
    break;   // 땅이나 바닥에 맞았으면 허공
  }
  let best = null, bd = 0.03;
  const q = new V3();
  for (const P of pieces) {
    if (viewBus()?.P === P) continue;
    q.copy(P.mesh.position).project(camera);
    if (q.z > 1) continue;
    const d = Math.hypot(q.x - ndc.x, q.y - ndc.y);
    if (d < bd) { bd = d; best = P; }
  }
  return best ? { P: best, point: best.mesh.position.clone() } : null;
}
function leftPose(h, prev, p, now) {
  if (p === FIST) {
    const t = grabTarget(toNdc(h));
    if (t && !t.P.busy) {
      const P = t.P, wasFixed = !P.dynamic;
      if (wasFixed) { makeDynamic(P, new V3(0, 0.6, 0)); spawnDust(P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 0.6, P.mesh.position.z, 10, Math.max(2, P.r)); }
      P.mesh.updateMatrixWorld();
      h.grab = { P, local: P.mesh.worldToLocal(t.point.clone()), dist: Math.max(3, t.point.distanceTo(camera.position)), size0: h.size, vel: new V3() };
      h.flash = now; h.flashKind = 'grab';
      logLine('왼손으로 움켜쥠', '염력', P.kind === 'bld' && wasFixed ? 1 : 0, '', P);
    } else {
      h.timeHold = true;
      h.flash = now; h.flashKind = 'stop';
    }
  } else if (prev === FIST) letGo(h);
}
function letGo(h) {
  if (h.grab) {
    const g = h.grab;
    if (pieces.includes(g.P) && g.P.dynamic) {
      const v = g.vel.clone(); if (v.length() > 55) v.setLength(55);
      g.P.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);   // 놓는 순간의 움직임 그대로 날아간다
    }
    h.grab = null;
  }
  h.timeHold = false;
}
// 붙잡은 물체를 손이 가리키는 곳으로 끌어온다(내 손은 시간 밖에 있으니 실제 시간 기준으로 따라온다)
function updateGrab(h, ts) {
  const g = h.grab, P = g.P;
  if (!pieces.includes(P) || !P.dynamic) { h.grab = null; return; }
  const want = clamp(g.dist * Math.pow(h.size / g.size0, 2.2), 3, 600);
  const target = camera.position.clone().addScaledVector(rayDir(toNdc(h)), want);
  const t = P.body.translation(), r = P.body.rotation();
  const cur = g.local.clone().applyQuaternion(_q.set(r.x, r.y, r.z, r.w)).add(new V3(t.x, t.y, t.z));
  const v = target.sub(cur).multiplyScalar(6);
  const vmax = 25 + 35 / Math.cbrt(Math.max(1, P.vol / 50));   // 큰 건물일수록 묵직하게
  if (v.length() > vmax) v.setLength(vmax);
  g.vel.lerp(v, 0.25);
  const k = 1 / Math.max(ts, 0.05);
  P.body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
  const av = P.body.angvel();
  P.body.setAngvel({ x: av.x * 0.8, y: av.y * 0.8, z: av.z * 0.8 }, true);   // 붙잡힌 물체는 잘 안 돈다
}

// ---------- 시간 ----------
// 나와 내 손은 시간 밖에 있다. 시간 배율은 물리, 파편, 불꽃, 먼지, 차에만 걸린다.
const time = { scale: 1, test: null, punchT: 0, punchCd: 0 };
function punch(sec) { if (net.on || time.punchCd > 0 || player.dead) return; time.punchT = sec; time.punchCd = 7; }
function updateTime(dt, now) {
  const L = hands.get('L');
  const leftUp = LEFT_MAGIC && mode === 'magic' && !player.dead && L && L.settled && now - L.seen < 300;
  let target = leftUp ? (L.timeHold ? 0 : SLOW) : 1;
  if (time.test !== null && !leftUp) target = time.test;
  // 뿔 손: 한 손이면 느리게, 두 손이면 멈춘다. 몸이 먹힌다(체력이 닳고, 15 아래로는 못 쓴다)
  const horns = net.on || player.dead || onTitle() ? 0 : [...hands.values()].filter(h => h.pose === HORN && now - h.seen < 300).length;
  const want = horns >= 2 && story.allows('stop') ? 0 : horns && story.allows('slow') ? SLOW : 1;
  if (want < 1) target = Math.min(target, want);
  if (target < 0.9 && !paused && !story.overlay && !player.dead) {
    if (player.hp <= 15) { target = 1; time.test = null; if (!time.spent) { time.spent = true; toast('몸이 버티지 못한다 — 시간이 다시 흐른다'); } }
    else { player.hp -= dt * (target < 0.05 ? 6 : 2); player.hurtAt = performance.now(); time.spent = false; }
  }
  time.punchCd -= dt;
  if (time.punchT > -0.5) time.punchT -= dt;
  if (time.punchT > 0) target = Math.min(target, 0.3);
  sfx.setSlow(time.punchT > 0);
  if (paused || onTitle() || story?.overlay) target = (paused || story?.overlay) && !net.on ? 0 : 1;   // 함께할 때는 메뉴를 열어도 세상이 멈추지 않는다
  time.scale += (target - time.scale) * Math.min(1, dt * 9);
  if (Math.abs(time.scale - target) < 0.004) time.scale = target;
  const st = time.punchT > -0.5 || paused || story?.overlay ? '' : time.scale < 0.02 ? 'stop' : time.scale < 0.9 ? 'slow' : '';
  if (st !== time.state) {
    time.state = st;
    document.body.classList.toggle('t-slow', st === 'slow');
    document.body.classList.toggle('t-stop', st === 'stop');
    $('timechip').textContent = st === 'stop' ? '시간 정지' : st === 'slow' ? '시간 ×¼' : '';
  }
}


let handFirst = 0, handLast = 0, twoSince = 0;
// 한 손이 보이면 마법, 두 손이 보이면(잠깐 이어지면) 이동. 손이 사라져도 이동.
function updateMode(now, count) {
  if (count >= 2) { if (!twoSince) twoSince = now; } else twoSince = 0;
  if (count === 1) { handLast = now; if (!handFirst) handFirst = now; } else handFirst = 0;
  if (onTitle() || paused || opening.active) return;
  if (twoSince) { if (mode === 'magic' && now - twoSince > 120) setMode('move'); return; }
  if (mode === 'move' && handFirst && now - handFirst > 150 && !player.dead) setMode('magic');
  if (mode === 'magic' && now - handLast > 650) setMode('move');
}
function setMode(m) {
  if (m === mode) return;
  if (m === 'move') { baseYaw += head.yawOff; basePitch = clamp(basePitch + head.pitchOff, -1.45, 1.45); head.yawOff = head.pitchOff = 0; }
  mode = m;
  document.body.classList.toggle('magic', m === 'magic');
  $('mode').textContent = m === 'magic' ? '마법' : '이동';
}

// 노린 것에 빛 테두리(오른손: 부술 것, 왼손: 붙잡을 것/붙잡은 것)
const hiSlots = { R: { P: null, lines: null, mat: new THREE.LineBasicMaterial({ color: 0xaaf5ff, transparent: true, opacity: 0.9 }) },
  L: { P: null, lines: null, mat: new THREE.LineBasicMaterial({ color: 0xc4a0ff, transparent: true, opacity: 0.9 }) } };
function setHighlight(slot, P, col) {
  const s = hiSlots[slot];
  if (col) s.mat.color.setRGB(col[0] / 255, col[1] / 255, col[2] / 255);
  if (P === s.P) return;
  if (s.lines) { s.lines.parent?.remove(s.lines); s.lines.geometry.dispose(); s.lines = null; }
  s.P = P;
  if (P) {
    s.lines = new THREE.LineSegments(new THREE.EdgesGeometry(P.mesh.geometry, 25), s.mat);
    s.lines.scale.setScalar(1.01);
    P.mesh.add(s.lines);
  }
}
function updateTarget(now) {
  let pr = null, pl = null, cr = null, cl = null;
  if (mode === 'magic' && !player.dead && !paused) {
    for (const h of activeHands(now)) {
      if (h.side === 'R' && [FIST, OPEN, MIDDLE].includes(h.pose)) { pr = aimAt(toNdc(h)).P; cr = handColor(h, now); }
      if (h.side === 'L' && LEFT_MAGIC) {
        if (h.grab) pl = h.grab.P;
        else if (h.pose === OPEN) pl = grabTarget(toNdc(h), false)?.P || null;
        cl = handColor(h, now);
      }
    }
  }
  if (pr && !pieces.includes(pr)) pr = null;
  if (pl && !pieces.includes(pl)) pl = null;
  setHighlight('R', pr, cr);
  setHighlight('L', pl === pr ? null : pl, cl);
}

// 머리 시점
const head = { enabled: false,   // 잠시 꺼 둠 (H로 다시 켤 수 있음)
  invert: false, neutral: null, calib: [], raw: null, yawOff: 0, pitchOff: 0, fov: 70, lastSeen: 0 };
function processFace(lm, now) {
  const n = lm[1], l = lm[234], r = lm[454], f = lm[10], c = lm[152];
  const fw = Math.abs(r.x - l.x), fh = Math.abs(c.y - f.y);
  if (fw < 0.02 || fh < 0.02) return;
  const yaw = (n.x - (l.x + r.x) / 2) / fw, pitch = -(n.y - (f.y + c.y) / 2) / fh;
  head.lastSeen = now;
  if (!head.neutral) {
    head.calib.push([yaw, pitch, fw]);
    if (head.calib.length >= 15) {
      head.neutral = [0, 1, 2].map(k => head.calib.reduce((a, v) => a + v[k], 0) / head.calib.length);
      head.calib = [];
      toast('머리 정면 기준 잡힘');
    }
    return;
  }
  head.raw = { y: (yaw - head.neutral[0]) / 0.22 * (head.invert ? -1 : 1), p: (pitch - head.neutral[1]) / 0.15, lean: fw / head.neutral[2] };
}
function shapeAxis(v, dz, sat) {
  const a = Math.abs(v);
  if (a < dz) return 0;
  return Math.sign(v) * Math.min(1, (a - dz) / (sat - dz));
}
function updateHead(dt, now) {
  let ty = 0, tp = 0, tf = 70;
  const live = head.enabled && head.raw && head.neutral && mode === 'magic' && now - head.lastSeen < 500;
  if (live) {
    ty = shapeAxis(head.raw.y, 0.12, 0.75) * 0.7;
    tp = shapeAxis(head.raw.p, 0.15, 0.85) * 0.45;
    if (Math.abs(head.raw.y) > 0.75) baseYaw += Math.sign(head.raw.y) * Math.min(1.8, (Math.abs(head.raw.y) - 0.75) * 3) * dt;
    if (head.raw.lean > 1.1) tf = 70 - Math.min(32, (head.raw.lean - 1.1) * 160);
  }
  const k = Math.min(1, dt * 7);
  head.yawOff += (ty - head.yawOff) * k;
  head.pitchOff += (tp - head.pitchOff) * k;
  head.fov += (tf - head.fov) * k;
  const fov = head.fov * gp.fovMul - gp.fovPunch;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
  let txt = '머리 시점: ' + (head.enabled ? '켬' : '끔');
  if (head.enabled && vision.ready) txt += !head.neutral ? ' · 정면을 보세요(기준 잡는 중)' : (now - head.lastSeen < 500 ? ' · 얼굴 인식됨' : ' · 얼굴 안 보임');
  $('headInfo').textContent = vision.ready ? txt : '';
}

function onVision(e) {
  const m = e.data;
  if (m.type !== 'result') return;
  vision.busy = false;
  if (m.error) { console.warn(m.error); return; }
  // 인식 결과가 '도착한' 시각을 기준으로 쓴다(보낸 시각을 쓰면 인식이 느린 컴퓨터에서 손이 늘 오래된 것으로 보여 화면에서 사라진다)
  const now = performance.now();
  // 걸린 시간: 일꾼이 카메라에서 읽은 순간(절대 시각)부터, 또는 보낸 순간부터
  handLog.result(m.hand, now, m.at ? performance.timeOrigin + now - m.at : now - m.t, m.cam);
  if (m.hand) { updateMode(now, processHands(m.hand, now)); drawCam(m.hand); }
  if (m.face) processFace(m.face, now);
  // 다음 화면을 기다리지 않고 바로 다음 장을 보낸다. 게임이 느릴 때 인식 횟수가 화면 수에 묶이지 않는다
  // (메인 스레드를 매 화면 40ms 쓰는 상황에서 초당 12회 → 23회, tools/vision-bench.html로 잼)
  pumpVision(now);
}
function onTitle() { return document.body.classList.contains('title'); }
let paused = false, wasLocked = false;
function enterCity() {
  $('start').classList.remove('on');
  document.body.classList.remove('title');
  played = 0;
  lockMouse();
}
// 오프닝 컷신을 보고 나서 섬으로
let openingAfter = null;
function startOpening(after) {
  if (net.on) { enterCity(); standUp(); after?.(); return; }    // 함께할 때는 컷신 없이 바로 들어간다
  $('start').classList.remove('on');
  document.body.classList.remove('title');
  document.activeElement?.blur?.();
  openingAfter = after;
  opening.start();
  lockMouse();
}
function setPaused(v) {
  if (v && (player.dead || onTitle())) return;
  paused = v;
  sfx.setPaused(v && !net.on);
  $('pauseText').textContent = net.on ? '함께하는 세상은 멈추지 않는다.' : '세상은 숨을 죽이고 기다린다.';
  $('pause').classList.toggle('on', v);
  if (v) { setMode('move'); document.exitPointerLock?.(); }
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === canvas) wasLocked = true;
  else if (wasLocked && !player.dead && !onTitle() && !paused && !bench.isOpen && (!story.overlay || story.overlay === 'hideout') && !$('howto').classList.contains('on')) setPaused(true);
});
async function startVision() {
  const st = $('status');
  const say = (t, busy) => {
    st.textContent = t;
    if (busy) { const b = document.createElement('div'); b.className = 'bar'; b.append(document.createElement('i')); st.append(b); }
  };
  try {
    $('go').disabled = true;
    say('웹캠 허락을 기다리는 중…', true);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 60 }, facingMode: 'user' }, audio: false });
    video.srcObject = stream;
    await video.play();
    say('손 인식 모델을 깨우는 중… (처음엔 10~30초)', true);
    const w = new Worker('vision-worker.js');
    const ready = await new Promise(res => { w.onmessage = ev => res(ev.data); w.onerror = ev => res({ type: 'error', msg: ev.message }); const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) && Number.isFinite(+q.get(k)) ? +q.get(k) : d); w.postMessage({ type: 'init', delegate: q.has('gpu') ? 'GPU' : 'CPU', det: num('det', 0.6), pres: num('pres', 0.5), track: num('track', 0.5) }); });
    if (ready.type !== 'ready') throw new Error(ready.msg || '인식 일꾼을 시작하지 못함');
    console.info('손 인식:', ready.delegate);
    w.onmessage = onVision;
    vision.worker = w;
    vision.ready = true;
    // ?stream: 카메라 영상을 일꾼에게 넘겨 일꾼이 읽게 한다(시험용). 크롬은 넘긴 영상을 메인 스레드를 거쳐 전달하므로
    // 게임이 메인 스레드를 오래 쓰면 오히려 느려진다(tools/vision-bench.html로 잼). 그래서 기본은 화면마다 한 장씩 보낸다
    if ('MediaStreamTrackProcessor' in window && new URLSearchParams(location.search).has('stream')) {
      try {
        const proc = new MediaStreamTrackProcessor({ track: stream.getVideoTracks()[0].clone() });
        w.postMessage({ type: 'stream', readable: proc.readable }, [proc.readable]);
        vision.streamed = true;
      } catch (err) { console.warn('카메라 영상을 일꾼에게 넘기지 못함:', err); }
    }
    console.info('손 인식 방식:', vision.streamed ? '일꾼이 카메라를 직접 읽음' : '화면마다 한 장씩');
    // 마우스를 잡으려면 클릭이 한 번 필요해서, 준비가 끝나면 "들어가기"를 누르게 한다
    say('');
    const menu = $('menu');
    menu.textContent = '';
    const b = document.createElement('button');
    b.className = 'btn primary'; b.id = 'enter'; b.innerHTML = '섬으로 들어가기 <small>손이 준비됐다</small>';
    b.addEventListener('click', () => enterGame(() => toast('손을 카메라 앞에 들어 보라')));
    const hb = document.createElement('button');
    hb.className = 'btn'; hb.textContent = '손짓 익히기';
    hb.addEventListener('click', () => $('howto').classList.add('on'));
    menu.append(b, hb);
    b.focus();
  } catch (err) {
    console.error(err);
    say('웹캠이나 인식 모델을 쓸 수 없어요: ' + (err?.message || err) + ' — "웹캠 없이 걷기"로 둘러볼 수 있어요.');
    $('go').disabled = false;
  }
}
function pumpVision(now) {
  if (!vision.ready || vision.streamed) return;
  if (vision.busy && now - vision.sentAt > 600) vision.busy = false;
  if (vision.busy || video.readyState < 2 || video.currentTime === lastVT) return;
  lastVT = video.currentTime;
  vision.busy = true;
  // 인식 모델은 시각이 늘 앞으로만 가야 한다(rAF 시각과 결과 도착 시각이 섞여 들어온다)
  now = Math.max(performance.now(), vision.sentAt + 1);
  vision.sentAt = now;
  const wantFace = head.enabled && (faceTick++ % 2 === 0);
  createImageBitmap(video).then(bm => vision.worker.postMessage({ type: 'frame', bitmap: bm, t: now, face: wantFace }, [bm])).catch(() => { vision.busy = false; });
}
$('go').addEventListener('click', () => startVision());
const newSeed = () => { location.search = '?seed=' + Math.floor(Math.random() * 999999); };
for (const id of ['howtoBtn', 'howtoBtn2']) $(id).addEventListener('click', () => $('howto').classList.add('on'));
$('howtoClose').addEventListener('click', () => $('howto').classList.remove('on'));
$('creditsBtn').addEventListener('click', () => $('credits').classList.add('on'));
$('creditsClose').addEventListener('click', () => $('credits').classList.remove('on'));
for (const id of ['newCity', 'newCity2']) $(id).addEventListener('click', newSeed);
for (const id of ['retry', 'retry2']) $(id).addEventListener('click', restart);
for (const id of ['menuBtn', 'menuBtn2']) $(id).addEventListener('click', toMenu);
$('resume').addEventListener('click', () => { setPaused(false); lockMouse(); });
// 설정 칸: 값을 바꾸면 바로 적용하고 저장한다
{
  const ids = { sens: 'setSens', vol: 'setVol', gfx: 'setGfx', invY: 'setInvY' };
  const apply = () => { sfx.setVolume(settings.vol); renderer.setPixelRatio(Math.min(devicePixelRatio, settings.gfx)); localStorage.setItem('awakening.settings', JSON.stringify(settings)); };
  for (const [k, id] of Object.entries(ids)) {
    const el = $(id); if (!el) continue;
    if (el.type === 'checkbox') el.checked = settings[k]; else el.value = settings[k];
    el.addEventListener('input', () => { settings[k] = el.type === 'checkbox' ? el.checked : +el.value; apply(); });
  }
  sfx.setVolume(settings.vol);
}
$('nocam').addEventListener('click', () => { $('handInfo').textContent = '웹캠 꺼짐'; document.body.classList.add('nocam'); enterGame(() => toast('웹캠 없이: 마법은 숫자 키(화면 가운데에), 총은 좌클릭')); });

// ---------- 함께하기: 참여코드 넣기 ----------
// 글자 칸을 쓰지 않고 누른 키를 직접 읽는다. 한글 입력 상태여도 영어 대문자로 들어간다
let codeText = '', joining = false;
function drawCode(msg = '', bad = false) {
  $('code').innerHTML = [0, 1, 2, 3].map(i => `<span class="${i === codeText.length ? 'cur' : ''}">${codeText[i] || ''}</span>`).join('');
  $('codeGo').disabled = joining || codeText.length < 4;
  $('codeMsg').textContent = msg; $('codeMsg').className = bad ? 'bad' : '';
}
function openRoom() { codeText = ''; $('room').classList.add('on'); document.activeElement?.blur?.(); drawCode(); }
function closeRoom() { if (!joining) $('room').classList.remove('on'); }
addEventListener('keydown', e => {
  if (!$('room').classList.contains('on')) return;
  if (e.code === 'Escape') { closeRoom(); return; }
  if (joining || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = /^(?:Key|Digit|Numpad)([A-Z0-9])$/.exec(e.code);
  if (k) { if (codeText.length < 4) codeText += k[1]; } else if (e.code === 'Backspace') codeText = codeText.slice(0, -1); else if ((e.code === 'Enter' || e.code === 'NumpadEnter') && codeText.length === 4) joinRoom(codeText); else return;
  e.preventDefault();
  if (!joining) drawCode();
});
addEventListener('paste', e => {
  if (!$('room').classList.contains('on') || joining) return;
  codeText = (e.clipboardData.getData('text') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); drawCode();
});
const JOIN_FAIL = { timeout: '연결하지 못했어요. 네트워크가 직접 연결을 막고 있을 수 있어요.', stuck: '들어가다 멈췄어요. 잠시 뒤 다시 해 보세요.' };
async function joinRoom(code) {
  if (joining) return;
  joining = true; codeText = code; $('room').classList.add('on'); drawCode('들어가는 중…'); joinStage = '';
  try {
    // 어디서 멈추든 70초가 지나면 그만두고 멈춘 단계를 알린다
    let dog;
    const m = await Promise.race([net.join(code), new Promise((_, no) => { dog = setTimeout(() => no(Object.assign(new Error('시간 초과'), { type: 'stuck', diag: '멈춘 단계: ' + (joinStage || '시작 전') })), 70000); })]).finally(() => clearTimeout(dog));
    joining = false; closeRoom(); sessionStorage.removeItem('reopen');
    history.replaceState(null, '', `?seed=${seed}&room=${code}`);
    $('status').textContent = m.host ? '방을 열었어요. 같은 코드를 넣은 사람이 이 섬으로 들어와요.' : '방에 들어왔어요. 깨어나면 같은 섬이에요.';
    showRoom();
  } catch (e) {
    if (e.type === 'reseed') { drawCode('그 방의 섬으로 가는 중…'); return; }       // 곧 페이지가 새로 열린다
    if (e.type === 'stuck') net.leave();
    joining = false;
    console.warn('방 접속 실패:', e.type, e.message, e.diag || '');
    // 무엇이 막혔는지 알 수 있게 ICE 진단을 함께 보여 준다
    drawCode((e.type === 'full' ? e.message : JOIN_FAIL[e.type] || '접속 서버에 닿지 못했어요. 잠시 뒤 다시 해 보세요.') + (e.diag ? ' [' + e.diag + ']' : ''), true);
  }
}
let ticker = null, drawnAt = performance.now();      // drawnAt: 마지막으로 화면을 그린 때
function showRoom() {
  const on = net.on;
  document.body.classList.toggle('multi', on);
  $('roomChip').textContent = $('titleRoom').textContent = on ? roomLabel() : '';
  // 창을 가려도 세계가 계속 흐르게, 화면과 상관없는 박자를 따로 둔다(방장이 다른 창을 보는 동안 모두가 멈추지 않도록)
  if (on && !ticker) {
    ticker = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 25)'])));
    ticker.onmessage = () => { const t = performance.now(); if (net.on && t - drawnAt > 200) step(t, false); };
  }
}
$('multi').addEventListener('click', openRoom);
$('codeGo').addEventListener('click', () => joinRoom(codeText));
$('codeRand').addEventListener('click', e => { if (joining) return; e.currentTarget.blur(); codeText = randomCode(); drawCode('이 코드를 친구에게 알려 주세요'); });
$('codeClose').addEventListener('click', closeRoom);
$('leaveRoom').addEventListener('click', toMenu);

// 웹캠 화면(V로 켜고 끔): 무엇을 인식했는지 확인용
const camCtx = $('camOverlay').getContext('2d');
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
function drawCam(res) {
  if (!$('cam').classList.contains('on')) return;
  const W = 320, H = 240;
  camCtx.clearRect(0, 0, W, H);
  camCtx.strokeStyle = '#aaf5ff';
  camCtx.lineWidth = 2;
  (res.landmarks || []).forEach(lm => {
    camCtx.beginPath();
    for (const [a, b] of BONES) { camCtx.moveTo((1 - lm[a].x) * W, lm[a].y * H); camCtx.lineTo((1 - lm[b].x) * W, lm[b].y * H); }
    camCtx.stroke();
  });
  $('handInfo').textContent = hands.size ? [...hands.values()].map(h => (h.side === 'L' ? '왼손 ' : '오른손 ') + (h.pose >= 0 ? POSE_NAMES[h.pose] : '?')).join(' · ') : '손이 안 보임';
  $('visStats').textContent = handLog.text(performance.now());
}

// ---------- 2D 겹침 화면 ----------
const fxc = $('fx'), g2 = fxc.getContext('2d');
function resize2d() { fxc.width = innerWidth * devicePixelRatio; fxc.height = innerHeight * devicePixelRatio; g2.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); }
resize2d();
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
function handColor(h, now) {
  if (h.side === 'L' && LEFT_MAGIC) {
    if (h.grab) return [255, 196, 110];
    if (h.timeHold) return [235, 242, 255];
    return [196, 160, 255];
  }
  if (h.pose === FIST) {
    const c = clamp((now - h.chargeAt) / 1000 / CHARGE_FULL, 0, 1);
    return mix([255, 214, 150], [255, 80, 30], c);
  }
  if (h.pose === INDEX) return [255, 226, 122];
  if (h.pose === HORN) return [196, 160, 255];
  if (h.pose === MIDDLE) return [220, 214, 204];
  return [170, 245, 255];
}
// 내 손을 따라 하는 마법 손(오른손은 청록, 왼손은 보라)
function drawHand(h, now, W, H, ghost) {
  if (!h.lm) return;
  const ox = ghost ? W / 2 : h.x * W, oy = ghost ? H / 2 : h.y * H;
  const { pts: P, grow } = handScreen(h, W, H, ox, oy);
  const col = ghost ? [220, 230, 240] : handColor(h, now);
  let charge = 0;
  if (!ghost && h.side === 'R' && h.pose === FIST) charge = clamp((now - h.chargeAt) / 1000 / CHARGE_FULL, 0, 1);
  const w = H * 0.011 * grow;
  g2.save();
  g2.globalAlpha = ghost ? 0.35 : 0.92;
  g2.shadowColor = rgba(col, 1);
  g2.shadowBlur = 10 + 26 * charge;
  g2.fillStyle = rgba(col, 0.22);
  g2.beginPath();
  [0, 1, 2, 5, 9, 13, 17].forEach((k, i) => (i ? g2.lineTo(P[k][0], P[k][1]) : g2.moveTo(P[k][0], P[k][1])));
  g2.closePath(); g2.fill();
  g2.strokeStyle = rgba(col, 0.95);
  g2.lineCap = 'round'; g2.lineJoin = 'round';
  for (const [a, b] of BONES) {
    g2.lineWidth = w * (b % 4 === 0 ? 0.7 : 1);
    g2.beginPath(); g2.moveTo(P[a][0], P[a][1]); g2.lineTo(P[b][0], P[b][1]); g2.stroke();
  }
  g2.fillStyle = '#fff';
  for (const k of [4, 8, 12, 16, 20]) { g2.beginPath(); g2.arc(P[k][0], P[k][1], w * 0.4, 0, Math.PI * 2); g2.fill(); }
  if (!ghost) {
    // 실제로 노리는 점(손바닥 중심)
    g2.shadowBlur = 6;
    g2.lineWidth = 1.5; g2.strokeStyle = rgba(col, 1);
    g2.beginPath(); g2.arc(ox, oy, 4, 0, Math.PI * 2); g2.stroke();
    // 왼손으로 시간을 붙잡고 있으면 손 둘레에 멈춘 시계 고리
    if (h.side === 'L' && h.timeHold) {
      g2.lineWidth = 2; g2.setLineDash([3, 5]);
      g2.beginPath(); g2.arc(ox, oy, H * 0.06 * grow, 0, Math.PI * 2); g2.stroke();
      g2.setLineDash([]);
    }
  }
  // 주먹에 힘이 모이는 고리: 안쪽 표시를 넘으면 펼 때 터진다
  if (charge > 0.05) {
    const r = H * 0.055 * grow, ready = charge * CHARGE_FULL >= CHARGE_MIN;
    g2.lineWidth = 2 + 3 * charge;
    g2.strokeStyle = rgba(col, ready ? 0.95 : 0.45);
    g2.beginPath(); g2.arc(ox, oy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * charge); g2.stroke();
    if (ready) {
      const pulse = 1 + 0.06 * Math.sin(now / 60);
      g2.lineWidth = 1.2; g2.strokeStyle = rgba(col, 0.5);
      g2.beginPath(); g2.arc(ox, oy, r * 1.25 * pulse, 0, Math.PI * 2); g2.stroke();
    }
  }
  // 발동한 순간의 번쩍임
  const f = (now - h.flash) / 350;
  if (f >= 0 && f < 1) {
    g2.globalAlpha = 1 - f;
    g2.lineWidth = 3;
    g2.strokeStyle = rgba(col, 1);
    g2.beginPath(); g2.arc(ox, oy, H * (0.04 + 0.1 * f) * grow, 0, Math.PI * 2); g2.stroke();
  }
  g2.restore();
}
function strokePath(path, toXY) {
  g2.beginPath();
  path.forEach((p, i) => { const [x, y] = toXY(p); if (i) g2.lineTo(x, y); else g2.moveTo(x, y); });
  g2.stroke();
}
// 나침반: 화면 위 가운데. 섬의 북쪽 = -z
const DIRS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
function drawCompass(W) {
  if (onTitle() || document.body.classList.contains('nohud')) return;
  const h = ((-(baseYaw + head.yawOff) * 180 / Math.PI) % 360 + 360) % 360, cx = W / 2, y = 22, PX = 3.2, SPAN = 62;
  g2.save();
  g2.font = '12px sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
  for (let a = Math.ceil((h - SPAN) / 5) * 5; a <= h + SPAN; a += 5) {
    const x = cx + (a - h) * PX, k = ((a % 360) + 360) % 360;
    g2.globalAlpha = 1 - Math.abs(a - h) / SPAN;
    g2.fillStyle = '#e8e2d6';
    if (k % 45 === 0) { g2.font = k % 90 === 0 ? 'bold 14px sans-serif' : '12px sans-serif'; g2.fillStyle = k === 0 ? '#ff8a6a' : '#e8e2d6'; g2.fillText(DIRS[k / 45], x, y); }
    else g2.fillRect(x - 0.5, y - (k % 15 === 0 ? 5 : 3), 1, k % 15 === 0 ? 10 : 6);
  }
  g2.globalAlpha = 0.9; g2.fillStyle = '#e8e2d6';
  g2.beginPath(); g2.moveTo(cx - 5, y + 14); g2.lineTo(cx + 5, y + 14); g2.lineTo(cx, y + 9); g2.fill();
  g2.font = '11px sans-serif'; g2.fillText(String(Math.round(h) % 360).padStart(3, '0'), cx, y + 24);
  g2.restore();
}
function draw2d(now) {
  const W = innerWidth, H = innerHeight;
  g2.clearRect(0, 0, W, H);
  drawCompass(W);
  g2.lineCap = 'round'; g2.lineJoin = 'round';
  // 방금 지워진 선: 하얗게 달아올랐다 식는다
  for (let i = slashes.length - 1; i >= 0; i--) {
    const s = slashes[i], p = (now - s.t0) / 600;
    if (p >= 1) { slashes.splice(i, 1); continue; }
    g2.globalAlpha = 1 - p;
    g2.shadowColor = '#ffd37a'; g2.shadowBlur = 30;
    g2.strokeStyle = '#fff6dc'; g2.lineWidth = CUT_PX * (1 - p * 0.6);
    strokePath(s.path, q => [(q.x + 1) / 2 * W, (1 - q.y) / 2 * H]);
  }
  g2.globalAlpha = 1; g2.shadowBlur = 0;
  if (mode !== 'magic' || player.dead || paused) return;
  const vnow = performance.now();
  for (const h of hands.values()) {
    if (vnow - h.seen > 400) continue;
    if (!h.settled) {
      drawHand(h, vnow, W, H, true);
      g2.fillStyle = 'rgba(255,255,255,.85)'; g2.font = '600 14px "IBM Plex Sans KR", sans-serif';
      g2.textAlign = 'center';
      g2.fillText('손을 멈추면 여기가 기준', W / 2, H / 2 + H * 0.12);
      g2.textAlign = 'start';
      continue;
    }
    // 검지로 긋는 중인 선(그린 그대로가 절단선)
    if (h.stroke && h.stroke.length > 1) {
      g2.save();
      g2.strokeStyle = 'rgba(255,226,122,.95)';
      g2.shadowColor = '#ffe27a'; g2.shadowBlur = 16; g2.lineWidth = CUT_PX * 0.6;
      strokePath(h.stroke, q => [q.x * W, q.y * H]);
      g2.restore();
    }
    drawHand(h, vnow, W, H, false);
  }
}

// ---------- 물리 진행 ----------
// 물리 한 걸음은 실제 시간 1/60초마다. 그 안에서 흐르는 세계의 시간은 시간 배율만큼.
const STEP = 1 / 60;
let acc = 0;
function physics(dt) {
  const ts = time.scale;
  acc = Math.min(acc + dt, STEP * 4);
  while (acc >= STEP) {
    const sdt = STEP * ts;
    if (mirror()) followBuses(sdt); else { updateCars(sdt); updateBuses(sdt); }
    for (const h of hands.values()) if (h.grab) updateGrab(h, ts);
    world.timestep = Math.max(sdt, STEP * 1e-4);
    world.step(events);
    acc -= STEP;
    const wake = [], mine = !mirror();
    events.drainContactForceEvents(ev => {
      if (!mine) return;
      const f = ev.totalForceMagnitude() * ts;   // 느린 시간에서는 같은 충격도 힘으로는 크게 잡히므로 되돌려 잰다
      for (const hd of [ev.collider1(), ev.collider2()]) {
        const P = byCollider.get(hd);
        if (P && !P.dynamic && f >= breakOf(P)) wake.push(P);
        const L = lampByCollider.get(hd);
        if (L && f >= 9.81 * 250) wake.push(promoteLamp(L));
      }
    });
    for (const P of wake) if (pieces.includes(P) && !P.dynamic) { makeDynamic(P); share('dust', P.mesh.position.x, groundH(P.mesh.position.x, P.mesh.position.z) + 1, P.mesh.position.z, P.kind === 'bld' ? 10 : 3, Math.max(1, P.r)); }
  }
  checkCrushed();
  if (mirror()) { followPieces(dt); return; }
  const anyCrack = cracks.length > 0;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const P = pieces[i];
    if (!P.dynamic) continue;
    const b = P.body;
    if (P.floatT > 0) { P.floatT -= dt * ts; if (P.floatT <= 0) { b.setGravityScale(1, true); b.setLinearDamping(0); } }
    if (b.isSleeping()) continue;
    const t = b.translation(), r = b.rotation();
    P.mesh.position.set(t.x, t.y, t.z);
    P.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    if (t.y < -40) { removePiece(P); continue; }
    // 바다에 떨어지면 물보라, 그다음엔 천천히 가라앉는다
    if (!P.wet && t.y < SEA_Y + 0.5 && !onIsland(t.x, t.z)) {
      P.wet = true;
      b.setLinearDamping(1.6); b.setAngularDamping(1.2);
      share('splash', t.x, t.z, P.r, P.vol);
    }
    if (anyCrack) {
      const g = overGap(t.x, t.z, P.r * 0.6);
      if (g !== P.gap) { P.gap = g; setGroups(P, g ? GR.bodyGap : GR.body); }
    }
    // 부딪힌 순간(속도가 갑자기 바뀜): 먼지와 흔들림
    const v = b.linvel();
    const dv = Math.hypot(v.x - P.prevVel.x, v.y - P.prevVel.y, v.z - P.prevVel.z);
    P.prevVel.set(v.x, v.y, v.z);
    if (dv > 4 && P.vol > 1.5 && ts > 0.05) {
      const cr = Math.cbrt(P.vol);
      share('impact', t.x, t.y, t.z, dv * cr / 70);
      if (P.kind === 'bld') share('debris', t.x, Math.max(groundH(t.x, t.z) + 0.3, t.y - cr * 0.5), t.z, Math.min(60, 3 + cr * 3), cr * 0.8, Math.min(12, dv));
    }
    if (dv > 5 && P.vol > 30 && ts > 0.05) {
      share('dust', t.x, Math.max(groundH(t.x, t.z) + 0.5, t.y - 3), t.z, Math.min(40, 4 + Math.cbrt(P.vol) * 1.5), Math.cbrt(P.vol));
      shakeAll(Math.min(1.2, dv * Math.cbrt(P.vol) / 300), P.mesh.position);
      // 아주 큰 덩어리가 세게 부딪히면: 땅을 타는 먼지 고리, 그리고 가까우면 아주 잠깐 느려지는 순간
      if (P.vol > 600 && dv > 7) {
        share('dring', t.x, t.z, P.r, Math.min(260, 60 + Math.cbrt(P.vol) * 10));
        if (camera.position.distanceTo(P.mesh.position) < 160) punch(0.55);
      }
    }
  }
}

// ---------- 루프 ----------
addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  resize2d();
  opening.resize(); hideout.resize();
});
let last = performance.now(), played = 0;
sfx.setCamera(eye);
const stepPos = new V3(); let stepAcc = 0;
function audioFrame(now, dt) {
  sfx.tick(now);
  const drawing = mode === 'magic' && !player.dead && !paused && [...hands.values()].some(h => h.pose === INDEX && h.stroke && h.stroke.length > 1 && now - h.seen < 300);
  sfx.hum(drawing);
  let nb = player.aboard, nd = nb ? 0 : 70;
  if (!nb) for (const b of buses) { const d = b.o.distanceTo(camera.position); if (d < nd) { nd = d; nb = b; } }
  sfx.busEngine(nb && !opening.active && !onTitle() && !paused ? (nb === player.aboard ? 1 : 0.9 / (1 + nd / 9)) : 0, nb ? nb.speed : 0, nb && nb.o);
  sfx.city(onTitle() ? 0.35 : opening.active ? 0 : hideout.active ? 0.12 : 1);
  sfx.cellar?.(hideout.active && !paused);
  sfx.setAlarm(broken.size ? Math.min(1, 0.25 + broken.size / 30) : 0);
  sfx.setUnder(camera.position.y < SEA_Y && !onIsland(camera.position.x, camera.position.z));
  // 발소리: 땅을 딛고 걸은 거리만큼
  if (!onTitle() && !opening.active && !player.dead && !paused && player.grounded) {
    const p = player.body.translation();
    const d = Math.hypot(p.x - stepPos.x, p.z - stepPos.z);
    if (d < 2) { stepAcc += d; if (stepAcc > (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 2.2 : 1.6)) { stepAcc = 0; sfx.step(); } }
    stepPos.set(p.x, 0, p.z);
  }
}
const shakeOff = new V3();
function frame(now) { drawnAt = performance.now(); step(now, true); requestAnimationFrame(frame); }
function step(now, draw) {
  // 첫 화면의 rAF 시각은 모듈을 다 읽은 시각보다 이를 수 있고, 함께할 때는 보조 타이머와 rAF가 번갈아 부른다. 거꾸로 간 시간은 0으로 본다
  const dt = clamp((now - last) / 1000, 0, 0.05);
  last = Math.max(last, now);
  pumpVision(now);
  updateTime(dt, now);
  if (opening.active) {
    if (!paused) opening.update(dt, now);
    audioFrame(now, dt);
    if (opening.active) { if (draw) renderer.render(opening.scene, opening.camera); return; }
  }
  // 아지트(지하)는 따로 그린다. 잠드는 연출은 바깥에서도 돌아야 한다
  if (hideout.active || story.overlay === 'sleep') hideout.update(dt, bench.isOpen || paused ? null : keys);
  if (hideout.active) { audioFrame(now, dt); if (draw) { const ex = renderer.toneMappingExposure; renderer.toneMappingExposure = 1; renderer.render(hideout.scene, hideout.camera); renderer.toneMappingExposure = ex; } $('clock').textContent = clockText(); return; }
  const gdt = dt * time.scale;
  if (onTitle()) {
    // 제목 화면: 섬 도시를 천천히 돈다
    const a = now / 1000 * 0.035 + 0.6;
    camera.position.set(Math.cos(a) * 360, 140, Math.sin(a) * 360);
    camera.lookAt(0, 10, 0);
  } else {
    if ((!paused && !story.overlay) || net.on) updatePlayer(dt);
    updateHead(dt, now);
    gp.update(dt, gunReady());
    updateHp(dt);
    heatTick();
    story.update(dt);
    if (enemies.list.length && !paused && !story.overlay) {
      const crushers = [];
      for (const P of pieces) if (P.dynamic && P.body && !P.mir) { const v = P.body.linvel(), sp = Math.hypot(v.x, v.y, v.z); if (sp > 5 && P.vol > 0.5) crushers.push({ p: P.mesh.position, r: Math.min(P.r3, 6), v: sp, vx: v.x, vz: v.z }); }
      enemies.update(gdt, now, crushers);
    }
    camera.rotation.set(clamp(basePitch + head.pitchOff + gp.viewPitch, -1.5, 1.5), baseYaw + head.yawOff + gp.viewYaw, player.dead ? Math.min(0.5, player.deadT) : 0);
    if (!paused && !player.dead) played += dt;
  }
  eye.position.copy(camera.position); eye.matrixWorld.copy(camera.matrixWorld);
  audioFrame(now, dt);
  for (let i = fx.length - 1; i >= 0; i--) if (!fx[i](gdt)) fx.splice(i, 1);
  physics(dt);
  if (!onTitle()) { rideBus(dt); easeCamera(dt); }
  updatePlayers(dt);
  netTick(now);
  busHud(now);
  updateTarget(performance.now());
  updateDust(gdt);
  seaNormal.offset.x += gdt * 0.0016; seaNormal.offset.y += gdt * 0.0009;
  shake *= Math.exp(-3 * dt);
  shakeOff.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(shake * 1.2);
  camera.position.add(shakeOff);
  document.body.classList.toggle('underwater', camera.position.y < SEA_Y && !onIsland(camera.position.x, camera.position.z));
  if (draw) { renderer.render(scene, camera); if (!onTitle()) gp.render(renderer); }
  camera.position.sub(shakeOff);
  if (draw) draw2d(now);
  $('clock').textContent = clockText();
}
const opening = makeOpening({ renderer, sfx,
  isFist: () => [...hands.values()].some(h => h.pose === FIST && performance.now() - h.seen < 300),
  pose: name => { const P = { fist: FIST, middle: MIDDLE, index: INDEX }[name]; return [...hands.values()].some(h => h.pose === P && performance.now() - h.seen < 300); },
  tip: () => { const h = [...hands.values()].find(h => h.pose === INDEX && performance.now() - h.seen < 300); return h ? toNdc(h) : null; },
  hasCam: () => vision.ready,
  onDone: () => { enterCity(); const f = openingAfter; openingAfter = null; f?.(); } });
requestAnimationFrame(frame);
if (CODE_RE.test(qs.get('room') || '')) joinRoom(qs.get('room'));

// 시험용: 브라우저 콘솔에서 상태 보기
window.__game = { handShape, SHAPE, net, players, byId, matList, initial, snapshot, restart, joinRoom, die, buses, busPlan, ringBell, atStop, busLocal, keys, plan, surfaceY, opening, startOpening, sfx, kit, pieces, cracks, broken, cast, carve, player, processHands, setMode, hands, world, splitPiece, crack, makeDynamic, V3, THREE, renderer, scene, camera,
  crumple, explode, disintegrate, classify, FIST, OPEN, INDEX, THUMB, MIDDLE, crumplePiece, fragment, cars, lamps, time, promoteLamp, onIsland, components, setPaused, updateMode, look: (y, p) => { baseYaw = y; basePitch = p; }, get mode() { return mode; }, gp, gunReady, bench, kick, hurt, enemies, dispatch, lootHere, kills, story, nearRoad, enterGame, hideout };

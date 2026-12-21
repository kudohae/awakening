// 오프닝 컷신(장면마다 조작 하나를 가르친다)
//  1. 세린 연구소: 최정훈이 냉각기를 건드려 시료 7호가 새고, 용기를 재윤의 손에 떠민다 (opening-lab.js)
//  2. 봉쇄된 출입문: 가운뎃손가락 → 문이 손 모양대로 재가 된다 (opening-lab.js)
//  3. 생일 저녁: TV 속보가 재윤을 범인으로 몬다 → 회수팀 요원이 들이닥친다 → 주먹 → 요원이 구겨진다
//  4. 20분 뒤: 아내가 아이들을 데리고 친정으로 떠난다
//  5. 창가: 검은 승합차들이 해무대교로 들어온다 → 검지로 긋기 → 다리가 끊긴다 (opening-bridge.js)
// Enter를 길게 누르면 다음 장으로 건너뛴다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeLab } from './opening-lab.js?v=1';
import { makeBridge } from './opening-bridge.js?v=1';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

export function makeOpening({ renderer, sfx, isFist, pose = () => false, tip = () => null, hasCam, onDone }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050506);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.03, 120);
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o });
  const box = (w, h, d, m, x, y, z, parent = scene) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b; };
  const cyl = (r0, r1, h, m, x, y, z, parent = scene, seg = 20) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, seg), m); c.position.set(x, y, z); c.castShadow = c.receiveShadow = true; parent.add(c); return c; };

  // ---------- 화면 위 덧씌움(자막, 안내, 눈꺼풀, 암전) ----------
  const css = document.createElement('style');
  css.textContent = `
#cine{position:fixed;inset:0;pointer-events:none;z-index:40;display:none}
body.cine #cine{display:block}
body.cine .hud,body.cine #cross,body.cine #fx{display:none!important}
#cine .lid{position:absolute;left:-5%;width:110%;height:56vh;background:#000}
#cine .lid.t{top:0;background:linear-gradient(#000 82%,rgba(0,0,0,0))}
#cine .lid.b{bottom:0;background:linear-gradient(rgba(0,0,0,0),#000 18%)}
#cine .veil{position:absolute;inset:0;background:#000;opacity:1}
#cine .white{position:absolute;inset:0;background:#fff8ee;opacity:0}
#cine .sub{position:absolute;left:50%;bottom:11vh;transform:translateX(-50%);max-width:80vw;text-align:center;font:500 24px/1.5 "IBM Plex Sans KR",sans-serif;color:#f3efe8;text-shadow:0 2px 6px #000,0 0 18px rgba(0,0,0,.8);opacity:0;transition:opacity .25s}
#cine .sub b{display:block;font:13px/1.6 "IBM Plex Sans KR",sans-serif;letter-spacing:.2em;color:#c9b9a4;opacity:.85}
#cine .sub b.r{color:#e0806a}
#cine .sub i{font-style:normal;color:#d9dde3;letter-spacing:.06em}
#cine .sub.shout{font-size:40px;font-weight:700;color:#fff;text-shadow:0 0 26px rgba(255,30,10,.75),0 3px 8px #000;animation:cineShout .09s linear infinite}
@keyframes cineShout{0%{margin:0 0 0 -3px}33%{margin:0 0 3px 3px}66%{margin:0 0 -2px -2px}}
#cine .dread{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at 55% 45%,rgba(20,0,0,0) 32%,rgba(40,0,0,.55) 72%,rgba(5,0,0,.95) 100%)}
#cine .hint{position:absolute;left:50%;bottom:24vh;transform:translateX(-50%);font:16px/1 "IBM Plex Sans KR",sans-serif;color:#fff;opacity:0;transition:opacity .6s;letter-spacing:.06em;
  padding:10px 18px;background:rgba(0,0,0,.35);border-radius:999px;display:flex;gap:10px;align-items:center}
#cine .hint .ic{font-size:22px;animation:cinePulse 1.6s ease-in-out infinite}
@keyframes cinePulse{50%{transform:scale(1.18)}}
#cine .skip{position:absolute;right:22px;bottom:18px;font:12px/1 "IBM Plex Sans KR",sans-serif;color:#fff;opacity:.35;letter-spacing:.08em}
#cine .skip i{display:block;height:2px;margin-top:6px;background:#fff;transform-origin:left;transform:scaleX(0)}
#cine .place{position:absolute;left:6vw;top:16vh;font:15px/1.4 "IBM Plex Sans KR",sans-serif;letter-spacing:.18em;color:#e9e4da;opacity:0;transition:opacity 1s;text-shadow:0 2px 8px #000}
#cine .flash{position:absolute;inset:0;opacity:0}
#cine canvas.stroke{position:absolute;inset:0;width:100%;height:100%;transition:opacity 1.2s}`;
  document.head.append(css);
  const ui = document.createElement('div'); ui.id = 'cine';
  ui.innerHTML = `<div class="dread"></div><div class="lid t"></div><div class="lid b"></div><div class="veil"></div><div class="white"></div>
    <div class="flash"></div><canvas class="stroke"></canvas><div class="place"></div>
    <div class="sub"></div><div class="hint"><span class="ic">✊</span><span class="tx"></span></div><div class="skip">Enter 길게 눌러 다음 장면으로<i></i></div>`;
  document.body.append(ui);
  const q = s => ui.querySelector(s);
  const lidT = q('.lid.t'), lidB = q('.lid.b'), veil = q('.veil'), white = q('.white'), subEl = q('.sub'), hintEl = q('.hint'), skipBar = q('.skip i'), dreadEl = q('.dread');
  function lids(o) { lidT.style.transform = `translateY(${-o * 105}%)`; lidB.style.transform = `translateY(${o * 105}%)`; }
  let subTimer;
  function say(who, line, sec = 2.6, cls = '') {
    clearTimeout(subTimer);
    subEl.innerHTML = '';
    subEl.classList.toggle('shout', cls.includes('shout')); cls = cls.replace('shout', '').trim();
    if (who) { const b = document.createElement('b'); b.textContent = who; if (cls) b.className = cls; subEl.append(b); }
    const s = document.createElement(who ? 'span' : 'i'); s.textContent = line; subEl.append(s);
    subEl.style.opacity = 1;
    subTimer = setTimeout(() => { subEl.style.opacity = 0; }, sec * 1000);
  }
  function hush() { clearTimeout(subTimer); subEl.style.opacity = 0; }
  const placeEl = q('.place'), flashEl = q('.flash'), strokeC = q('canvas.stroke'), sctx = strokeC.getContext('2d');
  let placeTimer;
  function caption(text, sec) { clearTimeout(placeTimer); placeEl.textContent = text; placeEl.style.opacity = 1; placeTimer = setTimeout(() => { placeEl.style.opacity = 0; }, sec * 1000); }
  function flash(color, sec) { flashEl.style.transition = 'none'; flashEl.style.background = color; flashEl.style.opacity = 1; requestAnimationFrame(() => { flashEl.style.transition = `opacity ${sec}s`; flashEl.style.opacity = 0; }); }
  function fadeIn(sec) { veil.style.transition = `opacity ${sec}s`; veil.style.opacity = 0; }
  function fadeOut(sec) { veil.style.transition = `opacity ${sec}s`; veil.style.opacity = 1; }
  // 검지로 그은 선(화면 좌표 -1..1)
  function drawStroke(path, final) {
    const W = strokeC.width = innerWidth, H = strokeC.height = innerHeight;
    sctx.clearRect(0, 0, W, H);
    strokeC.style.transition = 'none'; strokeC.style.opacity = 1;
    if (!path || path.length < 2) return;
    sctx.lineCap = sctx.lineJoin = 'round';
    for (const [w, c] of [[14, 'rgba(255,226,122,.25)'], [4, 'rgba(255,240,190,.95)']]) {
      sctx.lineWidth = w; sctx.strokeStyle = c; sctx.beginPath();
      path.forEach((p, i) => { const x = (p.x + 1) / 2 * W, y = (1 - p.y) / 2 * H; if (i) sctx.lineTo(x, y); else sctx.moveTo(x, y); });
      sctx.stroke();
    }
    if (final) requestAnimationFrame(() => { strokeC.style.transition = 'opacity 1.2s'; strokeC.style.opacity = 0; });
  }

  // ---------- 식당 ----------
  const dining = new THREE.Group(); scene.add(dining);
  const walls = new THREE.Mesh(new THREE.BoxGeometry(6, 2.7, 5.6), mat(0x7d6c5c, { side: THREE.BackSide }));
  walls.position.set(0, 1.35, -0.3); walls.receiveShadow = true; dining.add(walls);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 5.6), mat(0x4a3121, { roughness: 0.6 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.002, -0.3); floor.receiveShadow = true; dining.add(floor);
  box(6, 0.12, 0.03, mat(0x3a2a1e), 0, 0.06, -3.08, dining);
  // 창문: 밤의 도시
  const nightTex = (() => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 192; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 192); gr.addColorStop(0, '#05070d'); gr.addColorStop(1, '#141b2c'); g.fillStyle = gr; g.fillRect(0, 0, 256, 192);
    for (let b = 0; b < 9; b++) { const x = b * 30 + Math.random() * 10, w = 18 + Math.random() * 14, h = 60 + Math.random() * 110;
      g.fillStyle = '#0a0d14'; g.fillRect(x, 192 - h, w, h);
      for (let y = 192 - h + 4; y < 188; y += 7) for (let xx = x + 2; xx < x + w - 3; xx += 5) if (Math.random() < 0.3) { g.fillStyle = Math.random() < 0.7 ? '#e9c27a' : '#9fc2e8'; g.fillRect(xx, y, 2, 3); } }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.1), new THREE.MeshBasicMaterial({ map: nightTex }));
  win.position.set(-2.985, 1.5, -0.6); win.rotation.y = Math.PI / 2; dining.add(win);
  const frameM = mat(0x2c2219);
  box(0.06, 0.06, 1.7, frameM, -2.96, 2.06, -0.6, dining); box(0.06, 0.06, 1.7, frameM, -2.96, 0.94, -0.6, dining);
  box(0.06, 1.2, 0.06, frameM, -2.96, 1.5, -1.45, dining); box(0.06, 1.2, 0.06, frameM, -2.96, 1.5, 0.25, dining); box(0.05, 1.1, 0.04, frameM, -2.96, 1.5, -0.6, dining);
  // 문(식탁 너머 오른쪽 벽)과 그 뒤의 어두운 복도
  const hall = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 2.1), new THREE.MeshBasicMaterial({ color: 0x020203 }));
  hall.position.set(1.8, 1.05, -3.085); dining.add(hall);
  const doorPivot = new THREE.Group(); doorPivot.position.set(1.33, 0, -3.04); dining.add(doorPivot);
  box(0.93, 2.08, 0.05, mat(0x5b4030, { roughness: 0.55 }), 0.465, 1.04, 0, doorPivot);
  cyl(0.025, 0.025, 0.05, mat(0xc8b27a, { metalness: 0.8, roughness: 0.3 }), 0.84, 1.0, 0.04, doorPivot).rotation.x = Math.PI / 2;
  box(0.08, 2.18, 0.08, frameM, 1.3, 1.09, -3.05, dining); box(0.08, 2.18, 0.08, frameM, 2.3, 1.09, -3.05, dining); box(1.08, 0.08, 0.08, frameM, 1.8, 2.16, -3.05, dining);
  const hallLight = new THREE.SpotLight(0xa9c4ff, 0, 12, 0.62, 0.55, 1.1);
  hallLight.position.set(1.95, 2.0, -3.05); hallLight.target.position.set(0.75, 0.7, 0.6); hallLight.castShadow = true; hallLight.shadow.mapSize.set(1024, 1024); hallLight.shadow.bias = -0.002;
  dining.add(hallLight, hallLight.target);
  // TV(뒷벽 왼쪽): 처음엔 만화, 곧 속보
  const tvC = document.createElement('canvas'); tvC.width = 320; tvC.height = 180; const tx = tvC.getContext('2d');
  const tvTex = new THREE.CanvasTexture(tvC); tvTex.colorSpace = THREE.SRGBColorSpace;
  box(1.12, 0.68, 0.06, mat(0x0d0d0f, { roughness: 0.4 }), -1.35, 1.5, -3.04, dining);
  const tvFace = new THREE.Mesh(new THREE.PlaneGeometry(1.04, 0.6), new THREE.MeshBasicMaterial({ map: tvTex })); tvFace.position.set(-1.35, 1.5, -3.005); dining.add(tvFace);
  const tvLight = new THREE.PointLight(0x9fc0ff, 0.8, 4, 1.6); tvLight.position.set(-1.35, 1.5, -2.6); dining.add(tvLight);
  let tvMode = 'show';
  function drawTv(now) {
    if (tvMode === 'show') {
      tx.fillStyle = '#7ec8f0'; tx.fillRect(0, 0, 320, 180); tx.fillStyle = '#6cc46a'; tx.fillRect(0, 120, 320, 60);
      const b = Math.sin(now / 300) * 8;
      tx.fillStyle = '#f4d04a'; tx.beginPath(); tx.arc(110, 100 + b, 26, 0, 7); tx.fill();
      tx.fillStyle = '#e86a9a'; tx.beginPath(); tx.arc(210, 104 - b, 22, 0, 7); tx.fill();
      tx.fillStyle = '#222'; for (const [x, y] of [[102, 94 + b], [118, 94 + b], [204, 98 - b], [216, 98 - b]]) tx.fillRect(x, y, 4, 4);
      tvLight.color.setHex(0xbfe0ff);
    } else {
      tx.fillStyle = '#10161f'; tx.fillRect(0, 0, 320, 180);
      tx.fillStyle = '#5a6470'; tx.fillRect(196, 20, 100, 104);
      tx.fillStyle = '#d6b496'; tx.beginPath(); tx.arc(246, 58, 20, 0, 7); tx.fill();
      tx.fillStyle = '#3a3e46'; tx.fillRect(218, 82, 56, 42); tx.fillStyle = '#111'; tx.fillRect(234, 54, 9, 4); tx.fillRect(250, 54, 9, 4);
      tx.fillStyle = '#c8202a'; tx.fillRect(0, 128, 320, 52);
      tx.fillStyle = '#fff'; tx.font = 'bold 15px sans-serif'; tx.fillText('속보', 10, 146);
      tx.font = 'bold 14px sans-serif'; tx.fillText('세린첨단물성 위험 시료 유출', 54, 146);
      tx.font = '13px sans-serif'; tx.fillText('연구원 한모 씨 시료 갖고 잠적… "접근 말라"', 10, 170);
      tx.fillStyle = '#e9eef4'; tx.font = '12px sans-serif'; tx.fillText('최정훈 팀장 · 세린첨단물성', 192, 140 - 4 - 0);
      tx.fillStyle = (now / 500 | 0) % 2 ? '#ff3a3a' : '#10161f'; tx.beginPath(); tx.arc(16, 18, 6, 0, 7); tx.fill();
      tx.fillStyle = '#fff'; tx.font = 'bold 12px sans-serif'; tx.fillText('LIVE', 28, 23);
      tvLight.color.setHex(0xd0dcff);
    }
    tvTex.needsUpdate = true;
    tvLight.intensity = 0.7 + Math.random() * 0.25;
  }
  // 식탁과 의자
  const wood = mat(0x6b4a30, { roughness: 0.5 });
  box(1.15, 0.05, 1.95, wood, 0, 0.74, 0, dining);
  for (const [x, z] of [[-0.5, -0.9], [0.5, -0.9], [-0.5, 0.9], [0.5, 0.9]]) box(0.06, 0.72, 0.06, wood, x, 0.36, z, dining);
  function chair(x, z, ry) {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = ry; dining.add(c);
    box(0.44, 0.05, 0.42, wood, 0, 0.45, 0, c); box(0.44, 0.55, 0.04, wood, 0, 0.75, -0.2, c);
    for (const [a, b] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) box(0.04, 0.45, 0.04, wood, a, 0.225, b, c);
    return c;
  }
  // 상차림: 딸의 생일. 가운데 칠면조, 딸 앞에 초 여섯 개 켠 케이크, 스튜 냄비와 샐러드 (Food Kit 모델)
  const TOP = 0.766, dishes = new THREE.Group(); dining.add(dishes);
  const china = mat(0xf1ede4, { roughness: 0.3 }), steel = mat(0xc9ced2, { metalness: 0.85, roughness: 0.28 }), napkin = mat(0x9c3b3b, { roughness: 0.95 });
  const item = (x, z, ry = 0) => { const g = new THREE.Group(); g.position.set(x, TOP, z); g.rotation.y = ry; g.userData = { y: TOP, v: 0, t: 9 }; dishes.add(g); return g; };
  const loader = new GLTFLoader(), cache = new Map();
  const food = (name, parent, scale, x = 0, y = 0, z = 0, ry = 0, rx = 0) => {
    if (!cache.has(name)) cache.set(name, loader.loadAsync('assets/food/' + name + '.glb'));
    return cache.get(name).then(gltf => {
      const m = gltf.scene.clone(true), holder = new THREE.Group();
      m.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; if (name.startsWith('utensil')) o.material = steel; } });
      holder.add(m); holder.scale.setScalar(scale); holder.position.set(x, y, z); holder.rotation.set(rx, ry, 0); parent.add(holder);
      return holder;
    }).catch(e => console.warn('음식 모델을 못 불러옴:', name, e));
  };
  function plate(g, R, y = 0) { cyl(R, R * 0.62, 0.016, china, 0, y + 0.008, 0, g, 32); const rim = new THREE.Mesh(new THREE.TorusGeometry(R * 0.97, 0.005, 6, 40), china); rim.rotation.x = Math.PI / 2; rim.position.y = y + 0.017; rim.castShadow = true; g.add(rim); }
  // 사람 앞의 한 벌: 접시, 포크, 나이프, 냅킨 (ry: 앉은 사람이 보는 방향)
  function setting(x, z, ry, ...eats) {
    const g = item(x, z, ry); plate(g, 0.115);
    for (const [n, sc, fx, fz, r = 0] of eats) food(n, g, sc, fx, 0.017, fz, r);
    box(0.06, 0.003, 0.16, napkin, 0.165, 0.002, 0, g);
    food('utensil-fork', g, 0.34, 0.165, 0.004, 0, Math.PI / 2); food('utensil-knife', g, 0.32, -0.155, 0.002, 0, Math.PI / 2);
    return g;
  }
  setting(0, 0.79, Math.PI, ['meat-ribs', 0.28, -0.02, 0.02, 0.3], ['tomato-slice', 0.26, 0.06, -0.045], ['tomato-slice', 0.26, 0.04, -0.065]);
  setting(-0.43, 0.25, Math.PI / 2, ['skewer-vegetables', 0.3, 0, 0.025, 0.2], ['skewer-vegetables', 0.3, 0, -0.03, -0.1]);
  setting(0.43, -0.25, -Math.PI / 2, ['meat-patty', 0.28, 0.035, 0.01], ['corn', 0.3, -0.045, 0.01]);
  setting(0, -0.84, 0, ['donut-sprinkles', 0.3, 0.035, 0], ['strawberry', 0.24, -0.05, 0.02], ['strawberry', 0.22, -0.04, -0.045]);
  { const g = item(0, 0.06, 0.25); plate(g, 0.25); food('turkey', g, 0.45, 0, 0.016, 0, 0.2);
    for (const [x, z, n] of [[0.2, 0.12, 'tomato-slice'], [-0.2, 0.1, 'tomato-slice'], [0.16, -0.17, 'tomato-slice'], [-0.12, -0.19, 'tomato-slice']]) food(n, g, 0.3, x, 0.018, z); }
  const cake = item(0, -0.46), flames = new THREE.Group(); cyl(0.15, 0.15, 0.012, china, 0, 0.075, 0, cake, 32); cyl(0.02, 0.06, 0.07, china, 0, 0.035, 0, cake);
  const cakeLight = new THREE.PointLight(0xff9a3c, 0, 2.2, 1.8);
  food('cake-birthday', cake, 0.42, 0, 0.08, 0).then(h => {
    if (!h) return;
    // 초 끝(가장 높은 점들)을 찾아 불꽃을 올린다
    h.updateMatrixWorld(true); cake.updateMatrixWorld(true);
    const inv = cake.matrixWorld.clone().invert(), tips = [], v = new V3(); let top = -1;
    const each = fn => h.traverse(o => { if (o.isMesh) { const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) fn(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv)); } });
    each(p => { top = Math.max(top, p.y); });
    each(p => { if (p.y > top - 0.004 && !tips.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 0.02)) tips.push(p.clone()); });
    const fg = new THREE.SphereGeometry(0.006, 8, 8), fm = new THREE.MeshBasicMaterial({ color: 0xffc866 });
    for (const p of tips) { const f = new THREE.Mesh(fg, fm); f.position.set(p.x, p.y + 0.011, p.z); f.scale.y = 2; flames.add(f); }
  });
  cake.add(flames); cakeLight.position.y = 0.3; cake.add(cakeLight);
  food('pot-stew', item(-0.34, -0.22), 0.37, 0, 0, 0, 0.9);
  food('salad', item(0.36, 0.2), 0.38, 0, 0, 0, 0.4);
  { const g = item(0.32, -0.6, 0.5); plate(g, 0.12); food('pie', g, 0.22, 0, 0.016, 0); }
  { const g = item(-0.33, -0.6); plate(g, 0.1); food('grapes', g, 0.26, -0.03, 0.016, 0, 0, 0.9); food('strawberry', g, 0.26, 0.045, 0.016, 0.02); food('strawberry', g, 0.24, 0.04, 0.016, -0.04); food('cupcake', g, 0.17, -0.02, 0.016, 0.06); }
  { const g = item(-0.28, 0.55, 0.5); box(0.34, 0.014, 0.15, mat(0x8a5d38, { roughness: 0.7 }), 0, 0.007, 0, g); food('loaf-baguette', g, 0.36, 0, 0.014, 0); }
  food('fries', item(0.45, -0.02), 0.28, 0, 0, 0, 0.6);
  food('wine-red', item(-0.46, 0.0), 0.42);
  const myGlass = item(0.23, 0.6); food('glass-wine', myGlass, 0.34); food('glass-wine', item(-0.5, 0.45), 0.34);
  food('soda-glass', item(0.5, -0.45), 0.3); food('soda-glass', item(0.2, -0.76), 0.3);
  food('pepper-mill', item(0.17, 0.42), 0.26); food('shaker-salt', item(0.24, 0.44), 0.3);
  // 식탁이 흔들리면 그릇들이 저마다 튀어 오른다
  function jolt(k) { for (const g of dishes.children) { g.userData.v = k * (0.5 + Math.random()); g.userData.t = 0; } }
  function moveDishes(dt) {
    for (const g of dishes.children) {
      const u = g.userData; if (u.t > 2) continue;
      u.t += dt; const h = u.v * u.t - 4.9 * u.t * u.t;
      g.position.y = u.y + Math.max(0, h);
      if (h < 0 && u.v > 0.12) { u.v *= 0.35; u.t = 0; } else if (h < 0) u.t = 9;
    }
    if (st.topple > 0) { st.topple = Math.max(0, st.topple - dt * 3.5); myGlass.rotation.z = -Math.PI / 2 * ease(1 - st.topple); }
  }
  // 식탁 위 등
  const lamp = new THREE.Group(); lamp.position.set(0, 2.7, 0); dining.add(lamp);
  cyl(0.004, 0.004, 0.7, mat(0x111111), 0, -0.35, 0, lamp);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 28, 1, true), mat(0x2b2a27, { side: THREE.DoubleSide, roughness: 0.5 }));
  shade.position.y = -0.78; lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2b0 })); bulb.position.y = -0.85; lamp.add(bulb);
  const lampLight = new THREE.PointLight(0xffc483, 9, 9, 1.6);
  lampLight.position.y = -0.86; lampLight.castShadow = true; lampLight.shadow.mapSize.set(1024, 1024); lampLight.shadow.bias = -0.002; lampLight.shadow.radius = 4; lamp.add(lampLight);
  const dinLights = new THREE.Group(); dining.add(dinLights);
  dinLights.add(new THREE.HemisphereLight(0x5a5560, 0x4a3022, 1.5));
  const moon = new THREE.DirectionalLight(0x6d83b5, 0.35); moon.position.set(-6, 3, -1); dinLights.add(moon);

  // ---------- 사람 ----------
  const SKIN = 0xd8a88a;
  function person(o) {
    const s = o.s || 1, g = new THREE.Group();
    const hipY = o.seated ? 0.47 : 0.93 * s;
    const upper = new THREE.Group(); upper.position.y = hipY; g.add(upper);
    const top = mat(o.shirt), skin = mat(o.skin ?? SKIN, { roughness: 0.7 }), hairM = mat(o.hair ?? 0x1a1411, { roughness: 0.9 }), legM = mat(o.pants ?? 0x2b2d33);
    const meshes = [];
    const add = (m, parent) => { m.castShadow = m.receiveShadow = true; parent.add(m); meshes.push(m); return m; };
    const torso = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.16 * s, 0.3 * s, 6, 14), top), upper); torso.position.y = 0.29 * s; torso.scale.z = 0.72;
    const neck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.045 * s, 0.05 * s, 0.1 * s, 10), skin), upper); neck.position.y = 0.6 * s;
    const head = new THREE.Group(); head.position.y = 0.73 * s; upper.add(head);
    const hr = (o.kid ? 0.115 : 0.105) * s;
    const skull = add(new THREE.Mesh(new THREE.SphereGeometry(hr, 22, 16), o.mask ? mat(0x101012, { roughness: 0.95 }) : skin), head); skull.scale.set(0.9, 1.08, 1);
    const eyeM = o.mask ? new THREE.MeshBasicMaterial({ color: 0xe9eef2 }) : mat(0x161210, { roughness: 0.3 });
    if (o.mask) { const band = add(new THREE.Mesh(new THREE.BoxGeometry(hr * 1.25, hr * 0.32, 0.03), skin), head); band.position.set(0, hr * 0.15, hr * 0.86); }
    for (const sx of [-1, 1]) { const e = add(new THREE.Mesh(new THREE.SphereGeometry(hr * 0.1, 8, 6), eyeM), head); e.position.set(sx * hr * 0.36, hr * 0.15, hr * (o.mask ? 1.02 : 0.92)); }
    if (!o.mask) {
      const hair = add(new THREE.Mesh(new THREE.SphereGeometry(hr * 1.07, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), hairM), head); hair.position.set(0, hr * 0.06, -hr * 0.06); hair.rotation.x = -0.25;
      if (o.long) { const back = add(new THREE.Mesh(new THREE.BoxGeometry(hr * 1.8, hr * 2.6, hr * 0.5), hairM), head); back.position.set(0, -hr * 0.8, -hr * 0.65); }
      if (o.pony) { const p = add(new THREE.Mesh(new THREE.SphereGeometry(hr * 0.45, 12, 10), hairM), head); p.position.set(0, -hr * 0.1, -hr * 1.15); }
    } else { const hood = add(new THREE.Mesh(new THREE.SphereGeometry(hr * 1.22, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), top), head); hood.position.set(0, hr * 0.02, -hr * 0.12); hood.rotation.x = -0.45; }
    const arms = [];
    for (const sx of [-1, 1]) {
      const a = new THREE.Group(); a.position.set(sx * 0.2 * s, 0.5 * s, 0); upper.add(a);
      const sleeve = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.05 * s, 0.42 * s, 4, 10), top), a); sleeve.position.y = -0.24 * s;
      const hand = add(new THREE.Mesh(new THREE.SphereGeometry(0.048 * s, 10, 8), skin), a); hand.position.y = -0.5 * s; hand.scale.set(0.9, 1.15, 0.7);
      a.userData.hand = hand; arms.push(a);
    }
    const legs = [];
    for (const sx of [-1, 1]) {
      const l = new THREE.Group(); l.position.set(sx * 0.09 * s, hipY, 0); g.add(l);
      if (o.seated) {
        const th = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.07 * s, 0.32 * s, 4, 10), legM), l); th.rotation.x = Math.PI / 2; th.position.z = 0.2 * s;
        const sh = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.06 * s, 0.32 * s, 4, 10), legM), l); sh.position.set(0, -0.24, 0.4 * s);
      } else {
        const lg = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.075 * s, 0.72 * s, 4, 10), legM), l); lg.position.y = -0.44 * s;
        const shoe = add(new THREE.Mesh(new THREE.BoxGeometry(0.11 * s, 0.07 * s, 0.24 * s), mat(0x111111)), l); shoe.position.set(0, -0.9 * s, 0.05 * s);
      }
      legs.push(l);
    }
    const p = { g, upper, head, arms, legs, meshes, look: new V3(), lookW: 0, lean: 0, leanT: 0, arm: 0, armT: 0, rest: [] };
    arms.forEach(a => p.rest.push(a.quaternion.clone()));
    return p;
  }
  const qTmp = new THREE.Quaternion(), qPrev = new THREE.Quaternion();
  // 머리를 천천히 target 쪽으로
  function turnHead(p, target, k) {
    qPrev.copy(p.head.quaternion);
    p.head.lookAt(target);
    qTmp.copy(p.head.quaternion);
    p.head.quaternion.copy(qPrev).slerp(qTmp, k);
  }
  function seat(p, x, z, ry, y = 0) { p.g.position.set(x, y, z); p.g.rotation.y = ry; dining.add(p.g); chair(x - Math.sin(ry) * 0.05, z - Math.cos(ry) * 0.05, ry); }
  const wife = person({ shirt: 0x8a5a6a, long: true, hair: 0x231915, seated: true });
  const son = person({ shirt: 0x3d6a8c, s: 0.8, kid: true, seated: true, hair: 0x15100d });
  const daughter = person({ shirt: 0xd9b54a, s: 0.72, kid: true, seated: true, pony: true, hair: 0x1d1410 });
  seat(wife, -0.82, 0.25, Math.PI / 2); seat(son, 0.82, -0.25, -Math.PI / 2); seat(daughter, 0, -1.32, 0);
  { const hat = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 20), mat(0xe86a9a)); hat.position.set(0, 0.135, -0.01); hat.rotation.x = -0.12; daughter.head.add(hat); }
  daughter.g.position.y = 0.06; son.g.position.y = 0.04;
  const family = [wife, son, daughter];
  for (const p of family) for (const a of p.arms) a.rotation.x = -0.95;   // 식탁 위로 팔을 올린 자세
  // 회수팀 요원: 검은 정장, 흰 셔츠 깃, 선글라스, 귀에 무전 이어폰
  const robber = person({ shirt: 0x16171b, pants: 0x16171b, hair: 0x0c0c0c, s: 1.17 });
  { const add = (m, parent, x, y, z) => { m.position.set(x, y, z); m.castShadow = true; parent.add(m); robber.meshes.push(m); return m; };
    add(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.035, 0.03), mat(0x050505, { roughness: 0.2, metalness: 0.5 })), robber.head, 0, 0.018, 0.1);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.02), mat(0xeeeeee)), robber.upper, 0, 0.48, 0.115);
    add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.1, 0.021), mat(0x111111)), robber.upper, 0, 0.44, 0.122);
    add(new THREE.Mesh(new THREE.SphereGeometry(0.015, 8, 6), mat(0x1a1a1a)), robber.head, 0.1, -0.01, 0); }
  robber.g.visible = false; dining.add(robber.g);
  const [rL, rR] = robber.arms;
  const ties = new THREE.Group(); rR.userData.hand.add(ties);
  for (let i = 0; i < 6; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.3, 0.0025), mat(0x0c0c0c, { roughness: 0.45 }));
    t.position.y = -0.13; t.rotation.z = (i - 2.5) * 0.06; t.rotation.x = (Math.random() - 0.5) * 0.15; ties.add(t); robber.meshes.push(t); }
  const knife = new THREE.Group(); rL.userData.hand.add(knife);      // 권총(이름은 예전 칼 자리)
  { const gm = mat(0x1c1d20, { metalness: 0.6, roughness: 0.35 });
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.035), gm); h.rotation.x = 0.25; knife.add(h); robber.meshes.push(h);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.035, 0.18), gm); b.position.set(0, -0.05, 0.07); knife.add(b); robber.meshes.push(b); }
  const PATH = [new V3(1.8, 0, -2.95), new V3(1.8, 0, -2.0), new V3(1.55, 0, -0.5), new V3(0.9, 0, 0.42)];

  ties.scale.setScalar(1.35);
  // 종이 조각(강도가 터진 뒤)
  const N_PAPER = 260;
  const paperM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  const paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.09), paperM, N_PAPER);
  paper.castShadow = true; paper.visible = false; paper.frustumCulled = false; dining.add(paper);
  const pState = Array.from({ length: N_PAPER }, () => ({ p: new V3(), v: new V3(), r: new THREE.Euler(), w: new V3(), rest: false }));
  const dummy = new THREE.Object3D();

  // ---------- 20분 뒤: 떠나는 가족(서 있는 모습) ----------
  const wifeS = person({ shirt: 0x5d6b7a, long: true, hair: 0x231915 });
  const sonS = person({ shirt: 0x3d6a8c, s: 0.8, kid: true, hair: 0x15100d });
  const daughterS = person({ shirt: 0xd9b54a, s: 0.72, kid: true, pony: true, hair: 0x1d1410 });
  const leavers = [wifeS, sonS, daughterS];
  const LEAVE = [new V3(1.25, 0, -1.45), new V3(1.62, 0, -1.85), new V3(0.92, 0, -1.8)];
  leavers.forEach((p, i) => { p.g.position.copy(LEAVE[i]); p.g.visible = false; dining.add(p.g); });
  { const bag = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.3, 0.2), mat(0x3b2f26)); bag.position.set(0, -0.62, 0.05); bag.castShadow = true; wifeS.arms[0].add(bag); }
  wifeS.arms[1].rotation.z = -0.3;

  // ---------- 진행 ----------
  const st = { active: false, phase: '', t: 0, events: [], yaw: 0, pitch: 0, shake: 0, fistAt: 0, nagT: 0, nag: 0, skipHold: 0, done: false };
  const camBase = new V3(0, 1.17, 1.38), lookAt = new V3(0, 0.95, -0.6), lookCur = new V3(0, 0.95, -0.6);
  let crumple = null;
  function at(t, fn) { st.events.push({ t, fn }); }
  function phase(name) { st.phase = name; st.t = 0; st.events = []; }

  // 다른 장(연구소·출입문, 창가)에 넘기는 도구
  const K = { scene, camera, mat, box, cyl, person, turnHead, say, hush, caption, flash, fadeIn, fadeOut, drawStroke, sfx, st, at, phase, hasCam, pose, tip,
    hint(icon, text) { hintEl.querySelector('.ic').textContent = icon; hintEl.querySelector('.tx').textContent = text; hintEl.style.opacity = 1; },
    unhint() { hintEl.style.opacity = 0; },
    shake(k) { st.shake = Math.max(st.shake || 0, k); },
    basePos: new V3(),
    // 카메라를 pos에 두고 target을 본다. 마우스로 조금 둘러본 만큼 더한다
    view(pos, target, dt) {
      camera.position.copy(pos); camera.lookAt(target); camera.rotation.order = 'YXZ';
      camera.rotation.y += st.yaw; camera.rotation.x += st.pitch;
      st.yaw *= Math.exp(-dt * 0.6); st.pitch *= Math.exp(-dt * 0.6);
    },
    next: () => startDinner(), done: () => finish() };
  scene.add(camera);
  const lab = makeLab(K), bridge = makeBridge(K);

  function start() {
    st.active = true; st.done = false;
    document.body.classList.add('cine');
    lids(1); veil.style.transition = 'none'; veil.style.opacity = 1; white.style.opacity = 0;
    hintEl.style.opacity = 0; hush(); st.yaw = st.pitch = 0;
    dining.visible = false;
    camera.fov = 62; camera.updateProjectionMatrix();
    lab.start();
  }
  // 식당을 처음 모습으로(오프닝을 다시 볼 때, 건너뛸 때)
  robber.meshes.forEach(m => { m.userData.geo0 = m.geometry; });
  function resetDining() {
    for (const k of ['alert', 'rattle', 'bulge', 'door', 'walk', 'reach', 'loom', 'stab', 'topple', 'fov', 'dim', 'swing', 'flicker', 'dread', 'doorOpen', 'tv']) st[k] = undefined;
    robber.g.visible = false; robber.meshes.forEach(m => { m.geometry = m.userData.geo0; }); crumple = null;
    rR.quaternion.copy(robber.rest[1]); robber.upper.rotation.x = 0;
    paper.visible = false; myGlass.rotation.z = 0; doorPivot.rotation.y = 0;
    for (const p of family) { p.g.visible = true; p.stare = false; p.armT = 0; p.leanT = 0; p.lean = 0; p.arms[0].rotation.z = p.arms[1].rotation.z = 0; }
    leavers.forEach(p => { p.g.visible = false; });
    lamp.children.forEach(c => { c.visible = true; });
  }
  // 3장: 생일 저녁
  function startDinner() {
    resetDining(); lab.stop(); hush(); hintEl.style.opacity = 0; st.wait = null; st.click = null;
    dining.visible = true; dinLights.visible = true; lampLight.visible = true;
    veil.style.transition = 'none'; veil.style.opacity = 1;
    camera.fov = 62; camera.updateProjectionMatrix(); st.yaw = st.pitch = 0;
    phase('dinner');
    at(0.3, () => { veil.style.transition = 'opacity 2.2s'; veil.style.opacity = 0; });
    at(0.6, () => caption('같은 날 저녁 7시 30분 · 해무도, 집', 3.8));
    cakeLight.intensity = 0.5; flames.visible = true; hallLight.intensity = 0; hall.material.color.setHex(0x020203); tvMode = 'show';
    at(1.0, () => sfx.clink());
    at(1.5, () => say('아내', '딱 맞춰 왔네. 방금 초에 불 붙였어.', 2.3));
    at(3.0, () => sfx.clink());
    at(4.1, () => say('딸', '아빠! 나 이제 여섯 살이야. 초도 여섯 개!', 2.4));
    at(6.8, () => say('아들', '난 칠면조 다리 먼저 찜! 감자튀김도 내 거.', 2.3));
    at(7.4, () => sfx.clink());
    at(9.4, () => say('아내', '스튜 식겠다. 얼른 노래부터 부르고—', 2.0));
    // TV가 속보로 바뀐다
    at(11.0, () => { tvMode = 'news'; sfx.beep(880, 0.25, 0.12); st.tv = true; });
    at(11.6, () => say('TV 속보', '세린첨단물성에서 위험 시료가 유출됐습니다. 연구원 한모 씨가 시료를 갖고 잠적해…', 3.4));
    at(15.2, () => say('TV · 최정훈 팀장', '한재윤 연구원이 무단으로 반출했습니다. 접근하지 마십시오. 위험합니다.', 3.4));
    at(18.8, () => say('아내', '…여보. 저거, 당신 얘기야?', 2.0));
    at(21.0, () => say('한재윤', '아니야. 팀장이— 그게 아니라—', 1.8));
    // 노크가 아니다. 누가 문을 두드려 부수려 한다
    const T = 11.4;
    at(T + 11.2, () => { hush(); sfx.knock(); st.alert = true; st.shake = 0.12; });
    at(T + 11.9, () => { sfx.drone(true); sfx.heartbeat(true, 950); st.dread = 0.35; });
    at(T + 12.8, () => say('딸', '…누구 왔어?', 1.2));
    at(T + 14.0, () => { sfx.rattle(); st.rattle = 0.9; });
    at(T + 15.0, () => say('아내', '여보, 문 잠갔지…?', 1.1));
    at(T + 16.2, () => { hush(); sfx.kick(false); st.shake = 0.9; st.bulge = 1; st.flicker = 0.5; jolt(0.25); st.dread = 0.6; });
    at(T + 16.9, breakIn);
    at(T + 17.25, () => say('요원', '움직이지 마!!', 1.2, 'r shout'));
    at(T + 18.8, () => say('무전', '표본 확인되면 상태 보고 후 이송. 숨은 상관없다.', 2.6, 'r'));
    at(T + 21.6, () => say('요원', '소리 내면 다 죽어.', 1.6, 'r'));
    at(T + 23.4, () => { st.loom = 1; say('요원', '너.', 0.8, 'r'); sfx.heartbeat(false); sfx.heartbeat(true, 380); });
    at(T + 24.5, () => say('요원', '이걸로 네 마누라랑 애들 묶어.', 2.1, 'r'));
    at(T + 25.8, () => { st.reach = 0; });
    at(T + 26.7, () => { say('요원', '받아!!', 1.4, 'r shout'); st.shake = 0.5; showHint(); });
  }
  // 문이 터져 나가고, 차가운 빛을 등진 그림자가 곧장 달려든다
  function breakIn() {
    sfx.kick(true); sfx.stinger();
    sfx.scream(-0.6, 1.0, 1.0); sfx.scream(0.1, 1.5, 1.2);
    st.shake = 1.9; st.door = 1; st.flicker = 2.4; st.dread = 1; st.fov = 76; st.dim = 0.45; st.swing = 0.6;
    hall.material.color.setHex(0xb7cdf5); hallLight.intensity = 60;
    jolt(0.45); robber.g.visible = true; st.walk = 0;
    sfx.heartbeat(false); sfx.heartbeat(true, 470);
    for (const p of family) { p.armT = 1; p.leanT = -0.25; }
  }
  // 총 손잡이로 식탁을 내리친다
  function slam() {
    sfx.stab(); st.shake = 1.5; st.stab = 1; st.topple = 1; st.fov = 56; st.flicker = Math.max(st.flicker || 0, 0.6);
    jolt(1.0); for (const p of family) p.leanT = -0.36;
  }
  function showHint() {
    phase('wait');
    K.hint('✊', hasCam() ? '손을 뻗어 주먹을 쥔다' : '클릭해서 주먹을 쥔다');
    st.nagT = 0;
  }
  function grab() {
    if (st.phase !== 'wait' || st.t < 0.7) return;
    hintEl.style.opacity = 0; hush();
    sfx.heartbeat(false); sfx.drone(false); st.dread = 0; st.fov = 62;
    phase('crumple');
    // 요원의 모든 정점을 지금 자리(세계 좌표)로 기억해 둔다
    scene.updateMatrixWorld(true);
    const c = new V3(); robber.upper.localToWorld(c.set(0, 0.35, 0));
    crumple = { c, list: robber.meshes.map(m => {
      const geo = m.geometry = m.geometry.clone();
      const pos = geo.attributes.position, w = [];
      for (let i = 0; i < pos.count; i++) w.push(new V3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld));
      return { m, w, inv: m.matrixWorld.clone().invert() };
    }) };
    sfx.paper();
    at(0.86, burst);
    at(2.0, () => { for (const p of family) p.stare = true; });
    at(2.8, () => say('아내', '…여보?', 1.1));
    at(4.2, () => say('딸', '아빠… 방금 뭐 한 거야?', 1.5));
    at(6.0, blackout);
  }
  function burst() {
    robber.g.visible = false;
    st.shake = 1.0; st.flicker = 1.2; flames.visible = false; cakeLight.intensity = 0; jolt(0.8);   // 촛불이 한꺼번에 꺼진다
    paper.visible = true;
    const cols = [0xf4f1ea, 0xe6e1d6, 0x1b1c21, 0x2a2b31, 0xd8a88a, 0xcfc8bb];
    const col = new THREE.Color();
    pState.forEach((s, i) => {
      s.p.copy(crumple.c).add(new V3((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.3));
      const d = new V3(Math.random() - 0.5, Math.random() * 0.9 - 0.2, Math.random() - 0.5).normalize();
      s.v.copy(d).multiplyScalar(2 + Math.random() * 4.5); s.v.y += 1.5;
      s.r.set(Math.random() * 6, Math.random() * 6, Math.random() * 6); s.w.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18); s.rest = false;
      paper.setColorAt(i, col.setHex(cols[i % cols.length]));
    });
    paper.instanceColor.needsUpdate = true;
    sfx.scream(-0.6, 1.0, 1.5); sfx.scream(0.55, 1.35, 1.3); sfx.scream(0, 1.55, 1.6);
    for (const p of family) { p.leanT = -0.42; p.armT = 2; }
  }
  function blackout() {
    hush(); veil.style.transition = 'none'; veil.style.opacity = 1;
    sfx.cut(2.0); sfx.tinnitus(false);
    phase('black');
    at(2.2, startPart);
  }
  // 4장: 20분 뒤. 아내가 아이들을 데리고 떠난다
  const partCam = { p: new V3(0.15, 1.62, 0.75), l: new V3(1.25, 1.15, -1.9) }, partLook = new V3();
  let leaving = -1;
  function startPart() {
    phase('part'); robber.g.visible = false; st.walk = undefined; st.reach = undefined;
    for (const p of family) p.g.visible = false;
    leavers.forEach((p, i) => { p.g.visible = true; p.g.position.copy(LEAVE[i]); p.g.rotation.y = Math.atan2(partCam.p.x - LEAVE[i].x, partCam.p.z - LEAVE[i].z); });
    leaving = -1; st.dim = 0.25; st.swing = 0; lamp.rotation.set(0, 0, 0);
    st.fov = 62; st.dread = 0; tvMode = 'news';
    lamp.children.forEach(c => { if (!c.isLight) c.visible = false; });   // 서 있는 눈높이에서 등갓이 화면을 가린다
    hallLight.intensity = 0; hall.material.color.setHex(0x0a0c10); st.door = undefined; doorPivot.rotation.y = 1.95; st.doorOpen = true;
    partLook.copy(partCam.l); st.yaw = st.pitch = 0;
    at(0.2, () => fadeIn(1.6));
    at(0.5, () => caption('20분 뒤', 3.0));
    at(1.6, () => say('아내', '애들 데리고 친정 갈게. 거긴 아무도 몰라.', 2.8));
    at(4.6, () => say('한재윤', '같이 못 가. 저 사람들, 나를 찾으러 온 거야.', 2.6));
    at(7.4, () => say('아내', '뉴스 말 안 믿어. 당신 그런 사람 아니잖아.', 2.8));
    at(10.4, () => say('딸', '아빠, 내 케이크 남겨 놔. 꼭이야.', 2.4));
    at(13.0, () => say('아내', '…꼭 연락해.', 1.8));
    at(14.6, () => { leaving = 0; });
    at(18.4, () => { st.doorOpen = false; sfx.door(); });
    at(19.6, () => fadeOut(1.4));
    at(21.2, startWindow);
  }
  // 5장: 창가
  function startWindow() {
    dining.visible = false; leavers.forEach(p => { p.g.visible = false; });
    hush(); st.yaw = st.pitch = 0;
    bridge.start();
  }
  function finish() {
    if (st.done) return;
    st.done = true; st.active = false; st.wait = null; st.click = null;
    sfx.heartbeat(false); sfx.drone(false); sfx.tinnitus(false); dreadEl.style.opacity = 0;
    hush(); hintEl.style.opacity = 0; placeEl.style.opacity = 0;
    lab.stop(); bridge.stop();
    renderer.domElement.style.filter = '';
    white.style.transition = 'none'; white.style.opacity = 0; lids(1);
    veil.style.transition = 'none'; veil.style.opacity = 1;
    document.body.classList.remove('cine');
    onDone();
    // 어둠에서 섬으로
    requestAnimationFrame(() => requestAnimationFrame(() => { veil.style.transition = 'opacity 1.6s'; veil.style.opacity = 0;
      ui.style.display = 'block'; setTimeout(() => { ui.style.display = ''; }, 1700); }));
  }
  // Enter 길게: 다음 장으로
  function skipChapter() {
    st.skipHold = 0; hush(); hintEl.style.opacity = 0; sfx.heartbeat(false); sfx.drone(false); sfx.tinnitus(false); st.dread = 0;
    const ph = st.phase;
    if (ph === 'lab' || ph === 'door') startDinner();
    else if (ph === 'window') finish();
    else { lab.stop(); veil.style.transition = 'none'; veil.style.opacity = 1; robber.g.visible = false; st.walk = undefined; st.reach = undefined; startWindow(); }
  }

  // 입력: 앉은 채로 조금 둘러보기, 클릭/스페이스로 쥐기(웹캠이 없을 때), Enter 길게 눌러 건너뛰기
  addEventListener('mousemove', e => {
    if (!st.active) return;
    if (document.pointerLockElement !== renderer.domElement && !(e.buttons & 1)) return;
    st.yaw = clamp(st.yaw - e.movementX * 0.0018, -0.9, 0.9);
    st.pitch = clamp(st.pitch - e.movementY * 0.0018, -0.5, 0.45);
  });
  const press = () => { if (!st.active || hasCam()) return; if (st.click) st.click(); else grab(); };
  addEventListener('mousedown', press);
  const held = new Set();
  addEventListener('keydown', e => { if (!st.active) return; held.add(e.code); if (e.code === 'Space') press(); });
  addEventListener('keyup', e => held.delete(e.code));

  const fwd = new V3(), tmp = new V3(), tmp2 = new V3();
  function update(dt, now) {
    if (!st.active) return;
    st.t += dt;
    const evs = st.events;   // 장면이 바뀌면(phase) 목록이 새로 생긴다: 옛 목록은 거기서 멈춘다
    for (let i = evs.length - 1; i >= 0 && st.events === evs; i--) if (st.t >= evs[i].t) { const e = evs[i]; evs.splice(i, 1); e.fn(); }
    if (!st.active) return;
    // 건너뛰기
    if (held.has('Enter') || held.has('NumpadEnter')) st.skipHold += dt; else st.skipHold = Math.max(0, st.skipHold - dt * 2);
    skipBar.style.transform = `scaleX(${clamp(st.skipHold / 0.9, 0, 1)})`;
    if (st.skipHold > 0.9) { skipChapter(); return; }
    lab.update(dt, now); bridge.update(dt, now);
    if (!dining.visible) { if (st.shake > 0) { st.shake *= Math.exp(-dt * 3.5); camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(st.shake * 0.06)); } return; }
    if (tvMode === 'news' || (now / 120 | 0) % 2) drawTv(now);

    if (st.phase === 'wait') {
      if (isFist() && st.t > 0.7) grab();
      st.nagT += dt;
      if (st.nagT > 2.9) {
        st.nagT = 0;
        const lines = ['빨리!!', '안 들려?! 받으라고!', '셋.', '둘.', '하나.'], n = st.nag++ % lines.length;
        say('괴한', lines[n], 1.6, n < 2 ? 'r shout' : 'r'); st.shake = n < 2 ? 0.8 : 0.35; sfx.stab(0.35); jolt(0.3);
      }
    }
    // 문이 벌컥
    if (st.door !== undefined) { st.door = Math.min(1, st.door); doorPivot.rotation.y = lerp(doorPivot.rotation.y, 1.95, Math.min(1, dt * 26)); }
    else if (st.doorOpen !== undefined) doorPivot.rotation.y += ((st.doorOpen ? 1.95 : 0) - doorPivot.rotation.y) * Math.min(1, dt * 3);
    else { st.rattle = Math.max(0, (st.rattle || 0) - dt); st.bulge = Math.max(0, (st.bulge || 0) - dt * 5); doorPivot.rotation.y = (st.rattle ? (Math.random() - 0.5) * 0.03 : 0) + st.bulge * 0.12; }
    // 강도가 걸어 들어온다
    if (st.walk !== undefined && st.walk >= 0) {
      st.walk += dt * 2.9;
      let d = st.walk, i = 0;
      while (i < PATH.length - 1 && d > PATH[i].distanceTo(PATH[i + 1])) { d -= PATH[i].distanceTo(PATH[i + 1]); i++; }
      const g = robber.g;
      if (i >= PATH.length - 1) { g.position.copy(PATH[PATH.length - 1]); st.walk = -1; slam(); }
      else {
        const a = PATH[i], b = PATH[i + 1];
        g.position.copy(a).lerp(b, d / a.distanceTo(b));
        const ph = st.walk * 4.4;
        robber.legs[0].rotation.x = Math.sin(ph) * 0.85; robber.legs[1].rotation.x = -Math.sin(ph) * 0.85;
        rL.rotation.x += (-1.55 - rL.rotation.x) * Math.min(1, dt * 7);   // 총을 겨누고 걸어온다 rR.rotation.x = Math.sin(ph) * 0.3;
        g.position.y = Math.abs(Math.sin(ph)) * 0.03;
        g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      }
    }
    if (robber.g.visible && st.walk === -1) {
      // 멈춰 서서 나를 본다
      robber.legs[0].rotation.x *= 0.85; robber.legs[1].rotation.x *= 0.85; robber.g.position.y *= 0.8;
      const want = Math.atan2(camBase.x - robber.g.position.x, camBase.z - robber.g.position.z);
      robber.g.rotation.y += (want - robber.g.rotation.y) * Math.min(1, dt * 9);
      rL.rotation.x += (-0.95 - rL.rotation.x) * Math.min(1, dt * 22);
      robber.upper.rotation.x += ((st.loom ? 0.34 : 0.16) - robber.upper.rotation.x) * Math.min(1, dt * 5);
      // 케이블타이를 내 쪽으로 내민다
      if (st.reach !== undefined && st.phase !== 'crumple') {
        st.reach = Math.min(1, st.reach + dt / 1.1);
        robber.g.updateMatrixWorld(true);
        const sh = rR.getWorldPosition(tmp);
        const T = tmp2.copy(camBase).add(new V3(0, -0.06, 0)).sub(sh).normalize();
        const pq = robber.upper.getWorldQuaternion(new THREE.Quaternion()).invert();
        T.applyQuaternion(pq);
        qTmp.setFromUnitVectors(new V3(0, -1, 0), T);
        const shake = st.phase === 'wait' ? Math.sin(now / 90) * 0.02 * st.shake * 6 : 0;
        rR.quaternion.copy(robber.rest[1]).slerp(qTmp, ease(st.reach)); rR.rotation.z += shake;
      } else if (st.reach === undefined) rR.rotation.x += (-0.25 - rR.rotation.x) * Math.min(1, dt * 4);
      turnHead(robber, camBase, Math.min(1, dt * 10));
    }
    // 가족: 처음엔 서로/밥을, 문이 열린 뒤엔 강도를, 터진 뒤엔 나를 본다
    for (const p of family) {
      const tgt = p.stare ? camBase : robber.g.visible ? tmp.copy(robber.g.position).setY(1.85) : st.alert ? tmp.set(1.8, 1.3, -3) : tmp.copy(p.g.position).lerp(camBase, 0.5).setY(0.85);
      turnHead(p, tgt, Math.min(1, dt * (robber.g.visible || p.stare || st.alert ? 6 : 1.5)));
      p.lean += (p.leanT - p.lean) * Math.min(1, dt * 7);
      p.upper.rotation.x = p.lean;
      const armGoal = p.armT === 2 ? -2.4 : p.armT === 1 ? -0.5 : -0.95 + Math.sin(now / 700 + p.g.position.x * 3) * 0.08;
      for (const a of p.arms) a.rotation.x += (armGoal - a.rotation.x) * Math.min(1, dt * (p.armT === 2 ? 10 : 3));
      if (p.armT === 2) { p.arms[0].rotation.z = 0.4; p.arms[1].rotation.z = -0.4; }
    }
    // 구겨짐
    if (st.phase === 'crumple' && crumple && robber.g.visible) {
      const k = ease(st.t / 0.86), c = crumple.c;
      for (const it of crumple.list) {
        const pos = it.m.geometry.attributes.position;
        for (let i = 0; i < it.w.length; i++) {
          const w = it.w[i];
          const twist = k * 2.4 * (w.y - c.y);
          const dx = w.x - c.x, dz = w.z - c.z;
          const rx = dx * Math.cos(twist) - dz * Math.sin(twist), rz = dx * Math.sin(twist) + dz * Math.cos(twist);
          const sq = 1 - 0.86 * k;
          const n = 0.09 * k * (1 - 0.4 * k);
          tmp.set(c.x + rx * sq + Math.sin(w.y * 41 + w.x * 13) * n, c.y + (w.y - c.y) * sq * (1 - 0.25 * k) + Math.sin(w.x * 37 + w.z * 17) * n, c.z + rz * sq + Math.sin(w.z * 43 + w.y * 11) * n);
          tmp.applyMatrix4(it.inv);
          pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
        }
        pos.needsUpdate = true; it.m.geometry.computeVertexNormals();
      }
    }
    // 종이 조각
    if (paper.visible) {
      pState.forEach((s, i) => {
        if (!s.rest) {
          s.v.y -= 9.8 * dt; s.v.multiplyScalar(Math.exp(-dt * 2.2));
          s.v.x += (Math.random() - 0.5) * dt * 3; s.v.z += (Math.random() - 0.5) * dt * 3;
          s.p.addScaledVector(s.v, dt);
          s.r.x += s.w.x * dt; s.r.y += s.w.y * dt; s.r.z += s.w.z * dt;
          const fl = Math.abs(s.p.x) < 0.58 && Math.abs(s.p.z) < 0.98 ? 0.775 : 0.005;
          if (s.p.y < fl) { s.p.y = fl; s.rest = true; s.r.set(-Math.PI / 2, 0, s.r.z); }
        }
        dummy.position.copy(s.p); dummy.rotation.copy(s.r); dummy.updateMatrix(); paper.setMatrixAt(i, dummy.matrix);
      });
      paper.instanceMatrix.needsUpdate = true;
    }
    // 등이 흔들리고 깜빡인다
    if (st.flicker > 0) { st.flicker -= dt; lampLight.intensity = 9 * (Math.random() < 0.3 ? 0.05 : 0.3 + Math.random() * 0.8); }
    else lampLight.intensity = 9 * (1 - (st.dim || 0));
    bulb.material.color.setHex(0xffe2b0).multiplyScalar(0.15 + lampLight.intensity / 10);
    st.swing = (st.swing || 0) * Math.exp(-dt * 0.28); lamp.rotation.z = Math.sin(now / 330) * st.swing; lamp.rotation.x = Math.cos(now / 410) * st.swing * 0.5;
    if (hallLight.intensity > 0) hallLight.intensity = 46 + Math.random() * 12;
    if (flames.visible) { cakeLight.intensity = 0.42 + Math.random() * 0.16; flames.children.forEach((f, i) => { f.scale.y = 1.8 + Math.sin(now / 70 + i * 2) * 0.4; }); }
    moveDishes(dt);
    st.dreadC = (st.dreadC || 0) + ((st.dread || 0) - (st.dreadC || 0)) * Math.min(1, dt * 5);
    dreadEl.style.opacity = st.dreadC * (0.82 + 0.18 * Math.sin(now / (st.dread > 0.9 ? 75 : 160)));

    // 카메라
    if (st.phase === 'dinner' || st.phase === 'wait' || st.phase === 'crumple') {
      // 강도가 들어오면 시선이 강도를 따라간다
      const goal = robber.g.visible ? tmp2.copy(robber.g.position).setY(st.reach !== undefined ? 1.55 : 1.62) : st.alert ? tmp2.set(1.7, 1.15, -3) : tmp2.set(0, 0.86, -0.5);
      if (st.phase === 'crumple' || paper.visible) goal.set(0.72, 1.3, 0.45);
      lookCur.lerp(goal, Math.min(1, dt * (st.stab ? 4.5 : robber.g.visible ? 8 : 3)));
      const fov = lerp(camera.fov, st.fov || 62, Math.min(1, dt * (st.fov > 70 ? 12 : 3)));
      if (Math.abs(fov - camera.fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
      camera.position.copy(camBase);
      // 겁에 질린 숨: 몸이 뒤로 물러나고 시야가 떨린다
      if (st.dreadC > 0.05) camera.position.add(tmp.set(Math.sin(now / 47) * 0.004, Math.sin(now / 61) * 0.006 - 0.05 * (st.stab ? 1 : 0), 0.05 * st.dreadC).multiplyScalar(st.dreadC));
      camera.lookAt(lookCur);
      camera.rotation.order = 'YXZ';
      camera.rotation.y += st.yaw; camera.rotation.x += st.pitch;
      if (st.phase !== 'dinner') { st.yaw *= Math.exp(-dt * 0.8); st.pitch *= Math.exp(-dt * 0.8); }
    } else if (st.phase === 'part' || st.phase === 'black') {
      // 떠나는 가족: 차례로 문으로 걸어 나간다
      if (leaving >= 0) {
        leaving += dt;
        leavers.forEach((p, i) => {
          const d = Math.max(0, leaving - i * 0.45) * 1.15;
          const a = LEAVE[i], m = tmp.set(1.8, 0, -2.6), L1 = a.distanceTo(m);
          if (d <= 0) return;
          if (d < L1) { p.g.position.copy(a).lerp(m, d / L1); p.g.rotation.y = Math.atan2(m.x - a.x, m.z - a.z); }
          else { p.g.position.set(1.8, 0, -2.6 - (d - L1)); p.g.rotation.y = Math.PI; }
          const ph = d * 6; p.legs[0].rotation.x = Math.sin(ph) * 0.6; p.legs[1].rotation.x = -Math.sin(ph) * 0.6;
          if (p.g.position.z < -3.3) p.g.visible = false;
        });
      } else leavers.forEach(p => { if (p.g.visible) turnHead(p, camera.position, Math.min(1, dt * 3)); });
      partLook.lerp(leaving >= 0 ? tmp2.set(1.8, 1.2, -2.8) : partCam.l, Math.min(1, dt * 1.5));
      K.view(partCam.p, partLook, dt);
    }
    if (st.shake > 0) { st.shake *= Math.exp(-dt * 3.5); camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(st.shake * 0.06)); }
  }
  function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  return { scene, camera, start, update, resize, finish, get active() { return st.active; }, get phase() { return st.phase; },
    jump: { door: () => { lab.stop(); lab.startDoor(); }, dinner: startDinner, part: () => { startDinner(); startPart(); }, window: () => { lab.stop(); startWindow(); } }, get t() { return st.t; }, set t(v) { st.t = v; } };
}

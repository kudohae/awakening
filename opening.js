// 오프닝 컷신: 저녁 식탁 → 강도 → 주먹을 쥐자 강도가 구겨져 터진다 → 암전 → 아침, 침대에서 눈을 뜬다.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

export function makeOpening({ renderer, sfx, isFist, hasCam, onDone }) {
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
#cine .hint{position:absolute;left:50%;bottom:24vh;transform:translateX(-50%);font:16px/1 "IBM Plex Sans KR",sans-serif;color:#fff;opacity:0;transition:opacity .6s;letter-spacing:.06em;
  padding:10px 18px;background:rgba(0,0,0,.35);border-radius:999px;display:flex;gap:10px;align-items:center}
#cine .hint .ic{font-size:22px;animation:cinePulse 1.6s ease-in-out infinite}
@keyframes cinePulse{50%{transform:scale(1.18)}}
#cine .skip{position:absolute;right:22px;bottom:18px;font:12px/1 "IBM Plex Sans KR",sans-serif;color:#fff;opacity:.35;letter-spacing:.08em}
#cine .skip i{display:block;height:2px;margin-top:6px;background:#fff;transform-origin:left;transform:scaleX(0)}`;
  document.head.append(css);
  const ui = document.createElement('div'); ui.id = 'cine';
  ui.innerHTML = `<div class="lid t"></div><div class="lid b"></div><div class="veil"></div><div class="white"></div>
    <div class="sub"></div><div class="hint"><span class="ic">✊</span><span class="tx"></span></div><div class="skip">Enter 길게 눌러 건너뛰기<i></i></div>`;
  document.body.append(ui);
  const q = s => ui.querySelector(s);
  const lidT = q('.lid.t'), lidB = q('.lid.b'), veil = q('.veil'), white = q('.white'), subEl = q('.sub'), hintEl = q('.hint'), skipBar = q('.skip i');
  function lids(o) { lidT.style.transform = `translateY(${-o * 105}%)`; lidB.style.transform = `translateY(${o * 105}%)`; }
  let subTimer;
  function say(who, line, sec = 2.6, cls = '') {
    clearTimeout(subTimer);
    subEl.innerHTML = '';
    if (who) { const b = document.createElement('b'); b.textContent = who; if (cls) b.className = cls; subEl.append(b); }
    const s = document.createElement(who ? 'span' : 'i'); s.textContent = line; subEl.append(s);
    subEl.style.opacity = 1;
    subTimer = setTimeout(() => { subEl.style.opacity = 0; }, sec * 1000);
  }
  function hush() { clearTimeout(subTimer); subEl.style.opacity = 0; }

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
  // 그릇들: 밥, 국, 가운데 찌개
  const white0 = mat(0xeeeae2, { roughness: 0.35 }), rice = mat(0xf6f3ea), soup = mat(0x9b4a22, { roughness: 0.25 }), pot = mat(0x2a2522, { roughness: 0.4, metalness: 0.3 });
  function setting(x, z) { cyl(0.06, 0.04, 0.06, white0, x - 0.08, 0.795, z, dining); cyl(0.055, 0.055, 0.005, rice, x - 0.08, 0.826, z, dining);
    cyl(0.065, 0.045, 0.055, white0, x + 0.08, 0.79, z, dining); cyl(0.06, 0.06, 0.005, soup, x + 0.08, 0.815, z, dining);
    box(0.006, 0.006, 0.22, mat(0xb8b8b8, { metalness: 0.8, roughness: 0.3 }), x + 0.19, 0.77, z, dining); }
  setting(0, 0.72); setting(-0.33, 0.25); setting(0.33, -0.25); setting(0, -0.72);
  cyl(0.15, 0.13, 0.1, pot, 0, 0.82, 0, dining); cyl(0.14, 0.14, 0.005, soup, 0, 0.865, 0, dining);
  for (const [x, z] of [[-0.18, -0.25], [0.2, 0.3], [-0.15, 0.32]]) cyl(0.08, 0.07, 0.025, white0, x, 0.778, z, dining);
  // 식탁 위 등
  const lamp = new THREE.Group(); lamp.position.set(0, 2.7, 0); dining.add(lamp);
  cyl(0.004, 0.004, 0.7, mat(0x111111), 0, -0.35, 0, lamp);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 28, 1, true), mat(0x2b2a27, { side: THREE.DoubleSide, roughness: 0.5 }));
  shade.position.y = -0.78; lamp.add(shade);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffe2b0 })); bulb.position.y = -0.85; lamp.add(bulb);
  const lampLight = new THREE.PointLight(0xffc483, 9, 9, 1.6);
  lampLight.position.y = -0.86; lampLight.castShadow = true; lampLight.shadow.mapSize.set(1024, 1024); lampLight.shadow.bias = -0.002; lampLight.shadow.radius = 4; lamp.add(lampLight);
  const dinLights = new THREE.Group(); dining.add(dinLights);
  dinLights.add(new THREE.HemisphereLight(0x2c3650, 0x120d0a, 0.35));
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
    const eyeM = mat(0x161210, { roughness: 0.3 });
    if (o.mask) { const band = add(new THREE.Mesh(new THREE.BoxGeometry(hr * 1.25, hr * 0.32, 0.03), skin), head); band.position.set(0, hr * 0.15, hr * 0.86); }
    for (const sx of [-1, 1]) { const e = add(new THREE.Mesh(new THREE.SphereGeometry(hr * 0.1, 8, 6), eyeM), head); e.position.set(sx * hr * 0.36, hr * 0.15, hr * 0.92); }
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
  daughter.g.position.y = 0.06; son.g.position.y = 0.04;
  const family = [wife, son, daughter];
  for (const p of family) for (const a of p.arms) a.rotation.x = -0.95;   // 식탁 위로 팔을 올린 자세
  // 강도
  const robber = person({ shirt: 0x1b1c21, pants: 0x202126, mask: true, s: 1.04 });
  robber.g.visible = false; dining.add(robber.g);
  const [rL, rR] = robber.arms;
  const ties = new THREE.Group(); rR.userData.hand.add(ties);
  for (let i = 0; i < 6; i++) { const t = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.3, 0.0025), mat(0x0c0c0c, { roughness: 0.45 }));
    t.position.y = -0.13; t.rotation.z = (i - 2.5) * 0.06; t.rotation.x = (Math.random() - 0.5) * 0.15; ties.add(t); robber.meshes.push(t); }
  const knife = new THREE.Group(); rL.userData.hand.add(knife);
  { const h = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.03), mat(0x1a1a1a)); knife.add(h); robber.meshes.push(h);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.2, 0.004), mat(0xd8dde2, { metalness: 0.9, roughness: 0.2 })); b.position.y = -0.15; knife.add(b); robber.meshes.push(b); }
  const PATH = [new V3(1.8, 0, -2.85), new V3(1.8, 0, -2.2), new V3(1.5, 0, -0.6), new V3(0.95, 0, 0.12)];

  // 종이 조각(강도가 터진 뒤)
  const N_PAPER = 260;
  const paperM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, side: THREE.DoubleSide });
  const paper = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.09), paperM, N_PAPER);
  paper.castShadow = true; paper.visible = false; paper.frustumCulled = false; dining.add(paper);
  const pState = Array.from({ length: N_PAPER }, () => ({ p: new V3(), v: new V3(), r: new THREE.Euler(), w: new V3(), rest: false }));
  const dummy = new THREE.Object3D();

  // ---------- 침실(아침) ----------
  const BX = 40;
  const bedroom = new THREE.Group(); scene.add(bedroom);
  const bw = new THREE.Mesh(new THREE.BoxGeometry(5, 2.6, 5), mat(0xddd5c8, { side: THREE.BackSide })); bw.position.set(BX, 1.3, 0); bw.receiveShadow = true; bedroom.add(bw);
  const bf = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), mat(0x8a6b4e, { roughness: 0.55 })); bf.rotation.x = -Math.PI / 2; bf.position.set(BX, 0.002, 0); bf.receiveShadow = true; bedroom.add(bf);
  box(1.5, 0.35, 2.1, mat(0x5b4434), BX, 0.18, -1.2, bedroom);
  box(1.45, 0.2, 2.0, mat(0xe9e6df), BX, 0.45, -1.2, bedroom);
  const blanket = box(1.55, 0.08, 1.35, mat(0x7d8fa6, { roughness: 0.95 }), BX, 0.58, -0.75, bedroom); blanket.rotation.x = 0.03;
  box(0.6, 0.13, 0.36, mat(0xf3f1ec), BX, 0.6, -2.0, bedroom);
  box(1.6, 0.9, 0.08, mat(0x5b4434), BX, 0.65, -2.28, bedroom);
  // 협탁과 그 위의 구겨진 케이블타이
  const NS = new V3(BX + 1.05, 0, -1.55);
  box(0.45, 0.55, 0.4, mat(0x6e5440), NS.x, 0.275, NS.z, bedroom);
  cyl(0.06, 0.08, 0.04, mat(0x2a2a2a), NS.x - 0.1, 0.57, NS.z - 0.08, bedroom); cyl(0.012, 0.012, 0.22, mat(0x2a2a2a), NS.x - 0.1, 0.69, NS.z - 0.08, bedroom);
  cyl(0.07, 0.11, 0.14, mat(0xefe6d4, { side: THREE.DoubleSide }), NS.x - 0.1, 0.8, NS.z - 0.08, bedroom, 20);
  { const pts = []; for (let i = 0; i < 18; i++) pts.push(new V3((Math.random() - 0.5) * 0.11, Math.random() * 0.035, (Math.random() - 0.5) * 0.09));
    const tie = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, 0.0032, 5), mat(0x0d0d0d, { roughness: 0.4 }));
    tie.scale.setScalar(1.5); tie.position.set(NS.x + 0.06, 0.555, NS.z + 0.04); tie.castShadow = true; bedroom.add(tie); }
  // 창문(아침 빛)과 커튼, 문
  const bwin = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.2), new THREE.MeshBasicMaterial({ color: 0xf2f6ff })); bwin.position.set(BX + 2.49, 1.45, 0.3); bwin.rotation.y = -Math.PI / 2; bedroom.add(bwin);
  box(0.06, 1.7, 0.5, mat(0xd7c9b2, { roughness: 1 }), BX + 2.42, 1.4, -0.55, bedroom); box(0.06, 1.7, 0.5, mat(0xd7c9b2, { roughness: 1 }), BX + 2.42, 1.4, 1.15, bedroom);
  const bdoorPivot = new THREE.Group(); bdoorPivot.position.set(BX - 2.46, 0, 1.15); bedroom.add(bdoorPivot);
  box(0.05, 2.05, 0.9, mat(0xe8e4dc, { roughness: 0.6 }), 0, 1.025, 0.45, bdoorPivot);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 2.06), new THREE.MeshBasicMaterial({ color: 0xffffff })); outside.position.set(BX - 2.495, 1.03, 1.6); outside.rotation.y = Math.PI / 2; bedroom.add(outside);
  const bedLights = new THREE.Group(); bedroom.add(bedLights);
  bedLights.add(new THREE.HemisphereLight(0xeef2f8, 0x8a7560, 1.7));
  const morning = new THREE.DirectionalLight(0xfff0d8, 2.6); morning.position.set(BX + 6, 4, 1.2); morning.target.position.set(BX, 0.5, -0.8);
  morning.castShadow = true; morning.shadow.mapSize.set(1024, 1024); Object.assign(morning.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 15 });
  bedLights.add(morning, morning.target);
  bedLights.visible = false;

  // ---------- 진행 ----------
  const st = { active: false, phase: '', t: 0, events: [], yaw: 0, pitch: 0, shake: 0, fistAt: 0, nagT: 0, nag: 0, skipHold: 0, done: false };
  const camBase = new V3(0, 1.17, 1.38), lookAt = new V3(0, 0.95, -0.6), lookCur = new V3(0, 0.95, -0.6);
  let crumple = null;
  function at(t, fn) { st.events.push({ t, fn }); }
  function phase(name) { st.phase = name; st.t = 0; st.events = []; }

  function start() {
    st.active = true; st.done = false;
    document.body.classList.add('cine');
    lids(1); veil.style.transition = 'none'; veil.style.opacity = 1; white.style.opacity = 0;
    hintEl.style.opacity = 0; hush();
    dinLights.visible = true; bedLights.visible = false; lampLight.visible = true;
    phase('dinner');
    at(0.3, () => { veil.style.transition = 'opacity 2.2s'; veil.style.opacity = 0; });
    at(1.0, () => sfx.clink());
    at(1.6, () => say('아내', '오늘은 웬일로 일찍 왔어?', 2.2));
    at(2.6, () => sfx.clink());
    at(4.0, () => say('딸', '아빠, 나 계란말이 하나만 더.', 2.0));
    at(4.4, () => sfx.clink());
    at(5.9, () => say('아들', '야, 그거 내 거거든?', 1.6));
    at(6.3, () => sfx.clink());
    at(7.6, () => { hush(); sfx.bang(); st.shake = 0.5; robber.g.visible = true; st.walk = 0; st.door = 1; for (const p of family) p.armT = 1; });
    at(8.1, () => sfx.heartbeat(true));
    at(8.4, () => say('아내', '…누구세요?', 1.4));
    at(9.6, () => say('강도', '다들 그대로 있어. 소리 내면 죽는다.', 2.6, 'r'));
    at(12.6, () => say('강도', '너.', 1.2, 'r'));
    at(13.8, () => say('강도', '이 케이블타이로 네 아내랑 아들, 딸 묶어.', 2.8, 'r'));
    at(16.4, () => { st.reach = 0; });
    at(17.3, () => { say('강도', '받아.', 1.6, 'r'); showHint(); });
  }
  function showHint() {
    phase('wait');
    hintEl.querySelector('.tx').textContent = hasCam() ? '손을 뻗어 케이블타이를 쥔다' : '클릭해서 케이블타이를 쥔다';
    hintEl.style.opacity = 1;
    st.nagT = 0;
  }
  function grab() {
    if (st.phase !== 'wait' || st.t < 0.7) return;
    hintEl.style.opacity = 0; hush();
    sfx.heartbeat(false);
    phase('crumple');
    // 강도의 모든 정점을 지금 자리(세계 좌표)로 기억해 둔다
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
    at(2.9, () => say('아내', '…여보?', 1.2));
    at(4.1, blackout);
  }
  function burst() {
    robber.g.visible = false;
    st.shake = 1.0; st.flicker = 1.2;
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
    sfx.cut(2.6); sfx.tinnitus(false);
    phase('black');
    at(2.4, wake);
  }
  const lie = { p: new V3(BX, 0.72, -2.0), l: new V3(BX + 0.1, 2.6, -1.55) };
  const sit = { p: new V3(BX + 0.05, 1.12, -1.7), l: new V3(NS.x + 0.08, 0.56, NS.z + 0.04) };
  const stand = { p: new V3(BX - 0.4, 1.62, -0.2), l: new V3(BX - 2.46, 1.2, 1.6) };
  function wake() {
    phase('wake');
    dinLights.visible = false; dining.visible = false; bedLights.visible = true;
    camera.position.copy(lie.p); lookCur.copy(lie.l); st.yaw = st.pitch = 0;
    lids(0); veil.style.opacity = 0; renderer.domElement.style.filter = 'blur(10px)';
    sfx.birds();
    at(0.7, () => { lidsAnim = { from: 0, to: 0.3, t: 0, d: 0.5 }; });
    at(1.3, () => { lidsAnim = { from: 0.3, to: 0, t: 0, d: 0.18 }; });
    at(1.8, () => { lidsAnim = { from: 0, to: 1, t: 0, d: 0.9 }; sfx.birds(); });
    at(3.2, () => { sfx.sheets(); move = { a: lie, b: sit, t: 0, d: 2.2 }; });
    at(5.8, () => say('', '…꿈이었나?', 2.8));
    at(6.6, () => sfx.birds());
    at(9.0, () => { sfx.sheets(); move = { a: sit, b: stand, t: 0, d: 2.4 }; });
    at(11.2, () => { sfx.door(); st.bdoor = 0; });
    at(12.0, () => { white.style.transition = 'opacity 1.1s'; white.style.opacity = 1; });
    at(13.3, finish);
  }
  let lidsAnim = null, move = null;
  function finish() {
    if (st.done) return;
    st.done = true; st.active = false;
    sfx.heartbeat(false); sfx.tinnitus(false);
    hush(); hintEl.style.opacity = 0;
    renderer.domElement.style.filter = '';
    veil.style.transition = 'none'; veil.style.opacity = 0; lids(1);
    white.style.transition = 'none'; white.style.opacity = 1;
    document.body.classList.remove('cine');
    onDone();
    // 문밖의 빛에서 도시로
    requestAnimationFrame(() => requestAnimationFrame(() => { white.style.transition = 'opacity 1.6s'; white.style.opacity = 0;
      ui.style.display = 'block'; setTimeout(() => { ui.style.display = ''; }, 1700); }));
  }

  // 입력: 앉은 채로 조금 둘러보기, 클릭/스페이스로 쥐기(웹캠이 없을 때), Enter 길게 눌러 건너뛰기
  addEventListener('mousemove', e => {
    if (!st.active || !(st.phase === 'dinner' || st.phase === 'wait')) return;
    if (document.pointerLockElement !== renderer.domElement && !(e.buttons & 1)) return;
    st.yaw = clamp(st.yaw - e.movementX * 0.0018, -0.9, 0.9);
    st.pitch = clamp(st.pitch - e.movementY * 0.0018, -0.5, 0.45);
  });
  addEventListener('mousedown', () => { if (st.active && !hasCam()) grab(); });
  const held = new Set();
  addEventListener('keydown', e => { if (!st.active) return; held.add(e.code); if (e.code === 'Space' && !hasCam()) grab(); });
  addEventListener('keyup', e => held.delete(e.code));

  const fwd = new V3(), tmp = new V3(), tmp2 = new V3();
  function update(dt, now) {
    if (!st.active) return;
    st.t += dt;
    for (let i = st.events.length - 1; i >= 0; i--) if (st.t >= st.events[i].t) { const e = st.events[i]; st.events.splice(i, 1); e.fn(); }
    if (!st.active) return;
    // 건너뛰기
    if (held.has('Enter') || held.has('NumpadEnter')) st.skipHold += dt; else st.skipHold = Math.max(0, st.skipHold - dt * 2);
    skipBar.style.transform = `scaleX(${clamp(st.skipHold / 0.9, 0, 1)})`;
    if (st.skipHold > 0.9) { finish(); return; }

    if (st.phase === 'wait') {
      if (isFist() && st.t > 0.7) grab();
      st.nagT += dt;
      if (st.nagT > 6.5) { st.nagT = 0; const lines = ['빨리.', '안 들려? 받으라고.', '셋 센다.']; say('강도', lines[st.nag++ % lines.length], 1.8, 'r'); st.shake = 0.15; }
    }
    // 문이 벌컥
    if (st.door !== undefined) { st.door = Math.min(1, st.door); doorPivot.rotation.y = lerp(doorPivot.rotation.y, 1.75, Math.min(1, dt * 14)); }
    // 강도가 걸어 들어온다
    if (st.walk !== undefined && st.walk >= 0) {
      st.walk += dt * 1.0;
      let d = st.walk, i = 0;
      while (i < PATH.length - 1 && d > PATH[i].distanceTo(PATH[i + 1])) { d -= PATH[i].distanceTo(PATH[i + 1]); i++; }
      const g = robber.g;
      if (i >= PATH.length - 1) { g.position.copy(PATH[PATH.length - 1]); st.walk = -1; }
      else {
        const a = PATH[i], b = PATH[i + 1];
        g.position.copy(a).lerp(b, d / a.distanceTo(b));
        const ph = st.walk * 7.5;
        robber.legs[0].rotation.x = Math.sin(ph) * 0.5; robber.legs[1].rotation.x = -Math.sin(ph) * 0.5;
        rL.rotation.x = -Math.sin(ph) * 0.3 - 0.3; rR.rotation.x = Math.sin(ph) * 0.3;
        g.position.y = Math.abs(Math.sin(ph)) * 0.03;
        g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
      }
    }
    if (robber.g.visible && st.walk === -1) {
      // 멈춰 서서 나를 본다
      robber.legs[0].rotation.x *= 0.85; robber.legs[1].rotation.x *= 0.85; robber.g.position.y *= 0.8;
      const want = Math.atan2(camBase.x - robber.g.position.x, camBase.z - robber.g.position.z);
      robber.g.rotation.y += (want - robber.g.rotation.y) * Math.min(1, dt * 4);
      rL.rotation.x += (-0.5 - rL.rotation.x) * Math.min(1, dt * 4);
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
      robber.head.rotation.set(0, 0, 0);
    }
    // 가족: 처음엔 서로/밥을, 문이 열린 뒤엔 강도를, 터진 뒤엔 나를 본다
    for (const p of family) {
      const tgt = p.stare ? camBase : robber.g.visible ? tmp.copy(robber.g.position).setY(1.55) : tmp.copy(p.g.position).lerp(camBase, 0.5).setY(0.85);
      turnHead(p, tgt, Math.min(1, dt * (robber.g.visible || p.stare ? 6 : 1.5)));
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
    if (st.flicker > 0) { st.flicker -= dt; lampLight.intensity = 9 * (0.4 + Math.random() * 0.8); lamp.rotation.z = Math.sin(now / 160) * 0.12 * st.flicker; }
    else { lampLight.intensity = 9; lamp.rotation.z *= 0.98; }

    // 카메라
    if (st.phase === 'dinner' || st.phase === 'wait' || st.phase === 'crumple') {
      // 강도가 들어오면 시선이 강도를 따라간다
      const goal = robber.g.visible ? tmp2.copy(robber.g.position).setY(st.reach !== undefined ? 1.28 : 1.4) : tmp2.set(0, 0.92, -0.6);
      if (st.phase === 'crumple' || paper.visible) goal.set(0.75, 1.15, 0.0);
      lookCur.lerp(goal, Math.min(1, dt * 2.2));
      camera.position.copy(camBase);
      camera.lookAt(lookCur);
      camera.rotation.order = 'YXZ';
      camera.rotation.y += st.yaw; camera.rotation.x += st.pitch;
      if (st.phase !== 'dinner') { st.yaw *= Math.exp(-dt * 0.8); st.pitch *= Math.exp(-dt * 0.8); }
    } else if (st.phase === 'wake') {
      if (lidsAnim) { lidsAnim.t += dt; const k = ease(lidsAnim.t / lidsAnim.d); lids(lerp(lidsAnim.from, lidsAnim.to, k)); if (k >= 1) lidsAnim = null;
        renderer.domElement.style.filter = `blur(${Math.max(0, 10 - st.t * 2.6).toFixed(1)}px)`; }
      if (st.t > 4) renderer.domElement.style.filter = '';
      if (move) { move.t += dt; const k = ease(move.t / move.d); camera.position.lerpVectors(move.a.p, move.b.p, k); lookCur.lerpVectors(move.a.l, move.b.l, k); if (k >= 1) move = null; }
      camera.lookAt(lookCur);
      camera.position.y += Math.sin(now / 900) * 0.004;
      if (st.bdoor !== undefined) bdoorPivot.rotation.y += (-1.4 - bdoorPivot.rotation.y) * Math.min(1, dt * 2);
    }
    if (st.shake > 0) { st.shake *= Math.exp(-dt * 3.5); camera.position.add(tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(st.shake * 0.06)); }
  }
  function resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  return { scene, camera, start, update, resize, finish, get active() { return st.active; }, get phase() { return st.phase; } };
}

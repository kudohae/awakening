// 아지트: 하수처리장 지하 방. 섬과 따로 그리는 작은 장면이고, 걸어 다니며 물건에 다가가 쓴다.
// 이야기의 흐름(무엇을 쓸 수 있나, 잠자면 무엇이 일어나나)은 story.js가 정하고, 여기서는 공간과 연출만 맡는다.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = t => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const EYE = 1.62, SPEED = 2.6, RAD = 0.3;

const CSS = `
#hideUi{position:fixed;inset:0;pointer-events:none;z-index:35}
#hideUi .prompt{position:absolute;left:50%;top:58%;transform:translateX(-50%);font:15px/1 var(--title,sans-serif);color:#fff;letter-spacing:.06em;padding:8px 14px;background:rgba(0,0,0,.45);border-left:2px solid #ffcf7a;opacity:0;transition:opacity .15s}
#hideUi .prompt.on{opacity:1}
#hideUi .prompt kbd{font:inherit;background:rgba(255,255,255,.18);padding:0 6px;margin-right:8px;border-radius:3px}
#hideUi .dot{position:absolute;left:50%;top:50%;width:4px;height:4px;margin:-2px;border-radius:50%;background:rgba(255,255,255,.7);display:none}
body.inside #hideUi .dot{display:block}
#hideUi .veil{position:absolute;inset:0;background:#000;opacity:0;transition:opacity 1.2s}
#hideUi .card{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);width:min(560px,90vw);color:#e8e2d6;font:15px/1.6 var(--title,sans-serif);opacity:0;transition:opacity .6s}
#hideUi .card.on{opacity:1}
#hideUi .card .kicker{font-size:12px;letter-spacing:.4em;color:#ffcf7a;margin-bottom:10px}
#hideUi .card .stats{display:flex;gap:26px;margin:16px 0 0;color:#b9b3a8;font-size:13px}
#hideUi .card .stats b{display:block;font-size:26px;color:#fff;font-weight:normal}
#hideUi .card .more{margin-top:22px;font-size:12px;color:#8d877c;letter-spacing:.1em}
#hideUi .sub{position:absolute;left:50%;bottom:12vh;transform:translateX(-50%);max-width:78vw;text-align:center;font:500 21px/1.5 "IBM Plex Sans KR",sans-serif;color:#f3efe8;text-shadow:0 2px 6px #000,0 0 16px rgba(0,0,0,.8);opacity:0;transition:opacity .3s}
#hideUi .sub.on{opacity:1}
#hideUi .sub b{display:block;font-size:13px;letter-spacing:.2em;color:#c9b9a4;font-weight:normal}
body.inside .hud:not(#hp),body.inside #cross,body.inside #fx,body.inside #legend{display:none!important}
`;

// 시멘트 무늬: 작은 캔버스에 얼룩을 찍어 반복한다
function concrete(base, spots, rep) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 1600; i++) { const v = r(); g.fillStyle = `rgba(${v < 0.5 ? '0,0,0' : '255,255,255'},${0.02 + r() * 0.05})`; g.fillRect(r() * 256, r() * 256, 1 + r() * spots, 1 + r() * spots); }
  for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(40,45,35,${0.02 + r() * 0.04})`; g.beginPath(); g.ellipse(r() * 256, r() * 256, 10 + r() * 40, 6 + r() * 30, r() * 3, 0, 6.28); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeHideout({ sfx }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050605);
  scene.fog = new THREE.Fog(0x0b0a08, 9, 26);
  const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 60);
  camera.rotation.order = 'YXZ';

  const css = document.createElement('style'); css.textContent = CSS; document.head.append(css);
  const ui = document.createElement('div'); ui.id = 'hideUi';
  ui.innerHTML = '<div class="dot"></div><div class="prompt"></div><div class="veil"></div><div class="card"></div><div class="sub"></div>';
  document.body.append(ui);
  const q = s => ui.querySelector(s), promptEl = q('.prompt'), veil = q('.veil'), cardEl = q('.card'), subEl = q('.sub');

  // ---------- 방 ----------
  const W = 6, D = 4, H = 3.6;   // x: -W..W, z: -D..D
  const wallMat = new THREE.MeshStandardMaterial({ map: concrete('#6c6e66', 3, [3, 1]), roughness: 0.95 });
  const floorMat = new THREE.MeshStandardMaterial({ map: concrete('#4a4b45', 2, [4, 3]), roughness: 0.9 });
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
  const box = (w, h, d, m, x, y, z, parent = scene) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b; };
  box(2 * W, 0.2, 2 * D - 1.4, floorMat, 0, -0.1, -0.7);                       // 바닥(물길 앞까지)
  box(2 * W, 0.2, 2 * D, wallMat, 0, H + 0.1, 0);                              // 천장
  box(0.2, H, 2 * D, wallMat, -W - 0.1, H / 2, 0); box(0.2, H, 2 * D, wallMat, W + 0.1, H / 2, 0);
  box(2 * W, H, 0.2, wallMat, 0, H / 2, -D - 0.1); box(2 * W, H + 1, 0.2, wallMat, 0, H / 2 - 0.5, D + 0.1);
  // 물길: 방 뒤쪽을 따라 흐르는 어두운 물과 난간
  box(2 * W, 0.2, 1.4, wallMat, 0, -1.1, D - 0.7);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(2 * W, 1.4), new THREE.MeshStandardMaterial({ color: 0x14201c, roughness: 0.15, metalness: 0.3, emissive: 0x061210 }));
  water.rotation.x = -Math.PI / 2; water.position.set(0, -0.55, D - 0.7); scene.add(water);
  const rail = mat(0x8a6a2a, { metalness: 0.5, roughness: 0.5 });
  for (let x = -W + 0.6; x < W; x += 1.6) box(0.05, 1.0, 0.05, rail, x, 0.5, 2.55);
  box(2 * W - 1, 0.05, 0.05, rail, 0, 1.0, 2.55); box(2 * W - 1, 0.04, 0.04, rail, 0, 0.55, 2.55);
  // 천장 배관
  const pipe = mat(0x50555a, { metalness: 0.6, roughness: 0.45 });
  for (const [z, r] of [[-3.4, 0.16], [-2.9, 0.09], [1.8, 0.22]]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 2 * W, 12), pipe); p.rotation.z = Math.PI / 2; p.position.set(0, H - 0.35, z); scene.add(p); }

  // 사다리와 맨홀 구멍(위에서 바깥 빛이 조금 들어온다)
  const LAD = new V3(-W + 0.45, 0, -D + 0.9);
  const steel = mat(0x6d7174, { metalness: 0.7, roughness: 0.4 });
  for (const dz of [-0.25, 0.25]) box(0.05, H + 1.2, 0.05, steel, LAD.x, (H + 1.2) / 2, LAD.z + dz);
  for (let y = 0.3; y < H + 1.1; y += 0.32) box(0.04, 0.04, 0.5, steel, LAD.x, y, LAD.z);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 1.4, 18, 1, true), mat(0x2b2c29, { side: THREE.BackSide }));
  shaft.position.set(LAD.x + 0.2, H + 0.7, LAD.z); scene.add(shaft);
  const sky = new THREE.Mesh(new THREE.CircleGeometry(0.55, 18), new THREE.MeshBasicMaterial({ color: 0x9fb4c4 }));
  sky.rotation.x = Math.PI / 2; sky.position.set(LAD.x + 0.2, H + 1.38, LAD.z); scene.add(sky);
  const daylight = new THREE.SpotLight(0xa9c0d4, 18, 9, 0.5, 0.8); daylight.position.set(LAD.x + 0.2, H + 1.3, LAD.z); daylight.target.position.set(LAD.x + 0.6, 0, LAD.z); scene.add(daylight, daylight.target);

  // 작업대: 상판, 다리, 벽의 타공판, 스탠드
  const wood = mat(0x6b5034), dark = mat(0x2a2c2e, { metalness: 0.5, roughness: 0.5 });
  const BENCH = new V3(3.9, 0, -D + 0.55);
  box(2.2, 0.08, 0.9, wood, BENCH.x, 0.95, BENCH.z);
  for (const [dx, dz] of [[-1, -0.38], [1, -0.38], [-1, 0.38], [1, 0.38]]) box(0.07, 0.95, 0.07, dark, BENCH.x + dx, 0.475, BENCH.z + dz);
  box(2.2, 1.2, 0.04, mat(0x9c8a68), BENCH.x, 1.85, -D + 0.03);
  for (let i = 0; i < 18; i++) box(0.04, 0.04, 0.04, dark, BENCH.x - 0.9 + (i % 6) * 0.36, 1.45 + Math.floor(i / 6) * 0.3, -D + 0.07);
  box(0.9, 0.08, 0.1, dark, BENCH.x - 0.2, 1.02, BENCH.z - 0.05);                 // 올려 둔 소총
  box(0.25, 0.06, 0.06, dark, BENCH.x + 0.35, 1.02, BENCH.z - 0.05);
  for (let i = 0; i < 4; i++) box(0.035, 0.16, 0.08, mat(0x2c2f24), BENCH.x + 0.6 + i * 0.09, 1.07, BENCH.z + 0.2);   // 탄창들
  const lampL = new THREE.PointLight(0xffc880, 3.2, 5, 1.8); lampL.position.set(BENCH.x - 0.6, 1.7, BENCH.z + 0.2); scene.add(lampL);
  box(0.08, 0.5, 0.08, dark, BENCH.x - 0.6, 1.25, BENCH.z - 0.2); box(0.22, 0.1, 0.18, mat(0xd4c9a8, { emissive: 0xffd9a0, emissiveIntensity: 0.6 }), BENCH.x - 0.6, 1.55, BENCH.z - 0.05);

  // 무진의 탄 상자
  const CRATE = new V3(0.9, 0, -D + 0.55);
  const olive = mat(0x4d5a36);
  box(0.95, 0.5, 0.6, olive, CRATE.x, 0.25, CRATE.z);
  const lid = new THREE.Group(); lid.position.set(CRATE.x, 0.5, CRATE.z - 0.3); scene.add(lid);
  box(0.97, 0.06, 0.62, olive, 0, 0.03, 0.3, lid);
  for (let i = 0; i < 6; i++) box(0.12, 0.02, 0.5, mat(0xb08a3c, { metalness: 0.6, roughness: 0.4 }), CRATE.x - 0.33 + i * 0.13, 0.46, CRATE.z).userData.round = true;

  // 야전침대
  const COT = new V3(-3.0, 0, 1.3);
  const canvasM = mat(0x5b6248);
  box(2.0, 0.08, 0.78, canvasM, COT.x, 0.42, COT.z);
  for (const dx of [-0.9, 0.9]) for (const dz of [-0.35, 0.35]) box(0.04, 0.42, 0.04, dark, COT.x + dx, 0.21, COT.z + dz);
  box(1.3, 0.1, 0.8, mat(0x3a3f52), COT.x + 0.3, 0.5, COT.z);                    // 담요
  box(0.45, 0.12, 0.6, mat(0xb9b2a0), COT.x - 0.72, 0.52, COT.z);                // 베개

  // 라디오와 노트북이 놓인 상자 탁자
  const RADIO = new V3(4.4, 0, 1.4);
  box(1.0, 0.75, 0.7, mat(0x5a4636), RADIO.x, 0.375, RADIO.z);
  box(0.36, 0.2, 0.14, mat(0x2a2522), RADIO.x - 0.2, 0.85, RADIO.z - 0.1);
  box(0.06, 0.06, 0.02, mat(0xff8a3a, { emissive: 0xff8a3a, emissiveIntensity: 1.5 }), RADIO.x - 0.1, 0.87, RADIO.z - 0.175);
  box(0.36, 0.02, 0.26, dark, RADIO.x + 0.22, 0.76, RADIO.z + 0.05);
  const screen = box(0.36, 0.24, 0.02, mat(0x0b1a22, { emissive: 0x2a6a8a, emissiveIntensity: 0.8 }), RADIO.x + 0.22, 0.88, RADIO.z - 0.08); screen.rotation.x = -0.25;

  // 천장 알전구 둘
  scene.add(new THREE.HemisphereLight(0x8a7a62, 0x211a12, 0.35));
  for (const x of [-2.6, 1.6]) {
    const L = new THREE.PointLight(0xffd2a0, 16, 14, 1.7); L.position.set(x, H - 0.5, -0.3); L.castShadow = x > 0; scene.add(L);
    box(0.02, 0.4, 0.02, dark, x, H - 0.2, -0.3);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff0d0 })); bulb.position.set(x, H - 0.45, -0.3); scene.add(bulb);
  }

  // ---------- 쓸 수 있는 것과 막힌 곳 ----------
  const SPOTS = [
    { id: 'ladder', name: '사다리 — 밖으로', at: LAD.clone().setY(1.2), r: 1.4 },
    { id: 'bench', name: '작업대', at: BENCH.clone().setY(1.0), r: 1.6 },
    { id: 'crate', name: '무진의 탄 상자', at: CRATE.clone().setY(0.5), r: 1.4 },
    { id: 'sleep', name: '야전침대 — 잠자기', at: COT.clone().setY(0.5), r: 1.6 },
    { id: 'radio', name: '라디오', at: RADIO.clone().setY(0.85), r: 1.4 },
  ];
  const BLOCKS = [
    [BENCH.x - 1.15, BENCH.x + 1.15, -D, BENCH.z + 0.5], [CRATE.x - 0.5, CRATE.x + 0.5, -D, CRATE.z + 0.32],
    [COT.x - 1.02, COT.x + 1.02, COT.z - 0.42, COT.z + 0.42], [RADIO.x - 0.52, RADIO.x + 0.52, RADIO.z - 0.37, RADIO.z + 0.37],
    [LAD.x - 0.2, LAD.x + 0.15, LAD.z - 0.3, LAD.z + 0.3],
  ];
  const free = (x, z) => x > -W + RAD && x < W - RAD && z > -D + RAD && z < 2.35 && !BLOCKS.some(([x0, x1, z0, z1]) => x > x0 - RAD && x < x1 + RAD && z > z0 - RAD && z < z1 + RAD);

  // ---------- 상태 ----------
  const me = { x: 0, z: 0, yaw: 0, pitch: 0 };
  let active = false, anim = null, target = null, labels = {}, subs = [], subT = 0;
  function place(where) {
    if (where === 'bed') { me.x = COT.x + 0.3; me.z = COT.z - 0.9; me.yaw = -Math.PI / 2 - 0.3; me.pitch = -0.1; }
    else { me.x = LAD.x + 0.9; me.z = LAD.z + 0.2; me.yaw = -Math.PI / 2; me.pitch = 0; }
  }
  function pose() { camera.position.set(me.x, EYE, me.z); camera.rotation.set(me.pitch, me.yaw, 0); }

  // 자막: [누가, 말] 묶음을 차례로 띄운다
  function say(lines) { subs = lines.slice(); subT = 0; showSub(); }
  function showSub() {
    const l = subs[0];
    if (!l) { subEl.classList.remove('on'); return; }
    subEl.innerHTML = (l[0] ? `<b>${l[0]}</b>` : '') + l[1]; subEl.classList.add('on');
  }
  const subDur = l => 1.6 + l[1].length * 0.075;

  // 잠과 깨어남: 어두워짐 → 하루 정리 카드 → (between: 다음 날 준비) → 침대에서 깨어나거나 바깥에서 밝아짐 → 라디오 자막
  let seq = null, stepAcc = 0;
  function night(o) {
    seq = { o, t: 0, step: 'dark' };
    veil.style.transition = 'opacity 1.2s'; veil.style.opacity = 1;
    cardEl.innerHTML = o.card + '<div class="more">아무 키나 누르면 넘어간다</div>';
  }
  function nightStep(dt) {
    const s = seq; s.t += dt;
    if (s.step === 'dark' && s.t > 1.3) { s.step = 'card'; s.t = 0; cardEl.classList.add('on'); }
    else if (s.step === 'card' && (s.t > 7 || s.skip)) {
      s.step = 'wake'; s.t = 0; cardEl.classList.remove('on');
      s.o.between?.();
      if (s.o.wakeHere) { api.enter('bed'); anim = { t: 0, d: 3.2 }; }
      veil.style.transition = 'opacity 2.4s'; veil.style.opacity = 0;
      const L = typeof s.o.lines === 'function' ? s.o.lines() : s.o.lines;
      if (L?.length) say(L);
      if (!s.o.wakeHere) { seq = null; s.o.done?.(); }
    } else if (s.step === 'wake' && s.t > 3.2) { seq = null; s.o.done?.(); }
  }

  const api = {
    scene, camera,
    get active() { return active; },
    get busy() { return !!seq || !!anim; },
    get target() { return target && !anim && !seq ? target.id : null; },
    enter(where = 'ladder') { active = true; document.body.classList.add('inside'); place(where); pose(); sfx.clink?.(); },
    exit() { active = false; document.body.classList.remove('inside'); promptEl.classList.remove('on'); target = null; },
    // 상자를 비웠다 / 다시 찼다(새 날)
    crate(full) { lid.rotation.x = full ? 0 : -1.9; for (const c of scene.children) if (c.userData.round) c.visible = full; },
    label(id, text) { labels[id] = text; },
    say, night,
    skip() { if (seq && seq.step === 'card') seq.skip = true; else if (subs.length) { subs.shift(); subT = 0; showSub(); } },
    // 시험용: 그 물건 앞에 서서 바라본다
    face(id) {
      const sp = SPOTS.find(o => o.id === id); if (!sp) return;
      const dx = -sp.at.x, dz = 0.2 - sp.at.z, L = Math.hypot(dx, dz) || 1;
      me.x = sp.at.x + dx / L * 1.1; me.z = sp.at.z + dz / L * 1.1;
      me.yaw = Math.atan2(-(sp.at.x - me.x), -(sp.at.z - me.z)); me.pitch = Math.atan2(sp.at.y - EYE, 1.1);
      pose();
    },
    look(dx, dy) { if (anim || seq) return; me.yaw -= dx; me.pitch = clamp(me.pitch - dy, -1.3, 1.3); },
    update(dt, keys) {
      if (seq) nightStep(dt);
      if (subs.length) { subT += dt; if (subT > subDur(subs[0])) { subs.shift(); subT = 0; showSub(); } }
      if (!active) return;
      if (anim) {
        // 침대에 누운 자리에서 일어나 앉았다가 선다
        anim.t += dt; const u = ease(anim.t / anim.d);
        const lieY = 0.75, sitY = 1.05;
        const y = u < 0.55 ? lieY + (sitY - lieY) * ease(u / 0.55) : sitY + (EYE - sitY) * ease((u - 0.55) / 0.45);
        const x = COT.x - 0.65 + (me.x - (COT.x - 0.65)) * ease((u - 0.45) / 0.55), z = COT.z + (me.z - COT.z) * ease((u - 0.45) / 0.55);
        camera.position.set(x, y, z);
        camera.rotation.set(u < 0.5 ? 1.25 * (1 - u / 0.5) + me.pitch * (u / 0.5) : me.pitch, me.yaw, 0);
        if (anim.t >= anim.d) anim = null;
        return;
      }
      if (!seq && keys) {
        const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
        if (f || r) {
          const L = Math.hypot(f, r), s = SPEED * dt / L, fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
          const dx = (fx * f - fz * r) * s, dz = (fz * f + fx * r) * s;
          if (free(me.x + dx, me.z)) me.x += dx;
          if (free(me.x, me.z + dz)) me.z += dz;
          stepAcc += Math.hypot(dx, dz); if (stepAcc > 1.5) { stepAcc = 0; sfx.step?.(); }
        }
      }
      pose();
      // 바라보는 쪽 가까이 있는 것
      const fwd = new V3(); camera.getWorldDirection(fwd);
      let best = null, bs = 0;
      for (const s of SPOTS) {
        const to = s.at.clone().sub(camera.position), d = to.length(); to.divideScalar(d);
        const k = fwd.dot(to);
        if (d < s.r + 0.9 && k > 0.8 && k - d * 0.05 > bs) { bs = k - d * 0.05; best = s; }
      }
      if (best !== target) {
        target = best;
        if (best) { promptEl.innerHTML = `<kbd>F</kbd>${labels[best.id] || best.name}`; promptEl.classList.add('on'); } else promptEl.classList.remove('on');
      }
    },
    resize() { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); },
  };
  return api;
}

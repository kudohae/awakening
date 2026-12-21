// 오프닝 마지막 장: 아파트 창가. 가족의 차가 해무대교를 빠져나가고, 검은 승합차들이 들어온다.
// 검지로 다리를 가로질러 그으면 상판이 잘려 바다로 떨어지고, 앞선 승합차는 끝에서 멈춘다(자르기를 가르친다).
import * as THREE from 'three';

const V3 = THREE.Vector3;
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);

export function makeBridge(K) {
  const { mat, box, say, sfx, at, st } = K;
  const O = new V3(0, 0, 2000);
  const g = new THREE.Group(); g.position.copy(O); g.visible = false; K.scene.add(g);
  const fog = new THREE.Fog(0x0a1220, 120, 900);

  // 바다와 하늘
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 3000), new THREE.MeshStandardMaterial({ color: 0x0c1a2c, roughness: 0.3, metalness: 0.5 }));
  sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0, -800); g.add(sea);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 24, 12), new THREE.MeshBasicMaterial({ color: 0x0b1424, side: THREE.BackSide, fog: false }));
  g.add(sky);
  // 달빛이 바다에 길게 비친다
  const glint = new THREE.Mesh(new THREE.PlaneGeometry(40, 900), new THREE.MeshBasicMaterial({ color: 0x8fa3c4, transparent: true, opacity: 0.12, depthWrite: false, fog: false }));
  glint.rotation.x = -Math.PI / 2; glint.position.set(-200, 0.2, -700); glint.rotation.z = -0.32; g.add(glint);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(16, 24), new THREE.MeshBasicMaterial({ color: 0xdde6f2, fog: false })); moon.position.set(-420, 260, -1200); moon.lookAt(0, 30, 0); g.add(moon);
  const lights = new THREE.Group(); g.add(lights);
  lights.add(new THREE.HemisphereLight(0x3a4a66, 0x05080d, 0.9));
  const ml = new THREE.DirectionalLight(0x9fb2d4, 0.8); ml.position.set(-300, 200, -500); lights.add(ml);

  // 다리: 동서로 뻗은 상판 조각들, 주탑 둘, 케이블, 가로등 줄
  const BZ = -190, BY = 16, SEG = 30, NSEG = 16, X0 = -NSEG * SEG / 2;
  const concrete = mat(0x6b7178, { roughness: 0.8 }), dark = mat(0x2a2e33), stripM = new THREE.MeshBasicMaterial({ color: 0xffc98a });
  const segs = [];
  for (let i = 0; i < NSEG; i++) {
    const s = new THREE.Group(); s.position.set(X0 + (i + 0.5) * SEG, BY, BZ); g.add(s);
    box(SEG - 0.1, 1.6, 16, concrete, 0, -0.8, 0, s);
    box(SEG - 0.1, 0.9, 0.4, dark, 0, 0.45, 7.8, s); box(SEG - 0.1, 0.9, 0.4, dark, 0, 0.45, -7.8, s);
    for (const z of [8.05, -8.05]) { const strip = new THREE.Mesh(new THREE.BoxGeometry(SEG - 0.4, 0.18, 0.05), stripM); strip.position.set(0, -0.6, z); s.add(strip); }
    segs.push({ g: s, x: s.position.x, fall: -1, v: 0, w: 0, side: 0 });
  }
  for (const x of [-150, 150]) {
    for (const z of [-8, 8]) box(3, 90, 3, concrete, x, 45, BZ + z, g);
    box(3, 3, 19, concrete, x, 84, BZ, g);
    box(5, BY - 1.6, 22, concrete, x, (BY - 1.6) / 2, BZ, g);
  }
  { const pts = [];
    for (const x of [-150, 150]) for (const z of [-8, 8]) for (let k = 1; k <= 8; k++) for (const dir of [-1, 1]) pts.push(new V3(x, 86, BZ + z), new V3(x + dir * k * 17, BY + 0.6, BZ + z));
    const lines = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x8b96a4, transparent: true, opacity: 0.55 }));
    g.add(lines); }
  const lampM = new THREE.MeshBasicMaterial({ color: 0xffd39a });
  const lamps = new THREE.InstancedMesh(new THREE.SphereGeometry(0.5, 8, 6), lampM, NSEG * 2 * 3);
  { const d = new THREE.Object3D(); let n = 0;
    for (let i = 0; i < NSEG; i++) for (const z of [-8.2, 8.2]) for (let k = 0; k < 3; k++) { d.position.set(X0 + i * SEG + 5 + k * 10, BY + 4, BZ + z); d.updateMatrix(); lamps.setMatrixAt(n++, d.matrix); } }
  g.add(lamps);
  // 섬(오른쪽)과 뭍(왼쪽)의 불빛
  const cityM = new THREE.MeshBasicMaterial({ color: 0x0b0f16 });
  for (let k = 0; k < 40; k++) {
    const right = k % 2 === 0, x = right ? 260 + Math.random() * 500 : -260 - Math.random() * 500, h = 10 + Math.random() * 60;
    box(20 + Math.random() * 30, h, 20 + Math.random() * 30, cityM, x, h / 2, BZ - 60 - Math.random() * 300, g);
  }
  const winPts = [];
  for (let k = 0; k < 500; k++) { const right = k % 2 === 0; winPts.push((right ? 260 : -760) + Math.random() * 500, Math.random() * 60, BZ - 40 - Math.random() * 320); }
  const winsGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(winPts, 3));
  g.add(new THREE.Points(winsGeo, new THREE.PointsMaterial({ color: 0xffcf86, size: 1.6, sizeAttenuation: true })));

  // 차들: 승합차 넷(섬으로), 가족의 차(뭍으로)
  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const glow = (color, size) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.scale.setScalar(size); return s; };
  function vehicle(len, color, dir) {
    const v = new THREE.Group(); g.add(v);
    box(len, 2.1, 2.1, mat(color, { roughness: 0.35, metalness: 0.4 }), 0, 1.5, 0, v);
    const head = dir > 0 ? len / 2 : -len / 2;
    for (const z of [-0.7, 0.7]) { const h = glow(0xfff4dc, 7); h.position.set(head + dir * 0.2, 1.0, z); v.add(h); const t = glow(0xff2a1a, 3.5); t.position.set(-head - dir * 0.1, 1.1, z); v.add(t); }
    return v;
  }
  const vans = [0, 1, 2, 3].map(i => ({ m: vehicle(5, 0x111215, 1), x: X0 - 40 - i * 14, v: 13, stop: Infinity }));
  vans.forEach(v => { v.m.position.set(v.x, BY, BZ + 3.8); });
  const fam = { m: vehicle(4.2, 0x8a8f96, -1), x: 210, v: 15 };
  fam.m.position.set(fam.x, BY, BZ - 3.8);

  // 창틀(앞)과 내 방의 어둠
  const room = new THREE.Group(); g.add(room);
  const frameM = mat(0x1a1714, { roughness: 0.7 });
  const CAM = new V3(0, 26, 0);
  box(4.4, 0.12, 0.12, frameM, 0, CAM.y - 0.55, -1.2, room); box(4.4, 0.12, 0.12, frameM, 0, CAM.y + 1.25, -1.2, room);
  for (const x of [-2.1, 2.1]) box(0.1, 1.9, 0.1, frameM, x, CAM.y + 0.35, -1.2, room);
  box(4.6, 0.06, 0.4, frameM, 0, CAM.y - 0.6, -1.0, room);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 1.8), new THREE.MeshBasicMaterial({ color: 0x9fb4cf, transparent: true, opacity: 0.05, depthWrite: false }));
  pane.position.set(0, CAM.y + 0.35, -1.21); room.add(pane);

  // 물보라
  const N_SPL = 260;
  const splash = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(N_SPL * 3), 3)),
    new THREE.PointsMaterial({ color: 0xdfe9f2, size: 1.2, transparent: true, opacity: 0, depthWrite: false }));
  splash.frustumCulled = false; g.add(splash);
  const sp = Array.from({ length: N_SPL }, () => ({ p: new V3(), v: new V3() }));
  let splashT = -1;

  // ---------- 진행 ----------
  let cutAt = null, cutT = -1;
  const look = new V3(30, BY + 2, BZ);
  function start() {
    g.visible = true;
    K.scene.fog = fog; K.camera.far = 3200; K.camera.updateProjectionMatrix();
    K.phase('window');
    cutAt = null; cutT = -1; splashT = -1;
    segs.forEach(s => { s.fall = -1; s.g.position.set(s.x, BY, BZ); s.g.rotation.set(0, 0, 0); s.g.visible = true; });
    vans.forEach((v, i) => { v.x = X0 - 60 - i * 14; v.v = 13; v.stop = Infinity; });
    fam.x = 150; fam.v = 15;
    look.set(30, BY + 2, BZ);
    at(0.2, () => K.fadeIn(2.2));
    at(0.8, () => K.caption('해무도 · 밤 9시 50분', 3.8));
    at(1.8, () => say('', '은영이 차가 다리를 건너간다.', 2.6));
    at(5.0, () => { sfx.buzz(); say('', '문자 — "다리 건넜어. 애들 자."', 2.6); });
    at(8.4, () => say('', '…반대편에서 검은 승합차. 넷.', 2.4));
    at(11.0, () => { sfx.heartbeat(true, 640); say('', '섬으로 들어오는 길은 저 다리 하나뿐이다.', 2.8); });
    at(14.2, () => { K.hint('☝️', K.hasCam() ? '검지를 펴고 다리를 가로질러 긋는다' : '클릭해서 다리를 끊는다'); st.wait = 'index'; st.click = () => cut(null); stroke.length = 0; });
  }
  const stroke = [];
  // 검지 끝이 지나간 길. 충분히 길게 가로지르면 자른다
  function track(tip) {
    if (!tip) { if (stroke.length) stroke.length = 0; K.drawStroke(null); return; }
    stroke.push({ x: tip.x, y: tip.y });
    if (stroke.length > 40) stroke.shift();
    K.drawStroke(stroke);
    const xs = stroke.map(p => p.x);
    if (Math.max(...xs) - Math.min(...xs) > 0.45) cut(stroke.slice());
  }
  function cut(path) {
    if (cutAt !== null || st.phase !== 'window' || st.t < 14.6) return;
    st.wait = null; st.click = null; K.unhint(); sfx.heartbeat(false);
    K.drawStroke(path || [{ x: -0.6, y: 0.02 }, { x: 0.6, y: -0.04 }], true);
    // 맨 앞 승합차보다 조금 앞의 이음매에서 끊는다
    const lead = Math.max(...vans.map(v => v.x));
    const j = Math.min(NSEG - 3, Math.max(4, Math.ceil((lead + 70 - X0) / SEG)));
    cutAt = X0 + j * SEG; cutT = 0;
    for (const s of segs) if (s.x > cutAt - 1 && s.x < cutAt + SEG * 2) { s.fall = 0; s.side = s.x < cutAt + SEG ? -1 : 1; }
    vans.forEach((v, i) => { v.stop = cutAt - 3.2 - i * 9; });
    sfx.slice(); K.flash('rgba(255,226,122,.35)', 0.4); K.shake(0.6);
    at(st.t + 0.5, () => { sfx.rumble(null, 3); sfx.creak(null); });
    at(st.t + 2.6, () => { sfx.splash(null, 3); sfx.boom(null, 0.5); splashT = 0; sp.forEach(s => { s.p.set(cutAt + SEG * (Math.random() * 2 - 0.2), 0.5, BZ + (Math.random() - 0.5) * 18); s.v.set((Math.random() - 0.5) * 8, 8 + Math.random() * 18, (Math.random() - 0.5) * 8); }); });
    at(st.t + 4.6, () => say('', '…이제 아무도 못 들어온다.', 2.4));
    at(st.t + 7.4, () => say('', '나도 못 나가고.', 2.2));
    at(st.t + 10.2, () => K.fadeOut(1.6));
    at(st.t + 12.0, () => K.done());
  }
  function update(dt, now) {
    if (st.phase !== 'window') return;
    if (st.wait === 'index') track(K.tip());
    // 차가 달린다
    fam.x -= fam.v * dt; fam.m.position.x = fam.x;
    const slow = st.wait === 'index' ? 0.35 : 1;
    vans.forEach((v, i) => {
      if (cutAt === null) v.stop = 60 - i * 12;   // 기다리는 동안 다리 가운데를 넘지 않는다
      if (v.x > v.stop - 26) v.v = Math.max(0, v.v - dt * 16);
      v.x = Math.min(v.stop, v.x + v.v * dt * (cutAt === null ? slow : 1));
      v.m.position.x = v.x;
      if (v.v === 0 && v.x >= v.stop - 0.1) v.m.rotation.z = Math.sin(now / 60) * 0.004 * Math.max(0, 1 - cutT / 3);
    });
    // 잘린 상판이 바다로
    if (cutT >= 0) {
      cutT += dt;
      for (const s of segs) {
        if (s.fall < 0) continue;
        s.fall += dt;
        const k = Math.max(0, s.fall - 0.4);
        s.g.rotation.z = s.side * Math.min(1.2, k * k * 0.45);
        s.g.position.y = BY - Math.max(0, k - 1.2) ** 2 * 9;
        if (s.g.position.y < -8) s.g.visible = false;
      }
    }
    if (splashT >= 0) {
      splashT += dt;
      const arr = splash.geometry.attributes.position.array;
      sp.forEach((s, i) => { s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); arr[i * 3] = s.p.x; arr[i * 3 + 1] = Math.max(0, s.p.y); arr[i * 3 + 2] = s.p.z; });
      splash.geometry.attributes.position.needsUpdate = true;
      splash.material.opacity = Math.max(0, 0.85 - splashT * 0.3);
    }
    // 시선: 다리 가운데, 자르면 잘린 곳으로
    const goal = cutAt !== null ? new V3(cutAt + 10, BY - 4, BZ) : new V3(st.t < 8 ? 120 - st.t * 12 : 20, BY + 2, BZ);
    look.lerp(goal, Math.min(1, dt * 1.5));
    K.view(CAM.clone().add(O), look.clone().add(O), dt);
  }
  return { start, update, stop() { g.visible = false; K.scene.fog = null; K.camera.far = 120; K.camera.updateProjectionMatrix(); K.drawStroke(null); } };
}

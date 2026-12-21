// 오프닝 1장: 세린 연구소. 최정훈이 냉각기를 건드려 시료 7호가 격리를 벗어나고, 용기를 재윤의 손에 떠민다.
// 이어서 봉쇄된 출입문: 중지를 세우면 손 모양대로 문이 재가 된다(재 마법을 가르친다).
import * as THREE from 'three';

const V3 = THREE.Vector3;
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t);

export function makeLab(K) {
  const { mat, box, cyl, person, turnHead, say, sfx, at, st } = K;
  const O = new V3(-60, 0, 0);                       // 실험실 자리
  const g = new THREE.Group(); g.position.copy(O); g.visible = false; K.scene.add(g);

  // ---------- 실험실 ----------
  const walls = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 6.5), mat(0xc4c8cc, { side: THREE.BackSide, roughness: 0.6 }));
  walls.position.set(0, 1.5, -0.4); walls.receiveShadow = true; g.add(walls);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 6.5), mat(0x7c8287, { roughness: 0.35, metalness: 0.1 }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.002, -0.4); floor.receiveShadow = true; g.add(floor);
  for (const x of [-2.2, 0, 2.2]) box(1.2, 0.03, 0.5, new THREE.MeshBasicMaterial({ color: 0xe8f2ff }), x, 2.98, -0.6, g);
  const roomL = new THREE.Group(); g.add(roomL);
  roomL.add(new THREE.HemisphereLight(0xdfe8f2, 0x4a4f55, 1.1));
  const ceil = new THREE.PointLight(0xe9f1ff, 14, 12, 1.6); ceil.position.set(0, 2.8, -0.5); ceil.castShadow = true; ceil.shadow.mapSize.set(1024, 1024); roomL.add(ceil);
  // 벽의 안내판, 선반
  const signTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d');
    x.fillStyle = '#e9c43a'; x.fillRect(0, 0, 256, 96); x.fillStyle = '#111'; x.font = 'bold 30px sans-serif'; x.textAlign = 'center';
    x.fillText('극저온 격리 구역', 128, 42); x.font = '20px sans-serif'; x.fillText('시료 7호 · 무단 반출 금지', 128, 76);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), new THREE.MeshBasicMaterial({ map: signTex })); sign.position.set(-1.3, 2.05, -3.64); g.add(sign);
  const steel = mat(0xb9bec4, { metalness: 0.8, roughness: 0.3 });
  for (const y of [0.6, 1.2, 1.8]) box(1.6, 0.04, 0.4, steel, -2.9, y, -3.4, g);
  for (let i = 0; i < 9; i++) cyl(0.05, 0.05, 0.22, mat([0x3f6f8f, 0xd2d6da, 0x8a3b3b][i % 3]), -3.5 + (i % 3) * 0.5 + (i / 3 | 0) * 0.12, 0.73 + (i / 3 | 0) * 0.6, -3.4, g, 12);

  // 극저온 장치: 받침, 유리관, 안의 서리, 용기
  const CH = new V3(0, 0, -2.4);
  cyl(0.55, 0.62, 0.9, steel, CH.x, 0.45, CH.z, g, 28);
  cyl(0.55, 0.55, 0.12, steel, CH.x, 2.12, CH.z, g, 28);
  const glassM = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 1.1, 28, 1, true), glassM); tube.position.set(CH.x, 1.45, CH.z); g.add(tube);
  const frostM = new THREE.MeshBasicMaterial({ color: 0xcfefff, transparent: true, opacity: 0.35, depthWrite: false });
  const frost = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 1.05, 28, 1, true), frostM); frost.position.copy(tube.position); g.add(frost);
  const can = new THREE.Group(); can.position.set(CH.x, 1.3, CH.z); can.scale.setScalar(1); g.add(can);
  cyl(0.07, 0.07, 0.24, steel, 0, 0, 0, can, 16);
  const glowM = new THREE.MeshBasicMaterial({ color: 0x59f0d0 });
  cyl(0.072, 0.072, 0.05, glowM, 0, 0.02, 0, can, 16);
  const canLight = new THREE.PointLight(0x59f0d0, 1.2, 2.5, 1.6); can.add(canLight);
  // 콘솔과 화면
  const CON = new V3(1.7, 0, -2.6);
  box(1.4, 0.06, 0.7, mat(0x3a3f45), CON.x, 0.95, CON.z, g); box(1.3, 0.9, 0.6, mat(0x2e3237), CON.x, 0.45, CON.z, g);
  const scr = document.createElement('canvas'); scr.width = 256; scr.height = 160; const sx = scr.getContext('2d');
  const scrTex = new THREE.CanvasTexture(scr); scrTex.colorSpace = THREE.SRGBColorSpace;
  const mon = box(0.7, 0.44, 0.04, mat(0x111316), CON.x, 1.32, CON.z - 0.2, g); mon.rotation.x = -0.1;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.38), new THREE.MeshBasicMaterial({ map: scrTex })); face.position.set(0, 0, 0.021); mon.add(face);
  let temp = -196;
  function drawScreen(alarm) {
    sx.fillStyle = alarm ? '#2a0606' : '#06141c'; sx.fillRect(0, 0, 256, 160);
    sx.fillStyle = alarm ? '#ff5a4a' : '#7fd8ff'; sx.font = '14px monospace'; sx.fillText('CRYO-7  냉각 상태', 14, 24);
    sx.font = 'bold 44px monospace'; sx.fillText(`${Math.round(temp)}℃`, 14, 84);
    sx.font = '14px monospace'; sx.fillText(alarm ? '격리 한계 초과 — 경보' : '정상 · 압축기 가동', 14, 120);
    sx.fillStyle = alarm ? '#ff5a4a' : '#2e8fb8'; sx.fillRect(14, 132, 228 * Math.min(1, (temp + 196) / 120), 10);
    scrTex.needsUpdate = true;
  }
  drawScreen(false);
  // 경보등
  const warnM = new THREE.MeshBasicMaterial({ color: 0x3a0b0b });
  const warn = box(0.22, 0.12, 0.12, warnM, 0.9, 2.7, -3.6, g);
  const warnL = new THREE.SpotLight(0xff2a1a, 0, 10, 0.6, 0.5, 1.2); warnL.position.set(0.9, 2.6, -3.4); g.add(warnL, warnL.target);

  // 최정훈: 회색 양복, 안경
  const boss = person({ shirt: 0x4a4e56, pants: 0x2a2c31, hair: 0x18120f, s: 1.04 });
  for (const sxx of [-1, 1]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.01), mat(0x101010)); l.position.set(sxx * 0.04, 0.02, 0.105); boss.head.add(l); }
  boss.g.position.set(CON.x - 0.1, 0, CON.z + 0.55); boss.g.rotation.y = Math.PI; g.add(boss.g);
  const bossPath = [new V3(CON.x - 0.1, 0, CON.z + 0.55), new V3(CH.x + 0.5, 0, CH.z + 0.75), new V3(CH.x + 0.1, 0, CH.z + 0.68)];
  const toMe = [new V3(CH.x + 0.1, 0, CH.z + 0.68), new V3(-0.35, 0, 0.15)];

  // 내 손(카메라에 붙는다): 흰 가운 소매와 손
  const myArm = new THREE.Group(); myArm.visible = false; K.camera.add(myArm);
  const coat = mat(0xeef0f0), skin = mat(0xd8a88a, { roughness: 0.7 });
  const sl = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.36, 4, 10), coat); sl.rotation.x = Math.PI / 2 - 0.3; sl.position.set(0.02, -0.06, 0.2); myArm.add(sl);
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.1), skin); myArm.add(palm);
  const fingers = [];
  for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.02, 0.07), skin); f.position.set(-0.033 + i * 0.022, 0, -0.08); myArm.add(f); fingers.push(f); }
  myArm.position.set(0.2, -0.26, -0.5);
  const vapor = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(80 * 3), 3)),
    new THREE.PointsMaterial({ color: 0x8ff8e4, size: 0.02, transparent: true, opacity: 0, depthWrite: false }));
  vapor.frustumCulled = false; myArm.add(vapor);
  const vp = Array.from({ length: 80 }, () => ({ p: new V3(), v: new V3() }));

  // ---------- 출입문(같은 건물 1층) ----------
  const D = new V3(-60, 0, 30);
  const dg = new THREE.Group(); dg.position.copy(D); dg.visible = false; K.scene.add(dg);
  const cw = new THREE.Mesh(new THREE.BoxGeometry(3, 3, 9), mat(0xa9adb1, { side: THREE.BackSide, roughness: 0.7 })); cw.position.set(0, 1.5, 1.5); cw.receiveShadow = true; dg.add(cw);
  const cf = new THREE.Mesh(new THREE.PlaneGeometry(3, 9), mat(0x5d6267, { roughness: 0.4 })); cf.rotation.x = -Math.PI / 2; cf.position.set(0, 0.002, 1.5); cf.receiveShadow = true; dg.add(cf);
  for (const z of [-1.5, 1.5, 4.5]) box(0.8, 0.03, 0.8, new THREE.MeshBasicMaterial({ color: 0xdfe9f2 }), 0, 2.98, z, dg);
  const doorL = new THREE.Group(); dg.add(doorL);
  doorL.add(new THREE.HemisphereLight(0xd9e2ec, 0x3c4045, 0.9));
  const dl = new THREE.PointLight(0xeef3ff, 9, 9, 1.6); dl.position.set(0, 2.7, 0); dl.castShadow = true; doorL.add(dl);
  // 문 너머: 저녁 바깥(구멍이 뚫리면 보인다)
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(3, 3), new THREE.MeshBasicMaterial({ color: 0x6d7f9c })); outside.position.set(0, 1.5, -3.2); dg.add(outside);
  const sunset = new THREE.PointLight(0xffa868, 0, 6, 1.4); sunset.position.set(0, 1.4, -2.4); dg.add(sunset);
  // 문틀과 벽(문 둘레)
  const frameM = mat(0x3d4247, { metalness: 0.5, roughness: 0.5 });
  box(1.0, 3, 0.2, mat(0xa9adb1), -1.0, 1.5, -2.9, dg); box(1.0, 3, 0.2, mat(0xa9adb1), 1.0, 1.5, -2.9, dg); box(1.0, 0.9, 0.2, mat(0xa9adb1), 0, 2.55, -2.9, dg);
  box(0.06, 2.12, 0.24, frameM, -0.53, 1.06, -2.9, dg); box(0.06, 2.12, 0.24, frameM, 0.53, 1.06, -2.9, dg); box(1.12, 0.06, 0.24, frameM, 0, 2.12, -2.9, dg);
  // 출입 카드 단말과 안내 화면
  box(0.1, 0.16, 0.04, mat(0x1b1d20), 0.75, 1.15, -2.78, dg);
  const led = box(0.03, 0.03, 0.02, new THREE.MeshBasicMaterial({ color: 0x1d3a1d }), 0.75, 1.2, -2.755, dg);
  const pan = document.createElement('canvas'); pan.width = 256; pan.height = 64; const px = pan.getContext('2d');
  const panTex = new THREE.CanvasTexture(pan); panTex.colorSpace = THREE.SRGBColorSpace;
  function panel(text, col) { px.fillStyle = '#0b0c0e'; px.fillRect(0, 0, 256, 64); px.fillStyle = col; px.font = 'bold 24px sans-serif'; px.textAlign = 'center'; px.fillText(text, 128, 40); panTex.needsUpdate = true; }
  panel('출입 카드를 대세요', '#7fd8ff');
  const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.15), new THREE.MeshBasicMaterial({ map: panTex })); pm.position.set(0, 2.32, -2.79); dg.add(pm);
  // 문짝: 작은 칸들. 손 모양 안의 칸이 재가 되어 흩어진다
  const CELL = 0.035, NX = 29, NY = 60, DW = NX * CELL, DH = NY * CELL;
  const cells = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL, CELL, 0.05), mat(0x8a9096, { metalness: 0.55, roughness: 0.45 }), NX * NY);
  cells.castShadow = cells.receiveShadow = true; dg.add(cells);
  const cellState = [], dm = new THREE.Object3D(), col = new THREE.Color(), ASH = new THREE.Color(0x2a2a2a);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const u = (i + 0.5) / NX - 0.5, v = (j + 0.5) * CELL;
    const s = { u, v, p: new V3(u * DW, v, -2.9), vel: new V3(), life: -1, gone: false };
    cellState.push(s);
    dm.position.copy(s.p); dm.scale.setScalar(1); dm.rotation.set(0, 0, 0); dm.updateMatrix(); cells.setMatrixAt(cellState.length - 1, dm.matrix);
    cells.setColorAt(cellState.length - 1, col.setHex(0x8a9096).multiplyScalar(0.92 + Math.random() * 0.12));
  }
  // 중지를 세운 손의 모양(문 가운데 기준, 미터)
  const inHand = (u, v) => {
    const x = u * DW, y = v - 0.95;
    const rr = (x0, y0, x1, y1, r = 0.03) => { const dx = Math.max(x0 - x, 0, x - x1), dy = Math.max(y0 - y, 0, y - y1); return Math.hypot(dx, dy) < r; };
    return rr(-0.11, -0.35, 0.11, 0.0, 0.03)                       // 손목
      || rr(-0.17, 0.0, 0.17, 0.38, 0.06)                          // 손바닥
      || rr(-0.17, 0.36, 0.17, 0.46, 0.035)                        // 접은 손가락 마디
      || rr(-0.04, 0.4, 0.04, 0.86, 0.035)                         // 세운 가운뎃손가락
      || rr(-0.32, 0.08, -0.2, 0.2, 0.05);                         // 엄지
  };

  // ---------- 진행 ----------
  let alarm = false, beepT = 0, walk = null, carry = 0, seep = -1, doorWalk = null, ashed = false;
  const camLab = { p: new V3(-0.35, 1.62, 0.9), l: new V3(0.4, 1.25, -2.4) };
  const look = new V3().copy(camLab.l);

  function startLab() {
    g.visible = true; dg.visible = false;
    K.phase('lab');
    temp = -196; drawScreen(false); alarm = false; warnL.intensity = 0; warnM.color.setHex(0x3a0b0b); glassM.opacity = 0.22; frostM.opacity = 0.35;
    can.position.set(CH.x, 1.3, CH.z); can.scale.setScalar(1); g.add(can); myArm.visible = false; walk = null; carry = 0; seep = -1;
    boss.g.position.copy(bossPath[0]); boss.g.rotation.y = Math.PI;
    look.copy(camLab.l);
    at(0.2, () => K.fadeIn(2.0));
    at(0.6, () => K.caption('세린첨단물성 연구소 · 오후 5시 40분', 4.2));
    at(1.8, () => say('최정훈 팀장', '한 박사, 감사가 내일이야. 냉각 기록 깨끗하게 맞춰 놔.', 3.0));
    at(5.2, () => { sfx.beep(900, 0.08); say('최정훈 팀장', '…어? 이거 왜 꺼져.', 1.8); st.heating = true; });
    at(7.0, () => { alarm = true; warnL.intensity = 30; sfx.drone(true); sfx.heartbeat(true, 700); });
    at(7.6, () => say('한재윤', '팀장님, 냉각기 끄셨어요? 7호 온도 올라가요!', 2.4));
    at(10.2, () => say('최정훈 팀장', '조용히 해. 이거 새면 너도 나도 끝이야.', 2.4));
    at(12.4, () => { walk = { path: bossPath, d: 0, then: 'take' }; });
    at(16.4, () => say('최정훈 팀장', '가방에 넣어. 집 액체질소 통에 넣으면 하룻밤은 버텨.', 3.0));
    at(19.6, () => say('한재윤', '격리 규정 위반이에요. 이건 보고해야—', 2.4));
    at(22.2, () => say('최정훈 팀장', '네 평가 누가 쓰는지 잊었어? 집 대출은?', 2.6));
    at(25.0, () => { myArm.visible = true; carry = 0.001; });
    at(26.0, crack);
    at(27.2, () => say('최정훈 팀장', '…야, 괜찮아? 손!', 1.6));
    at(29.0, () => say('한재윤', '…차가워요. 아니— 뜨거워요.', 2.4));
    at(31.6, () => K.fadeOut(1.2));
    at(33.0, startDoor);
  }
  function crack() {
    sfx.glass(null, 8); sfx.tinnitus(true); sfx.stinger();
    K.flash('rgba(89,240,208,.55)', 0.9); K.shake(0.9);
    seep = 0; glowM.color.setHex(0x9ffff0);
    vp.forEach(s => { s.p.set((Math.random() - 0.5) * 0.04, 0.05 + Math.random() * 0.12, -0.02); s.v.set((Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.15, (Math.random() - 0.5) * 0.2); });
  }

  function startDoor() {
    sfx.tinnitus(false); sfx.drone(false); sfx.heartbeat(false);
    g.visible = false; dg.visible = true; myArm.visible = false; alarm = false;
    K.phase('door');
    ashed = false; panel('출입 카드를 대세요', '#7fd8ff'); led.material.color.setHex(0x1d3a1d); sunset.intensity = 0;
    cellState.forEach((s, i) => { s.gone = false; s.life = -1; s.p.set(s.u * DW, s.v, -2.9); dm.position.copy(s.p); dm.rotation.set(0, 0, 0); dm.scale.setScalar(1); dm.updateMatrix(); cells.setMatrixAt(i, dm.matrix); });
    cells.instanceMatrix.needsUpdate = true;
    doorWalk = { a: new V3(0, 1.62, 3.6).add(D), b: new V3(0.2, 1.62, -1.6).add(D), t: 0, d: 3.2 };
    look.set(D.x, 1.3, D.z - 3);
    at(0.1, () => K.fadeIn(1.4));
    at(0.4, () => K.caption('연구동 1층 출입구 · 오후 6시 05분', 3.6));
    at(3.6, () => { sfx.beep(420, 0.18); led.material.color.setHex(0xff2a1a); panel('보안 봉쇄 · 출입 통제', '#ff5a4a'); });
    at(3.9, () => sfx.beep(420, 0.18));
    at(4.6, () => say('안내 방송', '연구동 전체 봉쇄. 모든 출입을 통제합니다.', 2.8));
    at(7.6, () => say('한재윤', '…장난해? 오늘 딸 생일이라고.', 2.2));
    at(9.0, () => { sfx.heartbeat(true, 600); K.flash('rgba(89,240,208,.25)', 1.2); });
    at(10.2, () => { K.hint('🖕', K.hasCam() ? '문에 대고 가운뎃손가락을 세운다' : '클릭해서 문에 가운뎃손가락을 세운다'); st.wait = 'middle'; st.click = ash; });
  }
  function ash() {
    if (ashed || st.phase !== 'door' || st.t < 10.6) return;
    ashed = true; st.wait = null; st.click = null; K.unhint();
    sfx.heartbeat(false); sfx.ash(null); sfx.whump(); K.shake(0.5); K.flash('rgba(220,214,204,.35)', 0.5);
    myArm.visible = true; fingers.forEach((f, i) => { f.scale.z = i === 2 ? 1.4 : 0.45; f.position.z = i === 2 ? -0.1 : -0.06; }); myArm.rotation.x = 1.25; myArm.position.set(0.1, -0.12, -0.38);
    cellState.forEach(s => { if (inHand(s.u, s.v)) { s.life = 0.15 + Math.random() * 0.5; s.vel.set((Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.8, -0.3 - Math.random() * 1.2); } });
    sunset.intensity = 6;
    const t0 = st.t;
    at(t0 + 1.0, () => { myArm.visible = false; });
    at(t0 + 2.2, () => say('한재윤', '…뭐야, 이거.', 1.8));
    at(t0 + 4.4, () => { doorWalk = { a: K.camera.position.clone(), b: new V3(0.05, 1.5, -4.2).add(D), t: 0, d: 2.6 }; });
    at(t0 + 5.4, () => K.fadeOut(1.4));
    at(t0 + 7.0, () => { dg.visible = false; K.next(); });
  }

  const tmp = new V3();
  function update(dt, now) {
    const ph = st.phase;
    if (ph === 'lab') {
      if (st.heating) { temp = Math.min(-74, temp + dt * (alarm ? 9 : 3)); drawScreen(alarm); frostM.opacity = Math.max(0.02, 0.35 * (1 - (temp + 196) / 110)); }
      if (alarm) { beepT -= dt; if (beepT < 0) { beepT = 0.75; sfx.beep(1250, 0.12, 0.16); }
        warnL.target.position.set(0.9 + Math.cos(now / 250) * 3, 0, -3.4 + Math.sin(now / 250) * 3); warnM.color.setHex(Math.sin(now / 125) > 0 ? 0xff2a1a : 0x3a0b0b); }
      glowM.color.setHex(0x59f0d0).multiplyScalar(0.7 + 0.3 * Math.sin(now / (alarm ? 90 : 400)));
      canLight.intensity = 1 + (alarm ? 1.5 * Math.abs(Math.sin(now / 90)) : 0);
      // 최정훈이 걷는다: 장치로 가서 용기를 꺼내고, 내 앞으로 온다
      if (walk) {
        walk.d += dt * 1.3;
        let d = walk.d, i = 0, P = walk.path;
        while (i < P.length - 1 && d > P[i].distanceTo(P[i + 1])) { d -= P[i].distanceTo(P[i + 1]); i++; }
        if (i >= P.length - 1) {
          boss.g.position.copy(P[P.length - 1]); boss.legs.forEach(l => { l.rotation.x *= 0.8; });
          if (walk.then === 'take') { walk = null; glassM.opacity = 0.08; boss.arms[1].userData.hand.add(can); can.position.set(0, -0.08, 0.02); sfx.clink();
            K.at(st.t + 0.9, () => { walk = { path: toMe, d: 0, then: 'give' }; }); }
          else walk = null;
        } else {
          const a = P[i], b = P[i + 1];
          boss.g.position.copy(a).lerp(b, d / a.distanceTo(b));
          boss.g.rotation.y = Math.atan2(b.x - a.x, b.z - a.z);
          const k = walk.d * 5; boss.legs[0].rotation.x = Math.sin(k) * 0.6; boss.legs[1].rotation.x = -Math.sin(k) * 0.6;
        }
      } else if (st.t > 12) {
        const want = Math.atan2(camLab.p.x - boss.g.position.x, camLab.p.z - boss.g.position.z);
        boss.g.rotation.y += (want - boss.g.rotation.y) * Math.min(1, dt * 5);
      } else boss.arms.forEach((a, k) => { a.rotation.x = -0.9 + Math.sin(now / 120 + k) * 0.08; });
      if (can.parent === boss.arms[1].userData.hand) boss.arms[1].rotation.x += (-1.3 - boss.arms[1].rotation.x) * Math.min(1, dt * 4);
      turnHead(boss, st.t > 9 ? tmp.copy(camLab.p).add(O) : tmp.set(CON.x, 1.3, CON.z - 0.2).add(O), Math.min(1, dt * 4));
      // 용기가 내 손으로
      if (carry > 0 && carry < 1) {
        carry = Math.min(1, carry + dt / 0.8);
        if (carry >= 1) { myArm.add(can); can.position.set(0, 0.06, -0.03); can.rotation.set(0, 0, 0); can.scale.setScalar(0.6); boss.arms[1].rotation.x = -0.2; }
      }
      if (seep >= 0) {
        seep += dt;
        const arr = vapor.geometry.attributes.position.array;
        vp.forEach((s, i) => { s.v.addScaledVector(s.p, -dt * 3); s.p.addScaledVector(s.v, dt); arr[i * 3] = s.p.x; arr[i * 3 + 1] = s.p.y; arr[i * 3 + 2] = s.p.z; });
        vapor.geometry.attributes.position.needsUpdate = true;
        vapor.material.opacity = Math.max(0, 0.9 - seep * 0.35);
        fingers.forEach((f, i) => { f.rotation.x = Math.sin(now / 40 + i) * 0.15 * Math.max(0, 1 - seep / 3); });
      }
      K.view(camLab.p.clone().add(O), look.copy(camLab.l).add(O), dt);
    } else if (ph === 'door') {
      if (doorWalk) {
        doorWalk.t += dt; const k = ease(doorWalk.t / doorWalk.d);
        K.camera.position.lerpVectors(doorWalk.a, doorWalk.b, k); K.camera.position.y += Math.abs(Math.sin(doorWalk.t * 5.5)) * 0.025 * (1 - k);
        if (doorWalk.t >= doorWalk.d) { K.basePos.copy(doorWalk.b); doorWalk = null; }
        else K.basePos.copy(K.camera.position);
      }
      K.view(K.basePos, look, dt);
      if (st.wait === 'middle' && K.pose('middle')) ash();
      if (ashed) {
        let any = false;
        cellState.forEach((s, i) => {
          if (s.life < 0 || s.gone) return;
          s.life -= dt; any = true;
          if (s.life < 0) {
            // 재가 되어 흩어진다: 색이 바래고 작아지며 위로 날린다
            s.vel.y += dt * 0.4; s.p.addScaledVector(s.vel, dt);
            const k = Math.min(1, -s.life / 1.2);
            dm.position.copy(s.p); dm.rotation.set(-s.life * 3, -s.life * 2, 0); dm.scale.setScalar(Math.max(0.001, 1 - k)); dm.updateMatrix(); cells.setMatrixAt(i, dm.matrix);
            cells.setColorAt(i, col.setHex(0x8a9096).lerp(ASH, k));
            if (k >= 1) s.gone = true;
          } else { cells.setColorAt(i, col.setHex(0xd8d2c4)); }
        });
        if (any) { cells.instanceMatrix.needsUpdate = true; cells.instanceColor.needsUpdate = true; }
      }
    }
  }
  return { start: startLab, startDoor, update, groups: [g, dg], arm: myArm,
    stop() { g.visible = dg.visible = false; myArm.visible = false; sfx.tinnitus(false); } };
}

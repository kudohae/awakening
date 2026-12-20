// 총을 들고 쏘는 쪽: 손에 든 총(임시 모형), 조작 동작, 화면 반동, 날아가는 탄, 표시줄.
// 규칙은 gun.js가 정한다. 여기서는 사건(쐈다, 딸깍, 탄창 빠짐…)을 보고 그리고 소리 낸다.
import * as THREE from 'three';
import { SPECS, TUNING, makeGun, makeMag, makeKit, takeMag, stowMag, loadOne, loot, roundsOf, recoil, Spring, stepBullet, feel } from './gun.js';

const DEG = Math.PI / 180;
const MODE_NAMES = { safe: '안전', semi: '단발', auto: '연발' };

// ctx: { renderer, camera, sfx, seed, targets() → 맞을 수 있는 메시들, onHit(hit, vel), aim(dPitch, dYaw), toast(msg), hud(text), mirror() }
export function makeGunplay(ctx) {
  const spec = SPECS.rifle;
  let gun, kit;
  let clock = 0, ads = 0, adsWant = false, shown = 0, flash = 0, anim = null, hintAt = -9;
  const bullets = [];
  const stats = { fired: 0, hits: 0, last: null };
  const kick = { pitch: new Spring(), yaw: new Spring(), back: new Spring(), roll: new Spring(), punch: new Spring() };

  // ---------- 손에 든 총(임시: 상자 몇 개로 만든 소총) ----------
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x4a4238, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(0.5, 1, 0.3); scene.add(sun);
  const cam = new THREE.PerspectiveCamera(60, 1, 0.01, 5);
  const body = new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.5, metalness: 0.3 });
  const poly = new THREE.MeshStandardMaterial({ color: 0x36383c, roughness: 0.8, metalness: 0.05 });
  const tan = new THREE.MeshStandardMaterial({ color: 0x5a5548, roughness: 0.75, metalness: 0.1 });
  const box = (w, h, d, m, x, y, z, parent) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); parent.add(b); return b; };
  const root = new THREE.Group(); scene.add(root);
  const rig = new THREE.Group(); root.add(rig);                // 조작할 때 기울어지는 부분
  box(0.046, 0.062, 0.27, body, 0, 0, 0, rig);                  // 몸통
  box(0.024, 0.016, 0.26, body, 0, 0.039, -0.02, rig);         // 위 레일
  box(0.054, 0.054, 0.24, poly, 0, -0.004, -0.255, rig);       // 총열 덮개
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 10), body); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.004, -0.47); rig.add(barrel);
  box(0.022, 0.022, 0.05, body, 0, 0.004, -0.585, rig);        // 소염기
  box(0.006, 0.05, 0.012, body, 0, 0.055, -0.34, rig);         // 가늠쇠
  box(0.03, 0.03, 0.03, body, 0, 0.06, 0.09, rig);             // 가늠자
  box(0.038, 0.066, 0.2, poly, 0, -0.012, 0.235, rig);         // 개머리
  const grip = box(0.03, 0.085, 0.036, poly, 0, -0.065, 0.07, rig); grip.rotation.x = 0.32;
  box(0.032, 0.036, 0.07, body, 0, -0.045, -0.045, rig);       // 탄창 구멍
  const handle = box(0.03, 0.012, 0.03, body, 0, 0.032, 0.135, rig);   // 장전손잡이
  const mag = new THREE.Group(); rig.add(mag);
  const magBody = box(0.026, 0.13, 0.062, tan, 0, -0.1, -0.05, mag); magBody.rotation.x = -0.16;
  const flashMat = new THREE.SpriteMaterial({ color: 0xffd08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const muzzle = new THREE.Sprite(flashMat); muzzle.position.set(0, 0.004, -0.66); muzzle.scale.set(0.16, 0.16, 1); rig.add(muzzle);
  const HIP = new THREE.Vector3(0.14, -0.16, -0.42), ADS = new THREE.Vector3(0, -0.06, -0.2), DOWN = new THREE.Vector3(0.1, -0.45, -0.3);
  root.traverse(o => { if (o.isMesh) o.frustumCulled = false; });

  function reset() {
    gun = makeGun(spec, makeMag(spec.cal, spec.cap, spec.cap));
    kit = makeKit();
    for (let i = 0; i < 3; i++) stowMag(kit, makeMag(spec.cal, spec.cap, spec.cap));
    bullets.length = 0; anim = null; adsWant = false; ads = 0;
    for (const s of Object.values(kick)) { s.v = s.vel = 0; }
  }
  reset();

  const hint = msg => { if (clock - hintAt > 2.5) { hintAt = clock; ctx.toast(msg); } };
  const play = (kind, dur) => { anim = { kind, t: 0, dur }; };

  // ---------- 사건 → 화면과 소리 ----------
  function shoot(e) {
    const r = recoil(ctx.seed, e.shot);
    const spread = (1 - ads) * 1.2 * DEG;   // 허리 사격은 덜 정확하다
    ctx.aim(r.pitch * DEG, -r.yaw * DEG);
    const dir = new THREE.Vector3(0, 0, -1)
      .applyEuler(new THREE.Euler((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, 0))
      .applyQuaternion(ctx.camera.quaternion);
    const p = ctx.camera.position;
    bullets.push({ p: [p.x, p.y, p.z], v: [dir.x * spec.v0, dir.y * spec.v0, dir.z * spec.v0], age: 0, dist: 0 });
    stats.fired++;
    const k = 1 - ads * 0.55;
    kick.pitch.kick(TUNING.kickPitch * 30 * k);
    kick.yaw.kick((Math.random() - 0.5) * 2 * TUNING.kickYaw * 30 * k);
    kick.back.kick(TUNING.kickBack * 30);
    kick.roll.kick((Math.random() - 0.5) * 40);
    kick.punch.kick(TUNING.fovPunch * 20);
    flash = 0.05;
    ctx.sfx.shot?.();
  }
  function handle_(e) {
    switch (e.type) {
      case 'fired': shoot(e); break;
      case 'dry':
        ctx.sfx.dry?.();
        if (gun.state.locked) hint('노리쇠가 열려 있다 — R로 빈 탄창 빼고 T로 새 탄창, V로 장전');
        else if (!gun.state.mag) hint('탄창이 없다 — T로 탄창 넣기');
        else if (!gun.state.chambered) hint('약실이 비었다 — V로 장전');
        break;
      case 'safe': ctx.sfx.dry?.(); hint('안전 — B로 조정간'); break;
      case 'lockedBack': break;
      case 'magOut': ctx.sfx.magOut?.(); play('magOut', spec.times.magOut); break;
      case 'magIn': ctx.sfx.magIn?.(); play('magIn', spec.times.magIn); break;
      case 'charge': ctx.sfx.charge?.(); play('charge', spec.times.charge); break;
      case 'selector': ctx.sfx.selector?.(); ctx.toast('조정간: ' + MODE_NAMES[e.mode]); break;
    }
  }

  // ---------- 조작 ----------
  const api = {
    get gun() { return gun; }, get kit() { return kit; }, stats, bullets,
    get clock() { return clock; },
    reset,
    press() { gun.press(clock); },
    release() { gun.release(); },
    aim(on) { adsWant = on; },
    // R: 탄창 빼기(주머니에 넣는다), T: 가장 많이 찬 예비 탄창 넣기, V: 장전손잡이, B: 조정간
    key(code) {
      if (code === 'KeyR') {
        const m = gun.magOut(clock);
        if (m && !stowMag(kit, m)) ctx.toast('주머니가 가득 차서 탄창을 버렸다');
        return true;
      }
      if (code === 'KeyT') {
        if (gun.state.mag) { hint('이미 탄창이 끼워져 있다 — R로 빼기'); return true; }
        const m = takeMag(kit, spec.cal);
        if (!m) { hint('예비 탄창이 없다'); return true; }
        if (!gun.magIn(m, clock)) stowMag(kit, m);
        else if (m.rounds === 0) hint('빈 탄창을 끼웠다');
        return true;
      }
      if (code === 'KeyV') { gun.charge(clock); return true; }
      if (code === 'KeyB') { gun.selector(clock); return true; }
      return false;
    },
    // 아지트에서: 낱알 한 발 결합
    loadOne() { return loadOne(kit, spec.cal); },
    loot(from) { return loot(kit, from); },
    hudText() {
      const s = gun.state, r = roundsOf(kit, spec.cal);
      const spare = kit.mags.filter(m => m.cal === spec.cal);
      return `${spec.name} · ${MODE_NAMES[s.mode]}  |  탄창 ${s.mag ? feel(s.mag) : '없음'} · 약실 ${s.chambered ? '●' : '○'}${s.locked ? ' · 노리쇠 열림' : ''}  |  예비 탄창 ${spare.length}개(${spare.map(m => feel(m)).join(', ') || '-'})${r.loose ? ` · 낱알 ${r.loose}` : ''}`;
    },
    // dt: 실제 시간(초). active: 총을 들고 있을 때(이동 모드, 살아 있음)
    update(dt, active) {
      clock += dt;
      if (!active) { gun.release(); adsWant = false; }
      gun.tick(clock);
      for (const e of gun.drain()) handle_(e);
      shown += ((active ? 1 : 0) - shown) * Math.min(1, dt * 8);
      ads += ((adsWant && active && !anim ? 1 : 0) - ads) * Math.min(1, dt * 12);
      for (const s of Object.values(kick)) s.step(dt);
      flash = Math.max(0, flash - dt);
      flyBullets(dt);
      pose(dt);
      ctx.hud(active ? api.hudText() : '');
    },
    // 화면 반동(라디안)과 시야각 배율
    get viewPitch() { return kick.pitch.v * DEG; },
    get viewYaw() { return kick.yaw.v * DEG; },
    get fovMul() { return 1 - 0.28 * ads; },
    get fovPunch() { return kick.punch.v; },
    render(renderer) {
      if (shown < 0.02) return;
      cam.fov = ctx.camera.fov; cam.aspect = ctx.camera.aspect; cam.updateProjectionMatrix();
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, cam);
      renderer.autoClear = ac;
    },
  };

  // ---------- 손에 든 총의 자세 ----------
  function pose(dt) {
    root.position.copy(HIP).lerp(ADS, ads).lerp(DOWN, 1 - shown);
    root.position.z += kick.back.v;
    root.rotation.set(kick.pitch.v * DEG * 1.5, kick.yaw.v * DEG, kick.roll.v * DEG * 0.2);
    rig.rotation.set(0, 0, 0); rig.position.set(0, 0, 0);
    handle.position.z = 0.135;
    const s = gun.state;
    mag.visible = !!s.mag; mag.position.set(0, 0, 0);
    if (anim) {
      anim.t += dt;
      const u = Math.min(1, anim.t / anim.dur);
      const bump = Math.sin(u * Math.PI);
      if (anim.kind === 'magOut') { mag.visible = true; mag.position.y = -0.3 * u * u; rig.rotation.z = 0.35 * bump; }
      if (anim.kind === 'magIn') { mag.position.y = u < 0.75 ? -0.3 * (1 - u / 0.75) : 0.004 * Math.sin((u - 0.75) * 40); rig.rotation.z = 0.4 * bump; rig.position.y = -0.03 * bump; }
      if (anim.kind === 'charge') { handle.position.z = 0.135 + 0.08 * (u < 0.5 ? u * 2 : Math.max(0, 1 - (u - 0.5) * 4)); rig.rotation.z = -0.3 * bump; rig.rotation.x = 0.15 * bump; }
      if (u >= 1) anim = null;
    }
    flashMat.opacity = flash > 0 ? 1 : 0;
    muzzle.material.rotation = Math.random() * 6.28;
  }

  // ---------- 날아가는 탄 ----------
  const ray = new THREE.Raycaster(), o3 = new THREE.Vector3(), d3 = new THREE.Vector3();
  function flyBullets(dt) {
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i], nb = stepBullet(b, dt, spec.drag);
      o3.set(...b.p); d3.set(nb.p[0] - b.p[0], nb.p[1] - b.p[1], nb.p[2] - b.p[2]);
      const len = d3.length();
      let hit = null;
      if (len > 0) {
        ray.set(o3, d3.divideScalar(len)); ray.far = len;
        hit = ray.intersectObjects(ctx.targets(), false).find(h => h.distance <= len) || null;
      }
      if (hit) {
        stats.hits++;
        stats.last = { point: hit.point.clone(), P: hit.object.userData.P || null, dist: b.dist + hit.distance };
        ctx.onHit(hit, new THREE.Vector3(...nb.v));
        bullets.splice(i, 1);
        continue;
      }
      if (nb.age > 2.5 || nb.dist > 1500 || nb.p[1] < -50) { bullets.splice(i, 1); continue; }
      bullets[i] = nb;
    }
  }

  return api;
}

// 적: 군인(섬을 봉쇄한 군, 명령을 따를 뿐인 사람들)과 요원(회사의 회수팀). 보고, 듣고, 쫓고, 쏜다.
// 모형은 임시로 상자 몇 개로 만든 사람(단색 로우폴리). 죽으면 그 자리에 남고, F로 덜 찬 탄창과 부착물을 뒤질 수 있다.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const KINDS = {
  soldier: { name: '군인', hp: 100, cloth: 0x4d5a3c, skin: 0xc9a383, helmet: 0x3e4a30, acc: 0.55, dmg: [12, 22], speed: [1.6, 4.2] },
  agent: { name: '요원', hp: 120, cloth: 0x1c1e23, skin: 0xc9a383, helmet: null, acc: 0.65, dmg: [15, 25], speed: [1.7, 4.6] },
  // 최정훈: 쓰러뜨리면 죽지 않고 무릎을 꿇는다(이야기 모드 마지막 날)
  boss: { name: '최정훈', hp: 260, cloth: 0x5b6069, skin: 0xd0ab8b, helmet: null, acc: 0.45, dmg: [12, 20], speed: [1.5, 4.0], boss: true },
};

// ctx: { scene, groundY(x,z), los(a,b) → 막힘 없나, blocked(from, dir, dist), overGap(x,z), player() → { eye, feet, moving, crouch, dead },
//        hurt(n, why), sfx, rand(), drop(kind) → { mags, parts }, killed(e, how), ash(pos), dust(pos) }
export function makeEnemies(ctx) {
  const list = [];
  const tune = { acc: 1 };   // 이야기 모드: 생포 명령이 내려지면 군인이 덜 정확하게 쏜다
  const mats = {}, mat = c => (mats[c] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }));
  const gunMat = mat(0x222428);
  const boxG = new Map(), boxGeo = (w, h, d) => { const k = w + ',' + h + ',' + d; if (!boxG.has(k)) boxG.set(k, new THREE.BoxGeometry(w, h, d)); return boxG.get(k); };
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const tracerMat = new THREE.LineBasicMaterial({ color: 0xffe3a0, transparent: true, opacity: 0.9 });
  const tracers = [];

  function limb(parent, w, h, d, m, px, py, pz) {
    const pivot = new THREE.Group(); pivot.position.set(px, py, pz); parent.add(pivot);
    const b = new THREE.Mesh(boxGeo(w, h, d), m); b.position.y = -h / 2; b.castShadow = true; pivot.add(b);
    return pivot;
  }
  function person(kind) {
    const K = KINDS[kind], g = new THREE.Group(), cloth = mat(K.cloth), skin = mat(K.skin);
    const body = new THREE.Group(); g.add(body);                         // 쓰러질 때 통째로 돈다
    const torso = new THREE.Mesh(boxGeo(0.44, 0.58, 0.26), cloth); torso.position.y = 1.22; torso.castShadow = true; body.add(torso);
    if (kind === 'agent') { const shirt = new THREE.Mesh(boxGeo(0.12, 0.3, 0.02), mat(0xe8e6e0)); shirt.position.set(0, 1.36, -0.135); body.add(shirt); }
    else { const vest = new THREE.Mesh(boxGeo(0.48, 0.36, 0.32), mat(0x3a4530)); vest.position.y = 1.28; body.add(vest); }
    const head = new THREE.Mesh(boxGeo(0.21, 0.24, 0.23), skin); head.position.y = 1.65; head.castShadow = true; body.add(head);
    if (K.helmet) { const h = new THREE.Mesh(boxGeo(0.27, 0.13, 0.29), mat(K.helmet)); h.position.y = 1.76; body.add(h); }
    else { const hair = new THREE.Mesh(boxGeo(0.22, 0.07, 0.24), mat(0x1a1410)); hair.position.y = 1.78; body.add(hair); }
    const legL = limb(body, 0.17, 0.9, 0.2, cloth, -0.11, 0.93, 0), legR = limb(body, 0.17, 0.9, 0.2, cloth, 0.11, 0.93, 0);
    const armL = limb(body, 0.12, 0.6, 0.13, cloth, -0.28, 1.47, 0), armR = limb(body, 0.12, 0.6, 0.13, cloth, 0.28, 1.47, 0);
    armR.rotation.set(-1.15, 0, -0.1); armL.rotation.set(-1.35, 0, 0.55);
    // 차림새: 군화, 군인은 배낭, 정장은 검은 안경과 넥타이
    const add = (parent, w, h, d, c, x, y, z) => { const m = new THREE.Mesh(boxGeo(w, h, d), mat(c)); m.position.set(x, y, z); parent.add(m); return m; };
    for (const leg of [legL, legR]) add(leg, 0.19, 0.12, 0.27, 0x1b1a18, 0, -0.85, -0.03);
    for (const arm of [armL, armR]) add(arm, 0.11, 0.1, 0.12, K.skin, 0, -0.62, 0);
    if (kind === 'soldier') { add(body, 0.34, 0.42, 0.16, 0x45503a, 0, 1.24, 0.21); add(body, 0.36, 0.06, 0.3, 0x2c3324, 0, 0.95, 0); }
    else { add(body, 0.19, 0.045, 0.02, 0x050505, 0, 1.68, -0.118); add(body, 0.05, 0.26, 0.012, kind === 'boss' ? 0x8a1c1c : 0x111216, 0, 1.33, -0.147); }
    const gun = new THREE.Group(); gun.position.set(0.1, 1.3, -0.32); body.add(gun);
    for (const [w, h, d, x, y, z] of [[0.05, 0.07, 0.55, 0, 0, 0], [0.03, 0.03, 0.3, 0, 0.01, -0.4], [0.04, 0.12, 0.06, 0, -0.08, 0.02], [0.04, 0.07, 0.18, 0, -0.01, 0.33]]) {
      const m = new THREE.Mesh(boxGeo(w, h, d), gunMat); m.position.set(x, y, z); gun.add(m);
    }
    const flash = new THREE.PointLight(0xffc070, 0, 6); flash.position.set(0, 0.01, -0.6); gun.add(flash);
    // 맞는 자리: 몸통과 머리(보이지 않는 상자)
    const hitBody = new THREE.Mesh(boxGeo(0.5, 1.45, 0.36), hitMat); hitBody.position.y = 0.78; body.add(hitBody);
    const hitHead = new THREE.Mesh(boxGeo(0.28, 0.3, 0.3), hitMat); hitHead.position.y = 1.68; body.add(hitHead);
    return { g, body, head, legL, legR, armL, armR, gun, flash, hitBody, hitHead };
  }

  function spawn(kind, pos, o = {}) {
    const K = KINDS[kind], m = person(kind);
    const e = { kind, K, m, pos: pos.clone(), yaw: o.yaw ?? ctx.rand() * 6.28, hp: K.hp, state: o.goal ? 'search' : 'idle', goal: o.goal ? o.goal.clone() : null,
      home: pos.clone(), aware: 0, last: null, seenAt: -1e9, look: 0, burst: 0, shotCd: 0, rounds: 30, reload: 0, strafe: 1, strafeT: 0, phase: ctx.rand() * 6,
      dead: false, deadT: 0, how: null, looted: false, loot: null, stagger: 0, wanderT: 0, aimT: 0,
      route: o.route ? o.route.map(p => p.clone()) : null, ri: 0, wait: 0, post: !!o.post, postYaw: o.yaw ?? 0 };
    m.hitBody.userData.enemy = e; m.hitHead.userData.enemy = e; m.hitHead.userData.head = true;
    m.g.position.copy(e.pos); ctx.scene.add(m.g);
    list.push(e);
    return e;
  }

  // ---------- 다치고 죽기 ----------
  function kill(e, how, dir) {
    if (e.dead || e.surrender) return;
    if (e.K.boss) { e.surrender = true; e.hp = 1; e.state = 'surrender'; e.m.flash.intensity = 0; ctx.surrender?.(e); return; }
    e.dead = true; e.hp = 0; e.how = how; e.deadT = 0; e.fall = dir ? dir.clone().setY(0).normalize() : new V3(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    e.m.flash.intensity = 0;
    e.loot = ctx.drop(e.kind);
    for (const o of list) if (!o.dead && o !== e && o.pos.distanceTo(e.pos) < 45) alert(o, ctx.player().feet);
    if (how === 'ash') { ctx.ash(e.pos.clone().setY(e.pos.y + 1)); e.loot = { mags: e.loot.mags, parts: e.loot.parts }; }
    ctx.killed?.(e, how);
  }
  function damage(e, n, dir, head) {
    if (e.dead || e.surrender) return;
    e.hp -= head ? n * 4 : n;
    e.stagger = 0.25;
    if (e.hp <= 0) kill(e, 'shot', dir);
    else alert(e, ctx.player().feet, true);
  }
  function alert(e, at, sure) {
    if (e.dead) return;
    e.last = at.clone();
    if (sure) { e.aware = 1; e.state = 'combat'; e.seenAt = now; } else if (e.state !== 'combat') { e.state = 'search'; e.goal = at.clone(); }
  }

  // ---------- 보기와 듣기 ----------
  let now = 0;
  const _a = new V3(), _b = new V3();
  function canSee(e, P) {
    const d = e.pos.distanceTo(P.feet);
    const range = P.crouch ? (e.state === 'combat' ? 45 : 22) : 75;
    if (d > range) return false;
    const fwd = _a.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw)), to = _b.copy(P.feet).sub(e.pos).setY(0).normalize();
    if (d > 4 && fwd.dot(to) < (e.state === 'combat' ? -0.2 : 0.42)) return false;   // 시야 약 130도(싸울 땐 거의 다 본다)
    return ctx.los(e.pos.clone().setY(e.pos.y + 1.62), P.eye);
  }

  function shoot(e, P) {
    const muzzle = new V3(0, 0.01, -0.6); e.m.gun.localToWorld(muzzle);
    const d = muzzle.distanceTo(P.eye);
    let p = e.K.acc * tune.acc - d / 110;
    if (P.moving) p *= 0.65;
    if (P.crouch) p *= 0.75;
    p = clamp(p * Math.min(1, 0.4 + e.aimT), 0.05, 0.7);
    const hit = ctx.rand() < p;
    const end = P.eye.clone().add(new V3(0, -0.35, 0));
    if (!hit) end.add(new V3((ctx.rand() - 0.5) * 3, (ctx.rand() - 0.5) * 2, (ctx.rand() - 0.5) * 3)).sub(muzzle).multiplyScalar(1.6).add(muzzle);
    const geo = new THREE.BufferGeometry().setFromPoints([muzzle, end]);
    const line = new THREE.Line(geo, tracerMat); ctx.scene.add(line); tracers.push({ line, t: 0.05 });
    e.m.flash.intensity = 3; e.flashT = 0.04;
    ctx.sfx.shotFar?.(muzzle, 1);
    e.rounds--;
    if (hit) { const [a, b] = e.K.dmg; ctx.hurt(a + ctx.rand() * (b - a), e.K.name + '의 총에 맞았다', muzzle); }
    else if (d < 25) ctx.sfx.whiz?.(end);
  }

  // ---------- 움직이기 ----------
  function move(e, dir, speed, dt) {
    if (dir.lengthSq() < 1e-6) return 0;
    dir = dir.clone().setY(0).normalize();
    const from = e.pos.clone().setY(e.pos.y + 0.9);
    if (ctx.blocked(from, dir, 1.1)) {
      // 막히면 옆으로 돌아간다
      const side = new V3(-dir.z, 0, dir.x).multiplyScalar(e.strafe);
      if (!ctx.blocked(from, side, 1.1)) dir = side; else { e.strafe *= -1; return 0; }
    }
    const nx = e.pos.x + dir.x * speed * dt, nz = e.pos.z + dir.z * speed * dt, ny = ctx.groundY(nx, nz);
    if (ny == null || ny - e.pos.y > 0.6) { e.strafe *= -1; return 0; }
    e.pos.set(nx, ny, nz);
    return speed;
  }
  const faceTo = (e, p, dt, k = 6) => {
    const want = Math.atan2(-(p.x - e.pos.x), -(p.z - e.pos.z));
    let d = want - e.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    e.yaw += clamp(d, -k * dt, k * dt);
    return Math.abs(d);
  };

  function think(e, dt, P) {
    if (e.surrender) { faceTo(e, P.feet, dt, 2); return 0; }
    // 보기는 0.15초마다(시선 검사가 비싸다)
    e.seeT = (e.seeT ?? 0) - dt;
    if (e.seeT <= 0) { e.seeT = 0.15 + ctx.rand() * 0.05; e.seen = !P.dead && canSee(e, P); }
    const seen = e.seen;
    if (seen) {
      const d = e.pos.distanceTo(P.feet);
      e.aware = Math.min(1, e.aware + dt * (d < 15 ? 3 : d < 40 ? 1.2 : 0.5) * (P.crouch ? 0.5 : 1) * (P.moving ? 1.3 : 1));
      if (e.aware >= 1) { if (e.state !== 'combat') for (const o of list) if (o !== e && !o.dead && o.pos.distanceTo(e.pos) < 40) alert(o, P.feet, false); e.state = 'combat'; e.seenAt = now; e.last = P.feet.clone(); }
      else if (e.aware > 0.35 && e.state === 'idle') { e.state = 'search'; e.goal = P.feet.clone(); }
    } else e.aware = Math.max(0, e.aware - dt * 0.05);
    let speed = 0;
    if (e.stagger > 0) { e.stagger -= dt; return 0; }
    if (e.state === 'idle' && e.route) {
      // 순찰: 정해진 길을 따라 돌고, 꺾이는 곳에서 잠깐 선다
      if (e.wait > 0) { e.wait -= dt; e.yaw += Math.sin(now / 900 + e.phase) * dt * 0.6; }
      else {
        const g = e.route[e.ri];
        if (e.pos.distanceTo(g) < 1.5) { e.ri = (e.ri + 1) % e.route.length; e.wait = 1 + ctx.rand() * 2.5; }
        else { faceTo(e, g, dt, 2.5); speed = move(e, g.clone().sub(e.pos), e.K.speed[0], dt); }
      }
    } else if (e.state === 'idle' && e.post) {
      // 초소: 제자리에 서서 맡은 쪽을 좌우로 살핀다
      const back = e.pos.distanceTo(e.home) > 1.5;
      if (back) { faceTo(e, e.home, dt, 3); speed = move(e, e.home.clone().sub(e.pos), e.K.speed[0], dt); }
      else e.yaw += ((e.postYaw + Math.sin(now / 2600 + e.phase) * 0.7) - e.yaw) * Math.min(1, dt * 1.5);
    } else if (e.state === 'idle') {
      // 제자리 근처를 천천히 돈다
      e.wanderT -= dt;
      if (e.wanderT <= 0) { e.wanderT = 3 + ctx.rand() * 5; e.goal = e.home.clone().add(new V3((ctx.rand() - 0.5) * 16, 0, (ctx.rand() - 0.5) * 16)); }
      if (e.goal && e.pos.distanceTo(e.goal) > 1) { faceTo(e, e.goal, dt, 2); speed = move(e, e.goal.clone().sub(e.pos), e.K.speed[0], dt); }
    } else if (e.state === 'search') {
      if (e.goal && e.pos.distanceTo(e.goal) > 2) { faceTo(e, e.goal, dt, 4); speed = move(e, e.goal.clone().sub(e.pos), e.K.speed[1] * 0.8, dt); }
      else { e.wanderT -= dt; e.yaw += dt * 0.8; if (e.wanderT < -8) { e.state = 'idle'; e.home.copy(e.pos); } }
    } else if (e.state === 'combat') {
      const target = seen ? P.feet : e.last;
      const d = e.pos.distanceTo(target);
      const off = faceTo(e, target, dt, 5);
      if (!seen && now - e.seenAt > 6000) { e.state = 'search'; e.goal = e.last.clone(); e.wanderT = 0; return 0; }
      e.strafeT -= dt;
      if (e.strafeT <= 0) { e.strafeT = 2 + ctx.rand() * 3; e.strafe = ctx.rand() < 0.5 ? -1 : 1; }
      const to = target.clone().sub(e.pos).setY(0).normalize(), side = new V3(-to.z, 0, to.x).multiplyScalar(e.strafe);
      if (!seen || d > 30) speed = move(e, to, e.K.speed[1], dt);
      else if (d < 9) speed = move(e, to.clone().negate().add(side), e.K.speed[0], dt);
      else if (e.burst <= 0) speed = move(e, side, e.K.speed[0] * 0.7, dt);
      // 쏘기: 보이고 거의 마주 볼 때, 짧게 끊어서
      e.aimT = seen ? e.aimT + dt : 0;
      if (e.reload > 0) { e.reload -= dt; if (e.reload <= 0) e.rounds = 30; }
      else if (seen && off < 0.25 && e.aimT > 0.5) {
        e.shotCd -= dt;
        if (e.shotCd <= 0) {
          if (e.burst <= 0) e.burst = 2 + Math.floor(ctx.rand() * 3);
          shoot(e, P); e.burst--;
          e.shotCd = e.burst > 0 ? 0.11 : 0.7 + ctx.rand() * 1.1;
          if (e.rounds <= 0) { e.reload = 2.6; e.burst = 0; }
        }
      }
    }
    return speed;
  }

  // ---------- 모습 ----------
  function pose(e, speed, dt) {
    const m = e.m;
    m.g.position.copy(e.pos); m.g.rotation.y = e.yaw;
    if (e.flashT > 0) { e.flashT -= dt; if (e.flashT <= 0) m.flash.intensity = 0; }
    if (e.dead) {
      e.deadT += dt;
      const u = Math.min(1, e.deadT / 0.55), ease = u * u;
      if (e.how === 'crumple') { m.body.scale.set(1 + 0.4 * u, 1 - 0.75 * u, 1 + 0.3 * u); m.body.rotation.z = 0.5 * u; }
      else if (e.how === 'ash') { const k = Math.max(0, 1 - e.deadT / 1.4); m.body.scale.set(k, k, k); m.g.visible = k > 0.01; }
      else {
        // 쓰러진다(맞은 방향 반대로)
        const local = e.fall.clone().applyAxisAngle(new V3(0, 1, 0), -e.yaw);
        m.body.rotation.x = -local.z * ease * 1.5; m.body.rotation.z = local.x * ease * 1.5;
        m.body.position.y = -0.05 * ease;
        if (e.how === 'cut') m.body.scale.y = 1 - 0.45 * u;
      }
      return;
    }
    e.phase += dt * (speed > 0 ? 2 + speed * 1.6 : 1.2);
    const sw = speed > 0 ? Math.min(0.7, 0.18 + speed * 0.12) : 0;
    m.legL.rotation.x = Math.sin(e.phase) * sw; m.legR.rotation.x = -Math.sin(e.phase) * sw;
    m.body.position.y = speed > 0 ? Math.abs(Math.cos(e.phase)) * 0.04 : Math.sin(e.phase) * 0.005;
    if (e.surrender) { m.body.position.y = -0.42; m.legL.rotation.x = m.legR.rotation.x = -1.4; m.armR.rotation.x = m.armL.rotation.x = -2.9; m.gun.visible = false; return; }
    const aiming = e.state === 'combat';
    m.gun.rotation.x = aiming ? 0 : -0.5; m.armR.rotation.x = aiming ? -1.4 : -0.9; m.armL.rotation.x = aiming ? -1.55 : -1.1;
  }

  const api = {
    list, KINDS, tune,
    spawn, kill, damage,
    clear() { for (const e of list) ctx.scene.remove(e.m.g); list.length = 0; for (const t of tracers) ctx.scene.remove(t.line); tracers.length = 0; },
    alive() { return list.filter(e => !e.dead).length; },
    hitMeshes() { const out = []; for (const e of list) if (!e.dead) out.push(e.m.hitBody, e.m.hitHead); return out; },
    // 소리: 총성, 폭발. 반경 안의 적은 그쪽을 살피러 온다
    noise(at, R) { for (const e of list) if (!e.dead && e.pos.distanceTo(at) < R && e.state !== 'combat') { e.state = 'search'; e.goal = at.clone(); e.wanderT = 0; } },
    // 폭발·충격파: 가까울수록 세게
    blast(C, R, s, how = 'shot') {
      for (const e of list) {
        if (e.dead) continue;
        const d = e.pos.distanceTo(C);
        if (d > R) continue;
        const f = 1 - d / R;
        if (f * s > 0.2) kill(e, how, e.pos.clone().sub(C)); else { e.stagger = 0.8; alert(e, ctx.player().feet, true); }
      }
    },
    // 마법을 사람에게 직접: 구김, 재, 자르기, 폭발
    magic(e, kind) { kill(e, kind === 'crumple' ? 'crumple' : kind === 'ash' ? 'ash' : kind === 'cut' ? 'cut' : 'shot', null); },
    kick(from, fwd) {
      let best = null, bd = 2.2;
      for (const e of list) {
        if (e.dead) continue;
        const to = e.pos.clone().setY(from.y).sub(from), d = to.length();
        if (d < bd && to.normalize().dot(fwd) > 0.5) { bd = d; best = e; }
      }
      if (!best) return null;
      best.pos.add(fwd.clone().setY(0).normalize().multiplyScalar(1.2));
      best.pos.y = ctx.groundY(best.pos.x, best.pos.z) ?? best.pos.y;
      damage(best, 45, fwd, false);
      best.stagger = 1.2;
      return best;
    },
    // F: 가까운 시체를 뒤진다
    lootNear(p, R = 2.4) {
      let best = null, bd = R;
      for (const e of list) if (e.dead && !e.looted && e.how !== 'ash' && e.pos.distanceTo(p) < bd) { bd = e.pos.distanceTo(p); best = e; }
      if (!best) return null;
      best.looted = true;
      return { who: best.K.name, ...best.loot };
    },
    update(dt, nowMs, crushers) {
      now = nowMs;
      const P = ctx.player();
      for (let i = tracers.length - 1; i >= 0; i--) { const t = tracers[i]; t.t -= dt; if (t.t <= 0) { ctx.scene.remove(t.line); t.line.geometry.dispose(); tracers.splice(i, 1); } }
      for (const e of list) {
        let speed = 0;
        if (!e.dead) {
          // 떨어지는 조각에 깔리거나 땅 틈으로 떨어진다
          for (const c of crushers) if (c.v > 5 && Math.hypot(c.p.x - e.pos.x, c.p.z - e.pos.z) < c.r + 0.4 && c.p.y - c.r < e.pos.y + 1.8 && c.p.y + c.r > e.pos.y) { kill(e, 'shot', new V3(c.vx, 0, c.vz)); break; }
          if (!e.dead && ctx.overGap(e.pos.x, e.pos.z)) { e.pos.y -= dt * 12; if (e.pos.y < ctx.groundY(e.pos.x, e.pos.z) - 3) kill(e, 'fall'); }
          if (!e.dead) { speed = think(e, dt, P); if (e.state === 'combat' && !e.alarmed) { e.alarmed = true; ctx.alarm?.(e); } }
        }
        pose(e, speed, dt);
      }
    },
  };
  return api;
}

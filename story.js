// 이야기 모드: 날짜, 하루의 목표, 아지트(작업대·잠), 뉴스, 결말. docs/story.md를 따른다.
// 세상(섬, 적, 총)은 main.js가 맡고, 여기서는 "오늘 무엇을 해야 하나"와 그 사이의 화면만 다룬다.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const KEY = 'awakening.story.v1';
const BLOODY = { soldiers: 6, broken: 120 };   // 이 선을 넘으면 뉴스가 '테러범'으로 부른다
const TAKE_SEC = 3;   // 증거를 뜯어내는 시간(초)
const UNLOCK = { explode: 3, quake: 3, wave: 4, float: 4, slow: 5, stop: 6 };  // 날짜별로 몸이 받아들이는 힘(그 전엔 못 쓴다)

const CSS = `
#obj{position:fixed;left:18px;top:62px;font:15px/1.45 var(--title,sans-serif);color:#e8e2d6;text-shadow:0 1px 2px #000;pointer-events:none;max-width:46vw}
#obj b{color:#ffcf7a;font-weight:normal;letter-spacing:.08em;margin-right:8px}
#obj small{display:block;color:#b9b3a8;font-size:12px}
body.title #obj,body.nohud #obj{display:none}
#cctv{position:fixed;left:18px;top:118px;width:220px;height:244px;background:rgba(6,10,8,.78);border:1px solid #3d5a48;display:none;pointer-events:none}
#cctv.on{display:block}
#cctv div{font:11px/1 var(--title,sans-serif);letter-spacing:.2em;color:#7fdc9c;padding:6px 8px 4px}
body.title #cctv,body.nohud #cctv{display:none!important}
.story-screen{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(6,7,9,.86);color:#e8e2d6;font:15px/1.6 var(--title,sans-serif)}
.story-screen.on{display:flex}
.story-screen .box{width:min(620px,92vw)}
.story-screen h2{font-size:30px;margin:0 0 6px;letter-spacing:.04em}
.story-screen .kicker{font-size:12px;letter-spacing:.4em;color:#ffcf7a;margin-bottom:10px}
.story-screen .lines{margin:14px 0 20px;color:#cfc9bd}
.story-screen .lines p{margin:0 0 6px}
.story-screen .stats{display:flex;gap:26px;margin:0 0 22px;color:#b9b3a8;font-size:13px}
.story-screen .stats b{display:block;font-size:26px;color:#fff;font-weight:normal}
#news .paper{background:#ece6d8;color:#1d1b18;padding:20px 24px;margin:8px 0 18px;box-shadow:0 8px 30px rgba(0,0,0,.5)}
#news .paper .mast{font-size:11px;letter-spacing:.3em;border-bottom:2px solid #1d1b18;padding-bottom:4px;margin-bottom:10px}
#news .paper h3{font-size:24px;line-height:1.3;margin:0 0 8px}
#news .paper p{margin:0;font-size:14px;color:#3b3833}
`;

export function makeStory(ctx) {
  // ctx: { plan, scene, toast, sfx, enemies, gp, bench, me() → V3 발, place(x, z, yaw), resetWorld(),
  //        surfaceY(x, z), nearRoad(x, z) → { p, dir }, buildings() → [{ x, z, h, area }], parkTruck(p, dir, paint),
  //        broken() → 부순 수, heal(), lock(), unlock(), onEnd() }
  const { plan } = ctx;
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  const $ = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); Object.assign(e, attrs); if (html) e.innerHTML = html; return e; };
  const objEl = $('div', { id: 'obj', className: 'hud' }); document.body.append(objEl);
  const scr = id => { const e = $('div', { id, className: 'story-screen' }); e.append($('div', { className: 'box' })); document.body.append(e); return e; };
  const choiceEl = scr('choice'), newsEl = scr('news');
  // 1일차: 아파트 관리실 감시 화면. 집 가까이 있는 동안 둘레 군인의 자리와 보는 쪽을 보여 준다
  const cctv = $('div', { id: 'cctv' }, '<div>관리실 CCTV · REC</div>'), cv = $('canvas', { width: 220, height: 220 }); cctv.append(cv); document.body.append(cctv);
  const g2 = cv.getContext('2d');
  function drawCctv(me) {
    const R = 80, k = 100 / R, cx = 110, cy = 110, X = x => cx + (x - home.x) * k, Y = z => cy + (z - home.z) * k;
    g2.fillStyle = '#07100b'; g2.fillRect(0, 0, 220, 220);
    g2.strokeStyle = 'rgba(127,220,156,.18)'; for (let r = 25; r <= 100; r += 25) { g2.beginPath(); g2.arc(cx, cy, r, 0, 6.283); g2.stroke(); }
    for (const e of ctx.enemies.list) {
      if (e.dead) continue;
      const x = X(e.pos.x), y = Y(e.pos.z); if (Math.hypot(x - cx, y - cy) > 108) continue;
      const a = Math.atan2(-Math.cos(e.yaw), -Math.sin(e.yaw)), L = e.state === 'combat' ? 0 : 22;
      g2.fillStyle = e.state === 'idle' ? 'rgba(255,90,70,.16)' : 'rgba(255,200,70,.22)';
      g2.beginPath(); g2.moveTo(x, y); g2.arc(x, y, L, a - 0.65, a + 0.65); g2.closePath(); g2.fill();
      g2.fillStyle = e.state === 'combat' ? '#ffd04a' : '#ff5a46'; g2.fillRect(x - 2, y - 2, 4, 4);
    }
    g2.fillStyle = '#59f0d0'; g2.beginPath(); g2.arc(X(me.x), Y(me.z), 3, 0, 6.283); g2.fill();
    g2.fillStyle = 'rgba(127,220,156,.7)'; g2.font = '10px sans-serif'; g2.fillText('북', cx - 5, 11);
    if ((performance.now() / 500 | 0) % 2) { g2.fillStyle = '#ff3b30'; g2.beginPath(); g2.arc(208, 10, 3.5, 0, 6.283); g2.fill(); }
  }

  let on = false, S = null, run = null, overlay = null;
  const marks = new THREE.Group(); ctx.scene.add(marks);

  // ---------- 저장 ----------
  const fresh = () => ({ seed: plan.seed, day: 1, blood: { soldiers: 0, broken: 0 }, evidence: 0, kit: null, armed: false, at: null, ended: null });
  function load() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && s.seed === plan.seed ? s : null; } catch { return null; } }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch { /* 저장 못 해도 이어서 논다 */ } }
  const bloody = () => S.blood.soldiers >= BLOODY.soldiers || S.blood.broken >= BLOODY.broken;

  // ---------- 장소: 시드가 정한 섬 위에서 규칙으로 고른다 ----------
  const home = { x: plan.start.x, z: plan.start.z, yaw: plan.start.yaw };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const sites = {};
  function pickSites() {
    if (sites.hide) return;
    // 아지트: 집에서 섬을 따라 120도쯤 돌아간 해안 쪽 맨홀
    const th = Math.atan2(home.z, home.x) + 2.1, R = plan.ringR(th) - 4;
    const r = ctx.nearRoad(Math.cos(th) * R, Math.sin(th) * R);
    sites.hide = { x: r.p.x, z: r.p.z };
    const bs = ctx.buildings().filter(b => dist(b, sites.hide) > 110 && dist(b, home) > 80);
    // 3일차: 가장 높은 건물(세린 연구소)
    const lab = bs.reduce((a, b) => (b.h > (a?.h ?? 0) ? b : a), null) || { x: plan.downtown.x, z: plan.downtown.z };
    sites.lab = ctx.nearRoad(lab.x, lab.z).p;
    // 4일차: 길이 가장 많이 모이는 교차로(회수팀 지휘 차량)
    let best = null, bv = -1;
    for (const n of plan.nodes) { const v = n.out.length * 10 - Math.abs(dist(n, sites.hide) - 220) * 0.05; if (n.out.length >= 3 && dist(n, sites.hide) > 120 && dist(n, sites.lab) > 80 && v > bv) { bv = v; best = n; } }
    sites.van = ctx.nearRoad((best || plan.downtown).x, (best || plan.downtown).z);
    // 5일차: 바닷가 큰 건물(최정훈이 묵는 호텔)
    const far = Math.max(...bs.map(b => Math.hypot(b.x, b.z)), 1);
    const hotel = bs.filter(b => Math.hypot(b.x, b.z) > far * 0.6 && dist(b, sites.lab) > 90).reduce((a, b) => (b.area > (a?.area ?? 0) ? b : a), null) || bs[0] || home;
    sites.hotel = ctx.nearRoad(hotel.x, hotel.z).p;
    // 6일차: 섬 반대편 방송 송신탑. 최정훈은 도심 한복판 지휘소에
    const tt = Math.atan2(sites.hide.z, sites.hide.x) + Math.PI, TR = plan.ringR(tt) - 10;
    sites.tower = ctx.nearRoad(Math.cos(tt) * TR, Math.sin(tt) * TR).p;
    sites.boss = ctx.nearRoad(plan.downtown.x, plan.downtown.z).p;
  }

  // ---------- 표시: 빛기둥, 물건 ----------
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffcf7a, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending });
  const beamGeo = new THREE.CylinderGeometry(0.6, 0.6, 220, 10, 1, true).translate(0, 110, 0);
  function beam(at) { const m = new THREE.Mesh(beamGeo, beamMat); m.position.set(at.x, ctx.surfaceY(at.x, at.z), at.z); marks.add(m); return m; }
  const box = (w, h, d, c, emis = 0) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, emissive: c, emissiveIntensity: emis }));
  function manhole(at) {
    const g = new THREE.Group(), y = ctx.surfaceY(at.x, at.z);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 20), new THREE.MeshStandardMaterial({ color: 0x2c2a27, roughness: 0.5, metalness: 0.6 }));
    lid.position.set(0.9, 0.03, 0); lid.rotation.z = 0.05; g.add(lid);
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.72, 20), new THREE.MeshBasicMaterial({ color: 0x000000 })); hole.rotation.x = -Math.PI / 2; hole.position.y = 0.02; g.add(hole);
    const cone = box(0.3, 0.6, 0.3, 0xd86a1e, 0.2); cone.position.set(-1.1, 0.3, 0.6); g.add(cone);
    g.position.set(at.x, y, at.z); marks.add(g); return g;
  }
  function item(at, kind) {
    const g = new THREE.Group(), y = ctx.surfaceY(at.x, at.z);
    const body = kind === 'server' ? box(0.6, 0.9, 0.5, 0x2b3036, 0.05) : kind === 'van' ? box(0.45, 0.3, 0.35, 0x111111) : box(0.12, 0.02, 0.22, 0x0d0d10);
    body.position.y = kind === 'phone' ? 0.85 : kind === 'server' ? 0.45 : 0.15; g.add(body);
    if (kind === 'phone') { const t = box(0.7, 0.8, 0.7, 0x5a4636); t.position.y = 0.4; g.add(t); }
    const led = box(0.05, 0.05, 0.05, 0x59f0d0, 2); led.position.set(0.15, body.position.y + 0.2, 0.2); g.add(led);
    g.position.set(at.x, y, at.z); marks.add(g); return g;
  }
  function tower(at) {
    const g = new THREE.Group(), y = ctx.surfaceY(at.x, at.z), m = new THREE.MeshStandardMaterial({ color: 0xb8433a, roughness: 0.7 });
    for (let i = 0; i < 4; i++) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 60, 0.35), m); const a = i * Math.PI / 2 + 0.785; leg.position.set(Math.cos(a) * 2.2, 30, Math.sin(a) * 2.2); g.add(leg); }
    for (let k = 1; k < 10; k++) { const ring = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.25, 4.6), m); ring.position.y = k * 6; g.add(ring); }
    const tip = box(0.5, 0.5, 0.5, 0xff3020, 3); tip.position.y = 61; g.add(tip);
    g.position.set(at.x, y, at.z); marks.add(g); return g;
  }
  function clearMarks() { for (const c of marks.children.slice()) marks.remove(c); }

  // ---------- 적 배치: 임무 자료(초소·순찰·검문소·증원) ----------
  // posts: 목표 둘레 r m에 n명이 서서 face('in' 가운데 / 'out' 바깥)를 살핀다
  // patrols: 목표 둘레 r m를 k개 점으로 도는 순찰조
  // checkpoints: 길 위에 트럭을 세우고 양옆에 초병
  // reinforce: 누군가 처음 싸우기 시작하고 after초 뒤 트럭으로 증원
  const road = (x, z) => ctx.nearRoad(x, z);
  const ground = q => new V3(q.x, ctx.surfaceY(q.x, q.z), q.z);
  function deploy(c, m) {
    for (const p of m.posts || []) for (let i = 0; i < p.n; i++) {
      const a = (i + Math.random() * 0.4) / p.n * Math.PI * 2, q = road(c.x + Math.cos(a) * p.r, c.z + Math.sin(a) * p.r).p;
      if (!plan.onIsland(q.x, q.z)) continue;
      const yIn = Math.atan2(q.x - c.x, q.z - c.z);   // 적의 앞은 (-sin, -cos): 이 값이면 가운데를 본다
      ctx.enemies.spawn(p.kind, ground(q), { post: true, yaw: p.face === 'out' ? yIn + Math.PI : yIn });
    }
    for (const p of m.patrols || []) for (let j = 0; j < (p.n || 1); j++) {
      const a0 = Math.random() * 6.28, route = [];
      for (let k = 0; k < (p.k || 5); k++) { const a = a0 + (k / (p.k || 5)) * Math.PI * 2 * (j % 2 ? -1 : 1); route.push(ground(road(c.x + Math.cos(a) * p.r, c.z + Math.sin(a) * p.r).p)); }
      ctx.enemies.spawn(p.kind, route[0].clone(), { route });
    }
    for (const k of m.checkpoints || []) {
      const at = k.at || c, r = road(at.x, at.z), side = new V3(-r.dir.z, 0, r.dir.x);
      ctx.parkTruck(r.p.clone().addScaledVector(side, -1.5), r.dir, k.black);
      for (let i = 0; i < (k.n || 3); i++) {
        const q = r.p.clone().addScaledVector(r.dir, 6 + i * 1.5).addScaledVector(side, i % 2 ? 2.5 : -2.5);
        ctx.enemies.spawn(k.kind || 'soldier', ground(q), { post: true, yaw: Math.atan2(-r.dir.x, -r.dir.z) + (i % 2 ? Math.PI : 0) });
      }
      for (let i = -1; i <= 1; i++) { const b = box(1.6, 0.9, 0.3, i ? 0xcfcfcf : 0xc0392b); b.position.copy(ground(r.p.clone().addScaledVector(r.dir, 4.5).addScaledVector(side, i * 1.7))).y += 0.45; b.rotation.y = Math.atan2(r.dir.x, r.dir.z); marks.add(b); }
    }
    run.reinforce = m.reinforce || null;
  }
  function alarm() {
    if (!on || !run || run.alarmT != null || !run.reinforce) return;
    run.alarmT = run.reinforce.after ?? 18;
  }

  // 그날 아침에 들을 말(라디오 뒤에 이어서 자막으로)
  const tell = (who, text) => run.msgs.push([who, text]);

  // ---------- 하루 ----------
  // 단계: { text, sub, at, r, kind: 'leave' | 'reach' | 'take' | 'enter' | 'capture' | 'tower', done }
  const DAYS = {
    1: {
      title: '아파트 탈출', start: () => home,
      setup() {
        deploy(home, { posts: [{ kind: 'soldier', n: 5, r: 48, face: 'in' }], patrols: [{ kind: 'soldier', r: 30, n: 2 }, { kind: 'soldier', r: 70, k: 6 }], checkpoints: [{ at: { x: home.x + (sites.hide.x - home.x) * 0.25, z: home.z + (sites.hide.z - home.z) * 0.25 } }], reinforce: { n: 4, kind: 'soldier' } });
        tell('', '집 둘레가 봉쇄됐다. 감시가 빈 틈으로 빠져나가야 한다.');
        return [{ kind: 'leave', text: '봉쇄선 밖으로', sub: '집 앞에서는 관리실 CCTV로 군인이 보는 쪽이 보인다. 앉으면(C) 덜 보이고, 벽을 뚫어 X로 차면 길이 난다', at: home, r: 170 }];
      },
      night: '그날 밤, 공사장 컨테이너 안에서 눈을 붙였다.',
    },
    2: {
      title: '아지트까지', start: () => S.at || home,
      setup() {
        const a = S.at || home, mid = { x: (a.x + sites.hide.x) / 2, z: (a.z + sites.hide.z) / 2 };
        deploy(mid, { checkpoints: [{ n: 4 }], patrols: [{ kind: 'soldier', r: 25, n: 2 }] });
        deploy(sites.hide, { patrols: [{ kind: 'soldier', r: 40, k: 6 }], posts: [{ kind: 'soldier', n: 2, r: 60, face: 'out' }], reinforce: { n: 3, kind: 'soldier' } });
        tell('무진(전화)', '야, 뉴스 봤다. 너 그런 놈 아닌 거 안다. 하수처리장 기억나? 거기로 와.');
        return [{ kind: 'enter', text: '하수처리장 맨홀로', sub: S.armed ? '' : '쓰러뜨린 군인을 뒤지면(F) 총을 빼앗을 수 있다', at: sites.hide, r: 3.5 }];
      },
    },
    3: {
      title: '증거 1 — 연구소 서버', start: () => sites.hide,
      setup() {
        deploy(sites.lab, { posts: [{ kind: 'agent', n: 2, r: 4, face: 'out' }, { kind: 'soldier', n: 4, r: 22, face: 'out' }], patrols: [{ kind: 'soldier', r: 35, n: 2 }], checkpoints: [{ at: { x: (sites.lab.x + sites.hide.x) / 2, z: (sites.lab.z + sites.hide.z) / 2 } }], reinforce: { n: 3, kind: 'agent' } });
        tell('무진(문자)', '세린 연구소 격리 기록. 서버를 통째로 빼던 중이래. 그걸 가져와.');
        return [{ kind: 'take', text: '연구소 앞 서버 상자에서 하드디스크 뜯기', at: sites.lab, r: 2.6, item: 'server' }, { kind: 'enter', text: '아지트로 돌아가기', at: sites.hide, r: 3.5 }];
      },
    },
    4: {
      title: '증거 2 — 지휘 차량', start: () => sites.hide,
      setup() {
        ctx.parkTruck(sites.van.p, sites.van.dir, true);
        deploy(sites.van.p, { posts: [{ kind: 'agent', n: 3, r: 7, face: 'out' }], patrols: [{ kind: 'agent', r: 20, n: 2 }, { kind: 'soldier', r: 45, k: 6 }], reinforce: { n: 4, kind: 'agent', after: 12 } });
        tell('최정훈(빼앗은 무전기)', '한 박사, 가방만 돌려줘. 그럼 다 없던 일이야.'); tell('무진(문자)', '회수팀 지휘 차량이 큰 교차로에 섰어. 통신 기록 장치를 떼 와.');
        const at = sites.van.p.clone().addScaledVector(new V3(-sites.van.dir.z, 0, sites.van.dir.x), 2.6);
        return [{ kind: 'take', text: '교차로의 검은 지휘 차량에서 통신 기록 장치 떼기', at, r: 2.6, item: 'van' }, { kind: 'enter', text: '아지트로 돌아가기', at: sites.hide, r: 3.5 }];
      },
    },
    5: {
      title: '증거 3 — 최정훈의 휴대폰', start: () => sites.hide,
      setup() {
        deploy(sites.hotel, { posts: [{ kind: 'agent', n: 2, r: 4, face: 'out' }, { kind: 'agent', n: 2, r: 16, face: 'out' }], patrols: [{ kind: 'agent', r: 25, n: 2 }], checkpoints: [{ at: { x: (sites.hotel.x + sites.hide.x) / 2, z: (sites.hotel.z + sites.hide.z) / 2 } }], reinforce: { n: 4, kind: 'agent' } });
        tell('무진(문자)', '최정훈이 바닷가 호텔에 묵는대. 휴대폰을 노려.');
        return [{ kind: 'take', text: '호텔 앞 탁자 위의 휴대폰', at: sites.hotel, r: 2.6, item: 'phone' }, { kind: 'enter', text: '아지트로 돌아가기', at: sites.hide, r: 3.5 }];
      },
    },
    6: {
      title: '자백', start: () => sites.hide,
      setup() {
        deploy(sites.boss, { posts: [{ kind: 'agent', n: 4, r: 6, face: 'out' }, { kind: 'soldier', n: 3, r: 30, face: 'out' }], patrols: [{ kind: 'agent', r: 18, n: 2 }, { kind: 'soldier', r: 45, k: 7 }], checkpoints: [{ at: { x: (sites.boss.x + sites.tower.x) / 2, z: (sites.boss.z + sites.tower.z) / 2 }, kind: 'soldier', n: 4 }], reinforce: { n: 5, kind: 'agent', after: 14 } });
        const y = ctx.surfaceY(sites.boss.x, sites.boss.z);
        run.boss = ctx.enemies.spawn('boss', new V3(sites.boss.x, y, sites.boss.z), {});
        tower(sites.tower);
        tell('무진(전화)', '증거는 셋. 이제 그 사람 입으로 말하게 해야 돼. 도심 지휘소에 있대.');
        return [
          { kind: 'capture', text: '도심 지휘소의 최정훈을 쓰러뜨리고 붙잡기(F)', at: sites.boss, r: 3, follow: true },
          { kind: 'tower', text: '섬 반대편 방송 송신탑으로', at: sites.tower, r: 10 },
        ];
      },
    },
  };

  function beginDay(saveFirst = true) {
    pickSites();
    if (saveFirst) save();
    ctx.resetWorld();
    if (S.gone?.length) ctx.clearIds(S.gone);
    clearMarks();
    ctx.gp.reset(S.kit ? { save: S.kit } : { story: true });
    ctx.enemies.tune.acc = S.evidence > 0 && !bloody() ? 0.5 : 1;
    ctx.mood?.([, 'overcast', 'morning', 'day', 'overcast', 'day', 'dusk'][S.day] || 'day');
    const D = DAYS[S.day], s0 = D.start();
    run = { steps: [], i: 0, broken0: 0, beam: null, item: null, msgs: [] };
    if (S.day >= 2) manhole(sites.hide);
    run.steps = D.setup();
    const t = run.steps[0].kind === 'leave' ? null : run.steps[0].at;
    ctx.place(s0.x, s0.z, s0.yaw ?? (t ? Math.atan2(-(t.x - s0.x), -(t.z - s0.z)) : 0));
    show();
    if (ctx.enemies.tune.acc < 1) setTimeout(() => ctx.toast('군의 사격 지침이 "생포"로 바뀌었다 — 증거가 퍼지고 있다'), 4200);
  }
  function show() {
    const s = run.steps[run.i];
    if (run.beam) { marks.remove(run.beam); run.beam = null; }
    if (run.item) { marks.remove(run.item); run.item = null; }
    if (!s) return;
    if (s.kind !== 'leave') run.beam = beam(s.at);
    if (s.item) run.item = item(s.at, s.item);
  }
  function next() { run.i++; show(); ctx.sfx.clink?.(); }

  // ---------- 아지트(지하 장면은 hideout.js) ----------
  const H = ctx.hideout;
  const dayDone = () => run.i >= run.steps.length;
  function stock() {
    H.crate(!run.stocked);
    H.label('crate', run.stocked ? '무진의 탄 상자 — 비었다' : '무진의 탄 상자 — 챙기기');
    H.label('sleep', dayDone() ? '야전침대 — 잠자기(저장)' : '야전침대 — 오늘 일을 마친 뒤에');
    H.label('bench', '작업대 — 부착물 · 탄 옮기기');
  }
  function openHideout() { overlay = 'hideout'; H.enter('ladder'); stock(); ctx.lock(); }
  function closeOverlay() { if (H.active) H.exit(); choiceEl.classList.remove('on'); newsEl.classList.remove('on'); overlay = null; ctx.lock(); }
  function radio() {
    const [h, p] = headline();
    return [['라디오 · 해무 방송', h], ['라디오', p], ...(S.razed ? [['라디오', `밤사이 군이 무너질 위험이 있는 건물과 잔해 ${S.razed}곳을 철거했습니다.`]] : []), ...(run.msgs || [])];
  }
  // 지하에서 F: 바라보는 물건을 쓴다
  function useHideout() {
    const id = H.target;
    if (!id) return;
    if (id === 'ladder') { H.exit(); overlay = null; ctx.lock(); ctx.sfx.clink?.(); return; }
    if (id === 'bench') { ctx.bench.open(); return; }
    if (id === 'crate') {
      if (run.stocked) { ctx.toast('비었다. 내일 아침이면 무진이 다시 채워 둔다'); return; }
      run.stocked = true; const n = 60 + S.day * 15;
      ctx.gp.kit.loose['5.56'] = (ctx.gp.kit.loose['5.56'] || 0) + n;
      ctx.toast(`5.56mm 낱알 ${n}발을 챙겼다 — 작업대에서 탄창에 한 발씩 옮긴다`); ctx.sfx.clink?.(); stock(); return;
    }
    if (id === 'sleep') { if (!dayDone()) { ctx.toast('아직 오늘 할 일이 남았다'); return; } sleep(); return; }
    if (id === 'radio') H.say(radio());
  }

  // ---------- 잠과 아침 ----------
  function headline() {
    const k = S.blood.soldiers, ev = S.evidence, bad = bloody();
    if (ev > 0 && bad) return ['유출 문서, 테러범의 물타기인가', `세린첨단물성 내부 문서가 퍼지고 있지만, 군인 ${k}명을 숨지게 한 한모 씨의 말을 믿을 수 있느냐는 목소리가 크다.`];
    if (ev > 0) return ['세린 내부 문서 유출… "격리 실패 은폐" 정황', `봉쇄 작전을 지휘하는 군은 용의자 한모 씨에 대한 사격 지침을 '생포'로 바꿨다. 확보된 문서 ${ev}건.`];
    if (bad) return [`테러범 한모 씨, 군인 ${k}명 살해… 사살 명령`, '군은 해무도 전역에 사살 명령을 내렸다. 세린첨단물성은 "단독 범행"이라는 입장을 되풀이했다.'];
    return ['해무도 봉쇄 계속… 도주 중인 연구원 한모 씨', '세린첨단물성은 "연구원 개인의 일탈이며 회사와 무관한 단독 범행"이라고 밝혔다.'];
  }
  const statsHtml = () => `<div class="stats"><div><b>${S.blood.soldiers}</b>숨진 군인</div><div><b>${S.blood.broken}</b>부순 것</div><div><b>${S.evidence}/3</b>증거</div></div>`;
  // 어두워짐 → 그날 정리 → (그사이 다음 날 준비) → 아지트 침대에서 깨어나거나 바깥에서 밝아짐 → 라디오
  function sleep(night) {
    S.blood.broken += ctx.broken() - run.broken0;
    S.kit = ctx.gp.snapshot();
    // 부순 것은 다음 날에도 없다(밤사이 군이 철거한 것으로)
    const gone = new Set(S.gone || []), before = gone.size;
    for (const id of ctx.goneIds()) gone.add(id);
    S.gone = [...gone]; S.razed = gone.size - before;
    if (S.day === 1) { const p = ctx.me(); S.at = { x: p.x, z: p.z }; }
    ctx.heal();
    const day = S.day, inside = H.active;
    S.day++;
    save();
    overlay = 'sleep'; objEl.innerHTML = '';
    H.night({
      card: `<div class="kicker">${day}일차 밤</div><p>${night || '야전침대에 몸을 뉘었다. 벽 너머로 물 흐르는 소리가 났다.'}</p>${statsHtml()}`,
      wakeHere: inside,
      between: () => { if (inside) H.exit(); beginDay(false); overlay = 'sleep'; },
      lines: () => (inside ? radio() : [['라디오 · 해무 방송', headline()[0]], ...(run.msgs || [])]),
      done: () => { if (inside) { overlay = 'hideout'; stock(); } else overlay = null; ctx.lock(); },
    });
  }
  // 저장에서 이어 하거나 다시 할 때는 그날 아침의 말을 알림으로
  function toastMsgs() { run.msgs.forEach((m, i) => setTimeout(() => ctx.toast((m[0] ? m[0] + ': ' : '') + m[1]), 300 + i * 4500)); }
  // 오프닝 뒤 첫 아침: 왜 집 둘레에 군인이 있는지
  function prologue() {
    overlay = 'sleep';
    H.night({
      card: `<div class="kicker">1일차 아침</div><p>꿈이 아니었다. 거실 바닥에 그 남자가 종잇장처럼 구겨진 채 굳어 있었다. 그의 무전기가 지직거렸다. "표본 상태 확인 후 이송. 숨은 상관없다."</p><p>가족은 새벽에 처가로 보냈다. 창밖으로 군용 트럭이 섰다.</p>`,
      lines: [['라디오 · 속보', '해무도 주택서 신원 불명 남성 숨진 채 발견… 세린첨단물성 연구원 한모 씨 수배'], ['라디오', '군은 생물 테러 가능성을 이유로 섬을 봉쇄했습니다. 회사는 "한씨가 연구 시료를 무단 반출했다"고 밝혔습니다.'], ...(run.msgs || [])],
      done: () => { overlay = null; ctx.lock(); },
    });
  }

  // ---------- 결말 ----------
  function ending(kill) {
    const bad = bloody();
    const E = kill
      ? { k: '결말 · 처형', h: '최정훈은 송신탑 아래에서 쓰러졌다', p: ['자백 녹음은 방송을 탔지만, 회사는 "관리자 한 명의 일탈"이라고 선을 그었다. 세린첨단물성은 살아남았다.', '그날 밤 전화가 울렸다. "아빠 생일 축하해! 언제 와?"'] }
      : bad
        ? { k: '결말 · 묻힌 목소리', h: '"테러범의 협박 녹음"', p: [`방송은 나갔다. 그러나 군인 ${S.blood.soldiers}명의 이름이 먼저 불렸다. 사람들은 녹음보다 피를 기억했다.`, '최정훈은 증인석에 서지 않았다. 해무도의 봉쇄는 풀리지 않았다.'] }
        : { k: '결말 · 진실', h: '세린첨단물성, 시료 7호 은폐 시인', p: ['최정훈의 자백과 증거 세 건이 함께 방송됐다. 군은 봉쇄를 풀고 회수팀을 체포했다.', '한재윤은 스스로 걸어 나와 조사를 받았다. 몸 안의 시료 7호가 어떻게 될지는 아무도 모른다.'] };
    S.ended = E.k; save();
    const b = newsEl.firstChild;
    b.innerHTML = `<div class="kicker">${E.k}</div><h2>${E.h}</h2><div class="lines">${E.p.map(t => `<p>${t}</p>`).join('')}</div>
      <div class="stats"><div><b>${S.blood.soldiers}</b>숨진 군인</div><div><b>${S.blood.broken}</b>부순 것</div><div><b>${S.evidence}/3</b>증거</div></div>`;
    const go = $('button', { className: 'btn primary' }, '처음 화면으로');
    go.onclick = () => { localStorage.removeItem(KEY); ctx.onEnd(); };
    b.append(go);
    newsEl.classList.add('on'); overlay = 'end'; ctx.unlock();
  }
  function choice() {
    const b = choiceEl.firstChild;
    b.innerHTML = `<div class="kicker">방송 송신탑</div><h2>녹음은 끝났다</h2>
      <div class="lines"><p>최정훈이 묶인 손으로 몸을 비튼다. "그 녹음, 아무도 안 믿어. 너만 사라지면 돼."</p><p>송출 버튼 옆에서, 그가 달려든다.</p></div>`;
    const k = $('button', { className: 'btn' }, '처형한다 <small>복수</small>'); k.onclick = () => { choiceEl.classList.remove('on'); ending(true); };
    const s = $('button', { className: 'btn primary' }, '살려 둔다 <small>증인으로</small>'); s.onclick = () => { choiceEl.classList.remove('on'); ending(false); };
    b.append(k, s);
    choiceEl.classList.add('on'); overlay = 'choice'; ctx.unlock();
  }

  // ---------- 매 화면 ----------
  function update(dt = 0) {
    if (!on || overlay || !run) return;
    const s = run.steps[run.i];
    if (!s) return;
    const me = ctx.me();
    if (run.alarmT != null && run.alarmT > 0) {
      run.alarmT -= dt;
      if (run.alarmT <= 0) { ctx.dispatch(run.reinforce.n, run.reinforce.kind); ctx.toast(run.reinforce.kind === 'agent' ? '무전: "회수팀 추가 투입. 표본은 살려서."' : '무전: "증원 요청. 놈이 여기 있다."'); }
    }
    if (s.follow && run.boss && run.beam) run.beam.position.set(run.boss.pos.x, run.boss.pos.y, run.boss.pos.z);
    if (s.follow && run.boss) { s.at = run.boss.pos; if (run.boss.surrender && !run.knelt) { run.knelt = true; ctx.toast('최정훈이 무릎을 꿇었다 — 다가가서 F'); } }
    const d = dist(me, s.at);
    const watch = S.day === 1 && s.kind === 'leave' && dist(me, home) < 22;
    cctv.classList.toggle('on', watch); if (watch) drawCctv(me);
    if (s.kind === 'leave' && d > s.r) { cctv.classList.remove('on'); const D = DAYS[S.day]; run.i++; show(); sleep(D.night); return; }
    if (s.kind === 'tower' && d < s.r) { run.i++; show(); choice(); return; }
    if (run.taking) {
      run.taking.t += dt;
      if (d > s.r + 1.5) { run.taking = null; ctx.toast('손을 뗐다 — 처음부터 다시'); }
      else if (run.taking.t >= TAKE_SEC) { run.taking = null; S.evidence++; ctx.toast(`증거 확보 (${S.evidence}/3) — 아지트로 가져가서 무진에게 보낸다`); next(); return; }
      else { objEl.innerHTML = `<b>${S.day}일차</b>뜯어내는 중… ${Math.round(run.taking.t / TAKE_SEC * 100)}%<small>자리를 뜨면 처음부터</small>`; return; }
    }
    objEl.innerHTML = `<b>${S.day}일차</b>${s.text} — ${s.kind === 'leave' ? `${Math.max(0, Math.round(s.r - d))}m 남음` : `${Math.round(d)}m`}${s.sub ? `<small>${s.sub}</small>` : ''}`;
  }
  // F: 지금 단계의 물건·사람·입구를 다룬다. 다뤘으면 true
  function interact() {
    if (!on || !run) return false;
    if (overlay === 'hideout') { useHideout(); return true; }
    if (overlay) return true;
    const s = run.steps[run.i], me = ctx.me();
    if (s && dist(me, s.at) < s.r + 0.6) {
      if (s.kind === 'take') {
        // 뜯어내는 데 시간이 걸리고 소리가 난다. 그동안 자리를 뜨면 처음부터
        if (!run.taking) { run.taking = { t: 0 }; ctx.enemies.noise(new V3(s.at.x, ctx.surfaceY(s.at.x, s.at.z), s.at.z), 45); ctx.sfx.clink?.(); }
        return true;
      }
      if (s.kind === 'enter') { next(); openHideout(); return true; }
      if (s.kind === 'capture') {
        if (!run.boss?.surrender) { ctx.toast('아직 맞서고 있다 — 먼저 쓰러뜨려야 한다'); return true; }
        ctx.enemies.list.splice(ctx.enemies.list.indexOf(run.boss), 1); ctx.scene.remove(run.boss.m.g);
        ctx.toast('최정훈을 묶었다. 자백은 송신탑에서 받는다.'); next(); return true;
      }
    }
    // 아지트 입구: 언제든 들어가 작업대를 쓸 수 있다. 잠은 오늘 일을 마친 뒤에만
    if (S.day >= 2 && sites.hide && dist(me, sites.hide) < 4) { openHideout(); return true; }
    return false;
  }

  return {
    get on() { return on; },
    get overlay() { return overlay; },
    get day() { return S?.day; },
    get armed() { return !on || !!S?.armed; },
    get state() { return S; },
    sites,
    saved() { const s = load(); return s && !s.ended ? s : null; },
    // 다른 섬에서 하던 이야기(그 섬으로 가야 이어진다)
    elsewhere() { try { const s = JSON.parse(localStorage.getItem(KEY)); return s && !s.ended && s.seed !== plan.seed ? s : null; } catch { return null; } },
    // 새로 시작하거나(fresh) 저장한 날의 아침부터
    start(newGame) { on = true; S = (!newGame && load()) || fresh(); if (S.ended) S = fresh(); beginDay(); if (S.day === 1 && newGame) prologue(); else toastMsgs(); },
    retry() { if (!on) return; S = load() || fresh(); beginDay(false); toastMsgs(); },
    skip() { H.skip(); },
    stop() { on = false; run = null; clearMarks(); objEl.innerHTML = ''; cctv.classList.remove('on'); closeOverlay(); },
    arm() { if (!on || S.armed) return false; S.armed = true; ctx.toast('군인의 소총을 빼앗았다 — 탄창은 덜 차 있다. 빈 탄창은 G를 누르고 있으면 채운다'); return true; },
    allows(kind) { return !on || !UNLOCK[kind] || S.day >= UNLOCK[kind]; },
    benchHere() { return !on || (overlay === 'hideout' && H.target === 'bench'); },
    alarm,
    killed(e) { if (on && e.kind === 'soldier') S.blood.soldiers++; },
    target() { const s = on && !overlay && run?.steps[run.i]; return s && s.kind !== 'leave' ? s.at : null; },
    interact, update,
  };
}

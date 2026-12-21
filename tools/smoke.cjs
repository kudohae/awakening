// 자동 점검: 게임을 헤드리스 브라우저로 띄워서 기본 동작이 깨지지 않았는지 본다.
// 실행: node tools/smoke.cjs [--seed 1234] [--shot 경로.png]
// 필요: playwright(전역 설치), python3(정적 서버)
const { spawn } = require('child_process');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SEED = opt('--seed', '1234');
const SHOT = opt('--shot', null);
const PORT = 8000 + Math.floor(Math.random() * 1000);
const ROOT = path.resolve(__dirname, '..');

const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${info ? ' — ' + info : ''}`); };
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(600);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

    const t0 = Date.now();
    await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}&peace&free`);
    await page.waitForFunction(() => window.__game && window.__game.pieces && window.__game.pieces.length > 0, null, { timeout: 90000 });
    const init = await page.evaluate(() => ({ pieces: __game.pieces.length, bodies: __game.world.bodies.len(), cars: __game.cars.length }));
    check('섬 생성', init.pieces > 100, `조각 ${init.pieces}, 물리 몸체 ${init.bodies}, 차 ${init.cars}, ${((Date.now() - t0) / 1000).toFixed(1)}초`);

    // 웹캠 없이 들어가서 오프닝을 건너뛴다
    await page.click('#nocam');
    await sleep(300);
    await page.evaluate(() => __game.startOpening());
    const op = await page.evaluate(() => __game.opening.active);
    check('오프닝 시작', op === true);
    // 다섯 장면: 장면 시간을 조금씩 앞당기며 흘려 보내고, 기다리는 곳에서는 스페이스(웹캠 없을 때의 손동작)
    {
      const O = () => page.evaluate(() => __game.opening.phase);
      // 장면이 바뀌면 거기서 멈춘다
      const adv = async to => { const ph = await O(); for (let k = 0; k < 60; k++) { const [t, p] = await page.evaluate(() => [__game.opening.t, __game.opening.phase]); if (t >= to || p !== ph) return; await page.evaluate(t => { __game.opening.t = t; }, Math.min(to, t + 1.5)); await sleep(250); } };
      const seen = [await O()];
      await adv(34); seen.push(await O());                       // 연구소 → 출입문
      await adv(10.8); await page.keyboard.press('Space'); await sleep(300); await adv(30); seen.push(await O());   // 재 → 저녁
      await adv(39); seen.push(await O());                       // 주먹 기다림
      await adv(1); await page.keyboard.press('Space'); await sleep(300); seen.push(await O());
      await adv(7); await adv(3); await sleep(300); seen.push(await O());          // 암전 → 20분 뒤
      await adv(22); await sleep(300); seen.push(await O());                       // 창가
      await adv(15); await page.keyboard.press('Space'); await sleep(300); await adv(40); await sleep(300); seen.push(await page.evaluate(() => __game.opening.active));
      check('오프닝 다섯 장면(재·구김·자르기)', seen.join() === 'lab,door,dinner,wait,crumple,part,window,false', seen.join());
    }
    await page.evaluate(() => __game.opening.finish());
    await page.waitForFunction(() => !__game.opening.active && !document.body.classList.contains('title'), null, { timeout: 10000 });
    await sleep(1500);   // 착지

    // 걷기
    const p0 = await page.evaluate(() => { const t = __game.player.body.translation(); return { x: t.x, y: t.y, z: t.z }; });
    // 소프트웨어 렌더링에서는 게임 시간이 실제보다 느리게 흐르므로 결과가 나올 때까지 기다린다
    await page.keyboard.down('KeyW');
    await page.waitForFunction(p0 => { const t = __game.player.body.translation(); return Math.hypot(t.x - p0.x, t.z - p0.z) > 2; }, p0, { timeout: 20000 }).catch(() => {});
    await page.keyboard.up('KeyW');
    const p1 = await page.evaluate(() => { const t = __game.player.body.translation(); return { x: t.x, y: t.y, z: t.z }; });
    const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
    check('걷기', moved > 2, `${moved.toFixed(2)}m 이동, 높이 ${p1.y.toFixed(2)}`);

    // 마법: 가까운 건물을 바라보게 하고 시험 키로 쓴다
    const aim = () => page.evaluate(() => {
      const g = __game, t = g.player.body.translation();
      let best = null, bd = 1e9;
      for (const p of g.pieces) {
        if (!p.mesh || p.dynamic || p.kind !== 'bld') continue;
        const m = p.mesh.position, d = Math.hypot(m.x - t.x, m.z - t.z);
        if (d > 6 && d < 40 && d < bd && m.y > t.y - 1) { bd = d; best = m; }
      }
      if (!best) return null;
      g.look(Math.atan2(-(best.x - t.x), -(best.z - t.z)), 0);
      return bd;
    });
    // 마법마다 섬을 처음 모습으로 되돌려서 서로 영향을 주지 않게 한다(폭발 잔해에 깔려 죽기도 한다)
    const fresh = async () => {
      await page.evaluate(() => __game.restart());
      await page.waitForFunction(() => !__game.player.dead && __game.player.grounded, null, { timeout: 15000 }).catch(() => {});
      return page.evaluate(() => ({ n: __game.pieces.length, b: __game.broken.size }));
    };
    const castKey = async (key, label, shift) => {
      const r = await fresh();
      if (r.n !== init.pieces || r.b !== 0) check(label + ' 전 되돌리기', false, `조각 ${r.n}(처음 ${init.pieces}), 부서짐 ${r.b}`);
      const d = await aim();
      const before = await page.evaluate(() => ({ n: __game.pieces.length, b: __game.broken.size }));
      if (shift) await page.keyboard.down('Shift');
      await page.keyboard.press(key);
      if (shift) await page.keyboard.up('Shift');
      await page.waitForFunction(b => __game.pieces.length !== b.n || __game.broken.size !== b.b, before, { timeout: 15000 }).catch(() => {});
      await sleep(500);
      const after = await page.evaluate(() => ({ n: __game.pieces.length, b: __game.broken.size }));
      const changed = after.n !== before.n || after.b !== before.b;
      check(label, changed, `대상 거리 ${d == null ? '없음' : d.toFixed(1) + 'm'}, 조각 ${before.n}→${after.n}, 부서짐 ${before.b}→${after.b}`);
    };
    await castKey('Digit1', '자르기');
    await castKey('Digit2', '폭발');
    await castKey('Digit3', '구기기');
    await castKey('Digit4', '땅 가르기');
    await castKey('Digit5', '장풍');
    await castKey('Digit6', '재로 만들기');

    // 손짓: 가짜 손 랜드마크(MediaPipe와 같은 21점)를 인식 경로에 그대로 넣는다
    await page.evaluate(() => {
      // pose: 'open' | 'fist' | 'index' | 'middle'. cx, cy: 손바닥 중심(카메라 영상 좌표 0~1)
      window.__fakeHand = (pose, cx, cy) => {
        const ext = { open: [1, 1, 1, 1], fist: [0, 0, 0, 0], index: [1, 0, 0, 0], middle: [0, 1, 0, 0] }[pose];
        const P = new Array(21);
        P[0] = { x: cx, y: cy + 0.1, z: 0 };
        const xs = [-0.03, -0.01, 0.01, 0.03];
        xs.forEach((dx, f) => {
          const b = 5 + f * 4, x = cx + dx, y = cy;
          P[b] = { x, y, z: 0 };
          if (ext[f]) { P[b + 1] = { x, y: y - 0.04, z: 0 }; P[b + 2] = { x, y: y - 0.07, z: 0 }; P[b + 3] = { x, y: y - 0.1, z: 0 }; }
          else { P[b + 1] = { x, y: y - 0.03, z: 0 }; P[b + 2] = { x, y: y - 0.01, z: 0 }; P[b + 3] = { x, y: y + 0.02, z: 0 }; }
        });
        P[1] = { x: cx - 0.04, y: cy + 0.07, z: 0 }; P[2] = { x: cx - 0.05, y: cy + 0.04, z: 0 };
        P[3] = { x: cx - 0.045, y: cy + 0.02, z: 0 }; P[4] = { x: cx - 0.035, y: cy + 0.015, z: 0 };
        return P;
      };
      // 웹캠처럼 33ms마다 한 장씩. 헤드리스 화면은 느리게 그려지므로 실제 시계 대신 가상 시계로 넣는다
      window.__feed = async (steps) => {
        let now = performance.now();
        for (const [pose, dur, x0, y0, x1, y1] of steps) {
          for (let t = 0; t <= dur; t += 33, now += 33) {
            const u = Math.min(1, t / dur);
            const lm = __fakeHand(pose, x0 + (x1 - x0) * u, y0 + (y1 - y0) * u);
            __game.updateMode(now, __game.processHands({ landmarks: [lm], worldLandmarks: [lm], handedness: [[{ categoryName: 'Left' }]] }, now));
            await new Promise(r => setTimeout(r, 0));
          }
        }
      };
    });
    const handCast = async (label, steps) => {
      await fresh();
      const d = await aim();
      const before = await page.evaluate(() => ({ n: __game.pieces.length, b: __game.broken.size }));
      await page.evaluate(s => __feed(s), steps);
      const mode = await page.evaluate(() => __game.mode);
      await page.waitForFunction(b => __game.pieces.length !== b.n || __game.broken.size !== b.b, before, { timeout: 15000 }).catch(() => {});
      const after = await page.evaluate(() => ({ n: __game.pieces.length, b: __game.broken.size }));
      // 손을 내려 이동 모드로 돌아가게 한다
      await page.evaluate(() => new Promise(r => setTimeout(() => { __game.updateMode(performance.now() + 1000, 0); r(); }, 400)));
      check(label, after.n !== before.n || after.b !== before.b, `대상 거리 ${d == null ? '없음' : d.toFixed(1) + 'm'}, 모드 ${mode}, 조각 ${before.n}→${after.n}, 부서짐 ${before.b}→${after.b}`);
    };
    await handCast('손짓: 검지로 긋기 → 자르기', [['open', 700, 0.5, 0.5, 0.5, 0.5], ['index', 250, 0.5, 0.5, 0.5, 0.5], ['index', 700, 0.38, 0.52, 0.62, 0.48], ['fist', 200, 0.62, 0.48, 0.62, 0.48]]);
    await handCast('손짓: 주먹 모았다 펴기 → 폭발', [['open', 700, 0.5, 0.5, 0.5, 0.5], ['fist', 1200, 0.5, 0.5, 0.5, 0.5], ['open', 300, 0.5, 0.5, 0.5, 0.5]]);
    await handCast('손짓: 편 손 쥐기 → 구기기', [['open', 900, 0.5, 0.5, 0.5, 0.5], ['fist', 600, 0.5, 0.5, 0.5, 0.5]]);

    // 떨어진 조각은 따로: 구긴 건물을 자르거나 터뜨려도 구겨진 모양보다 커지지 않아야 한다(볼록 껍질로 부풀면 실패)
    for (const how of ['자르기', '폭발']) {
      await fresh();
      const r = await page.evaluate(how => {
        const g = __game, V3 = g.V3, t = g.player.body.translation();
        let P = null, bd = 1e9;
        for (const q of g.pieces) { if (q.kind !== 'bld' || q.dynamic) continue; const d = Math.hypot(q.mesh.position.x - t.x, q.mesh.position.z - t.z); if (d > 10 && d < bd) { bd = d; P = q; } }
        const before = g.pieces.slice();
        g.crumplePiece(P, new V3(1, 0, 0), 0.8);
        P.rush();
        const C = g.pieces.find(q => !before.includes(q));
        const box = o => { const b = new g.THREE.Box3(); for (const q of o) b.union(new g.THREE.Box3().setFromObject(q.mesh)); return b; };
        const cb = box([C]);
        const keep = g.pieces.slice();
        if (how === '자르기') g.splitPiece(C, new V3(0.3, 1, 0.1).normalize(), cb.getCenter(new V3()));
        else g.fragment(C, 12, cb.getCenter(new V3()), 5);
        const made = g.pieces.filter(q => !keep.includes(q));
        const ab = box(made);
        const grow = Math.max(cb.min.x - ab.min.x, cb.min.y - ab.min.y, cb.min.z - ab.min.z, ab.max.x - cb.max.x, ab.max.y - cb.max.y, ab.max.z - cb.max.z);
        return { parts: C.parts.length, made: made.length, grow };
      }, how);
      check(`구긴 건물 ${how}: 모양 유지`, r.made >= 2 && r.grow < 0.3, `구긴 조각의 덩어리 ${r.parts}개 → 새 조각 ${r.made}개, 바깥으로 커진 양 ${r.grow.toFixed(2)}m`);
    }

    // 총: 키보드와 같은 길로 조작해서 탄창, 약실, 탄이 게임 안에서 맞게 도는지 본다
    {
      await fresh();
      const d = await aim();
      const G = () => page.evaluate(() => { const g = __game.gp, s = g.gun.state; return { ready: __game.gunReady(), mag: s.mag ? s.mag.rounds : null, ch: s.chambered, fired: g.stats.fired, hits: g.stats.hits, spare: g.kit.mags.map(m => m.rounds), clock: g.clock, busy: s.busy, hud: document.getElementById('gunInfo').textContent }; });
      const idle = () => page.waitForFunction(() => __game.gp.clock >= __game.gp.gun.state.busy, null, { timeout: 30000 });
      let g = await G();
      check('총: 손을 내리면 든다', g.ready && g.hud.includes('소총'), g.hud);
      await page.evaluate(() => { __game.gp.press(); __game.gp.release(); });
      await sleep(300);
      g = await G();
      check('총: 장전 전엔 안 나간다', g.fired === 0 && !g.ch, `쏜 수 ${g.fired}, 약실 ${g.ch}`);
      await page.keyboard.press('KeyV'); await idle();
      g = await G();
      check('총: V로 장전', g.ch && g.mag === 29, `약실 ${g.ch}, 탄창 ${g.mag}`);
      await page.evaluate(() => { __game.gp.press(); __game.gp.release(); });
      await page.waitForFunction(() => __game.gp.stats.hits > 0, null, { timeout: 20000 }).catch(() => {});
      g = await G();
      const last = await page.evaluate(() => { const l = __game.gp.stats.last; return l && { dist: l.dist, P: !!l.P }; });
      check('총: 쏜 탄이 건물에 맞는다', g.fired === 1 && g.hits === 1 && g.mag === 28, `대상 거리 ${d == null ? '없음' : d.toFixed(1) + 'm'}, 맞은 거리 ${last ? last.dist.toFixed(1) + 'm' : '-'}${last && last.P ? '(조각)' : ''}, 탄창 ${g.mag}`);
      await page.keyboard.press('KeyR'); await idle();
      g = await G();
      check('총: R로 탄창 빼면 주머니에(남은 탄 그대로)', g.mag === null && g.ch && g.spare.includes(28) && g.spare.length === 6, `예비 ${g.spare.join(',')}`);
      await page.keyboard.press('KeyT'); await idle();
      g = await G();
      check('총: T로 가장 많이 찬 탄창 넣기', g.mag === 30 && g.spare.length === 5, `탄창 ${g.mag}, 예비 ${g.spare.join(',')} · ${g.hud}`);
      // 탄 옮기기(G 누르고 있기): 덜 찬 탄창에서 많이 찬 탄창으로 한 발씩
      const before = await page.evaluate(() => __game.gp.kit.mags.map(m => m.rounds).join(','));
      await page.keyboard.down('KeyG');
      await page.waitForFunction(b => __game.gp.kit.mags.map(m => m.rounds).join(',') !== b, before, { timeout: 30000 }).catch(() => {});
      await page.keyboard.up('KeyG');
      const after = await page.evaluate(() => ({ m: __game.gp.kit.mags.map(m => m.rounds).join(','), f: __game.gp.filling }));
      check('총: G로 탄 옮기기', after.m !== before && !after.f, `${before} → ${after.m}`);
      // 작업대: 부착물 달기
      await page.keyboard.press('Tab');
      const bench = await page.evaluate(() => { const g = __game; const open = g.bench.isOpen; g.gp.fit('top1', 'scope4'); g.gp.fit('muzzle', 'suppressor'); const st = g.gp.st; g.bench.close(); return { open, zoom: st.zoom, loud: st.loud, ready: g.gunReady() }; });
      check('작업대: 열고 부착물 달기', bench.open && bench.zoom === 4 && bench.loud < 0.5 && bench.ready, JSON.stringify(bench));
      // 앉기와 발차기
      const cr = await page.evaluate(async () => { const g = __game; g.keys.clear(); const y0 = g.camera.position.y; document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' })); dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyC' })); return { c: g.player.crouch, y0 }; });
      await page.waitForFunction(() => __game.player.eye < 0.2, null, { timeout: 20000 }).catch(() => {});
      const eye = await page.evaluate(() => __game.player.eye);
      check('앉기(C)', cr.c && eye < 0.2, `눈높이 ${eye.toFixed(2)}`);
      await page.keyboard.press('KeyC');
      const hp = await page.evaluate(() => { __game.hurt(30, '시험'); return __game.player.hp; });
      check('체력: 다치면 줄어든다', hp === 70, `체력 ${hp}`);
      // 공중부양: Q를 누르고 있으면 떠오른다
      const fy0 = await page.evaluate(() => __game.player.body.translation().y);
      await page.keyboard.down('KeyQ'); await page.waitForFunction(y => __game.player.body.translation().y > y + 1.5, fy0, { timeout: 15000 }).catch(() => {}); await page.keyboard.up('KeyQ');
      const fy1 = await page.evaluate(() => __game.player.body.translation().y);
      check('공중부양(Q)', fy1 > fy0 + 1.5, `${fy0.toFixed(1)} → ${fy1.toFixed(1)}`);
      await page.waitForFunction(() => __game.player.grounded, null, { timeout: 15000 }).catch(() => {});
    }

    // 적: 출동, 사격 주고받기, 마법, 뒤지기
    {
      await fresh();
      const d0 = await page.evaluate(() => { const g = __game; g.dispatch(3, 'soldier'); const c = g.cars.find(c => c.drop); return c ? { x: c.pos.x, z: c.pos.z } : null; });
      // 소프트웨어 렌더링은 느리다: 트럭이 길을 따라 움직이는 것만 보고, 도착은 시간을 넘겨 당긴다
      await page.waitForFunction(([x, z]) => { const c = __game.cars.find(c => c.drop); return c && Math.hypot(c.pos.x - x, c.pos.z - z) > 10; }, [d0?.x ?? 0, d0?.z ?? 0], { timeout: 40000 }).catch(() => {});
      await page.evaluate(() => { const c = __game.cars.find(c => c.drop); if (c) c.drop.t = 99; });
      await page.waitForFunction(() => __game.enemies.list.length >= 3, null, { timeout: 20000 }).catch(() => {});
      const d1 = await page.evaluate(([x, z]) => { const g = __game, c = g.pieces.find(p => p.loot); return { n: g.enemies.list.length, truck: !!c, moved: c ? Math.round(Math.hypot(c.mesh.position.x - x, c.mesh.position.z - z)) : -1 }; }, d0 ? [d0.x, d0.z] : [0, 0]);
      check('적: 군 출동(트럭이 달려와 병력을 내림)', d0 && d1.n === 3 && d1.truck && d1.moved > 10, JSON.stringify(d1));
      // 눈앞 9m에 군인을 세우고 쏜다
      const put = (dist, kind = 'soldier', state) => page.evaluate(([dist, kind, state]) => {
        const g = __game; g.enemies.clear();
        const t = g.player.body.translation(), yaw = Math.atan2(0, -1), fx = -Math.sin(g.camera.rotation.y), fz = -Math.cos(g.camera.rotation.y);
        const x = t.x + fx * dist, z = t.z + fz * dist, y = g.surfaceY(x, z);
        const e = g.enemies.spawn(kind, new g.V3(x, y, z), {});
        e.yaw = Math.atan2(fx, fz);
        if (state) { e.state = state; e.aware = 1; e.last = new g.V3(t.x, t.y - 0.85, t.z); e.seenAt = performance.now(); }
        const eye = g.camera.position, chest = new g.V3(x, y + 1.25, z);
        g.look(Math.atan2(-(chest.x - eye.x), -(chest.z - eye.z)), Math.atan2(chest.y - eye.y, Math.hypot(chest.x - eye.x, chest.z - eye.z)));
        return { free: true };
      }, [dist, kind, state]);
      // 탁 트인 쪽을 본다: 가장 먼 바닥이 보이는 방향
      await page.evaluate(() => { const g = __game; const t = g.player.body.translation(); let best = 0, by = 0; for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; g.look(a, 0); g.camera.rotation.set(0, a, 0); g.camera.updateMatrixWorld(); const r = new g.THREE.Raycaster(g.camera.position.clone(), new g.V3(-Math.sin(a), 0, -Math.cos(a))); const h = r.intersectObjects(g.pieces.map(p => p.mesh), false)[0]; const d = h ? h.distance : 999; if (d > best) { best = d; by = a; } } g.look(by, 0); });
      await sleep(400);
      await put(9);
      await page.keyboard.press('KeyV');
      await page.waitForFunction(() => __game.gp.clock >= __game.gp.gun.state.busy, null, { timeout: 30000 });
      for (let i = 0; i < 4; i++) {
        // 느린 헤드리스에서는 프레임 사이에 적이 움직이므로, 쏘는 순간 카메라를 가슴에 직접 맞춘다
        await page.evaluate(() => { const g = __game, e = g.enemies.list[0]; if (e && !e.dead) { g.camera.lookAt(e.pos.x, e.pos.y + 1.1, e.pos.z); g.camera.updateMatrixWorld(); } g.gp.press(); g.gp.release(); });
        await page.waitForFunction(n => __game.gp.stats.fired > n && __game.gp.bullets.length === 0, i, { timeout: 15000 }).catch(() => {});
      }
      const shot = await page.evaluate(() => { const e = __game.enemies.list[0]; return { hp: e.hp, dead: e.dead, state: e.state }; });
      check('적: 총에 맞으면 다치고 쓰러진다', shot.hp < 100, JSON.stringify(shot));
      // 싸우는 군인은 나를 쏜다
      await page.evaluate(() => { __game.player.hp = 100; });
      await put(12, 'soldier', 'combat');
      await page.waitForFunction(() => __game.player.hp < 100 || __game.player.dead, null, { timeout: 60000 }).catch(() => {});
      const hp = await page.evaluate(() => __game.player.hp);
      check('적: 나를 쏜다', hp < 100, `체력 ${Math.round(hp)}`);
      // 마법(재)을 사람에게
      await page.evaluate(() => { __game.player.hp = 100; });
      await put(8);
      await page.evaluate(() => { const g = __game, e = g.enemies.list[0]; g.camera.lookAt(e.pos.x, e.pos.y + 1.1, e.pos.z); g.camera.updateMatrixWorld(); g.cast('ash', { at: { x: 0, y: 0 } }); });
      await page.waitForFunction(() => __game.enemies.list[0]?.dead, null, { timeout: 10000 }).catch(() => {});
      const ash = await page.evaluate(() => { const e = __game.enemies.list[0]; return { dead: e.dead, how: e.how }; });
      check('적: 재 마법', ash.dead && ash.how === 'ash', JSON.stringify(ash));
      // 시체 뒤지기
      await put(1.2);
      const lo = await page.evaluate(() => { const g = __game, e = g.enemies.list[0]; g.enemies.kill(e, 'shot'); const n0 = g.gp.kit.mags.length; g.lootHere(); return { n0, n1: g.gp.kit.mags.length, looted: e.looted }; });
      check('적: 시체에서 덜 찬 탄창 줍기', lo.looted && lo.n1 > lo.n0, JSON.stringify(lo));
    }

    // 몇 초 더 돌려서 물리가 터지지 않는지 본다
    const fps = await page.evaluate(() => new Promise(res => { let n = 0; const s = performance.now(); const f = () => { n++; if (performance.now() - s < 3000) requestAnimationFrame(f); else res(n / 3); }; requestAnimationFrame(f); }));
    const st = await page.evaluate(() => ({ n: __game.pieces.length, nan: __game.pieces.some(p => p.mesh && !Number.isFinite(p.mesh.position.y)) }));
    check('3초 더 돌리기', !st.nan, `약 ${fps.toFixed(0)} fps (소프트웨어 렌더링이라 실제보다 느림), 조각 ${st.n}${st.nan ? ', 위치가 NaN인 조각 있음' : ''}`);
    const r = await fresh();
    check('다시 시작하면 처음 모습', r.n === init.pieces && r.b === 0, `조각 ${r.n}(처음 ${init.pieces}), 부서짐 ${r.b}`);

    // 이야기 모드: 1일차 봉쇄 → 탈출하면 잠과 뉴스 → 2일차 아지트 → 작업대·잠 → 3일차
    {
      const tp = (x, z) => page.evaluate(([x, z]) => { const g = __game, y = g.surfaceY(x, z) + 1.2; g.player.body.setTranslation({ x, y, z }, true); g.player.body.setNextKinematicTranslation({ x, y, z }); g.player.np = null; }, [x, z]);
      const d1 = await page.evaluate(() => { const g = __game; g.story.start(true); return { day: g.story.day, foes: g.enemies.alive(), armed: g.story.armed, gun: g.gunReady(), pro: g.story.overlay }; });
      check('이야기: 1일차 봉쇄, 맨손, 첫 아침 카드', d1.day === 1 && d1.foes >= 6 && !d1.armed && d1.pro === 'sleep', JSON.stringify(d1));
      const wake = async want => { for (let k = 0; k < 40; k++) { const o = await page.evaluate(() => __game.story.overlay); if (o !== 'sleep') return o; await page.evaluate(() => __game.story.skip()); await sleep(500); } return 'sleep'; };
      const o1 = await wake();
      const away = await page.evaluate(() => { const g = __game, s = g.plan.start, a = Math.atan2(-s.z, -s.x); return [s.x + Math.cos(a) * 190, s.z + Math.sin(a) * 190]; });
      const goneId = await page.evaluate(() => { const g = __game, P = g.pieces.find(p => p.kind === 'bld' && !p.dynamic); g.makeDynamic(P); return P.id; });
      await tp(...away);
      await page.waitForFunction(() => __game.story.overlay === 'sleep', null, { timeout: 20000 }).catch(() => {});
      const n1 = await page.evaluate(() => ({ ov: __game.story.overlay, day: __game.story.day }));
      const o2 = await wake();
      const kept = await page.evaluate(id => !__game.byId.has(id), goneId);
      check('이야기: 어제 부순 건물은 오늘도 없다', kept, `조각 ${goneId}`);
      check('이야기: 봉쇄를 벗어나면 밤 → 2일차 바깥 아침', o1 === null && n1.ov === 'sleep' && n1.day === 2 && o2 === null, JSON.stringify({ o1, n1, o2 }));
      const hide = await page.evaluate(() => { const h = __game.story.sites.hide; return [h.x, h.z]; });
      await tp(hide[0] + 1, hide[1]);
      await sleep(800);
      await page.keyboard.press('KeyF');
      await sleep(400);
      await page.evaluate(() => __game.hideout.face('crate')); await sleep(400);
      await page.keyboard.press('KeyF'); await sleep(300);
      const h2 = await page.evaluate(() => ({ ov: __game.story.overlay, inside: __game.hideout.active, loose: __game.gp.kit.loose['5.56'] || 0 }));
      check('이야기: 맨홀 → 지하 아지트, 무진의 탄 상자', h2.ov === 'hideout' && h2.inside && h2.loose > 0, JSON.stringify(h2));
      await page.evaluate(() => __game.hideout.face('bench')); await sleep(400);
      await page.keyboard.press('Tab'); await sleep(300);
      const bo = await page.evaluate(() => __game.bench.isOpen);
      await page.keyboard.press('Escape'); await sleep(300);
      const back = await page.evaluate(() => ({ ov: __game.story.overlay, b: __game.bench.isOpen }));
      check('이야기: 작업대 앞에서 열고 닫기', bo && back.ov === 'hideout' && !back.b, JSON.stringify({ bo, back }));
      await page.evaluate(() => __game.hideout.face('sleep')); await sleep(400);
      await page.keyboard.press('KeyF'); await sleep(300);
      const o3 = await wake();
      await page.waitForFunction(() => !__game.hideout.busy, null, { timeout: 20000 }).catch(() => {});
      const d3 = await page.evaluate(() => { const g = __game; return { ov: g.story.overlay, inside: g.hideout.active, day: g.story.day, t: !!g.story.target(), ex: g.story.allows('explode'), wave: g.story.allows('wave') }; });
      check('이야기: 침대에서 자고 3일차 지하에서 깸(폭발 풀림, 장풍은 아직)', o3 === 'hideout' && d3.inside && d3.day === 3 && d3.ex && !d3.wave, JSON.stringify(d3));
      await page.evaluate(() => __game.hideout.face('ladder')); await sleep(400);
      await page.keyboard.press('KeyF'); await sleep(300);
      const out = await page.evaluate(() => ({ ov: __game.story.overlay, inside: __game.hideout.active, t: !!__game.story.target() }));
      check('이야기: 사다리로 밖에', out.ov === null && !out.inside && out.t, JSON.stringify(out));
      // 4~6일차를 저장으로 바로 열어 본다: 지휘 차량, 호텔, 최정훈 생포 → 송신탑 → 결말
      const jump = day => page.evaluate(day => { const g = __game; g.story.stop(); localStorage.setItem('awakening.story.v1', JSON.stringify({ seed: g.plan.seed, day, blood: { soldiers: 0, broken: 0 }, evidence: day - 3, kit: null, armed: true, at: null, ended: null })); g.story.start(false); return { day: g.story.day, foes: g.enemies.alive(), t: !!g.story.target() }; }, day);
      const d4 = await jump(4), d5 = await jump(5), d6 = await jump(6);
      check('이야기: 4·5·6일차 열기', d4.day === 4 && d5.day === 5 && d6.day === 6 && d4.foes >= 4 && d6.foes >= 8 && d6.t, JSON.stringify([d4, d5, d6]));
      const boss = await page.evaluate(() => { const g = __game, b = g.enemies.list.find(e => e.kind === 'boss'); g.enemies.damage(b, 999); return { sur: b.surrender, dead: b.dead }; });
      const bp = await page.evaluate(() => { const b = __game.enemies.list.find(e => e.kind === 'boss'); return [b.pos.x + 1, b.pos.z]; });
      await tp(...bp); await sleep(800);
      await page.keyboard.press('KeyF'); await sleep(300);
      const tw = await page.evaluate(() => { const t = __game.story.sites.tower; return [t.x + 2, t.z]; });
      await tp(...tw);
      await page.waitForFunction(() => __game.story.overlay === 'choice', null, { timeout: 20000 }).catch(() => {});
      const ch = await page.evaluate(() => __game.story.overlay);
      await page.evaluate(() => [...document.querySelectorAll('#choice .btn')].find(b => b.textContent.includes('살려')).click());
      const end = await page.evaluate(() => ({ ov: __game.story.overlay, k: document.querySelector('#news .kicker')?.textContent }));
      check('이야기: 최정훈 항복 → 생포 → 송신탑 → 결말', boss.sur && !boss.dead && ch === 'choice' && end.ov === 'end' && end.k.includes('진실'), JSON.stringify({ boss, ch, end }));
      await page.evaluate(() => { __game.story.stop(); localStorage.clear(); });
    }

    if (SHOT) await page.screenshot({ path: SHOT });
    // 웹캠 경로: 크롬의 가짜 카메라(손이 없는 시험 화면)로 인식 모델 로딩, 카메라 프레임마다 인식, 측정판을 확인한다
    if (!args.includes('--no-cam')) {
      const cam = await browser.newPage({ viewport: { width: 800, height: 450 } });
      cam.on('pageerror', e => errors.push('cam pageerror: ' + e.message));
      cam.on('console', m => { if (m.type() === 'error') errors.push('cam console: ' + m.text()); });
      await cam.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}`);
      await cam.waitForFunction(() => window.__game?.pieces?.length > 0, null, { timeout: 90000 });
      await cam.click('#go');
      const ready = await cam.waitForSelector('#enter', { timeout: 120000 }).then(() => true).catch(() => false);
      const st = await cam.evaluate(() => document.getElementById('status').textContent);
      check('웹캠: 인식 모델 준비', ready, ready ? '' : st);
      if (ready) {
        await cam.click('#enter');
        await cam.evaluate(() => __game.opening.finish());
        await cam.keyboard.press('F9');
        await sleep(6000);
        const t = await cam.evaluate(() => document.getElementById('visStats').textContent);
        const n = +(/인식 (\d+)\/s/.exec(t)?.[1] || 0);
        check('웹캠: 인식이 돈다', n > 0, t);
      }
      await cam.close();
    }

  } catch (e) {
    check('예외 없이 끝남', false, e.message.split('\n')[0]);
  } finally {
    const real = errors.filter(e => !/favicon|net::ERR_|Failed to load resource|INFO: Created TensorFlow Lite/.test(e));   // 마지막 것은 MediaPipe가 error로 찍는 안내문
    check('콘솔 오류 없음', real.length === 0, real.slice(0, 5).join(' | '));
    await browser.close();
    server.kill();
    const bad = results.filter(r => !r.ok).length;
    console.log(bad ? `\n${bad}개 실패` : '\n모두 통과');
    process.exit(bad ? 1 : 0);
  }
})();

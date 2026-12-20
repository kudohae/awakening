// 손 녹화(게임에서 F8로 저장한 JSON)를 게임의 손 인식 경로에 그대로 다시 넣고, 어떤 손 모양이 잡히고 어떤 마법이 나갔는지 적는다.
// 실행: node tools/replay.cjs 녹화.json [--seed 1234]
// 같은 녹화로 판정 기준(gesture.js)을 바꿔 가며 비교할 때 쓴다. 영상은 없고 랜드마크만 있다.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
if (!file) { console.error('사용법: node tools/replay.cjs 녹화.json'); process.exit(2); }
const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SEED = opt('--seed', rec.meta?.seed ?? '1234');
const PORT = 9000 + Math.floor(Math.random() * 1000);
const ROOT = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: ROOT, stdio: 'ignore' });
  await sleep(600);
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: rec.meta?.screen?.[0] || 1280, height: rec.meta?.screen?.[1] || 720 } });
    page.on('pageerror', e => console.log('오류:', e.message));
    await page.goto(`http://127.0.0.1:${PORT}/index.html?seed=${SEED}`);
    await page.waitForFunction(() => window.__game?.pieces?.length > 0, null, { timeout: 90000 });
    await page.click('#nocam');
    await page.evaluate(() => __game.opening.finish());
    await sleep(500);
    const out = await page.evaluate(async frames => {
      const g = __game, POSE = ['주먹', '편 손', '검지', '엄지척', '중지'];
      const P = a => a.map(([x, y, z]) => ({ x, y, z }));
      const log = [], fired = {};
      const last = {};
      let mode = g.mode, seen = 0;
      const base = performance.now();
      for (const f of frames) {
        const now = base + f.t;
        const res = { landmarks: f.lm.map(P), worldLandmarks: f.wl.map(P), handedness: f.hd.map(n => [{ categoryName: n }]) };
        if (f.lm.length) seen++;
        g.updateMode(now, g.processHands(res, now));
        if (g.mode !== mode) { log.push([f.t, '모드 → ' + (g.mode === 'magic' ? '마법' : '이동')]); mode = g.mode; }
        for (const [side, h] of g.hands) {
          const l = last[side] ||= { pose: -2, flash: 0 };
          if (h.pose !== l.pose) { log.push([f.t, `${side === 'R' ? '오른손' : '왼손'} ${POSE[h.pose] ?? '?'}`]); l.pose = h.pose; }
          if (h.flash && h.flash !== l.flash) { log.push([f.t, `  ★ ${h.flashKind}`]); fired[h.flashKind] = (fired[h.flashKind] || 0) + 1; l.flash = h.flash; }
        }
        await new Promise(r => setTimeout(r, 0));
      }
      return { log, fired, seen };
    }, rec.frames);
    const dur = rec.frames.length ? rec.frames[rec.frames.length - 1].t / 1000 : 0;
    console.log(`녹화 ${rec.frames.length}장, ${dur.toFixed(1)}초, 손 보인 장 ${out.seen}` + (rec.stats ? `, 녹화 당시 끊김 ${rec.stats.drops}회(최장 ${rec.stats.longest}ms)` : ''));
    for (const [t, what] of out.log) console.log(`${(t / 1000).toFixed(2).padStart(7)}s  ${what}`);
    console.log('나간 마법:', Object.keys(out.fired).length ? Object.entries(out.fired).map(([k, n]) => `${k} ${n}`).join(', ') : '없음');
  } finally {
    await browser.close();
    server.kill();
  }
})();

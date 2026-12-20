// 멀티플레이 접속 점검: 브라우저 둘을 따로 띄워 하나는 방을 열고 하나는 들어간다.
// 실행: node tools/multi.cjs [--relay]   (--relay: 중계만 쓰기. 이 컨테이너처럼 중계 포트가 막힌 곳에서는 실패하는 게 맞다)
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const dir = path.resolve(__dirname, '..'), port = String(8000 + Math.floor(Math.random() * 1000)), relay = process.argv.includes('--relay');
  const server = spawn('python3', ['-m', 'http.server', port, '--bind', '127.0.0.1'], { cwd: dir, stdio: 'ignore' });
  await sleep(600);
  const code = 'Q' + (2 + Math.floor(Math.random() * 8)) + 'Z' + (2 + Math.floor(Math.random() * 8));
  const mk = async (name) => {
    const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const p = await (await b.newContext()).newPage({ viewport: { width: 480, height: 270 } });
    p.on('console', m => { const t = m.text(); if (/방|peer|ice|turn|webrtc|연결|PeerJS/i.test(t)) console.log(name, m.type(), t.slice(0, 200)); });
    p.on('pageerror', e => console.log(name, 'ERR', e.message));
    await p.goto(`http://127.0.0.1:${port}/index.html?seed=1234${relay ? "&relay" : ""}`);
    await p.waitForFunction(() => window.__game?.pieces?.length > 0, null, { timeout: 90000 });
    return { b, p };
  };
  const A = await mk('방장'), B = await mk('손님');
  const t0 = Date.now();
  const ra = await A.p.evaluate(c => __game.net.join(c).then(m => ({ ok: 1, host: !!m.host, n: m.n }), e => ({ ok: 0, type: e.type, msg: e.message })), code);
  console.log('방장 결과', JSON.stringify(ra), ((Date.now() - t0) / 1000).toFixed(1) + 's');
  const t1 = Date.now();
  const rb = await B.p.evaluate(c => __game.net.join(c).then(m => ({ ok: 1, host: !!m.host, n: m.n }), e => ({ ok: 0, type: e.type, msg: e.message })), code);
  console.log('손님 결과', JSON.stringify(rb), ((Date.now() - t1) / 1000).toFixed(1) + 's');
  await A.b.close(); await B.b.close(); server.kill();
  process.exit(ra.ok && rb.ok ? 0 : 1);
})();

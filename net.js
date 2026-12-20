// 접속: 같은 참여코드를 넣은 브라우저끼리 직접(WebRTC) 잇는다. 서로를 찾을 때만 공개 중개 서버(PeerJS)를 쓴다.
// 방을 처음 연 사람이 방장이고 모두 방장에게 붙는다(별 모양). 방장이 나가면 들어온 순서대로 다음 사람이 이어받는다.
// 이 파일은 누가 누구와 이어졌는지만 다룬다. 무엇을 주고받는지는 main.js가 정한다.
const LIB = 'https://cdn.jsdelivr.net/npm/peerjs@1.5.5/+esm';
const PREFIX = 'awakening-isle-v1-', CHUNK = 15000, TIMEOUT = 15000, MAX = 8;   // 중계를 거치면 잇는 데 몇 초 더 걸린다

// 서로를 찾는 길(ICE). 먼저 직접 잇기를 해 보고(STUN으로 공유기 밖 주소를 알아낸다), 안 되면 Metered 중계(TURN)를 거친다.
// 다른 동네 사람, 휴대폰 핫스팟, 같은 컴퓨터의 두 창(공유기가 자기에게 되돌려 보내지 못하는 경우)은 중계가 있어야 이어진다.
// 이 정보는 브라우저에 그대로 보이므로 감출 수 없다. Metered 대시보드에서 사용량 한도를 걸어 두고, 새면 새로 발급한다.
const TURN_USER = '3537be21c9484d9debd747c3', TURN_PASS = 'bjTRPQwccviHvi9h';
const ICE_SERVERS = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun.relay.metered.ca:80'] },
  { urls: ['turn:global.relay.metered.ca:80', 'turn:global.relay.metered.ca:80?transport=tcp', 'turn:global.relay.metered.ca:443', 'turns:global.relay.metered.ca:443?transport=tcp'],
    username: TURN_USER, credential: TURN_PASS },
];
// ?relay: 중계만 쓰게 한다(중계가 되는지 따로 확인할 때)
const RELAY_ONLY = new URLSearchParams(location.search).has('relay');
const PEER_OPTIONS = { config: { iceServers: ICE_SERVERS, iceTransportPolicy: RELAY_ONLY ? 'relay' : 'all' } };

// 연결이 안 됐을 때 어디까지 갔는지: 시작부터 지켜본다(연결이 닫힌 뒤에는 브라우저가 찾았던 길을 알려 주지 않는다)
const KIND = { host: '직접', srflx: '공유기 밖', prflx: '공유기 밖', relay: '중계' };
const typeOf = c => KIND[/ typ (\w+)/.exec(c || '')?.[1]];
function watchIce(conn) {
  const w = { t0: performance.now(), mine: {}, theirs: {}, flow: [], hooked: false };
  const add = (o, c) => { const k = typeOf(c); if (k) o[k] = (o[k] || 0) + 1; };
  const hook = () => {
    const pc = conn.peerConnection;
    if (w.hooked || !pc) return;
    w.hooked = true;
    pc.addEventListener('icecandidate', e => add(w.mine, e.candidate?.candidate));
    pc.addEventListener('iceconnectionstatechange', () => w.flow.push(`${pc.iceConnectionState}@${((performance.now() - w.t0) / 1000).toFixed(1)}s`));
    pc.addEventListener('icecandidateerror', e => { if (e.errorCode !== 701) w.err = `${e.errorCode} ${e.url || ''}`.trim(); });
    const addIce = pc.addIceCandidate.bind(pc);
    pc.addIceCandidate = c => { add(w.theirs, c?.candidate); return addIce(c); };
  };
  hook();
  w.timer = setInterval(hook, 50);   // 연결 객체가 조금 늦게 생기는 경우
  w.text = () => {
    clearInterval(w.timer);
    const fmt = o => Object.keys(o).length ? Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ') : '없음';
    return `${((performance.now() - w.t0) / 1000).toFixed(1)}초 · ICE ${w.flow.join('→') || '시작 안 됨'} · 내 길: ${fmt(w.mine)} · 상대 길: ${fmt(w.theirs)}${w.err ? ' · 중계 오류 ' + w.err : ''}${w.why ? ' · 끊긴 이유 ' + w.why : ''}${RELAY_ONLY ? ' · 중계만' : ''}`;
  };
  return w;
}
export const CODE_RE = /^[A-Z0-9]{4}$/;
export function randomCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ', D = '23456789', pick = s => s[Math.floor(Math.random() * s.length)];
  const c = [pick(L), pick(D), pick(L + D), pick(L + D)];
  for (let i = 3; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}
const wait = ms => new Promise(r => setTimeout(r, ms));

// hooks: stage(text) 접속이 어디까지 왔나 · seed() 내 섬 번호 · reseed(seed) 방의 섬이 다름 · welcome(msg) 방에 들어감 · become(takeover) 내가 방장 · joined(n)/left(n) · message(n, msg) · binary(n, buf)
//        roster(list) · lost(reason) 방에서 떨어짐
export function makeNet(hooks) {
  const net = { on: false, host: false, n: 0, code: '', roster: [] };
  let Peer = null, me = null, room = null, up = null, epoch = 0;
  const links = new Map();                     // 방장: 사람 번호 → 연결
  let nextN = 1, beat = null;

  function open(id) {
    return new Promise((res, rej) => {
      const p = id ? new Peer(id, PEER_OPTIONS) : new Peer(PEER_OPTIONS);
      const t = setTimeout(() => { p.destroy(); rej(Object.assign(new Error('중개 서버가 대답하지 않음'), { type: 'timeout' })); }, TIMEOUT);
      p.on('open', () => { clearTimeout(t); res(p); });
      p.on('error', e => { clearTimeout(t); if (!p.open) { p.destroy(); rej(e); } });
      // 중개 서버와 끊겨도 이미 이어진 사람끼리는 그대로다. 새 사람을 받으려면 다시 붙어야 한다
      p.on('disconnected', () => { if (!p.destroyed && net.on) setTimeout(() => { if (!p.destroyed && p.disconnected) p.reconnect(); }, 2000); });
    });
  }
  // 문자열은 잘게 나눠 보내고 받는 쪽에서 잇는다('+'는 뒤가 더 있음, '.'은 끝)
  function wire(conn, onMsg, onBin, onClose) {
    let buf = '', closed = false;
    const L = { conn, seen: performance.now(), n: 0,
      send(o) { if (!conn.open) return; const s = JSON.stringify(o); for (let i = 0; i < s.length; i += CHUNK) conn.send((i + CHUNK < s.length ? '+' : '.') + s.slice(i, i + CHUNK)); },
      bin(b) { if (conn.open) conn.send(b); },
      get lag() { return conn.dataChannel?.bufferedAmount || 0; },
      close() { if (closed) return; closed = true; try { conn.close(); } catch { /* 이미 닫힘 */ } onClose(L); } };
    conn.on('data', d => {
      L.seen = performance.now();
      if (closed) return;
      if (typeof d !== 'string') { onBin(L, d); return; }
      buf += d.slice(1);
      if (d[0] === '+') return;
      let o = null; try { o = JSON.parse(buf); } catch { /* 깨진 말은 버린다 */ }
      buf = '';
      if (o) onMsg(L, o);
    });
    conn.on('close', () => L.close());
    conn.on('error', () => L.close());
    return L;
  }
  const sendRoster = () => { hooks.roster(net.roster); const m = { t: 'roster', list: net.roster }; for (const L of links.values()) L.send(m); };

  // ---------- 방장 ----------
  function accept(conn) {
    conn.on('open', () => {
      wireHost(conn);
    });
  }
  function wireHost(conn) {
    const L = wire(conn, (L, m) => {
      if (m.t === 'hello') {
        if (!net.host) { L.send({ t: 'nothost' }); return; }
        if (L.n) return;
        const back = m.back && net.roster.find(r => r.n === m.back && r.id === m.id);
        if (!back && m.seed !== hooks.seed()) { L.send({ t: 'reseed', seed: hooks.seed() }); return; }   // 다른 섬을 띄워 놓은 사람: 이 방의 섬으로 다시 열게 한다
        if (!back && net.roster.length >= MAX) { L.send({ t: 'full' }); setTimeout(() => L.close(), 500); return; }
        L.n = back ? back.n : nextN++;
        links.get(L.n)?.close();
        links.set(L.n, L);
        if (!back) net.roster.push({ n: L.n, id: m.id });
        L.send({ t: 'welcome', n: L.n, seed: hooks.seed(), list: net.roster });
        sendRoster();
        hooks.joined(L.n, !!back);
      } else if (L.n && m.t !== 'ping') hooks.message(L.n, m);
    }, (L, b) => { if (L.n) hooks.binary(L.n, b); }, L => {
      if (!L.n || links.get(L.n) !== L) return;
      links.delete(L.n);
      net.roster = net.roster.filter(r => r.n !== L.n);
      sendRoster();
      hooks.left(L.n);
    });
  }
  async function claimRoom(my) {
    // 이전 방장의 자리가 중개 서버에서 지워질 때까지 되풀이해 요청한다
    while (net.on && net.host && epoch === my) {
      try { room = await open(PREFIX + net.code); if (epoch !== my) { room.destroy(); return; } room.on('connection', accept); return; } catch { await wait(2500); }
    }
  }
  function becomeHost(takeover) {
    net.host = true; up = null;
    nextN = Math.max(0, ...net.roster.map(r => r.n)) + 1;
    hooks.become(takeover);
    sendRoster();
  }

  // ---------- 손님 ----------
  function dial(id, hello) {
    return new Promise((res, rej) => {
      const conn = me.connect(id, { serialization: 'raw', reliable: true });
      const ice = watchIce(conn);
      let done = false;
      const fail = (type, msg) => {
        if (done) return; done = true; clearTimeout(t); me.off('error', onErr);
        const diag = ice.text();
        if (diag) console.warn('연결 실패:', diag);
        try { conn.close(); } catch { /* */ }
        rej(Object.assign(new Error(msg), { type, diag: type === 'timeout' ? diag : '' }));
      };
      const t = setTimeout(() => fail('timeout', '상대와 직접 연결하지 못함'), TIMEOUT);
      const onErr = e => { if (e.type === 'peer-unavailable') fail('none', '그 방이 없음'); };
      me.on('error', onErr);
      conn.on('error', err => { ice.why = err?.type || err?.message || String(err); fail('timeout', '상대와 직접 연결하지 못함'); });
      conn.on('open', () => {
        const L = wire(conn, (L, m) => {
          if (!done) {
            if (m.t === 'full') return fail('full', `방이 가득 참(최대 ${MAX}명)`);
            if (m.t === 'reseed') { hooks.reseed(m.seed); return fail('reseed', '이 방의 섬으로 이동하는 중'); }
            if (m.t === 'nothost') return fail('nothost', '아직 방장이 아님');
            if (m.t !== 'welcome') return;
            done = true; clearTimeout(t); me.off('error', onErr); ice.text();
            up = L; net.n = m.n; net.roster = m.list; net.on = true; net.host = false;
            res(m);
            return;
          }
          if (m.t === 'roster') { net.roster = m.list; hooks.roster(m.list); } else if (m.t !== 'ping') hooks.message(0, m);
        }, (L, b) => { if (done) hooks.binary(0, b); }, L => { if (!done) fail('timeout', '연결이 끊김'); else if (up === L) hostLost(); });
        L.send({ t: 'hello', id: me.id, ...hello });
      });
    });
  }
  // 방장이 사라졌다: 들어온 순서가 가장 빠른 사람이 이어받고, 나머지는 그 사람에게 다시 붙는다
  async function hostLost() {
    up = null;
    const my = ++epoch, gone = Math.min(...net.roster.map(r => r.n));
    net.roster = net.roster.filter(r => r.n !== gone);
    while (net.on && epoch === my && net.roster.length) {
      const next = net.roster.reduce((a, b) => (a.n < b.n ? a : b));
      if (next.n === net.n) { becomeHost(true); claimRoom(my); return; }
      for (let k = 0; k < 4 && epoch === my; k++) {
        try { const m = await dial(next.id, { back: net.n }); hooks.welcome(m, true); hooks.roster(net.roster); return; } catch (e) { if (e.type === 'none') { await wait(600); if (k > 0) break; } else await wait(700); }
      }
      net.roster = net.roster.filter(r => r.n !== next.n);
    }
    if (epoch === my) { leave(); hooks.lost('방과 연결이 끊겼어요'); }
  }

  // ---------- 들어가기 / 나가기 ----------
  async function join(code) {
    if (!CODE_RE.test(code)) throw new Error('참여코드는 영어 대문자와 숫자 4자리예요');
    leave();
    const my = ++epoch;
    net.code = code;
    const stage = t => hooks.stage?.(t);
    stage('중개 서버에 접속하는 중…');
    if (!Peer) Peer = (await import(LIB)).Peer;
    me = await open();
    if (epoch !== my) { me.destroy(); throw new Error('취소됨'); }
    me.on('connection', accept);
    let last = null;
    for (let k = 0; k < 4; k++) {
      stage(`방을 찾아 방장과 잇는 중… (${k + 1}번째)`);
      try { const m = await dial(PREFIX + code, { seed: hooks.seed() }); startBeat(); hooks.welcome(m, false); hooks.roster(net.roster); return m; } catch (e) { last = e; if (e.type !== 'none') { if (e.type === 'full' || e.type === 'reseed' || (e.type === 'timeout' && k >= 1)) break; continue; } }   // 길이 막힌 것은 두 번이면 충분하다
      // 아무도 없다: 내가 방을 연다. 그 사이 누가 먼저 열었으면 다시 붙어 본다
      stage('방이 없어 새로 여는 중…');
      try { room = await open(PREFIX + code); } catch (e) { last = e; if (e.type === 'unavailable-id') { await wait(800); continue; } break; }
      room.on('connection', accept);
      net.on = true; net.n = 1; net.roster = [{ n: 1, id: me.id }];
      startBeat(); becomeHost(false);
      return { n: 1, host: true };
    }
    leave();
    throw last;
  }
  function startBeat() {
    clearInterval(beat);
    beat = setInterval(() => {
      const now = performance.now();
      for (const L of net.host ? [...links.values()] : up ? [up] : []) { L.send({ t: 'ping' }); if (now - L.seen > 15000) L.close(); }
    }, 2000);
  }
  function leave() {
    epoch++;
    net.on = false; net.host = false; net.roster = []; net.n = 0;
    clearInterval(beat);
    const u = up; up = null; u?.close();
    for (const L of [...links.values()]) { L.n = 0; L.close(); }
    links.clear();
    me?.destroy(); room?.destroy(); me = room = null;
  }
  addEventListener('pagehide', leave);

  Object.defineProperty(net, 'peers', { get: () => links.size });       // 지금 이어진 손님 수
  return Object.assign(net, { join, leave,
    // 손님은 방장에게만, 방장은 모두에게(except만 빼고)
    send(o, except) { if (!net.on) return; if (net.host) { for (const [n, L] of links) if (n !== except) L.send(o); } else up?.send(o); },
    sendTo(n, o) { links.get(n)?.send(o); },
    bin(buf) { if (net.host) for (const L of links.values()) if (L.lag < 300000) L.bin(buf); } });
}

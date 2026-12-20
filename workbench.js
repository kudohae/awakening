// 총기 작업대: 부착물 달기·떼기, 탄창 사이로 탄 옮기기. 작업대에서는 탄창을 직접 세어 보므로 정확한 수를 보여 준다.
import { ATTACH, SLOTS, roundsOf, feel } from './gun.js';

const CSS = `
#bench{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(8,9,11,.72);z-index:40;font:14px/1.5 var(--title, sans-serif);color:#e8e2d6}
#bench.on{display:flex}
#bench .box{width:min(860px,94vw);max-height:90vh;overflow:auto;background:#17191c;border:1px solid #3a3d42;padding:18px 22px}
#bench h2{margin:0 0 4px;font-size:20px;letter-spacing:.05em}
#bench .sub{color:#9a958c;font-size:12px;margin-bottom:12px}
#bench .cols{display:grid;grid-template-columns:1fr 1fr;gap:22px}
#bench h3{font-size:14px;margin:8px 0 6px;color:#c9b98f}
#bench .row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:3px 0;border-bottom:1px solid #26292d}
#bench select,#bench button{background:#24272b;color:#e8e2d6;border:1px solid #44484e;padding:3px 8px;font:inherit;font-size:13px}
#bench button{cursor:pointer}#bench button:hover{background:#30343a}
#bench .mag{display:flex;align-items:center;gap:8px;padding:2px 0}
#bench .bar{flex:1;height:8px;background:#2a2d31;position:relative}
#bench .bar i{position:absolute;left:0;top:0;bottom:0;background:#b9a46c}
#bench .stats div{display:flex;justify-content:space-between;color:#bdb7ab}
#bench .foot{margin-top:14px;display:flex;gap:10px;justify-content:flex-end}
`;

export function makeWorkbench({ gp, toast, onClose }) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  const el = document.createElement('div'); el.id = 'bench';
  el.innerHTML = `<div class="box"><h2>총기 작업대</h2><div class="sub">빼앗은 부착물을 달고, 탄창 사이로 탄을 옮겨 채운다. 레일 칸에는 레일 부착물이면 무엇이든 달 수 있다.</div>
    <div class="cols"><div><h3>부착물</h3><div id="bSlots"></div><h3>성능</h3><div class="stats" id="bStats"></div></div>
    <div><h3>탄창</h3><div id="bMags"></div><div class="foot" style="justify-content:flex-start">
    <button id="bOne">한 발 옮기기</button><button id="bAll">모두 옮기기</button></div></div></div>
    <div class="foot"><button id="bClose">닫기 (Tab)</button></div></div>`;
  document.body.append(el);
  const $ = id => el.querySelector('#' + id);
  let on = false;

  function draw() {
    const kit = gp.kit, build = gp.build, st = gp.st;
    $('bSlots').innerHTML = '';
    for (const s of SLOTS) {
      const row = document.createElement('div'); row.className = 'row';
      const sel = document.createElement('select');
      const cur = build[s.id];
      const opts = [['', '— 비어 있음 —']];
      if (cur) opts.push([cur, ATTACH[cur].name + ' (달림)']);
      for (const [id, a] of Object.entries(ATTACH)) if (a.fits === s.fits && id !== cur && kit.parts[id] > 0) opts.push([id, `${a.name} ×${kit.parts[id]}`]);
      for (const [v, t] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.append(o); }
      sel.value = cur || '';
      sel.onchange = () => { gp.fit(s.id, sel.value || null); draw(); };
      row.append(Object.assign(document.createElement('span'), { textContent: s.name }), sel);
      $('bSlots').append(row);
    }
    const pct = v => (v === 1 ? '그대로' : `${v < 1 ? '-' : '+'}${Math.round(Math.abs(1 - v) * 100)}%`);
    $('bStats').innerHTML = [['반동', pct(st.kick)], ['허리 사격 퍼짐', pct(st.hip)], ['소리', pct(st.loud)], ['조준 배율', st.zoom > 1 ? st.zoom + '배' : '가늠쇠'],
      ['조준 드는 시간', pct(st.adsTime)], ['총구 불꽃', st.flash ? '있음' : '없음']].map(([a, b]) => `<div><span>${a}</span><span>${b}</span></div>`).join('');
    const cal = gp.gun.spec.cal, r = roundsOf(kit, cal), inGun = gp.gun.state.mag;
    const mags = kit.mags.filter(m => m.cal === cal);
    const magRow = (m, label) => `<div class="mag"><span style="width:76px">${label}</span><div class="bar"><i style="width:${m.rounds / m.cap * 100}%"></i></div><span style="width:52px;text-align:right">${m.rounds}/${m.cap}</span></div>`;
    $('bMags').innerHTML = (inGun ? magRow(inGun, '총에 끼움') : '') + mags.map((m, i) => magRow(m, '예비 ' + (i + 1))).join('') +
      `<div class="row"><span>낱알 ${cal}</span><span>${r.loose}발</span></div><div class="row"><span>예비 탄창에 든 탄</span><span>${r.inMags}발</span></div>`;
  }
  $('bOne').onclick = () => { if (!gp.transferOne()) toast('옮길 탄이 없다'); draw(); };
  $('bAll').onclick = () => { let n = 0; while (gp.transferOne()) n++; toast(n ? `${n}발을 옮겼다` : '옮길 탄이 없다'); draw(); };
  $('bClose').onclick = () => api.close();

  const api = {
    get isOpen() { return on; },
    open() { on = true; el.classList.add('on'); document.exitPointerLock?.(); draw(); },
    close() { if (!on) return; on = false; el.classList.remove('on'); onClose?.(); },
    toggle() { on ? api.close() : api.open(); },
    feelOf: feel,
  };
  return api;
}

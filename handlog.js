// 손 인식 측정과 녹화.
// 측정: 초당 인식 수, 인식에 걸린 시간, 손이 보이다가 잠깐 끊긴 횟수와 가장 긴 끊김.
// 녹화: F8로 시작/끝. 인식 결과(랜드마크)만 JSON으로 내려받는다. 영상은 저장하지 않는다.
//       tools/smoke.cjs --replay 파일 로 같은 손짓을 다시 넣어 볼 수 있다.
const r4 = v => Math.round(v * 1e4) / 1e4;
const pts = l => l.map(q => [r4(q.x), r4(q.y), r4(q.z)]);

export function makeHandLog() {
  const st = { t0: 0, n: 0, withHand: 0, ms: 0, lastHand: -1e9, gapFrom: 0, drops: 0, longest: 0, recent: [], camFrames: 0, camT0: 0 };
  let rec = null;
  const GAP_MAX = 1000;   // 이보다 길게 안 보이면 손을 내린 것으로 본다(끊김으로 세지 않는다)

  // cam: 일꾼이 카메라에서 읽은 누적 장 수(일꾼이 직접 읽을 때만)
  function result(res, now, ms, cam) {
    if (!st.t0) st.t0 = now;
    if (cam != null) { if (!st.camT0) { st.camT0 = now; st.cam0 = cam; } st.camFrames = cam - st.cam0; }
    st.n++; st.ms += (ms - st.ms) * 0.1;
    st.recent.push(now); while (st.recent.length && now - st.recent[0] > 1000) st.recent.shift();
    const has = (res?.landmarks?.length || 0) > 0;
    if (has) {
      st.withHand++;
      if (st.gapFrom) { const g = now - st.gapFrom; if (g < GAP_MAX) { st.drops++; st.longest = Math.max(st.longest, g); } st.gapFrom = 0; }
      st.lastHand = now;
    } else if (!st.gapFrom && now - st.lastHand < 300) st.gapFrom = st.lastHand;
    if (rec && res) rec.frames.push({ t: Math.round(now - rec.t0), lm: (res.landmarks || []).map(pts), wl: (res.worldLandmarks || []).map(pts), hd: (res.handedness || []).map(c => c?.[0]?.categoryName || '') });
  }
  function text(now) {
    const camFps = st.camT0 && now > st.camT0 + 500 ? st.camFrames / ((now - st.camT0) / 1000) : 0;
    return `인식 ${st.recent.length}/s${camFps ? ` (카메라 ${camFps.toFixed(0)}/s)` : ''} · ${st.ms.toFixed(0)}ms · 끊김 ${st.drops}회${st.drops ? `, 최장 ${st.longest.toFixed(0)}ms` : ''}${rec ? ' · ● 녹화 중' : ''}`;
  }
  function toggleRec(meta) {
    if (!rec) { rec = { t0: performance.now(), meta, frames: [] }; return true; }
    const out = { v: 1, meta: rec.meta, stats: { drops: st.drops, longest: Math.round(st.longest), ms: Math.round(st.ms) }, frames: rec.frames };
    rec = null;
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' }));
    a.download = `hands-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    return false;
  }
  return { result, text, toggleRec, get recording() { return !!rec; }, stats: st };
}

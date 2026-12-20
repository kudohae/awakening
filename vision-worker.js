// 손·얼굴 인식 전용 일꾼 (화면 그리기·물리와 따로 돈다)
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HAND = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
let hand = null, face = null, used = '';

// 기본은 CPU: 인식이 GPU를 쓰면 크롬에서 게임 화면과 GPU를 다투느라 렉이 생긴다
// 손을 빨리 움직이면 영상이 번져 확신도가 떨어진다. 놓친 손을 다시 찾는 기준(det)과 이어 보는 기준(pres)을 너무 높이면 그때 끊긴다
async function init(want, th) {
  const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import(MP + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = async (Cls, url, extra) => {
    if (want === 'GPU') try { const r = await Cls.createFromOptions(files, { baseOptions: { modelAssetPath: url, delegate: 'GPU' }, runningMode: 'VIDEO', ...extra }); used = 'GPU'; return r; } catch { /* 아래 CPU로 */ }
    used = 'CPU';
    return await Cls.createFromOptions(files, { baseOptions: { modelAssetPath: url, delegate: 'CPU' }, runningMode: 'VIDEO', ...extra });
  };
  hand = await make(HandLandmarker, HAND, { numHands: 2, minHandDetectionConfidence: th.det ?? 0.6, minHandPresenceConfidence: th.pres ?? 0.5, minTrackingConfidence: th.track ?? 0.5 });
  // 얼굴(머리 시점)은 꺼 두었으므로 얼굴 모델은 불러오지 않는다
}

// 카메라 영상을 직접 읽는다: 인식하는 동안 들어온 장면은 버리고, 끝나면 그다음 장면을 읽는다
let camRead = 0;
async function readStream(readable) {
  const reader = readable.getReader();
  let lastT = 0;
  for (;;) {
    const { value: f, done } = await reader.read();
    if (done) break;
    camRead++;
    const at = performance.timeOrigin + performance.now();
    const t = lastT = Math.max(performance.now(), lastT + 1);
    const out = { type: 'result', at, cam: camRead, hand: null, face: null };
    try {
      const r = hand.detectForVideo(f, t);
      out.hand = { landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness || r.handednesses };
    } catch (err) { out.error = String(err && (err.message || err)); }
    f.close();
    postMessage(out);
  }
}

self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'stream') { readStream(m.readable); return; }
  // 카메라 트랙을 통째로 받았으면 일꾼 안에서 직접 연다(메인 스레드를 전혀 거치지 않는다)
  if (m.type === 'track') {
    try { readStream(new MediaStreamTrackProcessor({ track: m.track }).readable); postMessage({ type: 'track', ok: true }); }
    catch (err) { postMessage({ type: 'track', ok: false, msg: String(err && (err.message || err)) }); }
    return;
  }
  if (m.type === 'init') {
    try { await init(m.delegate, m); postMessage({ type: 'ready', delegate: used }); }
    catch (err) { postMessage({ type: 'error', msg: String(err && (err.message || err)) }); }
    return;
  }
  if (m.type === 'frame') {
    const out = { type: 'result', t: m.t, hand: null, face: null };
    try {
      const r = hand.detectForVideo(m.bitmap, m.t);
      out.hand = { landmarks: r.landmarks, worldLandmarks: r.worldLandmarks, handedness: r.handedness || r.handednesses };
      if (m.face && face) out.face = face.detectForVideo(m.bitmap, m.t).faceLandmarks?.[0] || null;
    } catch (err) { out.error = String(err && (err.message || err)); }
    m.bitmap.close();
    postMessage(out);
  }
};

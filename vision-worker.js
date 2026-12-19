// 손·얼굴 인식 전용 일꾼 (화면 그리기·물리와 따로 돈다)
const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HAND = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FACE = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
let hand = null, face = null, used = '';

// 기본은 CPU: 인식이 GPU를 쓰면 크롬에서 게임 화면과 GPU를 다투느라 렉이 생긴다
async function init(want) {
  const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import(MP + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
  const make = async (Cls, url, extra) => {
    if (want === 'GPU') try { const r = await Cls.createFromOptions(files, { baseOptions: { modelAssetPath: url, delegate: 'GPU' }, runningMode: 'VIDEO', ...extra }); used = 'GPU'; return r; } catch { /* 아래 CPU로 */ }
    used = 'CPU';
    return await Cls.createFromOptions(files, { baseOptions: { modelAssetPath: url, delegate: 'CPU' }, runningMode: 'VIDEO', ...extra });
  };
  hand = await make(HandLandmarker, HAND, { numHands: 2, minHandDetectionConfidence: 0.7, minHandPresenceConfidence: 0.7, minTrackingConfidence: 0.5 });
  // 얼굴(머리 시점)은 꺼 두었으므로 얼굴 모델은 불러오지 않는다
}

self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'init') {
    try { await init(m.delegate); postMessage({ type: 'ready', delegate: used }); }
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

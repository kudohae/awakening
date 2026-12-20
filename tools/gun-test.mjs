// 총 규칙 점검: node tools/gun-test.mjs
import assert from 'node:assert/strict';
import { SPECS, makeGun, makeMag, makeKit, takeMag, stowMag, loadOne, loot, roundsOf, recoil, Spring, stepBullet, feel, transferOne, emptyBuild, fit, gunStats, enemyDrop } from '../gun.js';

const R = SPECS.rifle;
let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log('ok', name); };
const types = g => g.drain().map(e => e.type);

test('탄창을 넣어도 장전손잡이를 당기기 전엔 안 나간다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 30));
  g.press(0); g.release();
  assert.deepEqual(types(g), ['dry']);
  g.charge(1);
  assert.deepEqual(types(g), ['charge', 'chambered']);
  assert.equal(g.state.mag.rounds, 29);
  g.press(2); g.release();
  assert.deepEqual(types(g), ['fired']);
  assert.equal(g.total(), 29);
});

test('마지막 탄을 쏘면 노리쇠가 뒤로 잡히고, 새 탄창 + V로 다시 쏜다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 2));
  g.charge(0); g.drain();
  for (let i = 0; i < 3; i++) { g.press(1 + i); g.release(); }
  assert.deepEqual(types(g), ['fired', 'fired', 'lockedBack', 'dry']);
  assert.equal(g.state.locked, true);
  const old = g.magOut(5);
  assert.equal(old.rounds, 0);
  assert.ok(g.magIn(makeMag('5.56', 30, 30), 6));
  g.drain();
  g.press(8); g.release();
  assert.deepEqual(types(g), ['dry'], '노리쇠가 잡힌 채로는 안 나간다');
  g.charge(9);
  assert.deepEqual(types(g), ['charge', 'boltReleased', 'chambered']);
  g.press(10); g.release();
  assert.deepEqual(types(g), ['fired']);
});

test('약실에 탄이 있는데 V를 당기면 한 발이 튀어 나가 사라진다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 10));
  g.charge(0); g.charge(1);
  assert.deepEqual(types(g), ['charge', 'chambered', 'charge', 'ejected', 'chambered']);
  assert.equal(g.total(), 9);
});

test('탄창을 빼도 약실의 한 발은 남는다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 5));
  g.charge(0);
  const m = g.magOut(1);
  assert.equal(m.rounds, 4);
  g.drain();
  g.press(2); g.release();
  assert.deepEqual(types(g), ['fired']);
  g.press(3); g.release();
  assert.deepEqual(types(g), ['dry'], '탄창이 없으면 노리쇠는 잡히지 않고 빈 약실');
});

test('손이 바쁜 동안의 조작과 사격은 거절', () => {
  const g = makeGun(R, null);
  assert.ok(g.magIn(makeMag('5.56', 30, 30), 0));
  g.charge(0.1); g.drain();
  assert.equal(g.state.chambered, false);
  g.charge(0.9);
  g.press(0.95); g.release();
  assert.deepEqual(types(g), ['charge', 'chambered', 'rejected']);
});

test('구경이 다른 탄창은 안 들어간다, 끼운 채로 또 넣을 수 없다', () => {
  const g = makeGun(R, null);
  assert.equal(g.magIn(makeMag('9mm', 15, 15), 0), false);
  assert.ok(g.magIn(makeMag('5.56', 30, 1), 0));
  assert.equal(g.magIn(makeMag('5.56', 30, 30), 5), false);
});

test('조정간: 안전 → 단발 → 연발, 안전에서는 방아쇠가 안 당겨진다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 30));
  g.charge(0); g.drain();
  g.selector(1); g.selector(1);
  assert.equal(g.state.mode, 'safe');
  g.press(2); g.release();
  assert.deepEqual(types(g).slice(-1), ['safe']);
  assert.equal(g.total(), 30);
  const p = makeGun(SPECS.pistol, makeMag('9mm', 15, 15));
  p.selector(0);
  assert.deepEqual(types(p), ['rejected']);
});

test('연발: 분당 800발, 누적 오차 없음, 탄이 떨어지면 멈춘다', () => {
  const g = makeGun(R, makeMag('5.56', 30, 30));
  g.charge(0); g.selector(1); g.drain();
  g.press(1);
  for (let t = 1; t <= 2; t += 1 / 60) g.tick(t);
  g.tick(2);
  const shots = g.drain().filter(e => e.type === 'fired');
  // 1초 동안 1 + floor(1 / 0.075) = 14발
  assert.equal(shots.length, 14);
  assert.ok(Math.abs(shots[13].t - (1 + 13 * 0.075)) < 1e-9);
  g.tick(10);
  const rest = types(g);
  assert.equal(rest.filter(x => x === 'fired').length, 30 - 14);   // 장전 뒤 30발(탄창 29 + 약실 1)
  assert.equal(rest.at(-1), 'lockedBack');
  g.release();
});

test('주머니: 가장 많이 찬 탄창부터 꺼낸다, 6개까지', () => {
  const k = makeKit();
  for (const n of [3, 30, 0, 12]) stowMag(k, makeMag('5.56', 30, n));
  stowMag(k, makeMag('9mm', 15, 15));
  assert.equal(takeMag(k, '5.56').rounds, 30);
  assert.equal(takeMag(k, '5.56').rounds, 12);
  assert.equal(takeMag(k, '9mm').rounds, 15);
  assert.equal(takeMag(k, '9mm'), null);
  for (let i = 0; i < 10; i++) stowMag(k, makeMag('5.56', 30, 0));
  assert.equal(k.mags.length, 8);
});

test('아지트 장전: 낱알을 한 발씩, 덜 찬 것 중 많이 찬 탄창부터', () => {
  const k = makeKit();
  stowMag(k, makeMag('5.56', 30, 28));
  stowMag(k, makeMag('5.56', 30, 5));
  assert.equal(loadOne(k, '5.56'), null, '낱알이 없으면 못 채운다');
  loot(k, { loose: { '5.56': 10 } });
  let n = 0;
  while (loadOne(k, '5.56')) n++;
  assert.equal(n, 10);
  assert.deepEqual(k.mags.map(m => m.rounds), [30, 13]);
  assert.deepEqual(roundsOf(k, '5.56'), { inMags: 43, loose: 0 });
});

test('시체에서 줍기: 주머니가 차면 남은 탄창은 두고 온다', () => {
  const k = makeKit({ maxMags: 2 });
  stowMag(k, makeMag('5.56', 30, 30));
  const r = loot(k, { loose: { '5.56': 7 }, mags: [makeMag('5.56', 30, 20), makeMag('5.56', 30, 9)] });
  assert.equal(r.got.mags, 1);
  assert.equal(r.left.length, 1);
  assert.equal(k.loose['5.56'], 7);
});

test('반동은 (seed, 탄 번호)로만 정해진다', () => {
  const a = recoil(1234, 7), b = recoil(1234, 7), c = recoil(1234, 8);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  for (let i = 0; i < 200; i++) {
    const r = recoil(99, i);
    assert.ok(r.pitch >= 0.3 - 1e-6 && r.pitch <= 0.4 + 1e-6);
    assert.ok(Math.abs(r.yaw) <= 0.15 + 1e-6);
  }
});

test('용수철은 제자리로 돌아온다', () => {
  const s = new Spring();
  s.kick(5);
  for (let i = 0; i < 120; i++) s.step(1 / 60);
  assert.ok(Math.abs(s.v) < 1e-3);
});

test('탄도: 900m/s 탄은 300m에서 약 700m/s, 조금 떨어진다', () => {
  let b = { p: [0, 0, 0], v: [0, 0, -900], age: 0, dist: 0 };
  while (b.dist < 300) b = stepBullet(b, 1 / 240, R.drag);
  const sp = Math.hypot(...b.v);
  assert.ok(sp > 650 && sp < 760, '속도 ' + sp);
  assert.ok(b.p[1] < -0.3 && b.p[1] > -1.5, '낙차 ' + b.p[1]);
});

test('탄창 무게 짐작', () => {
  assert.equal(feel(makeMag('5.56', 30, 30)), '가득');
  assert.equal(feel(makeMag('5.56', 30, 0)), '빔');
  assert.equal(feel(null), '없음');
});

test('탄 옮기기: 낱알 먼저, 다음은 덜 찬 탄창에서 많이 찬 탄창으로', () => {
  const k = makeKit();
  stowMag(k, makeMag('5.56', 30, 12)); stowMag(k, makeMag('5.56', 30, 7)); stowMag(k, makeMag('5.56', 30, 20));
  k.loose['5.56'] = 2;
  assert.equal(transferOne(k, '5.56').from, 'loose');
  transferOne(k, '5.56');
  assert.deepEqual(k.mags.map(m => m.rounds), [12, 7, 22]);
  let n = 0;
  while (transferOne(k, '5.56')) n++;
  assert.deepEqual(k.mags.map(m => m.rounds).sort((a, b) => a - b), [0, 11, 30]);
  assert.equal(roundsOf(k, '5.56').inMags, 41);
});

test('부착물: 레일엔 무엇이든, 맞지 않는 칸은 거절, 효과는 곱으로', () => {
  const k = makeKit(), b = emptyBuild();
  k.parts = { scope4: 1, reddot: 1, grip: 2, suppressor: 1 };
  assert.ok(fit(k, b, 'top1', 'scope4'));
  assert.ok(fit(k, b, 'under', 'grip'));
  assert.ok(fit(k, b, 'left', 'grip'));
  assert.equal(fit(k, b, 'right', 'grip'), false, '주머니에 없으면 못 단다');
  assert.equal(fit(k, b, 'stock', 'reddot'), false, '레일 부착물은 개머리에 못 단다');
  assert.ok(fit(k, b, 'muzzle', 'suppressor'));
  const st = gunStats(b);
  assert.equal(st.zoom, 4);
  assert.ok(Math.abs(st.kick - 0.82 * 0.82 * 0.92) < 1e-9);
  assert.equal(st.flash, 0);
  assert.ok(fit(k, b, 'top1', null));
  assert.equal(k.parts.scope4, 1, '뗀 것은 주머니로');
  assert.equal(gunStats(b).zoom, 1);
});

test('군인은 덜 찬 탄창만 준다', () => {
  let s = 7; const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 50; i++) {
    const d = enemyDrop(rand, 'soldier');
    assert.ok(d.mags.length >= 1 && d.mags.every(m => m.rounds < 30));
    assert.equal(d.loose, undefined);
  }
});

console.log(`\n${pass}개 통과`);

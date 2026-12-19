// Downtown City MegaKit (Quaternius, CC0) 부품을 불러와서
// 1) 건물 외벽 그림(창문·벽돌·1층 상가)을 시작할 때 한 번 "찍어" 만든다 — 건물은 계속 상자라서 어떤 각도로든 잘린다.
// 2) 길 소품(볼라드, 화분, 맨홀 등)을 여러 개 찍어 낼 수 있게 준비한다.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const DIR = 'assets/kit/';
const COLS = 4, ROWS = 5, MOD_W = 2, FLOOR_H = 3;           // 외벽 그림 한 장 = 폭 8m × (1층 + 위층 4개)
export const TILE_W = COLS * MOD_W, TILE_H = ROWS * FLOOR_H;
const PX_PER_M = 96;

// 외벽 양식: 1층 줄과 위층 줄에 놓을 부품(폭 2m 또는 4m)
export const STYLES = [
  { name: '붉은 벽돌', ground: ['Metal_FirstFloor_Window', 'Metal_FirstFloor_Window', 'DoorFrame_Metal_Single', 'Metal_FirstFloor_Window'],
    upper: ['Brick_Window_Trim_Single', 'Brick_Window_Trim', 'Brick_Window_Trim', 'Brick_Window_Trim_Single'] },
  { name: '옅은 벽돌', ground: ['Trim_FirstFloor_Window_001', 'Trim_FirstFloor_Window_001', 'Trim_FirstFloor_Window_001', 'Trim_FirstFloor_Wall'],
    upper: ['Brick_Window_Square_Single', 'Brick_Inset_Window', 'Brick_Window_Square_Single'] },
  { name: '석조', ground: ['Trim_FirstFloor_Window_001', 'DoorFrame_Trim', 'Trim_FirstFloor_Window_001', 'Trim_FirstFloor_Window_001'],
    upper: ['Trim_Window', 'Trim_Window', 'Trim_Window', 'Trim_Window'] },
  { name: '유리 고층', ground: ['Metal_FirstFloor_Window', 'Metal_FirstFloor_Window', 'Metal_FirstFloor_Window', 'Metal_FirstFloor_Window'],
    upper: ['Metal_FullWindow', 'Metal_FullWindow', 'Metal_FullWindow', 'Metal_FullWindow'] },
  { name: '아치 창', ground: ['Metal_FirstFloor_Window', 'Metal_FirstFloor_Wall', 'Metal_FirstFloor_Window', 'Metal_FirstFloor_Window'],
    upper: ['Brick_Window_CurvedDouble', 'Brick_Window_CurvedDouble'] },
  { name: '철골 창', ground: ['Metal_FirstFloor_Window', 'Metal_FirstFloor_Window', 'Metal_FirstFloor_Window', 'DoorFrame_Metal_Single'],
    upper: ['Metal_Window', 'Brick_RedWhite_DoubleWindow'] },
];
const PROPS = ['Prop_Bollard', 'Prop_Planter_Single', 'Prop_ManholeCover', 'Prop_Drain'];

export async function loadKit(renderer, rand) {
  const loader = new GLTFLoader();
  const names = new Set(PROPS);
  for (const s of STYLES) for (const n of [...s.ground, ...s.upper]) names.add(n);
  const models = {};
  await Promise.all([...names].map(async n => { models[n] = (await loader.loadAsync(DIR + n + '.gltf')).scene; }));

  const texLoader = new THREE.TextureLoader();
  const tex = (file, rep) => {
    const t = texLoader.load(DIR + file);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (rep) t.repeat.set(rep, rep);
    return t;
  };

  const facades = STYLES.map(s => bakeFacade(renderer, s, models, rand));
  return {
    facades,
    tex: {
      asphalt: tex('T_Concrete_Asphalt_BaseColor.png'),
      sidewalk: tex('T_MetalConcrete_BaseColor.png'),
      concrete: tex('T_Concrete_BaseColor.png'),
      roof: tex('T_RoofSlate_BaseColor.png'),
    },
    props: Object.fromEntries(PROPS.map(n => [n, partsOf(models[n])])),
  };
}

// 소품을 InstancedMesh로 찍어 내기 위해 (형상, 재질) 목록으로 푼다
function partsOf(root) {
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse(o => { if (o.isMesh) parts.push({ geometry: o.geometry.clone().applyMatrix4(o.matrixWorld), material: o.material }); });
  return parts;
}

// 부품을 정면에서 직교 카메라로 찍어 외벽 그림 한 장을 만든다(아래 줄 = 1층)
function bakeFacade(renderer, style, models, rand) {
  const W = TILE_W * PX_PER_M, H = TILE_H * PX_PER_M;
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4, colorSpace: THREE.SRGBColorSpace });
  rt.texture.wrapS = rt.texture.wrapT = THREE.RepeatWrapping;
  rt.texture.generateMipmaps = true;
  rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
  rt.texture.anisotropy = 8;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x2a2b2d);
  // 그림에는 재질 고유 색만 담고(게임 속 해·그림자가 다시 비춘다), 살짝 위에서 오는 빛으로 창틀 입체감만 남긴다
  scene.add(new THREE.AmbientLight(0xffffff, 1.0));
  const key = new THREE.DirectionalLight(0xffffff, 0.9);
  key.position.set(-2, 6, 8);
  scene.add(key);
  const interiors = [new THREE.MeshBasicMaterial({ color: 0xf5d9a6 }), new THREE.MeshBasicMaterial({ color: 0x6f7c88 }),
    new THREE.MeshBasicMaterial({ color: 0x3a4350 }), new THREE.MeshBasicMaterial({ color: 0x262c34 })];
  const trimDark = new THREE.MeshStandardMaterial({ color: 0x2c2e31, roughness: 0.7 });
  const pickInterior = () => { const r = rand(); return interiors[r < 0.16 ? 0 : r < 0.4 ? 1 : r < 0.75 ? 2 : 3]; };
  const placeRow = (list, row) => {
    let x = 0, k = 0;
    while (x < TILE_W - 0.01) {
      const src = models[list[k++ % list.length]];
      const bb = new THREE.Box3().setFromObject(src);
      const w = Math.round(bb.max.x - bb.min.x);
      if (x + w > TILE_W + 0.01) { k++; if (k > 40) break; continue; }
      const m = src.clone(true);
      m.traverse(o => {
        if (!o.isMesh) return;
        if (o.material.name?.startsWith('MI_FakeInterior')) { o.material = pickInterior(); return; }
        if (o.material.name === 'MI_Trim_Dark') { o.material = trimDark; return; }   // 원래 엔진에서 어둡게 칠하던 띠(glTF엔 그 색이 빠져 빨갛게 나옴)
        if (o.material.name !== 'MI_Glass') { o.material.metalness = 0; o.material.roughness = 0.85; }
        else if (o.material.name === 'MI_InteriorWall') o.visible = false;
      });
      m.position.set(x - bb.min.x, row * FLOOR_H - bb.min.y, 0);
      scene.add(m);
      x += w;
    }
  };
  placeRow(style.ground, 0);
  for (let r = 1; r < ROWS; r++) placeRow(style.upper, r);
  const cam = new THREE.OrthographicCamera(0, TILE_W, TILE_H, 0, 0.1, 20);
  cam.position.set(0, 0, 10);
  const prev = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  renderer.setRenderTarget(prev);
  rt.texture.userData.rt = rt;
  return rt.texture;
}

// 외벽 재질: uv에 건물 기준 (가로 m, 높이 m)을 넣어 두면, 1층 줄은 맨 아래에만, 위층 줄은 반복해서 붙인다
export function facadeMaterial(texture) {
  const m = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.85, metalness: 0.02 });
  m.onBeforeCompile = sh => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      vec2 fm = vMapUv;
      float fl = floor(fm.y / ${FLOOR_H.toFixed(1)});
      float frow = fl < 0.5 ? 0.0 : 1.0 + mod(fl - 1.0, ${(ROWS - 1).toFixed(1)});
      vec2 fa = vec2(fract(fm.x / ${TILE_W.toFixed(1)}), (frow + fract(fm.y / ${FLOOR_H.toFixed(1)})) / ${ROWS.toFixed(1)});
      vec2 fc = vec2(fm.x / ${TILE_W.toFixed(1)}, fm.y / ${TILE_H.toFixed(1)});
      vec4 sampledDiffuseColor = textureGrad(map, fa, dFdx(fc), dFdy(fc));
      diffuseColor *= sampledDiffuseColor;`);
  };
  m.customProgramCacheKey = () => 'facade';
  return m;
}

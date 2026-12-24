import * as THREE from 'three';
import { GLSL, CLOUD_N, clouds } from './shade.js';

export const canvas = document.getElementById('c');
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(50, 1, 0.8, 700);
export const CAM_BASE = new THREE.Vector3(0.3, 8.6, 15.5);
export const CAM_LOOK = new THREE.Vector3(0.2, 0.6, -3.5);
camera.position.copy(CAM_BASE);
camera.lookAt(CAM_LOOK);

export const camOpt = { fov: 0 };
// 玻璃大樓 (誠愛樓北側高樓)：主選單與第 1~5 關的鏡頭在它的範圍內 (後方)，會擋住警衛，這些關卡不顯示
const towerMeshes = [];
export function setTower(v) { towerMeshes.forEach((o) => { o.visible = v; }); }
export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 窄螢幕時拉大 FOV 以維持左右視野
  const base = camOpt.fov || 50;   // 交通迷等關卡可指定基準 FOV
  camera.fov = w / h < 1.5 ? Math.min(Math.max(82, base), base + (1.5 - w / h) * 32) : base;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------- 光源
export const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x6a6258, 1.1);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xfff1d6, 3.4);
// 陰影範圍要涵蓋整個校園路線 (校門 → 校園深處 x≈-30、z≈+12) 與近側馬路；中心放在場景中央偏左，而不是原點
const SHADOW_C = new THREE.Vector3(-9, 0, -6), SHADOW_R = 27;
sun.position.set(SHADOW_C.x + 9, 18, SHADOW_C.z + 10);
sun.target.position.copy(SHADOW_C);
sun.castShadow = true;
const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;   // 手機：貼圖小一點省效能
sun.shadow.mapSize.set(coarse ? 2048 : 4096, coarse ? 2048 : 4096);
Object.assign(sun.shadow.camera, { left: -SHADOW_R, right: SHADOW_R, top: SHADOW_R, bottom: -SHADOW_R, near: 1, far: 90 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// 接收車輛/警衛影子的透明地板
const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false }));
shadowPlane.rotation.x = -Math.PI / 2;
shadowPlane.position.set(SHADOW_C.x, 0.095, SHADOW_C.z);
shadowPlane.renderOrder = 1;
shadowPlane.receiveShadow = true;
scene.add(shadowPlane);

// ---------------------------------------------------------------- 陰影覆蓋層 (地面較暗的區域)
export const overlayMat = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  uniforms: {
    uCloud: { value: Array.from({ length: CLOUD_N }, () => new THREE.Vector4(999, 999, 1, 1)) },
    uMode: { value: 0 },
    uStrength: { value: 0.52 },
  },
  vertexShader: `varying vec2 vP; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vP = w.xz; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: GLSL + `
varying vec2 vP; uniform float uMode; uniform float uStrength;
void main(){
  float s = 0.0;
  if (uMode > 0.5 && uMode < 1.5) s = staticShade(vP);
  else if (uMode > 1.5) s = cloudShade(vP);
  gl_FragColor = vec4(0.02, 0.05, 0.15, s * uStrength);
}`,
});
const overlay = new THREE.Mesh(new THREE.PlaneGeometry(74, 40), overlayMat);
overlay.rotation.x = -Math.PI / 2;
overlay.position.set(-13, 0.1, -2);   // 涵蓋 x∈[-50,24]：校園左側深處的地面與草地也有雲影
overlay.renderOrder = 2;
scene.add(overlay);

export function syncClouds() {
  const arr = overlayMat.uniforms.uCloud.value;
  for (let i = 0; i < arr.length; i++) { const c = clouds[i]; if (c) arr[i].set(c.x, c.z, c.rx, c.rz); else arr[i].set(999, 999, 1, 1); }
}

// ---------------------------------------------------------------- 天空
function skyTexture(stops) {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([p, col]) => gr.addColorStop(p, col));
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const SKY_SUN = skyTexture([[0, '#3f82d4'], [0.45, '#79b3ea'], [0.62, '#cfe3f3'], [1, '#e6eef3']]);
const SKY_NIGHT = (() => {   // 夜空：深藍漸層 + 星點
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#050a1a'); gr.addColorStop(0.5, '#0d1a33'); gr.addColorStop(0.62, '#1f2f4c'); gr.addColorStop(1, '#2b3a55');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
  let sd = 7; const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.6})`; g.fillRect(r() * 1024, r() * 250, 1 + (r() > 0.85 ? 1 : 0), 1 + (r() > 0.85 ? 1 : 0)); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const SKY_OVC = skyTexture([[0, '#7b838b'], [0.5, '#a6adb3'], [0.62, '#c3c7ca'], [1, '#cfd1d2']]);

function blobTexture(color = '255,255,255') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, `rgba(${color},0.95)`); gr.addColorStop(0.55, `rgba(${color},0.55)`); gr.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
export const smokeTex = blobTexture('225,225,225');

const skyClouds = new THREE.Group();
scene.add(skyClouds);
const cloudTex = blobTexture();
const skySprites = [];
for (let i = 0; i < 16; i++) {
  const m = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, depthWrite: false, fog: false, opacity: 0.9 });
  const s = new THREE.Sprite(m);
  const w = 60 + Math.random() * 60;
  s.scale.set(w, w * 0.32, 1);
  s.position.set(-170 + Math.random() * 340, 24 + Math.random() * 16, -170 - Math.random() * 60);
  skyClouds.add(s); skySprites.push(s);
}

export function updateSky(dt) {
  for (const s of skySprites) {
    s.position.x += dt * 1.6;
    if (s.position.x > 190) s.position.x = -190;
  }
}

// 夜間路燈：幾盞暖色點光源照亮校門口與馬路 (只在夜間關開啟)
const nightLamps = new THREE.Group();
// 第 4 個數字是強度：警衛工作區域 (校門內) 的燈調暗，馬路上的燈維持
[[-1, 5.5, 2, 12], [-8, 5.5, -10, 32], [8, 5.5, -10, 32]].forEach(([x, y, z, it]) => {
  const l = new THREE.PointLight(0xffd9a0, it, 26, 1.6); l.position.set(x, y, z); nightLamps.add(l);
});
nightLamps.visible = false;
scene.add(nightLamps);

// 夜間馬路上的路燈：燈桿 + 懸臂 + 發光燈頭 + 光暈，只在夜間顯示 (川流不息切到夜晚、夜勤校門)
const streetLamps = new THREE.Group();
const lampOn = [];  // 只在夜間才亮的部分：光暈、路面補光
let lampHeadMat = null, lampGlowMat = null;
(() => {
  const gc = document.createElement('canvas'); gc.width = gc.height = 128;
  const gg = gc.getContext('2d'), gr = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,230,170,1)'); gr.addColorStop(0.25, 'rgba(255,200,120,.55)'); gr.addColorStop(1, 'rgba(255,170,80,0)');
  gg.fillStyle = gr; gg.fillRect(0, 0, 128, 128);
  const glowMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(gc), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.7, metalness: 0.4 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xffe6b0, toneMapped: false, fog: false }); lampHeadMat = headMat; lampGlowMat = glowMat;
  // 固定間距 12 m：近側人行道 (z≈-20.6，燈臂往 -z 伸向馬路) 與遠側 (z≈-35.4，燈臂往 +z)，兩側錯開半個間距；近側校門口一帶 (x -9~12) 不放
  const lamps = [];
  for (let x = -72; x <= 72; x += 12) { if (x < -9 || x > 12) lamps.push([x, -20.6, -1]); lamps.push([x + 6, -35.4, 1]); }
  lamps.forEach(([x, z, d]) => {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 6.6, 8), poleMat); pole.position.y = 3.3; g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 2.2), poleMat); arm.position.set(0, 6.55, d * 1.1); g.add(arm);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.8), headMat); head.position.set(0, 6.5, d * 2.2); g.add(head);
    const glow = new THREE.Sprite(glowMat); glow.scale.set(4.2, 4.2, 1); glow.position.set(0, 6.4, d * 2.2); g.add(glow); lampOn.push(glow);
    streetLamps.add(g);
  });
  // 路面補光：兩盞照亮馬路 (整體光源數量維持不多，避免手機吃力)
  [[-40, -27], [-14, -26], [16, -28]].forEach(([x, z]) => { const l = new THREE.PointLight(0xffd9a0, 70, 24, 1.6); l.position.set(x, 6.5, z); streetLamps.add(l); lampOn.push(l); });
})();
// 空中花園的 5 支路燈桿 (頂端 y≈24.7)：補上燈頭與光暈，夜間才亮
[[9.5, -9], [9.5, -1], [9.5, 6.5], [13.4, -5], [13.4, 4]].forEach(([x, z]) => {
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), lampHeadMat); head.position.set(x, 24.75, z); streetLamps.add(head);
  const glow = new THREE.Sprite(lampGlowMat); glow.scale.set(3.4, 3.4, 1); glow.position.set(x, 24.6, z); streetLamps.add(glow); lampOn.push(glow);
});
lampOn.forEach((o) => { o.visible = false; });
lampHeadMat.color.set(0x7d838c);
scene.add(streetLamps);

const winGlowMeshes = [];
export function setEnv(kind) {
  nightLamps.visible = kind === 'night';
  lampOn.forEach((o) => { o.visible = kind === 'night'; });
  lampHeadMat.color.set(kind === 'night' ? 0xffe6b0 : 0x7d838c);
  winGlowMeshes.forEach((m) => { m.visible = kind === 'night'; });
  if (kind === 'night') {
    scene.background = SKY_NIGHT;
    scene.fog = new THREE.Fog(0x0a1224, 28, 150);
    sun.intensity = 0.55; sun.castShadow = false; sun.color.set(0x9fb6ff);   // 月光
    hemi.intensity = 0.8; hemi.color.set(0x5470b8);
    shadowPlane.visible = false;
    renderer.toneMappingExposure = 1.15;
    skySprites.forEach((s) => { s.material.color.set(0x1a2236); s.material.opacity = 0.5; });
  } else if (kind === 'sun') {
    scene.background = SKY_SUN; scene.backgroundIntensity = 1;
    scene.fog = new THREE.Fog(0xd5e4ef, 70, 260);
    sun.intensity = 3.4; sun.castShadow = true; sun.color.set(0xfff1d6);
    hemi.intensity = 1.05; hemi.color.set(0xcfe3ff);
    shadowPlane.visible = true;
    renderer.toneMappingExposure = 1.0;
    skySprites.forEach((s) => { s.material.color.set(0xffffff); s.material.opacity = 0.85; });
  } else {
    scene.background = SKY_OVC; scene.backgroundIntensity = 1;
    scene.fog = new THREE.Fog(0xbcc0c3, 45, 210);
    sun.intensity = 0.7; sun.castShadow = false; sun.color.set(0xe6ecf2);
    hemi.intensity = 2.3; hemi.color.set(0xdde3e8);
    shadowPlane.visible = false;
    renderer.toneMappingExposure = 0.92;
    skySprites.forEach((s) => { s.material.color.set(0xb9bec3); s.material.opacity = 0.95; });
  }
}

// ---------------------------------------------------------------- 程序貼圖
function rng(seed) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function stoneTexture() {
  const S = 512, n = 5, ts = S / n, r = rng(11);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  for (let iy = 0; iy < n; iy++) for (let ix = 0; ix < n; ix++) {
    const l = 92 + r() * 16;
    g.fillStyle = `rgb(${l | 0},${(l + 5) | 0},${(l + 11) | 0})`;
    g.fillRect(ix * ts, iy * ts, ts, ts);
  }
  g.strokeStyle = 'rgba(30,34,40,.55)'; g.lineWidth = 3;
  for (let i = 0; i <= n; i++) {
    g.beginPath(); g.moveTo(i * ts, 0); g.lineTo(i * ts, S); g.stroke();
    g.beginPath(); g.moveTo(0, i * ts); g.lineTo(S, i * ts); g.stroke();
  }
  for (let i = 0; i < 2600; i++) {
    const v = (r() * 60) | 0;
    g.fillStyle = `rgba(${v + 60},${v + 64},${v + 70},${0.12 + r() * 0.12})`;
    g.fillRect(r() * S, r() * S, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function asphaltTexture() {
  const S = 256, r = rng(5);
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  g.fillStyle = '#3b3d41'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 4000; i++) {
    const v = (30 + r() * 50) | 0;
    g.fillStyle = `rgba(${v},${v},${v + 3},.35)`; g.fillRect(r() * S, r() * S, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function signTexture() {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 162;
  const g = c.getContext('2d');
  g.fillStyle = '#101114'; g.fillRect(0, 0, 2048, 162);
  g.strokeStyle = '#3a3c40'; g.lineWidth = 6; g.strokeRect(6, 6, 2036, 150);
  g.fillStyle = '#ff4a3d';
  const arrow = (x) => { g.beginPath(); g.moveTo(x - 34, 52); g.lineTo(x + 34, 52); g.lineTo(x + 34, 78); g.lineTo(x, 118); g.lineTo(x - 34, 78); g.closePath(); g.fill(); };
  arrow(180); arrow(1870);
  g.fillStyle = '#f2f2f2'; g.font = "700 108px 'Noto Sans TC','Microsoft JhengHei',sans-serif";
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('汽 車 入 口', 960, 84);
  g.strokeStyle = '#e53935'; g.lineWidth = 9; g.beginPath(); g.arc(1470, 82, 52, 0, 7); g.stroke();
  g.fillStyle = '#f2f2f2'; g.font = "700 46px sans-serif"; g.fillText('2.1M', 1470, 84);
  const t = new THREE.CanvasTexture(c); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function setupScene(root) {
  scene.add(root);
  const stone = stoneTexture(), asphalt = asphaltTexture(), sign = signTexture();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false; o.receiveShadow = false;
    if (o.name.startsWith('ground_plaza') || o.name.startsWith('ground_far')) {
      o.material = new THREE.MeshStandardMaterial({ map: stone, roughness: 0.85, metalness: 0 });
    } else if (o.name.startsWith('ground_road')) {
      asphalt.repeat.set(1, 1);
      o.material = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95 });
    } else if (o.name.startsWith('sign_garage')) {
      o.material = new THREE.MeshBasicMaterial({ map: sign });
    } else {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      if (ms[0] && ms[0].name === 'WinGreen' && o.geometry.index) addWindowGlow(o);
      ms.forEach((m) => {
        if (m.name === 'GlassDark' || m.name === 'TowerBand') towerMeshes.push(o);
        if (m.name === 'GlassTeal' || m.name === 'GlassDark') { m.metalness = 0.5; m.roughness = 0.12; m.envMapIntensity = 1; }
      });
    }
  });
  addHouseWindows(root);
}

// 城堡建築群的窗：把 WinGreen 幾何依「位置相連」拆成一扇一扇，隨機挑約 6 成做成暖黃發光層，夜間才顯示
function addWindowGlow(o) {
  const g = o.geometry, pos = g.attributes.position, idx = g.index.array, key = new Map(), par = [];
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  const id = new Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = Math.round(pos.getX(i) * 100) + ',' + Math.round(pos.getY(i) * 100) + ',' + Math.round(pos.getZ(i) * 100);
    if (!key.has(k)) { key.set(k, par.length); par.push(par.length); }
    id[i] = key.get(k);
  }
  for (let t = 0; t < idx.length; t += 3) { const a = find(id[idx[t]]), b = find(id[idx[t + 1]]), c = find(id[idx[t + 2]]); par[b] = a; par[c] = a; }
  const lit = new Map(), out = [];
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(id[idx[t]]);
    if (!lit.has(r)) { const h = Math.sin(r * 12.9898 + 4.1) * 43758.5453; lit.set(r, h - Math.floor(h) < 0.6); }
    if (lit.get(r)) out.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const ng = new THREE.BufferGeometry();
  ng.setAttribute('position', pos); ng.setIndex(out);
  const mat = new THREE.MeshBasicMaterial({ color: 0xffd58a, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false });
  const m = new THREE.Mesh(ng, mat); m.visible = false; m.frustumCulled = false; o.add(m); winGlowMeshes.push(m);
}

// 鵝黃色房子 (Tan2) 與藍灰色圓頂房子 (TowerBlue)：原本沒有窗，補上正面與側面的窗；白天深色玻璃，夜晚隨機約 6 成亮燈
function addHouseWindows(root) {
  const dark = [], lit = [];
  const quad = (arr, c, axis, w, h) => {  // c=[x,y,z] 中心；axis 'z' 正面 (朝 +z)、'x' 側面 (朝 -x)
    const [x, y, z] = c;
    if (axis === 'z') arr.push(x - w, y - h, z, x + w, y - h, z, x + w, y + h, z, x - w, y - h, z, x + w, y + h, z, x - w, y + h, z);
    else arr.push(x, y - h, z - w, x, y - h, z + w, x, y + h, z + w, x, y - h, z - w, x, y + h, z + w, x, y + h, z - w);
  };
  const pick = (k) => { const v = Math.sin(k * 78.233 + 1.7) * 43758.5453; return v - Math.floor(v) < 0.6; };
  let k = 0;
  const add = (c, axis) => { quad(dark, c, axis, 0.6, 0.65); if (pick(k++)) quad(lit, c, axis, 0.5, 0.55); };
  // 每棟：正面 (z 朝 +z)、朝 -x...+x 側面 (朝 +x，相機在較東側) 各排窗
  const houses = [
    { zf: -82.5, xs: [-42, -39, -36, -33, -30], xsd: -28, zs: [-89.5, -87, -84.5], ys: [2.2, 5.2, 8.2, 11.2] },   // 鵝黃色房子 Tan2
    { zf: -81.5, xs: [-77, -74, -71], xsd: -68.5, zs: [-88.5, -86, -83.5], ys: [2.6, 5.6, 8.6, 11.6, 14.2] },     // 藍灰色圓頂房子 TowerBlue
  ];
  for (const h of houses) for (const y of h.ys) {
    for (const x of h.xs) add([x, y, h.zf + 0.06], 'z');
    for (const z of h.zs) add([h.xsd + 0.06, y, z], 'x');
  }
  // 城堡建築群最高的三座塔 (八角柱 B、C；菱形方塔 A)：每一面朝南/朝東西可見的牆面各開窗。tc=中心、rs=各段 [y 下限, 上限, 牆面到中心距離(邊心距)]、ys=窗列高度
  const quadN = (arr, cx, y, cz, th, off, w, h) => {
    const nx = Math.sin(th), nz = Math.cos(th), tx = Math.cos(th), tz = -Math.sin(th), px = cx + tx * off, pz = cz + tz * off;
    const P = (a, b) => [px + tx * a, y + b, pz + tz * a];
    const c = [P(-w, -h), P(w, -h), P(w, h), P(-w, h)];
    for (const i of [0, 1, 2, 0, 2, 3]) arr.push(...c[i]);
    return [nx, nz];
  };
  const towers = [
    { c: [5, -77], segs: [[0, 6.1, 3.14], [6.1, 12.2, 2.96]], ys: [2.0, 4.6, 8.2, 10.8], faces: [-67.5, -22.5, 22.5, 67.5], offs: [0] },          // B：八角塔
    { c: [-2.5, -90], segs: [[0, 6.5, 2.68], [6.5, 13, 2.49]], ys: [2.0, 4.6, 8.3, 11.0], faces: [-67.5, -22.5, 22.5, 67.5], offs: [0] },      // C：八角塔
    { c: [15, -95], segs: [[0, 14.5, 2.263]], ys: [2.5, 5.8, 9.1, 12.4], faces: [-45, 45, -135, 135], offs: [-1.0, 1.0] },                      // A：菱形方塔 (最高)
  ];
  for (const t of towers) for (const y of t.ys) {
    const ap = t.segs.find((g) => y >= g[0] && y <= g[1])[2] + 0.06;
    for (const fd of t.faces) {
      const th = fd * Math.PI / 180;
      for (const off of t.offs) {
        const cx = t.c[0] + Math.sin(th) * ap, cz = t.c[1] + Math.cos(th) * ap;
        const w = t.offs.length > 1 ? 0.45 : 0.5;
        quadN(dark, cx, y, cz, th, off, w + 0.1, 0.65); if (pick(k++)) quadN(lit, cx, y, cz, th, off, w, 0.55);
      }
    }
  }
  const grp = new THREE.Group(); grp.position.z = 15.2; root.add(grp);  // env_road 節點在 glb 裡有 z +15.2 的位移，窗戶座標沿用該節點的區域座標
  const mk = (arr, mat, night) => {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.visible = !night; grp.add(m); return m;
  };
  mk(dark, new THREE.MeshBasicMaterial({ color: 0x24313f, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), false);
  const l = mk(lit, new THREE.MeshBasicMaterial({ color: 0xffd58a, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), true);
  winGlowMeshes.push(l);
}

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
  clouds.forEach((c, i) => arr[i].set(c.x, c.z, c.rx, c.rz));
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
[[-1, 5.5, 2, 12], [-8, 5.5, -10, 32], [8, 5.5, -10, 32], [-1, 5.5, -22, 50]].forEach(([x, y, z, it]) => {
  const l = new THREE.PointLight(0xffd9a0, it, 26, 1.6); l.position.set(x, y, z); nightLamps.add(l);
});
nightLamps.visible = false;
scene.add(nightLamps);

export function setEnv(kind) {
  nightLamps.visible = kind === 'night';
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
      ms.forEach((m) => {
        if (m.name === 'GlassDark' || m.name === 'TowerBand') towerMeshes.push(o);
        if (m.name === 'GlassTeal' || m.name === 'GlassDark') { m.metalness = 0.5; m.roughness = 0.12; m.envMapIntensity = 1; }
      });
    }
  });
}

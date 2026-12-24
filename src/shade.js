// 陰影區域: 邏輯 (JS) 與畫面 (GLSL) 使用同一組公式，確保「看到的陰影 = 判定的陰影」。
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const CLOUD_N = 4;   // shader 陣列大小 (最多同時 4 朵；實際朵數依關卡，見 setCloudCount)
// 三朵雲基準速度相同、等間距 (92 m 循環 / 3 ≈ 30.7 m，0.612 m/s ≈ 50 秒一朵)；起點錯開，一開始警衛頭上沒有雲。
// 不死板：速度忽快忽慢 (位置擺動、約 ±0.15 m/s)，每繞一圈大小 (0.8~1.2 倍) 與 Z 軸位置 (±1.6 m) 都重新隨機，行進中 Z 位置還會緩慢飄移。
// x0 起點 (公尺)；z0 基準 Z；rx,rz 基準半徑；vx 基準速度(公尺/秒)；A,w,ph 速度擺動
const CLOUD_DEF = [
  { x0: -40.0, z0: 0.5, rx: 3.60, rz: 5.35, vx: 0.612, A: 1.2, w: 0.10, ph: 0.3 },
  { x0: -9.3, z0: -0.5, rx: 3.32, rz: 5.35, vx: 0.612, A: 1.0, w: 0.13, ph: 2.1 },
  { x0: 21.3, z0: 0.8, rx: 3.87, rz: 5.35, vx: 0.612, A: 1.2, w: 0.08, ph: 4.0 },
];
// 第三關：四朵雲 (92 m 循環 / 4 = 23 m 等間距)；雲比第六關略大 (x ×1.25、z ×1.1) 也略快 (0.734 m/s = 原 ×1.2，約 31 秒一朵)；起點 -32.3、-9.3、13.7、36.7，一開始警衛頭上同樣沒有雲。
const CLOUD_DEF4 = [
  { x0: -32.3, z0: 0.5, rx: 4.50, rz: 5.89, vx: 0.734, A: 1.2, w: 0.10, ph: 0.3 },
  { x0: -9.3, z0: -0.5, rx: 4.15, rz: 5.89, vx: 0.734, A: 1.0, w: 0.13, ph: 2.1 },
  { x0: 13.7, z0: 0.8, rx: 4.84, rz: 5.89, vx: 0.734, A: 1.2, w: 0.08, ph: 4.0 },
  { x0: 36.7, z0: -0.3, rx: 4.38, rz: 5.89, vx: 0.734, A: 1.1, w: 0.11, ph: 5.2 },
];
const mkClouds = (defs) => defs.map((c) => ({ ...c, x: c.x0, z: c.z0, rx0: c.rx, rz0: c.rz }));
export const clouds = mkClouds(CLOUD_DEF);
// 依關卡切換雲朵數量 (n=4：第三關；其餘 3 朵，第六關維持原樣)。就地改寫 clouds 陣列，其他模組持有的參照不變。
export function setCloudCount(n) {
  const next = mkClouds(n >= 4 ? CLOUD_DEF4 : CLOUD_DEF);
  clouds.length = 0; clouds.push(...next);
}
export const WRAP = 46;     // 雲影在 x∈[-46,46] 之間循環 (涵蓋左側校園深處)

// 每朵雲每一圈的固定亂數 (同一圈永遠相同)：0~1
const lapRand = (i, lap, k) => { const h = Math.sin((i + 1) * 127.1 + lap * 311.7 + k * 74.7) * 43758.5453; return h - Math.floor(h); };

export function updateClouds(t) {
  clouds.forEach((c, i) => {
    const u = c.x0 + c.vx * t + WRAP;                       // 基準位置 (未換圈)
    const xr = u + c.A * Math.sin(c.w * t + c.ph) - c.A * Math.sin(c.ph);   // 加上速度擺動 (t=0 時不偏移)
    c.x = ((xr % (2 * WRAP)) + 2 * WRAP) % (2 * WRAP) - WRAP;
    const lap = Math.floor(xr / (2 * WRAP));
    const k = 0.8 + 0.4 * lapRand(i, lap, 0);               // 這一圈的大小倍率
    c.rx = c.rx0 * k * (0.92 + 0.16 * lapRand(i, lap, 1));  // x、z 方向再各自稍有不同
    c.rz = c.rz0 * k * (0.92 + 0.16 * lapRand(i, lap, 2));
    c.z = c.z0 + (lapRand(i, lap, 3) - 0.5) * 3.2 + Math.sin(t * 0.05 + c.x0) * 1.0;
  });
}

export function staticShade(x, z) {
  const edgeR = 3.7 + 0.4 * Math.sin(0.6 * z + 0.8) + 0.2 * Math.sin(1.7 * z);
  const sr = sstep(-0.25, 0.25, x - edgeR);
  const edgeL = -3.5 + 0.5 * Math.cos(0.5 * z) + 0.2 * Math.sin(1.3 * z + 2.0);
  const sl = sstep(-0.25, 0.25, edgeL - x);
  return Math.max(sr, sl);
}

export function cloudShade(x, z) {
  let s = 0;
  for (const c of clouds) {
    const dx = (x - c.x) / c.rx, dz = (z - c.z) / c.rz;
    const d = dx * dx + dz * dz;
    s = Math.max(s, 1 - sstep(0.7, 1.0, d));
  }
  return s;
}

export const shade = { mode: 'none' }; // 'none' | 'static' | 'clouds'
export function shadeAt(x, z) {
  if (shade.mode === 'static') return staticShade(x, z);
  if (shade.mode === 'clouds') return cloudShade(x, z);
  return 0;
}

export const GLSL = /* glsl */ `
float sstep(float a, float b, float x){ float t = clamp((x-a)/(b-a),0.,1.); return t*t*(3.-2.*t); }
float staticShade(vec2 p){
  float x=p.x, z=p.y;
  float edgeR = 3.7 + 0.4*sin(0.6*z+0.8) + 0.2*sin(1.7*z);
  float sr = sstep(-0.25,0.25,x-edgeR);
  float edgeL = -3.5 + 0.5*cos(0.5*z) + 0.2*sin(1.3*z+2.0);
  float sl = sstep(-0.25,0.25,edgeL-x);
  return max(sr,sl);
}
uniform vec4 uCloud[${CLOUD_N}];
float cloudShade(vec2 p){
  float s=0.;
  for(int i=0;i<${CLOUD_N};i++){
    vec2 d = (p-uCloud[i].xy)/uCloud[i].zw;
    s=max(s,1.-sstep(0.7,1.0,dot(d,d)));
  }
  return s;
}
`;

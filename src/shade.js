// 陰影區域: 邏輯 (JS) 與畫面 (GLSL) 使用同一組公式，確保「看到的陰影 = 判定的陰影」。
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const CLOUD_N = 6;
// 六朵雲基準速度相同、等間距 (92 m 循環 / 6 ≈ 15.3 m，0.8 m/s ≈ 19 秒一朵)。
// 為了不死板：每朵雲的速度會緩慢忽快忽慢 (位置擺動 ±1.0~1.5 m、約 ±0.2 m/s)，每繞一圈大小也會重新隨機 (0.92~1.22 倍)。
// 擺動量有上限，所以雲影出現的間隔最長約 26 秒內。
// x0,z0 起點 (公尺)；rx,rz 基準半徑；vx 基準速度(公尺/秒)；A,w,ph 速度擺動
const CLOUD_DEF = [
  { x0: -38.33, z0: 0.5, rx: 4.7, rz: 6.8, vx: 0.8, A: 1.0, w: 0.1, ph: 0.3 },
  { x0: -23.00, z0: -0.5, rx: 4.3, rz: 7.0, vx: 0.8, A: 0.9, w: 0.13, ph: 2.1 },
  { x0: -7.67, z0: 0.8, rx: 5.0, rz: 7.0, vx: 0.8, A: 1.1, w: 0.08, ph: 4.0 },
  { x0: 7.67, z0: 0, rx: 4.3, rz: 6.8, vx: 0.8, A: 1.0, w: 0.12, ph: 5.2 },
  { x0: 23.00, z0: -0.3, rx: 4.7, rz: 7.0, vx: 0.8, A: 0.8, w: 0.09, ph: 1.2 },
  { x0: 38.33, z0: 0.3, rx: 4.5, rz: 6.8, vx: 0.8, A: 1.0, w: 0.11, ph: 3.3 },
];
export const clouds = CLOUD_DEF.map((c) => ({ ...c, x: c.x0, z: c.z0, rx0: c.rx, rz0: c.rz }));
export const WRAP = 46;     // 雲影在 x∈[-46,46] 之間循環 (涵蓋左側校園深處)

// 每朵雲每一圈的大小倍率 (固定亂數：同一圈永遠相同)
const lapScale = (i, lap) => { const h = Math.sin((i + 1) * 127.1 + lap * 311.7) * 43758.5453; return 0.92 + 0.3 * (h - Math.floor(h)); };

export function updateClouds(t) {
  clouds.forEach((c, i) => {
    const u = c.x0 + c.vx * t + WRAP;                       // 基準位置 (未換圈)
    const xr = u + c.A * Math.sin(c.w * t + c.ph) - c.A * Math.sin(c.ph);   // 加上速度擺動 (t=0 時不偏移)
    c.x = ((xr % (2 * WRAP)) + 2 * WRAP) % (2 * WRAP) - WRAP;
    const k = lapScale(i, Math.floor(xr / (2 * WRAP)));
    c.rx = c.rx0 * k;
    c.rz = c.rz0 * k;
    c.z = c.z0 + Math.sin(t * 0.05 + c.x0) * 0.8;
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

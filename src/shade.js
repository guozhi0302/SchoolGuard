// 陰影區域: 邏輯 (JS) 與畫面 (GLSL) 使用同一組公式，確保「看到的陰影 = 判定的陰影」。
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const CLOUD_N = 4;
// x0,z0 起點 (公尺)；rx,rz 半徑；vx,vz 速度(公尺/秒)
const CLOUD_DEF = [
  { x0: -26, z0: 2, rx: 6.5, rz: 5.0, vx: 0.85, vz: 0.05 },
  { x0: -5, z0: -7, rx: 5.0, rz: 4.0, vx: 0.75, vz: 0.12 },
  { x0: 14, z0: 7, rx: 7.5, rz: 5.5, vx: 0.95, vz: -0.08 },
  { x0: -16, z0: -13, rx: 4.5, rz: 3.5, vx: 0.8, vz: 0.1 },
];
export const clouds = CLOUD_DEF.map((c) => ({ ...c, x: c.x0, z: c.z0 }));
export const WRAP = 46;     // 雲影在 x∈[-46,46] 之間循環 (涵蓋左側校園深處)

export function updateClouds(t) {
  for (const c of clouds) {
    c.x = ((c.x0 + c.vx * t + WRAP) % (2 * WRAP) + 2 * WRAP) % (2 * WRAP) - WRAP;
    c.z = c.z0 + Math.sin(t * 0.05 + c.x0) * 1.5 + c.vz * 0;
  }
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

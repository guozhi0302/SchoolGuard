// 高架橋上偶爾駛過的列車 (純背景裝飾，無碰撞、不影響遊戲)。
//   電聯車：8 輛一組，造型參考台鐵 EMC700 (銀灰車身、藍/橘腰帶，兩端車頭)。
//   普悠瑪 (TEMU1000 傾斜式電聯車)：白色車身、紅色流線車鼻與紅色飾帶。
//   莒光號：E200 電力機車 (橘色、白色 V 形帶、黃黑斜紋) 牽引 7 輛橘色客車。
// 以材質合併成少數幾個 mesh，所以繪製成本很低。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

const COLS = { silver: '#c3c8cd', blue: '#1b3fae', orange: '#f0902a', white: '#eef0f2', dark: '#1a222b', roof: '#8c9196', lamp: '#fff4c8',
  chu: '#e2692a', cream: '#f2e3c4', yellow: '#f2c21b', black: '#15181c', pwhite: '#f3f4f6', pred: '#d1202a' };
const GAP = 0.45, Y0 = 0.45, W = 2.95, HW = W / 2;

function mk(buckets) {
  const g = new THREE.Group();
  for (const k of Object.keys(buckets)) {
    if (!buckets[k].length) continue;
    const lamp = k === 'lamp';
    const m = new THREE.Mesh(mergeGeometries(buckets[k]), new THREE.MeshStandardMaterial({ color: COLS[k], roughness: k === 'silver' ? 0.45 : 0.6, metalness: k === 'silver' ? 0.35 : 0.1, emissive: lamp ? COLS.lamp : '#000', emissiveIntensity: lamp ? 0.6 : 0 }));
    m.castShadow = false; m.receiveShadow = false;
    g.add(m);
  }
  g.visible = false;
  return g;
}
function boxer(buckets) {
  return (k, cx, cy, cz, sx, sy, sz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(cx, cy, cz); (buckets[k] ||= []).push(g); };
}

function makeEmu() {
  const N = 8, L = 19.6, LEN = N * L + (N - 1) * GAP, H = 3.15, b = {}, add = boxer(b);
  for (let i = 0; i < N; i++) {
    const cx = -LEN / 2 + L / 2 + i * (L + GAP);
    add('silver', cx, Y0 + H / 2, 0, L, H, W);
    add('roof', cx, Y0 + H + 0.12, 0, L - 1.2, 0.26, W * 0.62);
    add('dark', cx, 0.28, 0, L - 4, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('blue', cx, Y0 + 0.95, z, L, 0.62, 0.03);
      add('orange', cx, Y0 + 0.55, z, L, 0.12, 0.03);
      add('white', cx, Y0 + 0.40, z, L, 0.07, 0.03);
      for (let w = 0; w < 4; w++) {
        const wx = cx - L / 2 + 2.6 + w * 4.6;
        add('dark', wx, Y0 + 2.2, z, 1.6, 0.85, 0.03);
        add('dark', wx + 2.3, Y0 + 2.2, z, 1.6, 0.85, 0.03);
      }
    }
  }
  for (const ex of [-1, 1]) {
    const x = ex * (LEN / 2 + 0.02);
    add('blue', x, Y0 + 0.7, 0, 0.06, 1.4, W + 0.02);
    add('orange', x + ex * 0.01, Y0 + 1.15, 0, 0.07, 0.3, W * 0.92);
    add('dark', x + ex * 0.02, Y0 + 2.35, 0, 0.06, 1.0, W * 0.8);
    add('lamp', x + ex * 0.02, Y0 + 1.7, -0.55, 0.06, 0.28, 0.28);
    add('lamp', x + ex * 0.02, Y0 + 1.7, 0.55, 0.06, 0.28, 0.28);
  }
  const g = mk(b); g.userData.len = LEN; g.userData.dirless = true; return g;
}

function makeChukuang() {
  const NC = 7, LL = 15.6, LC = 21.0, H = 3.45, b = {}, add = boxer(b);
  const LEN = LL + NC * LC + NC * GAP;
  const xl = LEN / 2 - LL / 2;                       // 機車在 +x 端 (車頭朝 +x)
  // 機車
  add('chu', xl, Y0 + 1.95, 0, LL, 3.9, W);
  add('roof', xl, Y0 + 3.95, 0, LL - 3, 0.3, W * 0.7);
  add('black', xl, 0.28, 0, LL - 3, 0.5, W * 0.7);
  add('black', xl - 3.2, Y0 + 4.35, 0, 1.2, 0.5, 1.6);     // 集電弓座
  for (const sz of [-1, 1]) {
    const z = sz * (HW + 0.012);
    add('cream', xl, Y0 + 2.05, z, LL, 0.2, 0.03);           // 白色帶
    add('cream', xl + 2.6, Y0 + 1.55, z, 1.0, 1.1, 0.03);    // V 形帶 (簡化為斜向兩塊)
    add('cream', xl - 2.6, Y0 + 1.55, z, 1.0, 1.1, 0.03);
    add('dark', xl, Y0 + 2.9, z, LL - 6, 0.6, 0.03);          // 側面通風/窗
    add('yellow', xl + LL / 2 - 1.1, Y0 + 0.6, z, 2.2, 0.7, 0.03);
    add('black', xl + LL / 2 - 1.1, Y0 + 0.6, z, 0.5, 0.7, 0.035);
  }
  const fx = xl + LL / 2 + 0.02;                              // 前面
  add('dark', fx, Y0 + 2.9, 0, 0.06, 1.0, W * 0.82);
  add('yellow', fx + 0.01, Y0 + 0.65, 0, 0.07, 0.85, W);
  add('black', fx + 0.02, Y0 + 0.65, -0.7, 0.07, 0.85, 0.35);
  add('black', fx + 0.02, Y0 + 0.65, 0.7, 0.07, 0.85, 0.35);
  add('lamp', fx + 0.02, Y0 + 1.7, -0.9, 0.06, 0.26, 0.26);
  add('lamp', fx + 0.02, Y0 + 1.7, 0.9, 0.06, 0.26, 0.26);
  // 客車
  for (let i = 0; i < NC; i++) {
    const cx = xl - LL / 2 - GAP - LC / 2 - i * (LC + GAP);
    add('chu', cx, Y0 + H / 2, 0, LC, H, W);
    add('roof', cx, Y0 + H + 0.1, 0, LC - 1.0, 0.22, W * 0.7);
    add('black', cx, 0.28, 0, LC - 5, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('cream', cx, Y0 + 1.1, z, LC, 0.22, 0.03);
      for (let w = 0; w < 10; w++) add('dark', cx - LC / 2 + 1.5 + w * 1.85, Y0 + 2.2, z, 1.3, 0.85, 0.03);
    }
  }
  add('black', -LEN / 2 - 0.02, Y0 + 1.7, 0, 0.06, 3.3, W * 0.95);   // 尾端
  const g = mk(b); g.userData.len = LEN; g.userData.dirless = false; return g;
}

// 尖頭電聯車 (類似 EMU900/EMU3000 系列)：流線尖鼻車頭，藍色車頭＋黃色帶，銀灰車身配黃藍腰帶
function makePointed() {
  const N = 8, L = 19.8, NOSE = 2.6, LEN = N * L + (N - 1) * GAP + 2 * NOSE, H = 3.2, b = {}, add = boxer(b);
  const x0 = -LEN / 2 + NOSE;
  for (let i = 0; i < N; i++) {
    const cx = x0 + L / 2 + i * (L + GAP);
    add('silver', cx, Y0 + H / 2, 0, L, H, W);
    add('roof', cx, Y0 + H + 0.12, 0, L - 1.5, 0.24, W * 0.6);
    add('dark', cx, 0.28, 0, L - 4, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('yellow', cx, Y0 + 0.85, z, L, 0.28, 0.03);
      add('blue', cx, Y0 + 0.55, z, L, 0.28, 0.03);
      for (let w = 0; w < 5; w++) add('dark', cx - L / 2 + 2.0 + w * 3.7, Y0 + 2.2, z, 2.6, 0.9, 0.03);
    }
  }
  for (const ex of [-1, 1]) {
    // 尖鼻：方塊把前端面往中心縮 (上下收窄、左右收窄)
    const nose = (k, h, yc, taperY, taperZ) => {
      const g = new THREE.BoxGeometry(NOSE, h, W); g.translate(ex * (LEN / 2 - NOSE / 2), yc, 0);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        if (ex * (pos.getX(i) - ex * (LEN / 2 - NOSE / 2)) > 0) { pos.setZ(i, pos.getZ(i) * taperZ); pos.setY(i, yc + (pos.getY(i) - yc) * taperY + (1 - taperY) * (-h / 2) * 0.0); }
      }
      g.computeVertexNormals(); (b[k] ||= []).push(g);
    };
    nose('blue', H, Y0 + H / 2, 0.55, 0.45);
    add('yellow', ex * (LEN / 2 - NOSE * 0.45), Y0 + 1.1, 0, NOSE * 0.4, 0.22, W * 0.8);
    add('dark', ex * (LEN / 2 - 0.55), Y0 + 2.45, 0, 0.9, 0.8, W * 0.5);
    add('lamp', ex * (LEN / 2 - 0.05), Y0 + 1.25, -0.4, 0.1, 0.22, 0.22);
    add('lamp', ex * (LEN / 2 - 0.05), Y0 + 1.25, 0.4, 0.1, 0.22, 0.22);
  }
  const g = mk(b); g.userData.len = LEN; g.userData.dirless = true; return g;
}

// 普悠瑪 (TEMU1000 傾斜式電聯車)：白色車身、紅色腰帶與書法飾紋；紅色流線車鼻 (凸包做出向前下傾的擋風玻璃與下巴)
function makePuyuma() {
  const N = 8, L = 20.0, NOSE = 5.2, LEN = N * L + (N - 1) * GAP + 2 * NOSE, H = 3.25, b = {};
  const put = (k, g) => { (b[k] ||= []).push(g.index ? g.toNonIndexed() : g); };
  const add = (k, cx, cy, cz, sx, sy, sz, rz = 0) => { const g = new THREE.BoxGeometry(sx, sy, sz); if (rz) g.rotateZ(rz); g.translate(cx, cy, cz); put(k, g); };
  const x0 = -LEN / 2 + NOSE;
  for (let i = 0; i < N; i++) {
    const cx = x0 + L / 2 + i * (L + GAP);
    add('pwhite', cx, Y0 + H / 2, 0, L, H, W);
    add('roof', cx, Y0 + H + 0.1, 0, L - 1.4, 0.22, W * 0.62);
    add('dark', cx, 0.28, 0, L - 4, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('pred', cx, Y0 + 0.62, z, L, 0.34, 0.03);                       // 下緣紅帶
      for (let w = 0; w < 6; w++) add('dark', cx - L / 2 + 2.2 + w * 2.6, Y0 + 2.15, z, 1.9, 0.95, 0.03);   // 窗
      add('pred', cx - L / 2 + 5.2, Y0 + 1.25, z, 5.0, 0.32, 0.035, 0.32);  // 書法飾紋 (兩道斜向紅帶)
      add('pred', cx - L / 2 + 9.0, Y0 + 1.1, z, 3.2, 0.22, 0.035, -0.35);
      { const dx0 = cx + L / 2 - 1.4, dy0 = Y0 + 1.65, dw = 1.1, dh = 2.0, t = 0.05;   // 車門：細線框 + 小窗
        add('dark', dx0 - dw / 2, dy0, z, t, dh, 0.035); add('dark', dx0 + dw / 2, dy0, z, t, dh, 0.035);
        add('dark', dx0, dy0 + dh / 2, z, dw, t, 0.035); add('dark', dx0, dy0 - dh / 2, z, dw, t, 0.035);
        add('dark', dx0, dy0 + 0.1, z, 0.55, 0.65, 0.036); }
    }
  }
  // 車鼻：以 +x 端為基準建一份，另一端轉 180° 放置
  const nosePieces = [];
  const hull = (pts) => { const g = new ConvexGeometry(pts.map((q) => new THREE.Vector3(...q))); return g.index ? g.toNonIndexed() : g; };
  const bz = HW, tY = Y0 + H;
  nosePieces.push(['pwhite', hull([[0, Y0 + 0.12, -bz], [0, Y0 + 0.12, bz], [0, tY, -bz], [0, tY, bz],
    [NOSE - 1.9, Y0 + 2.78, -0.95], [NOSE - 1.9, Y0 + 2.78, 0.95], [NOSE - 0.45, Y0 + 1.45, -0.9], [NOSE - 0.45, Y0 + 1.45, 0.9],
    [NOSE, Y0 + 0.62, -0.72], [NOSE, Y0 + 0.62, 0.72], [NOSE - 0.9, Y0 + 0.15, -0.9], [NOSE - 0.9, Y0 + 0.15, 0.9]])]);   // 車鼻本體是白色
  // 沿斜面貼一塊板子 (p0→p1 為斜面上的線段，w 為寬，off 為外移量)
  const slab = (k, p0, p1, w, f0, f1, off, th) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy), a0 = Math.atan2(-dx / len, dy / len);
    const g = new THREE.BoxGeometry(th, len * (f1 - f0), w); g.rotateZ(a0);
    const m = (f0 + f1) / 2, nx = -dy / len, ny = dx / len;        // 朝外 (前上方) 的法線
    g.translate(p0[0] + dx * m + nx * off, p0[1] + dy * m + ny * off, 0); nosePieces.push([k, g]);
  };
  const T = [NOSE - 1.9, Y0 + 2.78], M = [NOSE - 0.45, Y0 + 1.45], F = [NOSE, Y0 + 0.62];
  slab('pred', T, M, 1.84, 0, 1, 0.025, 0.04);                       // 正面 (擋風玻璃周圍) 紅色
  slab('pred', M, F, 1.5, 0, 1, 0.025, 0.04);                        // 下半段鼻面紅色
  slab('dark', T, M, 1.66, 0.14, 0.52, 0.05, 0.04);                  // 擋風玻璃：橫向細長
  // 白色下巴 (車鼻下方的白色導流罩) 與大燈
  { const g = new THREE.BoxGeometry(1.1, 0.38, 1.25); g.translate(NOSE - 0.85, Y0 + 0.5, 0); nosePieces.push(['pwhite', g]); }
  for (const sz of [-1, 1]) { const g = new THREE.BoxGeometry(0.14, 0.24, 0.3); g.translate(NOSE - 0.18, Y0 + 1.12, sz * 0.6); nosePieces.push(['lamp', g]); }
  for (const ex of [-1, 1]) for (const [k, g0] of nosePieces) {
    const g = g0.clone(); if (ex < 0) g.rotateY(Math.PI);
    g.translate(ex * (LEN / 2 - NOSE), 0, 0); put(k, g);
  }
  for (const k of Object.keys(b)) b[k] = b[k].map((g) => { g.deleteAttribute('uv'); return g; });
  const g = mk(b); g.userData.len = LEN; g.userData.dirless = true; return g;
}

export function makeTrains() { return { emu: makeEmu(), chu: makeChukuang(), ptn: makePointed(), pyu: makePuyuma() }; }

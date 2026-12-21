// 高架橋上偶爾駛過的列車 (純背景裝飾，無碰撞、不影響遊戲)。
//   電聯車：8 輛一組，造型參考台鐵 EMC700 (銀灰車身、藍/橘腰帶，兩端車頭)。
//   普悠瑪 (TEMU1000 傾斜式電聯車)：白色車身、紅色流線車鼻與紅色飾帶。
//   莒光號：E200 電力機車 (橘色、白色 V 形帶、黃黑斜紋) 牽引 7 輛橘色客車。
// 以材質合併成少數幾個 mesh，所以繪製成本很低。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';

const COLS = { silver: '#c3c8cd', blue: '#1b3fae', orange: '#f0902a', white: '#eef0f2', dark: '#1a222b', roof: '#8c9196', lamp: '#fff4c8',
  chu: '#e2692a', cream: '#f2e3c4', yellow: '#f2c21b', black: '#15181c', win: '#1a222b', pwhite: '#f3f4f6', pred: '#d1202a' };
const GAP = 0.45, Y0 = 0.45, W = 2.95, HW = W / 2;

function mk(buckets) {
  const g = new THREE.Group();
  for (const k of Object.keys(buckets)) {
    if (!buckets[k].length) continue;
    const lamp = k === 'lamp';
    const m = new THREE.Mesh(mergeGeometries(buckets[k]), new THREE.MeshStandardMaterial({ color: COLS[k], roughness: k === 'silver' ? 0.45 : 0.6, metalness: k === 'silver' ? 0.35 : 0.1, emissive: lamp ? COLS.lamp : '#000', emissiveIntensity: lamp ? 0.6 : 0 }));
    m.castShadow = false; m.receiveShadow = false;
    if (k === 'win') g.userData.winMat = m.material;
    g.add(m);
  }
  g.visible = false;
  return g;
}
function boxer(buckets) {
  return (k, cx, cy, cz, sx, sy, sz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(cx, cy, cz); (buckets[k] ||= []).push(g); };
}

// 夜間燈光：每列車兩端各有「頭燈 (暖白光暈)」與「尾燈 (紅色光暈)」，由 main.js 依行進方向與日夜切換顯示
let GLOW_HEAD, GLOW_TAIL;
function glowTex(r, g, b) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${r},${g},${b},1)`); gr.addColorStop(0.3, `rgba(${r},${g},${b},.5)`); gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}
function addLights(g, LEN, yHead, yTail) {
  GLOW_HEAD ||= new THREE.SpriteMaterial({ map: glowTex(255, 240, 200), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 1 });
  GLOW_TAIL ||= new THREE.SpriteMaterial({ map: glowTex(255, 30, 20), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 1 });
  const ends = { 1: { head: [], tail: [] }, '-1': { head: [], tail: [] } };
  for (const e of [1, -1]) for (const sz of [-1, 1]) {
    const h = new THREE.Sprite(GLOW_HEAD); h.scale.set(3.4, 3.4, 1); h.position.set(e * (LEN / 2 + 0.25), Y0 + yHead, sz * 0.7); h.visible = false; g.add(h); ends[e].head.push(h);
    const t = new THREE.Sprite(GLOW_TAIL); t.scale.set(2.3, 2.3, 1); t.position.set(e * (LEN / 2 + 0.25), Y0 + yTail, sz * 0.95); t.visible = false; g.add(t); ends[e].tail.push(t);
  }
  g.userData.ends = ends;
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
        add('win', wx, Y0 + 2.2, z, 1.6, 0.85, 0.03);
        add('win', wx + 2.3, Y0 + 2.2, z, 1.6, 0.85, 0.03);
      }
    }
  }
  for (const ex of [-1, 1]) {
    const x = ex * (LEN / 2 + 0.02);
    add('blue', x, Y0 + 0.7, 0, 0.06, 1.4, W + 0.02);
    add('orange', x + ex * 0.01, Y0 + 1.15, 0, 0.07, 0.3, W * 0.92);
    add('win', x + ex * 0.02, Y0 + 2.35, 0, 0.06, 1.0, W * 0.8);
    add('lamp', x + ex * 0.02, Y0 + 1.7, -0.55, 0.06, 0.28, 0.28);
    add('lamp', x + ex * 0.02, Y0 + 1.7, 0.55, 0.06, 0.28, 0.28);
  }
  const g = mk(b); addLights(g, LEN, 1.7, 1.7); g.userData.len = LEN; g.userData.dirless = true; return g;
}

function makeChukuang() {
  const NC = 7, LL = 15.6, LC = 21.0, H = 3.45, b = {}, add = boxer(b);
  const LEN = LL + NC * LC + NC * GAP;
  const xl = LEN / 2 - LL / 2;                       // 機車在 +x 端 (車頭朝 +x)
  const HL = 3.9, SPL = 2.2;                         // 機車高度、橘/米色分界高度 (下半橘色、上半米色)
  // 機車：下半橘、上半米
  add('chu', xl, Y0 + SPL / 2, 0, LL, SPL, W);
  add('cream', xl, Y0 + SPL + (HL - SPL) / 2, 0, LL, HL - SPL, W);
  add('roof', xl, Y0 + HL + 0.05, 0, LL - 3, 0.3, W * 0.7);
  add('black', xl, 0.28, 0, LL - 3, 0.5, W * 0.7);
  add('black', xl - 3.2, Y0 + 4.35, 0, 1.2, 0.5, 1.6);     // 集電弓座
  for (const sz of [-1, 1]) {
    const z = sz * (HW + 0.012);
    add('chu', xl - 1.0, Y0 + 3.0, z, LL - 4.0, 0.07, 0.03);             // 米色段上的橘色細飾線
    add('chu', xl - 1.0, Y0 + 2.75, z, LL - 4.0, 0.05, 0.03);
    add('win', xl + LL / 2 - 1.7, Y0 + 3.0, z, 1.0, 0.85, 0.03);         // 駕駛室側窗
    add('dark', xl - 2.5, Y0 + 1.2, z, 2.2, 0.9, 0.03);                   // 散熱百葉
    add('dark', xl + 1.2, Y0 + 1.2, z, 2.2, 0.9, 0.03);
    add('yellow', xl + LL / 2 - 1.1, Y0 + 0.6, z, 2.2, 0.7, 0.03);
    add('black', xl + LL / 2 - 1.1, Y0 + 0.6, z, 0.5, 0.7, 0.035);
  }
  // 前面：上方兩個小窗 + 大燈、鼻部的米色 V 形線、黃黑斜紋護欄
  const fx = xl + LL / 2 + 0.02;
  for (const sz of [-1, 1]) {
    add('win', fx, Y0 + 3.05, sz * 0.7, 0.06, 0.6, 1.1);                 // 兩個小窗 (橫長)
    add('lamp', fx + 0.02, Y0 + 3.72, sz * 0.17, 0.06, 0.16, 0.16);       // 上方雙頭燈
    add('lamp', fx + 0.02, Y0 + 3.45, sz * 1.25, 0.06, 0.14, 0.14);       // 兩側小燈
  }
  {  // V 形線：兩條斜條從鼻部上緣兩側向中央下收
    const dz = 1.3, dy = 0.8, len = Math.hypot(dz, dy), ph = Math.atan2(dy, dz);
    for (const sz of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.05, 0.3, len + 0.1); g.rotateX(-sz * ph);
      g.translate(fx + 0.015, Y0 + 1.5 + dy / 2 + 0.2, sz * dz / 2); (b.cream ||= []).push(g);
    }
  }
  add('yellow', fx + 0.01, Y0 + 0.65, 0, 0.07, 0.85, W);
  for (let k = -3; k <= 3; k++) add('black', fx + 0.02, Y0 + 0.65, k * 0.4, 0.07, 0.85, 0.2);   // 黑色斜紋 (簡化為豎條)
  // 客車：下半橘、上半米
  for (let i = 0; i < NC; i++) {
    const cx = xl - LL / 2 - GAP - LC / 2 - i * (LC + GAP), SC = 1.65;
    add('chu', cx, Y0 + SC / 2, 0, LC, SC, W);
    add('cream', cx, Y0 + SC + (H - SC) / 2, 0, LC, H - SC, W);
    add('roof', cx, Y0 + H + 0.1, 0, LC - 1.0, 0.22, W * 0.7);
    add('black', cx, 0.28, 0, LC - 5, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('chu', cx, Y0 + 1.75, z, LC, 0.07, 0.03);                        // 米色段下緣的橘色細線
      for (let w = 0; w < 10; w++) add('win', cx - LC / 2 + 1.5 + w * 1.85, Y0 + 2.45, z, 1.3, 0.85, 0.03);
    }
  }
  {  // 尾端：同車身塗裝 (下橘上米) + 貫通門 (細線框、小窗、門把)；兩側各一道黑色風擋
    const ex = -LEN / 2 - 0.02, SC = 1.65;
    add('chu', ex, Y0 + SC / 2, 0, 0.06, SC, W);
    add('cream', ex, Y0 + SC + (H - SC) / 2, 0, 0.06, H - SC, W);
    const fx = ex - 0.035, dw = 1.15, dh = 2.15, dy0 = Y0 + 0.6 + dh / 2, t = 0.07;
    add('black', fx, dy0, -dw / 2, 0.03, dh, t); add('black', fx, dy0, dw / 2, 0.03, dh, t);
    add('black', fx, dy0 + dh / 2, 0, 0.03, t, dw); add('black', fx, dy0 - dh / 2, 0, 0.03, t, dw);
    add('black', fx, dy0 + 0.5, 0, 0.035, 0.7, 0.5);                       // 門上小窗
    add('black', fx, dy0 - 0.1, 0.38, 0.035, 0.18, 0.1);                   // 門把
    for (const sz of [-1, 1]) add('black', fx, Y0 + 1.9, sz * 1.0, 0.03, 2.6, 0.06);   // 風擋邊框
  }
  const g = mk(b); addLights(g, LEN, 3.6, 1.9); g.userData.len = LEN; g.userData.dirless = false; return g;
}

// 尖頭電聯車 (EMU800 系列)：銀灰車身、上緣黃色細線、下緣黃/藍腰帶；車頭為藍色上臉 (橫長擋風玻璃、上排三燈、下排四圓燈)、
//   黃色弧形飾帶包住臉頰、下方是向前凸出的銀色下巴 (兩側散熱孔、中間接縫)
function makePointed() {
  const N = 8, L = 19.8, NOSE = 4.2, LEN = N * L + (N - 1) * GAP + 2 * NOSE, H = 3.2, b = {};
  const put = (k, g) => { (b[k] ||= []).push(g.index ? g.toNonIndexed() : g); };
  const add = (k, cx, cy, cz, sx, sy, sz) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.translate(cx, cy, cz); put(k, g); };
  const x0 = -LEN / 2 + NOSE;
  for (let i = 0; i < N; i++) {
    const cx = x0 + L / 2 + i * (L + GAP);
    add('silver', cx, Y0 + H / 2, 0, L, H, W);
    add('roof', cx, Y0 + H + 0.12, 0, L - 1.5, 0.24, W * 0.6);
    add('dark', cx, 0.28, 0, L - 4, 0.5, W * 0.7);
    for (const sz of [-1, 1]) {
      const z = sz * (HW + 0.012);
      add('yellow', cx, Y0 + H - 0.28, z, L, 0.13, 0.03);                 // 上緣黃線
      add('yellow', cx, Y0 + 1.12, z, L, 0.2, 0.03);                      // 下緣黃帶
      add('blue', cx, Y0 + 0.88, z, L, 0.14, 0.03);                       // 下緣藍帶
      for (const dxo of [-7.4, -2.5, 2.5, 7.4]) {                         // 四組雙開門：細線框 + 中縫 + 兩片小窗
        const dx0 = cx + dxo, dy0 = Y0 + 1.75, dw = 1.3, dh = 2.15, t = 0.05;
        add('dark', dx0 - dw / 2, dy0, z, t, dh, 0.035); add('dark', dx0 + dw / 2, dy0, z, t, dh, 0.035);
        add('dark', dx0, dy0 + dh / 2, z, dw, t, 0.035); add('dark', dx0, dy0 - dh / 2, z, dw, t, 0.035);
        add('dark', dx0, dy0, z, t, dh, 0.035);
        for (const q of [-1, 1]) add('dark', dx0 + q * 0.3, dy0 + 0.55, z, 0.3, 0.65, 0.04);
      }
      for (const wxo of [-4.95, 0, 4.95]) add('win', cx + wxo, Y0 + 2.2, z, 1.9, 0.85, 0.03);   // 門與門之間的窗
    }
  }
  // 車頭：以 +x 端為基準建一份，另一端轉 180° 放置
  const pieces = [];
  const hull = (pts) => { const g = new ConvexGeometry(pts.map((q) => new THREE.Vector3(...q))); return g.index ? g.toNonIndexed() : g; };
  const bz = HW, tY = Y0 + H;
  const T = [NOSE - 1.7, Y0 + 3.05], M = [NOSE - 0.35, Y0 + 1.35], F = [NOSE, Y0 + 0.9];     // 上臉斜面 T→M，下巴 M→F
  pieces.push(['silver', hull([[0, Y0 + 0.12, -bz], [0, Y0 + 0.12, bz], [0, tY, -bz], [0, tY, bz],
    [T[0], T[1], -1.3], [T[0], T[1], 1.3], [M[0], M[1], -1.3], [M[0], M[1], 1.3],
    [F[0], F[1], -1.0], [F[0], F[1], 1.0], [NOSE - 0.05, Y0 + 0.5, -0.95], [NOSE - 0.05, Y0 + 0.5, 0.95],
    [NOSE - 0.9, Y0 + 0.12, -0.92], [NOSE - 0.9, Y0 + 0.12, 0.92]])]);
  // 沿斜面貼板 (p0→p1 為斜面線段；f0~f1 為沿線範圍；zc 為橫向中心；w 為寬；off 為外移量)
  const slab = (k, p0, p1, w, f0, f1, off, th, zc = 0) => {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], len = Math.hypot(dx, dy), a0 = Math.atan2(-dx / len, dy / len);
    const g = new THREE.BoxGeometry(th, len * (f1 - f0), w); g.rotateZ(a0);
    const m = (f0 + f1) / 2, nx = -dy / len, ny = dx / len;
    g.translate(p0[0] + dx * m + nx * off, p0[1] + dy * m + ny * off, zc); pieces.push([k, g]);
  };
  slab('yellow', T, M, 2.52, 0.10, 1.0, 0.02, 0.04);                      // 黃色弧形飾帶 (臉頰與下緣)
  slab('blue', T, M, 2.2, 0.0, 0.80, 0.035, 0.04);                       // 藍色上臉
  slab('win', T, M, 1.95, 0.20, 0.55, 0.06, 0.04);                       // 橫長擋風玻璃
  slab('dark', T, M, 0.04, 0.20, 0.55, 0.07, 0.03);                       // 玻璃中柱
  for (const zc of [-0.85, 0.85]) slab('lamp', T, M, 0.4, 0.03, 0.14, 0.06, 0.04, zc);   // 上排兩個頭燈
  slab('dark', T, M, 0.7, 0.03, 0.14, 0.06, 0.04, 0);                     // 上排中間：車次顯示
  for (const zc of [-1.0, -0.52, 0.52, 1.0]) slab('lamp', T, M, 0.3, 0.64, 0.80, 0.06, 0.04, zc);   // 下排四個圓燈
  slab('dark', T, M, 0.03, 0.0, 1.0, 0.045, 0.03, 0);                     // (保留) 臉部中縫
  slab('dark', M, F, 0.03, 0.0, 1.0, 0.025, 0.03, 0);                     // 下巴中縫
  for (const zc of [-0.6, 0.6]) slab('dark', M, F, 0.4, 0.45, 0.62, 0.03, 0.03, zc);     // 下巴兩側散熱孔
  for (const ex of [-1, 1]) for (const [k, g0] of pieces) {
    const g = g0.clone(); if (ex < 0) g.rotateY(Math.PI);
    g.translate(ex * (LEN / 2 - NOSE), 0, 0); put(k, g);
  }
  for (const k of Object.keys(b)) b[k] = b[k].map((g) => { g.deleteAttribute('uv'); return g; });
  const g = mk(b); addLights(g, LEN, 2.8, 1.7); g.userData.len = LEN; g.userData.dirless = true; return g;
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
      for (let w = 0; w < 6; w++) add('win', cx - L / 2 + 2.2 + w * 2.6, Y0 + 2.15, z, 1.9, 0.95, 0.03);   // 窗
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
  slab('win', T, M, 1.66, 0.14, 0.52, 0.05, 0.04);                  // 擋風玻璃：橫向細長
  // 白色下巴 (車鼻下方的白色導流罩) 與大燈
  { const g = new THREE.BoxGeometry(1.1, 0.38, 1.25); g.translate(NOSE - 0.85, Y0 + 0.5, 0); nosePieces.push(['pwhite', g]); }
  for (const sz of [-1, 1]) { const g = new THREE.BoxGeometry(0.14, 0.24, 0.3); g.translate(NOSE - 0.18, Y0 + 1.12, sz * 0.6); nosePieces.push(['lamp', g]); }
  for (const ex of [-1, 1]) for (const [k, g0] of nosePieces) {
    const g = g0.clone(); if (ex < 0) g.rotateY(Math.PI);
    g.translate(ex * (LEN / 2 - NOSE), 0, 0); put(k, g);
  }
  for (const k of Object.keys(b)) b[k] = b[k].map((g) => { g.deleteAttribute('uv'); return g; });
  const g = mk(b); addLights(g, LEN, 1.3, 1.6); g.userData.len = LEN; g.userData.dirless = true; return g;
}

export function makeTrains() { return { emu: makeEmu(), chu: makeChukuang(), ptn: makePointed(), pyu: makePuyuma() }; }

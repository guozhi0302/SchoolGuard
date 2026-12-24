import ROUTE from './route.json';

// 車輛行駛路徑 (遊戲座標)，共兩條進場路線，之後合流走同一條校園內路線：
//   路線 0：馬路上由左往右行駛 (+x) → 在校門口「右轉」進入校門
//   路線 1：馬路上由右往左行駛 (-x) → 在校門口「左轉」進入校門
//   合流後：沿校門車道向 +z (朝鏡頭) → 過了直線段後依 route.json 向畫面左下方彎出。
// 以弧長 s 參數化；兩條路線的 s 在校門口對齊 (S_ARC1)，所以排隊邏輯只看 s 即可。
// yaw 定義：車頭方向 = (sin yaw, cos yaw)；three.js 的 rotation.y 直接使用。
export const GATE_Z = -17;          // 路線在此與校園路線 (route.json) 銜接 (車輛過了路緣 z=-22 後才轉完彎)
export const LANE_W = 3.2;                                   // 每線道寬 (m)
export const LANE_Z = [-22 - LANE_W * 0.5, -22 - LANE_W * 1.5, -22 - LANE_W * 2.5, -22 - LANE_W * 3.5];   // 四條線道中心 z：近側外/內 (往 +x)、遠側內/外 (往 -x) = -23.6/-26.8/-30.0/-33.2
export const STREET_Z = [LANE_Z[0], LANE_Z[2]];   // 兩個方向在馬路上的行車線 z (路線0 往 +x、路線1 往 -x)
export const TURN_END_Z = -14;      // 右轉進場的轉彎在 z=-14 才轉完 (轉彎長度拉長 → 曲率更小)；左轉進場在 GATE_Z 轉完後直行到這裡，兩條路線以 z=-14 對齊 s
export const R_TURN = [Math.abs(STREET_Z[0] - TURN_END_Z), Math.abs(STREET_Z[1] - GATE_Z)];   // 路線0 走近側外線道 (右轉半徑 6.5)、路線1 走遠側內線道 (左轉半徑 12)；每線道約 2.5 m：近側 -23.5/-26.0、遠側 -29.0/-31.5，雙黃線 z=-27.5
// 左轉弧為橢圓：在路口內 (過了斑馬線後) 才開始轉，不在雙黃線外就切過去
export const AX_IN_LEFT = 9.5;      // 進校門左轉：從 x=9.5 開始轉 (原右斑馬線 x=10~13 已移除，保留此轉彎起點)
export const AX_IN_RIGHT = 11.2;    // 進校門右轉：車輛中心一過斑馬線路口側邊緣 (x=-11.1) 就開始轉
export const AX_OUT_LEFT = 13;      // 出校門左轉：轉到 x=EXIT_X-13≈-9.9 結束 (不壓到左斑馬線 x=-14.1~-11.1)
export const START_X = 70;          // 出生點 |x|：交通迷的高處鏡頭看得到 x=±42，所以放到 70 (鄰宅庭園東緣)；其他關卡從 s=START_SHIFT 起算，等同原本 x=±42
export const START_SHIFT = START_X - 42;


/** 曲率連續的右轉曲線：自 (0,0) 朝 +x 出發，轉到朝 +z，終點 (dx, dz)；偏轉角 ψ(u)=π/2·S(u^p)，S 為 smoothstep，
 *  以二分法找 p 使水平/縱向跨距比 = dx/dz。回傳 u=1/n..1 的點 {x,z,yaw}。 */
export function smoothTurn(dx, dz, n) {
  const prof = (p, m) => { let X = 0, Z = 0; for (let i = 0; i < m; i++) { const u = (i + 0.5) / m, t = Math.pow(u, p), f = t * t * (3 - 2 * t), ph = Math.PI / 2 * f; X += Math.cos(ph); Z += Math.sin(ph); } return [X / m, Z / m]; };
  let lo = 0.2, hi = 4;
  for (let k = 0; k < 50; k++) { const mid = (lo + hi) / 2, [X, Z] = prof(mid, 400); if (X / Z < dx / dz) lo = mid; else hi = mid; }
  const p = (lo + hi) / 2, Z1 = prof(p, 400)[1], Ls = dz / Z1, out = [];
  let x = 0, z = 0;
  for (let i = 1; i <= n; i++) {
    const um = (i - 0.5) / n, t = Math.pow(um, p), f = t * t * (3 - 2 * t), ph = Math.PI / 2 * f, ds = Ls / n;
    x += Math.cos(ph) * ds; z += Math.sin(ph) * ds;
    const tu = Math.pow(i / n, p), fu = tu * tu * (3 - 2 * tu);
    out.push({ x, z, yaw: Math.PI / 2 - Math.PI / 2 * fu });
  }
  return out;
}

function build() {
  const raws = [];
  for (let r = 0; r < 2; r++) {
    const pts = []; let acc = 0, sArc0 = 0, sArc1 = 0;
    const push = (x, z, yaw) => {
      if (pts.length) { const p = pts[pts.length - 1]; acc += Math.hypot(x - p.x, z - p.z); }
      pts.push({ x, z, yaw, s: acc });
    };
    const R = R_TURN[r], n = 36;
    if (r === 0) {   // 往 +x，右轉：圓心 (-R, GATE_Z)
      const ax = AX_IN_RIGHT;   // 橢圓弧：提早開始轉彎、弧度和緩，不是接近直角
      for (let x = -START_X; x < -ax; x += 0.5) push(x, STREET_Z[0], Math.PI / 2);
      sArc0 = acc;
      // 曲率連續的轉彎 (起迄點曲率皆為 0，不會有「直角」感)：自 (-ax, 車道中心) 轉到 (0, TURN_END_Z) 朝 +z
      const cv = smoothTurn(ax, R, 120);
      push(-ax, STREET_Z[0], Math.PI / 2);
      for (const q of cv) push(-ax + q.x, STREET_Z[0] + q.z, q.yaw);
    } else {         // 往 -x，左轉：圓心 (R, GATE_Z)
      const ax = AX_IN_LEFT;
      for (let x = START_X; x > ax; x -= 0.5) push(x, STREET_Z[1], -Math.PI / 2);
      sArc0 = acc;
      for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; push(ax - ax * Math.sin(a), GATE_Z - R * Math.cos(a), Math.atan2(-ax * Math.cos(a), R * Math.sin(a))); }
    }
    sArc1 = acc;
    raws.push({ pts, sArc0, sArc1, push, getAcc: () => acc });
  }
  // 共同的校園內路線 (route.json)：從校門口 (0,-17) 直行後向左下彎，最後沿末端方向駛出 (路線 0 的右轉彎已在 z=TURN_END_Z 轉完，只接其後的點)
  const sAt = [];
  for (const q of raws) {
    let acc = q.pts[q.pts.length - 1].s;
    const zEnd = q === raws[0] ? TURN_END_Z : -1e9;
    const add = (x, z, yaw) => { const p = q.pts[q.pts.length - 1]; acc += Math.hypot(x - p.x, z - p.z); q.pts.push({ x, z, yaw, s: acc }); };
    let sMark = q === raws[0] ? acc : null;
    for (let i = 1; i < ROUTE.pts.length; i++) {
      const [x, z] = ROUTE.pts[i], [px, pz] = ROUTE.pts[i - 1];
      if (z <= zEnd + 1e-6) continue;
      add(x, z, Math.atan2(x - px, z - pz));
      if (sMark === null && z >= TURN_END_Z - 1e-6) sMark = acc;
    }
    const last = q.pts[q.pts.length - 1];
    for (let d = 0.5; d <= 40; d += 0.5) add(last.x + Math.sin(last.yaw) * d, last.z + Math.cos(last.yaw) * d, last.yaw);
    q.end = acc; sAt.push(sMark);
  }
  // 兩條路線在 z=TURN_END_Z 對齊 s (= 「校門口」S_ARC1)：整體平移 s
  const G = Math.max(sAt[0], sAt[1]);
  const routes = raws.map((q, i) => {
    const shift = G - sAt[i];
    q.pts.forEach((p) => { p.s += shift; });
    q.end += shift;
    return { pts: q.pts, sArc0: q.sArc0 + shift, sArc1: G, push: q.push, getAcc: q.getAcc, shift, end: q.end };
  });
  return { routes, G };
}
const { routes, G } = build();

// ---- 出校門路線 (第五關)：沿校園路反向行駛，走在校門車道右側 (x≈+EXIT_X)，到校門口後右轉或左轉駛入馬路
//   路線 2：右轉 → 馬路上往 +x (近側車道)；路線 3：左轉 → 馬路上往 -x (遠側車道)
export const EXIT_X = 3.1;
function buildExits() {
  const base = ROUTE.pts.map((p) => [p[0], p[1]]);   // 校門口 → 校園深處 (含末端延伸)
  { const [lx, lz] = base[base.length - 1], [px, pz] = base[base.length - 2], yaw = Math.atan2(lx - px, lz - pz);
    for (let d = 0.5; d <= 40; d += 0.5) base.push([lx + Math.sin(yaw) * d, lz + Math.cos(yaw) * d]); }
  const rev = base.slice().reverse();
  const lane = rev.map((p, i) => {          // 沿行進方向偏到右側 (行進方向 -z 時 = +x)
    const a = rev[Math.max(0, i - 1)], b = rev[Math.min(rev.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz);
    return [p[0] - EXIT_X * (dz / L), p[1] + EXIT_X * (dx / L), Math.atan2(dx, dz)];
  });
  const outs = [];
  for (const variant of [0, 1]) {
    const pts = []; let acc = 0, yawPrev = null;
    const add = (x, z, yaw) => {
      if (yawPrev !== null) { while (yaw - yawPrev > Math.PI) yaw -= 2 * Math.PI; while (yaw - yawPrev < -Math.PI) yaw += 2 * Math.PI; }
      yawPrev = yaw;
      if (pts.length) { const q = pts[pts.length - 1]; acc += Math.hypot(x - q.x, z - q.z); }
      pts.push({ x, z, yaw, s: acc });
    };
    for (const q of lane) add(q[0], q[1], q[2]);
    const sGate = acc;                      // 校門口 (x=EXIT_X, z=GATE_Z)
    const R = Math.abs(STREET_Z[variant] - GATE_Z), n = 36;
    for (let i = 1; i <= n; i++) {
      const a = (i / n) * Math.PI / 2;
      if (variant === 0) add(EXIT_X + R - R * Math.cos(a), GATE_Z - R * Math.sin(a), Math.PI - a);
      else add(EXIT_X - AX_OUT_LEFT + AX_OUT_LEFT * Math.cos(a), GATE_Z - R * Math.sin(a), Math.atan2(-AX_OUT_LEFT * Math.sin(a), -R * Math.cos(a)));
    }
    const sArcEnd = acc, last = pts[pts.length - 1];
    for (let d = 0.5; d <= (variant === 1 ? 63.5 : 81); d += 0.5) add(last.x + Math.sin(last.yaw) * d, last.z + Math.cos(last.yaw) * d, last.yaw);   // 往 -x 的消失點再外移 3 m
    outs.push({ pts, sGate, sArcEnd, end: acc });
  }
  return outs;
}
const exits = buildExits();
export const EXIT_ROUTES = [2, 3];

// ---- 誠愛樓一樓車道入口 (交通迷)：雙向，進入靠右 (+z 側車道 z=Z_ENT)、出來靠左 (-z 側車道 z=Z_EXT)
//   路線 6/7：進場路線 0/1 經過警衛亭後，在 z≈Z_DIV 向左轉，橫越出校車道，駛入入口 (x=6 的牆面，車輛在牆後消失)
//   路線 4/5：從入口駛出 (出校路線 2/3 的變體)，右轉併入出校車道，再從警衛亭離開校園；s 與路線 2/3 在校門口對齊
export const Z_DIV = -3.3, Z_ENT = 1.0, Z_EXT = -2.0, X_WALL = 6.0, BLD_IN_OFF = -2.6;   // 車道出入口整體往北 (+z) 移 1.6 m (2 格地磚)
const R_X = 3.0, Z_MERGE = -5.0;
const unwrapAdd = (pts, st, x, z, yaw) => {
  if (st.yawPrev !== null) { while (yaw - st.yawPrev > Math.PI) yaw -= 2 * Math.PI; while (yaw - st.yawPrev < -Math.PI) yaw += 2 * Math.PI; }
  st.yawPrev = yaw;
  if (pts.length) { const q = pts[pts.length - 1]; st.acc += Math.hypot(x - q.x, z - q.z); }
  pts.push({ x, z, yaw, s: st.acc });
};
function buildBldExit(variant) {
  const e = exits[variant];
  const lanePts = e.pts.filter((p) => p.s <= e.sGate + 1e-9), rest = e.pts.filter((p) => p.s > e.sGate + 1e-9);
  const pts = [], st = { acc: 0, yawPrev: null };
  const xs = EXIT_X + R_X;
  for (let x = 14; x > xs + 1e-6; x -= 0.5) unwrapAdd(pts, st, x, Z_EXT, -Math.PI / 2);
  const sArcStart = st.acc;
  const n = 18;
  for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI / 2; unwrapAdd(pts, st, xs - R_X * Math.sin(a), Z_MERGE + R_X * Math.cos(a), Math.atan2(-Math.cos(a), -Math.sin(a))); }
  const sMerge = st.acc;
  let sGateB = 0;
  for (const q of lanePts) if (q.z < Z_MERGE - 0.3) { unwrapAdd(pts, st, q.x, q.z, q.yaw); sGateB = st.acc; }
  for (const q of rest) unwrapAdd(pts, st, q.x, q.z, q.yaw);
  const shift = e.sGate - sGateB;
  pts.forEach((p) => { p.s += shift; });
  return { pts, sGate: e.sGate, sArcEnd: e.sArcEnd, end: e.end, sMergeHold: sArcStart + shift - 0.3, sMerge: sMerge + shift, s0: pts[0].s };
}
const exitsB = [buildBldExit(0), buildBldExit(1)];
function buildBldIn(r) {
  const base = routes[r];
  const iDiv = base.pts.findIndex((p) => p.s >= G && p.z >= Z_DIV);
  const pts = base.pts.slice(0, iDiv + 1).map((p) => ({ ...p }));
  const P = pts[pts.length - 1], y0 = P.yaw;
  // 車輛在進場車道上本來就帶有側移 (BLD_IN_OFF)：在分歧點把這個側移直接寫進路徑 (長度 0.0005 m 的過渡)，
  // 轉成路徑座標時才不會出現 2.6 m 的橫向跳動
  const Q = { x: P.x + BLD_IN_OFF * Math.cos(y0), z: P.z - BLD_IN_OFF * Math.sin(y0), yaw: y0, s: P.s + 0.0005 };
  pts.push(Q);
  const st = { acc: Q.s, yawPrev: y0 };
  const px = Q.x;
  const R = (Z_ENT - Q.z) / (1 - Math.sin(y0));
  const cx = px + R * Math.cos(y0), cz = Q.z - R * Math.sin(y0);
  const n = 28, tsum = Math.PI / 2 - y0;
  let sCross = null, last = null;
  for (let i = 1; i <= n; i++) { const t = (i / n) * tsum, y = y0 + t; unwrapAdd(pts, st, cx - R * Math.cos(y), cz + R * Math.sin(y), y); }
  last = pts[pts.length - 1];
  for (let x = last.x + 0.5; x <= 16; x += 0.5) { unwrapAdd(pts, st, x, last.z, Math.PI / 2); if (sCross === null && x >= 4.6) sCross = st.acc; }
  return { pts, sArc0: base.sArc0, sArc1: G, end: st.acc, sDiv: P.s, sCross, arcEnd: { x: last.x, z: last.z } };
}
const inB = [buildBldIn(0), buildBldIn(1)];
routes.push(exits[0], exits[1], exitsB[0], exitsB[1], inB[0], inB[1]);
export const BLD_IN = { sDiv: inB[0].sDiv, sCross: inB[0].sCross };
export const EXIT_INFO = [exits[0], exits[1], exitsB[0], exitsB[1]].map((e) => ({ sGate: e.sGate, sArcEnd: e.sArcEnd, end: e.end, sMergeHold: e.sMergeHold, sMerge: e.sMerge, s0: e.pts[0].s }));
export const ROUTE_END = routes.map((q) => q.end);
// 出校車道上，與「進入誠愛樓」左轉路線交叉的位置 (弧長)：進場車等這一段沒車才轉；出校車在 hold 點等進場車先過
export const EXIT_BUSY = (() => {
  const E = inB[0].arcEnd; let best = 1e9, sx = 0;
  for (const p of exits[0].pts) { if (p.s > exits[0].sGate) break; const d = Math.hypot(p.x - 0.2 - E.x, p.z - E.z); if (d < best) { best = d; sx = p.s; } }
  return { s0: sx - 14, s1: sx + 3.5, hold: sx - 14.3 };
})();

export const S_ARC1 = G;                       // 校門口
export const S_ARC0 = routes.map((q) => q.sArc0);   // 各路線轉彎開始的弧長
export const S_END = routes[0].end;
/** 路線 0 / 6 (右轉進校門) 含車輛橫向偏移 off 的轉彎曲線：直接把偏移算進曲線，終點 (off, GATE_Z) 朝 +z，轉彎中不再有橫向修正 */
export function inRightCurve(off) {
  const R = R_TURN[0], cv = smoothTurn(AX_IN_RIGHT + off, R, 120), a = { x: -AX_IN_RIGHT, z: STREET_Z[0], yaw: Math.PI / 2 };
  return [a, ...cv.map((q) => ({ x: -AX_IN_RIGHT + q.x, z: STREET_Z[0] + q.z, yaw: q.yaw }))];
}
export function curvePose(cv, u, out) {
  const n = cv.length - 1, f = Math.min(Math.max(u, 0), 1) * n, i = Math.min(n - 1, Math.floor(f)), t = f - i, a = cv[i], b = cv[i + 1];
  out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t; out.yaw = a.yaw + (b.yaw - a.yaw) * t; return out;
}
export const ROUTE_COUNT = 2;   // 進場路線數 (0 右轉、1 左轉)

/** 校園路線上，第一次到達 z 座標的弧長 */
export function sOfZ(z) {
  const pts = routes[0].pts;
  for (let i = 0; i < pts.length; i++) if (pts[i].s >= G && pts[i].z >= z) return pts[i].s;
  return S_END;
}

const out = { x: 0, z: 0, yaw: 0 };
export function poseAt(s, r = 0) {
  const pts = routes[r].pts, n = pts.length;
  if (s <= pts[0].s) { const p = pts[0], d = s - p.s; out.x = p.x + Math.sin(p.yaw) * d; out.z = p.z + Math.cos(p.yaw) * d; out.yaw = p.yaw; return out; }
  if (s >= pts[n - 1].s) { const p = pts[n - 1], d = s - p.s; out.x = p.x + Math.sin(p.yaw) * d; out.z = p.z + Math.cos(p.yaw) * d; out.yaw = p.yaw; return out; }
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].s <= s) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], t = (s - a.s) / Math.max(1e-6, b.s - a.s);
  out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t; out.yaw = a.yaw + (b.yaw - a.yaw) * t;
  return out;
}

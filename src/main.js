import { makeTrains } from './train.js';
import * as THREE from 'three';
import { loadAll } from './assets.js';
import * as W from './world.js';
import { drawSticker, drawStaffId, OWN_SCHOOL, OWN_SCHOOLS, FAKE_SCHOOLS, GHOST_SCHOOL, CURRENT_YEAR, stickerLabel } from './sticker.js';
import { sfx, initAudio, toggleMute, trainSound, trainSoundStop } from './audio.js';
import { shade, shadeAt, updateClouds, setCloudCount } from './shade.js';
import { GATE_Z, LANE_Z, poseAt, inRightCurve, curvePose, sOfZ, S_ARC0, S_ARC1, S_END, ROUTE_COUNT, EXIT_ROUTES, EXIT_INFO, ROUTE_END, BLD_IN, EXIT_BUSY, START_SHIFT } from './path.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function wpick(items) { // [[value, weight], ...]
  let t = items.reduce((s, i) => s + i[1], 0), r = Math.random() * t;
  for (const [v, w] of items) { if ((r -= w) <= 0) return v; }
  return items[0][0];
}

// ---------------------------------------------------------------- 參數
const FRONT_Z = 1.0;          // 檢查位置: 車頭保險桿 z
const FRONT_S = sOfZ(FRONT_Z); // 對應路徑弧長
const FOV_STD = 0;   // 主選單與第 1~5 關：用預設視角 (world.js 的 50)
const CAM7_POS = [-13.5, 28.0, 9.5], CAM7_LOOK = [-2.0, 0.0, -24.0], CAM7_FOV = 80;   // 交通迷：高處遠觀俯視 (要同時看到火車高架橋與誠愛樓一樓車道出入口)
// 手機直式 (螢幕很窄)：鏡頭視野稍微拉遠、並往右 (+X) 偏，才看得到右側誠愛樓一樓的車道出入口；寬螢幕不變，介於兩者之間依螢幕比例漸變
const CAM7P_LOOK = [8.5, 0.0, -22.0], CAM7P_FOV = 93;
function cam7Apply() {
  const k = clamp((1.4 - window.innerWidth / window.innerHeight) / 0.8, 0, 1);
  const mix = (p, q) => p + (q - p) * k;
  W.camOpt.fov = mix(CAM7_FOV, CAM7P_FOV); W.resize();
  W.camera.position.set(CAM7_POS[0], CAM7_POS[1], CAM7_POS[2]);
  W.camera.lookAt(mix(CAM7_LOOK[0], CAM7P_LOOK[0]), mix(CAM7_LOOK[1], CAM7P_LOOK[1]), mix(CAM7_LOOK[2], CAM7P_LOOK[2]));
}
const CAM6_LOOK = [-1.2, 0.6, -8.5], CAM6_POS = [-1.0, 5.6, 4.3];   // 第六關鏡頭
const BOOTH_DX = -0.8;         // 第六關：警衛室往左平移 (遠離誠愛樓)
const BOOTH_DZ = -9;           // 第六關：警衛室 (連同檢查位置、擋桿) 整體往校門方向平移的距離
const FRONT_S6 = sOfZ(FRONT_Z + BOOTH_DZ);
const TURN_V = 5.0;           // 過彎速度
const GAP = 1.7;              // 排隊車距
const DESPAWN_Z = 20;
const TRAFFIC_X_MIN = -70;   // 交通迷：馬路車流 -X 端出現／消失點 = 鄰宅庭園東緣 (x=-70)
const GUARD_SPEED = 3.4;
const BOUNDS = { x0: -7, x1: 5, z0: -6, z1: 6 };
const BOUNDS_LOOSE_Z0 = -9;   // 第三關起：車輛可能較早停下，警衛可往校門外多走一點
const DRAIN = 3.2, RECOVER = 6.0;

// ---------------------------------------------------------------- 紅綠燈 (交通迷)
// 兩個時相輪流：馬路 (往左、往右兩個方向的燈號永遠相同；停止線 A：x=-15、B：x=10.2) 與 校門 E (出校的車從人行道開進馬路)。
// 面對學校的燈箱 (E) 與馬路的燈號相反：馬路綠/黃燈時 E 是紅燈，馬路紅燈時 E 才輪到綠燈。
const ZEBRA_A_EDGE = -11.1, ZEBRA_B_EDGE = 10.0;   // 搶黃燈停在路口邊緣的判定邊界 x：A (由左往右) 為斑馬線靠路口那一側 x=-11.1；B (由右往左) 右側斑馬線已移除，為原斑馬線邊界 x=10
const SIG = { t: 0, Y: 2, R: 2, ph: [[1, 14], [0, 12]], lineA: -15, lineB: 10.2 };
SIG.cyc = SIG.ph.reduce((a, [, g]) => a + g + SIG.Y + SIG.R, 0);
function sigInfo(who) {   // who：0 = 出校燈；非 0 (1 或 -1) = 校門前馬路，兩個方向的燈號永遠相同。回傳 ['g'|'y'|'r', 綠燈+黃燈還剩幾秒]
  if (who) who = 1;
  let off = 0;
  for (const [w, g] of SIG.ph) {
    if (w === who) {
      const u = (((SIG.t - off) % SIG.cyc) + SIG.cyc) % SIG.cyc;
      if (u < g) return ['g', g + SIG.Y - u];
      if (u < g + SIG.Y) return ['y', g + SIG.Y - u];
      return ['r', 0];
    }
    off += g + SIG.Y + SIG.R;
  }
  return ['r', 0];
}
const sigState = (who) => sigInfo(who)[0];
function sigStop(dir, d, v) {   // 這輛車 (車頭距停止線 d、速度 v) 該不該停？紅燈：停；黃燈：來不及在紅燈前通過、而且煞得住才停
  const [st, rem] = sigInfo(dir);
  if (st === 'g') return false;
  if (st === 'r') return true;
  return d > v * rem * 0.8 && d > v * v / 20;
}
const sigHeads = [];   // { mats:[紅,黃,綠], dir }
let sigGroup = null;
function makeSigHead(parent, x, y, z, face, dir, horiz) {   // face: [fx,fz] 燈面朝向
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = Math.atan2(face[0], face[1]);
  const w = horiz ? 1.1 : 0.42, h = horiz ? 0.4 : 1.15;
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.3), new THREE.MeshLambertMaterial({ color: 0x111214 }));
  g.add(box);
  const mats = [];
  [[0xff3b2f, 0x3a0d0b], [0xffc21a, 0x3a2c05], [0x2cdc6b, 0x07301a]].forEach((cc, i) => {
    const m = new THREE.MeshBasicMaterial({ color: cc[1] }); m.userData = { on: cc[0], off: cc[1] };
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.06, 14), m);
    lamp.rotation.x = Math.PI / 2;
    const k = (i - 1) * (horiz ? -0.34 : -0.36);   // 紅燈在左(橫式)/上方(直式)
    lamp.position.set(horiz ? -k : 0, horiz ? 0 : k, 0.17);
    g.add(lamp); mats.push(m);
  });
  parent.add(g); sigHeads.push({ mats, dir });
}
function initSignals() {
  if (sigGroup) return;
  sigGroup = new THREE.Group();
  const pole = new THREE.MeshLambertMaterial({ color: 0x4c5a50 });
  const bar = (x0, y0, z0, x1, y1, z1, r = 0.07) => {   // 桿件 (任意兩點)
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, a.distanceTo(b), 8), pole);
    m.position.copy(a).add(b).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    sigGroup.add(m);
  };
  // 近側燈桿：立在學校側人行道邊緣 (路緣內側)，原橫桿往校門方向伸出，燈箱朝馬路對側；再往馬路方向 (+x 線道上方) 長出橫桿，燈箱朝 -x 迎向由左來車 (A)
  const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 6.4, 10), pole); pm.position.set(-11.1, 3.2, -21.4); sigGroup.add(pm);
  bar(-11.1, 6.15, -21.4, -3.7, 6.15, -21.4);
  makeSigHead(sigGroup, -4.1, 5.88, -21.4, [0, 1], 0, true);
  bar(-11.1, 6.15, -21.4, -11.1, 6.15, -25.2); makeSigHead(sigGroup, -11.1, 5.88, -25.2, [-1, 0], 1, true);
  // 對側燈桿 (x=10.5,z=-33.8，原本就有)：原橫桿的燈箱朝學校，再往馬路方向 (-x 線道上方) 長出橫桿，燈箱朝 +x 迎向由右來車 (B)
  makeSigHead(sigGroup, 3.5, 5.88, -35.35, [0, 1], 0, true);
  bar(10.5, 6.15, -35.4, 10.5, 6.15, -31.9); makeSigHead(sigGroup, 10.5, 5.88, -31.9, [1, 0], -1, true);
  W.scene.add(sigGroup);
}
function updateSignals(dt) {
  if (!level?.free) { if (sigGroup) sigGroup.visible = false; return; }
  initSignals(); sigGroup.visible = true;
  SIG.t += dt;
  const col = { r: 0, y: 1, g: 2 };
  for (const h of sigHeads) {
    const st = col[sigState(h.dir)];
    h.mats.forEach((m, i) => m.color.setHex(i === st ? m.userData.on : m.userData.off));
  }
}

const CAR_COLORS = ['#f2f2f0', '#f2f2f0', '#1a1b1e', '#1a1b1e', '#b8bcc2', '#b8bcc2', '#5d636b', '#b3202a', '#2456a6', '#e2b21b', '#2e7d4f', '#d9641e', '#c8b28a'];
const CAR_TYPES = [['sedan', 30], ['suv', 25], ['hatch', 20], ['van', 12], ['pickup', 13]];
const KIND_W = [['valid', 50], ['expired', 15], ['none', 15], ['motor', 10], ['visitor', 10]];

const LEVELS = [
  { id: 0, tut: true, name: '教學關', env: 'overcast', shade: 'none', heat: false, desc: '' },
  { id: 1, name: '第一關｜陰天', env: 'overcast', shade: 'none', heat: false, time: 90, spawn: [6.5, 9.5],
    desc: '涼爽的陰天，車輛都會乖乖停下接受檢查。' },
  { id: 2, staff: 0.12, rule: `🪪 <b>新規則</b>：沒貼停車證、但有<b>員工證</b>的車——<b>本校（${OWN_SCHOOL}）或附設醫院放行</b>，其他學校<b>拒絕</b>（要放大看校名）。`, name: '第二關｜熱情的沙漠', env: 'sun', shade: 'static', heat: true, time: 100, spawn: [6, 9],
    desc: '烈日：站在太陽下體力會下降，到校門兩側的<b>陰影</b>休息可以恢復，體力歸零就會中暑。' },
  { id: 3, staff: 0.15, name: '第三關｜天光雲影共徘徊', env: 'sun', shade: 'clouds', clouds: 4, heat: true, time: 110, spawn: [6, 9], loose: true,
    desc: '雲朵飄移，<b>陰影的位置會隨時間改變</b>，隨時留意哪裡可以躲。' },
  { id: 4, staff: 0.18, name: '第四關｜不耐煩的駕駛', env: 'sun', shade: 'static', heat: true, time: 110, spawn: [5, 8], loose: true, impatient: 0.45, patience: 7, bolt: 0.6, qPatience: 1.5,
    desc: '部分駕駛沒有耐心：不及時處理，他們會<b>自己衝進校園</b>，排隊太久也會繞過前車。<br><b>別站在車道上</b>，會被撞到。' },
  { id: 5, staff: 0.18, rule: '🌙 夜間的證件都偏暗，要走近、放大再確認。', name: '第五關｜夜勤校門', env: 'night', shade: 'none', heat: false, time: 120, spawn: [5, 8], loose: true, impatient: 0.45, patience: 7, bolt: 0.6, qPatience: 1.5, exits: [8, 13],
    desc: '夜間不會中暑，但視線很差，路燈只照亮校門口。部分車輛貼了<b>超黑的隔熱紙</b>，車內特別暗。校內也有車<b>要出校門</b>，不用檢查，但會擋住你的去路。' },
  { id: 6, staff: 0.18, name: '第六關｜車水馬龍', env: 'sun', shade: 'clouds', heat: true, time: 120, spawn: [5, 8], loose: true, impatient: 0.45, patience: 7, bolt: 0.6, qPatience: 1.5, exits: [8, 13],
    desc: '烈日、飄雲、不耐煩的駕駛、出校的車，<b>全部同時出現</b>。' },
  { id: 7, staff: 0.18, name: '第七關｜理想校門', env: 'sun', shade: 'none', heat: false, time: 120, spawn: [5, 8], fixed: true, laneOff: -2.6, exitOff: 0.2, impatient: 0.45, patience: 7, noRush: true, exits: [8, 13],
    desc: '校門改建成<b>中島式警衛室</b>：不用曬太陽，進場車道有<b>擋桿</b>，按「放行」才會升起；不耐煩的駕駛也衝不進來。<br>改善動線、改善工作環境' },
  { id: 8, name: '川流不息', env: 'sun', shade: 'none', heat: false, free: true, fixed: true, laneOff: -2.6, exitOff: 0.2, spawn: [5, 9], exits: [6, 11],
    desc: '沒有任務，放鬆欣賞就好。<br>鏡頭來到<b>高樓層</b>，進校門的車<b>自動通過</b>，<br>馬路上的車流與高架橋上的列車川流不息。<br>按 <kbd>N</kbd> 切換日夜，<kbd>P</kbd> 或 <kbd>Esc</kbd> 暫停並回主選單。' },
];
const BOOTH_GUARD = { x: -0.25 + BOOTH_DX, z: -0.6 + BOOTH_DZ, y: 0.23 };   // 第六關警衛在警衛室裡的位置
const EXBAR_Z = 1.5 + BOOTH_DZ;                   // 出場側擋桿 z (出場車經過時自動升起)
const BARRIER_Z = 1.5 + BOOTH_DZ;                               // 擋桿位置 (進場車道上)

// 教學車輛腳本
const TUT = [
  { type: 'sedan', color: '#f2f2f0', kind: 'valid',
    ok: true, decide: `這張是<b>綠色、${CURRENT_YEAR}年度、汽車證</b>，完全符合 → 按 <kbd>J</kbd> 或點【放行】。` },
  { type: 'suv', color: '#2456a6', kind: 'expired',
    ok: false, decide: `年度寫的是 <b>${CURRENT_YEAR - 1}</b>，已經<b>過期</b>了！（顏色一樣是綠色，要放大才看得出來）→ 按 <kbd>K</kbd> 或點【拒絕】。` },
  { type: 'hatch', color: '#b3202a', kind: 'none',
    ok: false, decide: '擋風玻璃上<b>沒有貼證</b> → 拒絕。不放行的車會直接駛離。' },
  { type: 'van', color: '#e2b21b', kind: 'motor',
    ok: false, decide: `綠色、${CURRENT_YEAR}年度沒錯，但這張寫的是「<b>機車專用</b>」，汽車不能使用 → 拒絕。` },
  { type: 'pickup', color: '#1a1b1e', kind: 'visitor',
    ok: false, decide: '<b>藍色訪客臨時證</b>不是停車證，本校門只放行綠色汽車證 → 拒絕。' },
];

// ---------------------------------------------------------------- 全域狀態
let A = null;                 // 載入的資產
let phase = 'loading';        // loading | menu | intro | play | paused | result | dead
let level = null;
const S = {};                 // 單關狀態
const keys = {};
let zoomHeld = false;
let zooming = false;
let zoomCar = null;
let zoomT0 = 0;
let muted = false;

const guard = { root: new THREE.Group(), x: -1.9, z: 3, yaw: Math.PI, vx: 0, vz: 0, phase: 0, kx: 0, kz: 0, stun: 0, fall: 0, parts: {} };
let cars = [];                // 所有「受控」車輛 (排隊/放行/闖入)
let lane = [];                // 排隊中的車 (index 0 = 檢查位置)
const traffic = [];           // 背景車流
const fx = [];                // 煙霧特效
const STICKER_TEX = {};

// ---------------------------------------------------------------- 車輛
function stickerTexture(kind) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 192;
  const g = c.getContext('2d');
  drawSticker(g, 256, 192, kind, 'A0231');
  const t = new THREE.CanvasTexture(c);
  t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

let GLARE_TEX = null;
function glareTex() {
  if (GLARE_TEX) return GLARE_TEX;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  const bg = g.createLinearGradient(0, 0, 256, 256);
  bg.addColorStop(0, '#d9ecfa'); bg.addColorStop(0.5, '#9fc3dd'); bg.addColorStop(1, '#e8f3fb');
  g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,255,255,0.85)';          // 斜向反光條紋
  for (const [x, w] of [[30, 38], [110, 16], [160, 50]]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + w, 0); g.lineTo(x + w - 120, 256); g.lineTo(x - 120, 256); g.fill(); }
  GLARE_TEX = new THREE.CanvasTexture(cv); GLARE_TEX.colorSpace = THREE.SRGBColorSpace;
  return GLARE_TEX;
}

let HEADTEX = null;
function HEAD_TEX() {
  if (HEADTEX) return HEADTEX;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(0.3, 'rgba(255,240,190,.7)'); gr.addColorStop(1, 'rgba(255,230,160,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  HEADTEX = new THREE.CanvasTexture(cv); HEADTEX.colorSpace = THREE.SRGBColorSpace; return HEADTEX;
}
function makeCarObject(type, color, kind, glare = false) {
  const root = new THREE.Group();
  const inst = A.cars[type].clone(true);
  root.add(inst);
  const own = [];
  let sticker = null;
  inst.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    const out = ms.map((m) => {
      const c = m.clone(); own.push(c);
      if (m.name === 'Paint') { c.color.set(color); c.metalness = 0.35; c.roughness = 0.32; }
      if (m.name === 'Glass') { c.color.set('#10171e'); c.transparent = true; c.opacity = 0.93; c.roughness = 0.28; c.metalness = 0.25; c.depthWrite = false; }
      return c;
    });
    o.material = Array.isArray(o.material) ? out : out[0];
    if (o.name === 'sticker' || (o.parent && o.parent.name === 'sticker')) sticker = o;
  });
  if (!sticker) sticker = inst.getObjectByName('sticker');
  if (sticker) {
    if (kind === 'none' || !kind || kind === 'staffOk' || kind === 'staffFake') sticker.visible = false;
    else {
      sticker.material = new THREE.MeshBasicMaterial({ map: STICKER_TEX[kind], toneMapped: false });
      own.push(sticker.material);
    }
  }
  let glareMesh = null;
  if (glare) {   // 擋風玻璃整面反光：離警衛越近反光越強
    const gm = level.env === 'night'   // 夜間：整片超黑隔熱紙 (擋住車內)
      ? new THREE.MeshBasicMaterial({ color: 0x020305, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide })
      : new THREE.MeshBasicMaterial({ map: glareTex(), transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false, fog: false, side: THREE.DoubleSide });
    own.push(gm);
    inst.traverse((o) => {
      if (glareMesh || !o.isMesh || !o.material || o.material.name !== 'Glass' || o.name.startsWith('glass_front')) return;
      o.material.color.set('#6f93ab'); o.material.metalness = 0.6; o.material.roughness = 0.14;
      // 玻璃艙是側面輪廓 (z,y) 沿 x 擠出的稜柱：輪廓上 z 最大的兩點連成的斜面就是擋風玻璃
      const pos = o.geometry.attributes.position;
      const prof = new Map(); let xa = 1e9, xb = -1e9;
      for (let i = 0; i < pos.count; i++) {
        prof.set(pos.getY(i).toFixed(3) + '|' + pos.getZ(i).toFixed(3), [pos.getY(i), pos.getZ(i)]);
        xa = Math.min(xa, pos.getX(i)); xb = Math.max(xb, pos.getX(i));
      }
      const pf = [...prof.values()].sort((u, v) => v[1] - u[1]);
      if (pf.length < 3) return;
      const [A_, B_] = pf;   // A_ = 前下緣 (引擎蓋端)，B_ = 車頂前緣 (y 較高)
      const lo = A_[0] < B_[0] ? A_ : B_, hi = A_[0] < B_[0] ? B_ : A_;
      const nz = hi[0] - lo[0], ny = lo[1] - hi[1];   // 斜面法線 (z,y)，朝前上方
      const nl = Math.hypot(nz, ny) || 1, N = [0, ny / nl, nz / nl];
      if (N[2] <= 0 || N[1] <= 0) return;
      const E = 0.03, X = [xa, xb];   // 比貼紙 (0.012) 更靠外，反光蓋在停車證前面
      const q = (xi, pt) => [X[xi] + 0, pt[0] + N[1] * E, pt[1] + N[2] * E];
      const c4 = [q(0, lo), q(1, lo), q(1, hi), q(0, hi)], u4 = [[0, 0], [1, 0], [1, 1], [0, 1]];
      const P = [], U = [];
      for (const k of [0, 1, 2, 0, 2, 3]) { P.push(c4[k][0], c4[k][1], c4[k][2]); U.push(u4[k][0], u4[k][1]); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
      glareMesh = new THREE.Mesh(geo, gm);
      glareMesh.renderOrder = 5;
      o.add(glareMesh);
    });
    if (!glareMesh) gm.dispose();
  }
  const heads = [];
  if (level.env === 'night' || level.free) {   // 夜間：車頭燈光暈 (川流不息可切換日夜，所以一律建立、依日夜顯示)
    const hm = new THREE.SpriteMaterial({ map: HEAD_TEX(), transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0.95 });
    own.push(hm);
    const mt = A.meta[type];
    for (const sx of [-1, 1]) { const sp = new THREE.Sprite(hm); sp.scale.set(1.1, 1.1, 1); sp.position.set(sx * mt.W * 0.32, 0.62, mt.L / 2 + 0.05); sp.visible = level.env === 'night' || freeNight; root.add(sp); heads.push(sp); }
  }
  const wheels = ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'].map((n) => inst.getObjectByName(n)).filter(Boolean);
  const meta = A.meta[type];
  return { root, wheels, meta, own, sticker, glareMesh, heads };
}

function disposeCarObject(c) {
  W.scene.remove(c.root);
  c.own.forEach((m) => { if (m.dispose) m.dispose(); });
}

function newSerial() { return 'ABCDEFGH'[Math.floor(Math.random() * 8)] + String(Math.floor(rand(100, 9999))).padStart(4, '0'); }

function spawnLaneCar(spec) {
  const type = spec?.type || wpick(CAR_TYPES);
  const color = spec?.color || pick(CAR_COLORS);
  const forceGhost = level.env === 'night' && !spec && !S.ghostSeen && S.t >= S.ghostAt;   // 夜勤校門：紙仙壇至少出現一次
  const kind = forceGhost ? 'staffFake' : spec?.kind || (level.free ? 'valid' : level.staff && Math.random() < level.staff ? (Math.random() < 0.5 ? 'staffOk' : 'staffFake') : wpick(KIND_W));
  const school = forceGhost ? GHOST_SCHOOL : kind === 'staffOk' ? pick(OWN_SCHOOLS) : kind === 'staffFake' ? pick(level.env === 'night' ? [...FAKE_SCHOOLS, GHOST_SCHOOL] : FAKE_SCHOOLS) : null;
  if (school === GHOST_SCHOOL) S.ghostSeen = true;
  const glare = !spec && !level.tut && !level.free && Math.random() < 0.4;
  const o = makeCarObject(type, color, kind, glare);
  const c = {
    ...o, type, kind, spec,
    L: o.meta.L, Wd: o.meta.W, H: o.meta.H,
    // route 0: 左→右行駛，校門口右轉；route 1: 右→左行駛，校門口左轉 (教學關固定為右轉)
    route: spec ? (spec.route ?? 0) : Math.floor(Math.random() * ROUTE_COUNT),
    s: level.free ? 0 : START_SHIFT, x: 0, z: 0, yaw: 0, v: 7, ts: 0, state: 'queue', ready: false,
    // 第三關起：車輛不再沿固定車道，橫向偏左/右 (平均往 -X 偏 1.5 格地磚 1.2 m)，停車位置也隨機 (stopD<0 = 較早停、靠近校門外)
    off: !spec && level.laneOff !== undefined ? level.laneOff : (level.loose && !spec ? rand(-1.05 - 1.2, 1.05 - 1.2) : 0),
    stopD: level.loose && !spec ? rand(-8, 2) : 0,
    serial: newSerial(), valid: kind === 'valid' || kind === 'staffOk', school,
    impatient: !!(level.impatient && !spec && Math.random() < level.impatient),
    // 第四關：部分不耐煩的駕駛在隊伍中等太久，會脫離隊伍繞過前車往校內衝 (qwait=排隊等待秒數)
    bolt: !!(level.bolt && !spec && Math.random() < level.bolt), qwait: 0, qLimit: (level.patience || 7) * (level.qPatience || 1.5) * rand(0.85, 1.2),
    patience: 0, honked: false, hitGuard: false, sawZone: false, zoomed: false, shake: 0,
  };
  c.bolt = c.bolt && c.impatient;
  if (level.free && !spec && Math.random() < 0.4) c.route += 6;   // 交通迷：部分車輛過了警衛亭後左轉駛入誠愛樓車道入口 (路線 6/7)
  applyPose(c);
  if (c.impatient) {
    const m = new THREE.SpriteMaterial({ map: angryTex(), transparent: true, depthTest: false, fog: false });
    c.angry = new THREE.Sprite(m); c.angry.scale.set(1.1, 1.1, 1); c.angry.position.set(0, c.H + 0.9, 0); c.angry.visible = false;
    c.root.add(c.angry); c.own.push(m);
  }
  W.scene.add(c.root);
  cars.push(c); lane.push(c);
  return c;
}

let _angry = null;
function angryTex() {
  if (_angry) return _angry;
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  g.fillStyle = '#e53935'; g.beginPath(); g.arc(64, 64, 58, 0, 7); g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = 7; g.stroke();
  g.fillStyle = '#fff'; g.font = '900 88px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 64, 70);
  _angry = new THREE.CanvasTexture(cv); _angry.colorSpace = THREE.SRGBColorSpace; return _angry;
}

function removeCar(c) {
  cars = cars.filter((x) => x !== c);
  lane = lane.filter((x) => x !== c);
  disposeCarObject(c);
}

function puff(x, y, z) {
  for (let i = 0; i < 9; i++) {
    const m = new THREE.SpriteMaterial({ map: W.smokeTex, transparent: true, depthWrite: false, opacity: 0.9, fog: false });
    const s = new THREE.Sprite(m);
    s.position.set(x + rand(-1.2, 1.2), y + rand(0, 1.2), z + rand(-1.8, 1.8));
    s.scale.setScalar(rand(0.8, 1.6));
    W.scene.add(s);
    fx.push({ s, t: 0, dur: 0.55, vy: rand(0.6, 1.6), g0: s.scale.x });
  }
}

// ---------------------------------------------------------------- 背景車流 (馬路上橫向行駛)
let trafficTimer = 1;
function updateTraffic(dt) {
  trafficTimer -= dt;
  const busy = !!level?.free;   // 交通迷：四條線道都有車流 (靠右行駛：+x 走近側兩線、-x 走遠側兩線)
  if (trafficTimer <= 0 && traffic.length < (busy ? 16 : 7)) {
    trafficTimer = busy ? rand(2.0, 4.2) : rand(1.6, 4.5);
    const laneSel = busy ? pick([[LANE_Z[0], 1], [LANE_Z[1], 1], [LANE_Z[2], -1], [LANE_Z[3], -1]]) : pick([[LANE_Z[3], -1]]);   // 一般關卡只走遠側外線道 (內線道是進校門左轉/出校門左轉的車道)
    const dir = laneSel[1];
    // 出生點前方要有足夠空位，避免與同車道上的車重疊
    if (traffic.some((q) => q.root.position.z === laneSel[0] && Math.abs(q.root.position.x - (dir > 0 ? TRAFFIC_X_MIN : 75)) < 14)) { trafficTimer = 0.4; return; }
    if (cars.some((q) => q.state === 'queue' && q.s < 8 && Math.abs(q.z - laneSel[0]) < 3.2 && Math.abs(q.x - (dir > 0 ? TRAFFIC_X_MIN : 75)) < 14)) { trafficTimer = 0.4; return; }   // 剛出生的進場車還在出生點附近：背景車流先不出生
    const o = makeCarObject(wpick(CAR_TYPES), pick(CAR_COLORS), 'none');
    o.root.traverse((m) => { if (m.isMesh) m.castShadow = false; });
    const lz = laneSel[0];
    o.root.position.set(dir > 0 ? TRAFFIC_X_MIN : 75, 0, lz);
    o.root.rotation.y = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    W.scene.add(o.root);
    const v0 = rand(9, 14);
    traffic.push({ ...o, dir, v: v0, vc: v0 });
  }
  for (let i = traffic.length - 1; i >= 0; i--) {
    const t = traffic[i];
    // 跟車：同車道前方有車時，保持安全距離、不超車、不穿越
    let vt = t.v, yielded = false;
    const tx = t.root.position.x, tz = t.root.position.z;
    if (t.yGo > 0) t.yGo -= dt;
    for (const q of cars) {   // 遊戲中的進/出校門車輛也算障礙 (校門內的車不算)
      if (q.z > GATE_Z + 0.5) continue;
      if (q.state === 'exiting' && q.holdS !== undefined && q.s <= q.holdS + 0.3) continue;   // 在路邊等綠燈的出校車：馬路車流不必讓它
      const aligned = Math.abs(Math.cos(q.yaw)) < 0.3;   // 車頭沿馬路方向 (±x)：只看同線道；轉彎中/橫越馬路的車：範圍放寬到整個路口，馬路車流要在它前面煞停
      if (!aligned && t.yGo > 0) continue;   // 剛被讓太久：先通過，避免和轉彎車互相卡死
      if (Math.abs(q.z - tz) > (aligned ? 2.1 : 6.0)) continue;
      const ahead = (q.x - tx) * t.dir;
      if (ahead < (aligned ? -2.5 : -6) || ahead > 32) continue;
      if (!aligned && ahead - t.meta.L / 2 < -(Math.abs(Math.sin(q.yaw)) * q.L / 2 + Math.abs(Math.cos(q.yaw)) * q.Wd / 2 + 0.8)) continue;   // 直行車的車頭已經越過轉彎車的車身 (沿馬路方向)：不必再讓
      const gap = ahead - (t.meta.L / 2 + (aligned ? 2.4 : 3.2));
      if (aligned) { if (gap < 10) vt = Math.min(vt, gap < 1.5 ? 0 : t.v * clamp((gap - 1.5) / 7, 0.1, 1)); }
      else if (gap < 24) { vt = Math.min(vt, gap < 7 ? 0 : t.v * clamp((gap - 7) / 15, 0, 1)); yielded = true; }
    }
    if (busy) {   // 紅綠燈：紅燈/黃燈(來不及通過)時停在停止線前
      const line = t.dir > 0 ? SIG.lineA : SIG.lineB, st = sigState(t.dir);
      const d = (line - tx - t.dir * t.meta.L / 2) * t.dir - 0.4;   // 車頭到停止線的剩餘距離
      t.wait = false;
      if (d > -0.9 && sigStop(t.dir, d, t.vc)) {
        vt = Math.min(vt, Math.sqrt(2 * 3.5 * Math.max(d, 0)));
        t.wait = true;   // 被燈號擋住的車：不算馬路車流 (出校車、進場車不必等它們)
      }
    }
    if (busy) {   // 搶黃燈、已停在斑馬線上 (車尾還沒開過斑馬線靠路口那一側的邊緣) 的車：停在原位，等自己的方向變綠燈才能繼續
      const line = t.dir > 0 ? SIG.lineA : SIG.lineB, zEdge = t.dir > 0 ? ZEBRA_A_EDGE : ZEBRA_B_EDGE, L2 = t.meta.L / 2;
      const inZone = (tx + t.dir * L2 - line) * t.dir > 0 && (zEdge - (tx - t.dir * L2)) * t.dir > 0;
      const gr = sigState(t.dir) === 'g';
      if (inZone && !gr && t.vc < 0.3) t.zl = true;
      if (!inZone || gr) t.zl = false;
      if (t.zl) { vt = 0; t.wait = true; }
    }
    t.yT = yielded && t.vc < 1 ? (t.yT || 0) + dt : 0;
    if (t.yT > 2.5) { t.yGo = 3; t.yT = 0; }
    for (const q of traffic) {
      if (q === t || q.root.position.z !== tz) continue;
      const ahead = (q.root.position.x - tx) * t.dir;
      if (ahead <= 0) continue;
      const gap = ahead - (q.meta.L + t.meta.L) / 2;
      if (gap < 14) vt = Math.min(vt, gap < 1.1 ? 0 : q.vc + Math.sqrt(2 * 3.5 * (gap - 1.1)));   // 以固定減速度逼近前車，停下時車距 1.1 m
    }
    t.vc += clamp(vt - t.vc, -14 * dt, 5 * dt);
    t.root.position.x += t.dir * t.vc * dt;
    t.wheels.forEach((w) => { w.rotation.x += t.vc * dt / t.meta.wr; });
    if (t.root.position.x > 80 || t.root.position.x < (busy ? TRAFFIC_X_MIN : -83)) { disposeCarObject(t); traffic.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- 警衛
function initGuard() {
  A.guard.traverse((o) => { if (o.isMesh) { o.castShadow = true; guard.parts[o.name] = o; } });
  guard.root.add(A.guard);
  W.scene.add(guard.root);
  placeGuard();
  initBooth();
}

// 第六關：中島式警衛室 (Blender 建模) + 擋桿 (程式產生，可升降)
const barrier = { group: new THREE.Group(), open: 0, target: 0 };
const exitBarrier = { group: new THREE.Group(), open: 0, target: 0 };
function initBooth() {
  A.booth.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (o.material && o.material.name === 'BoothGlass') {   // 玻璃：半透明，隱約看得到裡面的警衛
      o.material = o.material.clone();
      Object.assign(o.material, { transparent: true, opacity: 0.28, depthWrite: false, roughness: 0.05, metalness: 0.1 });
      o.renderOrder = 4; o.castShadow = false;
    }
  });
  A.booth.visible = false;
  A.booth.position.set(BOOTH_DX, 0, BOOTH_DZ);
  W.scene.add(A.booth);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 32;
  const g = cv.getContext('2d');
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#f4f4f4' : '#d02a22'; g.fillRect(i * 32, 0, 32, 32); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  arm.position.x = -1.7; arm.castShadow = true;
  barrier.group.add(arm);
  barrier.group.position.set(-0.65 + BOOTH_DX, 1.0, BARRIER_Z);
  barrier.group.visible = false;
  W.scene.add(barrier.group);
  // 出場側擋桿：樁在中島右端，桿子向右 (+x) 橫過出場車道
  const arm2 = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.1, 0.1), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  arm2.position.x = 1.6; arm2.castShadow = true;
  exitBarrier.group.add(arm2);
  exitBarrier.group.position.set(1.55 + BOOTH_DX, 1.0, EXBAR_Z);
  exitBarrier.group.visible = false;
  W.scene.add(exitBarrier.group);
}
function updateBarrier(dt) {
  if (!level?.fixed) return;
  // 有放行的車還沒完全通過擋桿 → 升起；否則放下
  barrier.target = cars.some((c) => c.state === 'entering' && c.z - c.L / 2 < BARRIER_Z + 0.8) ? 1 : 0;
  barrier.open += clamp(barrier.target - barrier.open, -2.2 * dt, 2.6 * dt);
  barrier.group.rotation.z = -barrier.open * Math.PI / 2 * 0.96;
  // 出場車接近到通過擋桿期間自動升起
  exitBarrier.target = cars.some((c) => c.state === 'exiting' && Math.abs(c.x - (1.55 + BOOTH_DX + 1.35)) < 2.2 && Math.cos(c.yaw) < -0.6 && (c.v > 0.3 || c.z - c.L / 2 < EXBAR_Z + 2.5) && c.z - c.L / 2 < EXBAR_Z + 7 && c.z + c.L / 2 > EXBAR_Z - 0.6) ? 1 : 0;   // 只有已經開上出場車道 (朝 -z 行駛) 的車才會讓擋桿升起；誠愛樓出來、還在橫向行駛或等待併入的車不算
  exitBarrier.open += clamp(exitBarrier.target - exitBarrier.open, -2.2 * dt, 3.0 * dt);
  exitBarrier.group.rotation.z = exitBarrier.open * Math.PI / 2 * 0.96;
}
function placeGuard() {
  guard.root.position.set(guard.x, 0, guard.z);
  guard.root.rotation.set(0, guard.yaw, 0);
}
function animateGuard(dt, moving) {
  const p = guard.parts;
  if (moving) guard.phase += dt * 9;
  else guard.phase *= 0.85;
  const s = Math.sin(guard.phase), a = moving ? 1 : Math.min(1, Math.abs(s) * 4);
  if (p.legL) p.legL.rotation.x = s * 0.7 * a;
  if (p.legR) p.legR.rotation.x = -s * 0.7 * a;
  if (p.armL) p.armL.rotation.x = -s * 0.6 * a;
  if (p.armR) p.armR.rotation.x = s * 0.6 * a;
  if (p.torso) p.torso.position.y = Math.abs(s) * 0.025 * (moving ? 1 : 0) + 0.9;
  // 查看停車證時彎腰
  const lean = zooming ? 0.35 : 0;
  if (p.torso) p.torso.rotation.x += (lean - p.torso.rotation.x) * Math.min(1, dt * 10);
  if (p.head) p.head.rotation.x += ((zooming ? 0.15 : 0) - p.head.rotation.x) * Math.min(1, dt * 10);
}

function offsetAt(c, s, p) {
  if (c.route >= 6 && s > BLD_IN.sDiv) return 0;   // 左轉入口的路段已把側移算進路徑
  if (!c.off) return 0;
  if (!c.exit && (c.route === 0 || c.route === 6)) return s < S_ARC1 ? 0 : c.off;   // 右轉進場：偏移已算進轉彎曲線 (inRightCurve)
  const w = c.exit ? 1 : clamp((s - S_ARC0[c.route]) / (S_ARC1 - S_ARC0[c.route] + 4), 0, 1);
  return c.off * w * w * (3 - 2 * w);
}
function applyPose(c, shakeX = 0) {
  const p = { ...poseAt(c.s, c.route) };
  const rt = !c.exit && (c.route === 0 || c.route === 6);
  if (rt && c.off && c.s >= S_ARC0[c.route] && c.s < S_ARC1) {   // 右轉彎道：用已含偏移的曲線，車身朝向 = 曲線切線
    const cv = c.tc || (c.tc = inRightCurve(c.off)), q = curvePose(cv, (c.s - S_ARC0[c.route]) / (S_ARC1 - S_ARC0[c.route]), {});
    c.x = q.x; c.z = q.z; c.yaw = q.yaw;
    c.root.position.set(c.x + shakeX * Math.cos(c.yaw), 0, c.z - shakeX * Math.sin(c.yaw)); c.root.rotation.y = c.yaw; return;
  }
  // 橫向偏移 (垂直於行進方向)，在右轉彎道過程中逐漸帶入，馬路上不受影響
  const o = offsetAt(c, c.s, p);
  c.x = p.x + o * Math.cos(p.yaw); c.z = p.z - o * Math.sin(p.yaw); c.yaw = p.yaw;
  if (c.off && !c.exit && c.s > (rt ? S_ARC1 + 0.3 : S_ARC0[c.route] - 1)) {   // 車頭朝向 = 實際行進方向 (含橫向偏移的移動)，轉彎時車身才會跟著轉
    const d = 0.25, a = { ...poseAt(c.s - d, c.route) }, b = { ...poseAt(c.s + d, c.route) }, oa = offsetAt(c, c.s - d, a), ob = offsetAt(c, c.s + d, b);
    const dx = (b.x + ob * Math.cos(b.yaw)) - (a.x + oa * Math.cos(a.yaw)), dz = (b.z - ob * Math.sin(b.yaw)) - (a.z - oa * Math.sin(a.yaw));
    if (Math.hypot(dx, dz) > 1e-4) {
      let dy = Math.atan2(dx, dz) - p.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
      c.yaw = p.yaw + dy;
    }
  }
  c.root.position.set(c.x + shakeX * Math.cos(c.yaw), 0, c.z - shakeX * Math.sin(c.yaw));
  c.root.rotation.y = c.yaw;
}
// 世界座標 → 車輛局部座標 (lx: 車輛左側(駕駛側)為正, lz: 車頭方向為正)
function toLocal(c, x, z) {
  const dx = x - c.x, dz = z - c.z, cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
  return { lx: dx * cs - dz * sn, lz: dx * sn + dz * cs, cs, sn };
}

function pushOutOfCars() {
  const r = 0.34;
  for (const c of [...lane, ...cars.filter((x) => x.state === 'exiting')]) {   // 出校門的車也是實體，擋得住警衛
    const hx = c.Wd / 2 + r, hz = c.L / 2 + r;
    const { lx, lz, cs, sn } = toLocal(c, guard.x, guard.z);
    if (Math.abs(lx) < hx && Math.abs(lz) < hz) {
      const px = hx - Math.abs(lx), pz = hz - Math.abs(lz);
      let nx = lx, nz = lz;
      if (px < pz) nx = Math.sign(lx || -1) * hx; else nz = Math.sign(lz || 1) * hz;
      guard.x = c.x + nx * cs + nz * sn;
      guard.z = c.z - nx * sn + nz * cs;
    }
  }
}

// 危險動作計數：警衛站進進場車「正前方」(離車頭過近)，或擋在行進中的車前面 → 每輛車、每次進入算一次
function updateDanger(dt) {
  if (level.tut || level.free || level.fixed) return;   // 第六關：警衛在警衛室內，不會有這類動作
  for (const c of cars) {
    if (c.exit || c.state === 'exiting') continue;
    const { lx, lz } = toLocal(c, guard.x, guard.z);
    const d = lz - c.L / 2;                                   // 與車頭的距離 (前方為正)
    const inFront = Math.abs(lx) < c.Wd / 2 + 0.15 && d > -0.2 && (d < 1.1 || (c.v > 1.5 && d < 0.8 + c.v * 0.5));   // 範圍已縮小：只有真的站到車頭正前方才算
    if (inFront) {
      if (!c.dng) { S.danger++; toast('⚠ 離車頭過近！', 'bad', guard.x, 2.3, guard.z); }
      c.dng = true; c.dngGap = 0;
    } else if (c.dng) { c.dngGap = (c.dngGap || 0) + dt; if (c.dngGap > 1.0) c.dng = false; }
  }
}

function inZone(c) {
  if (!c) return false;
  if (level?.fixed) return !!c.ready;   // 第六關：警衛室就在駕駛側旁，車停好即可查看
  const { lx, lz } = toLocal(c, guard.x, guard.z);   // 駕駛側 (車輛左側 = 局部 +x)
  const gap = lx - c.Wd / 2;
  return gap > 0.15 && gap < 1.75 && lz > -c.L / 2 + 0.6 && lz < c.L / 2 + 0.7;
}

// ---------------------------------------------------------------- UI helpers
function toast(text, cls, wx, wy, wz) {
  const v = new THREE.Vector3(wx, wy, wz).project(W.camera);
  const el = document.createElement('div');
  el.className = 'toast ' + cls; el.textContent = text;
  el.style.left = ((v.x * 0.5 + 0.5) * innerWidth) + 'px';
  el.style.top = ((-v.y * 0.5 + 0.5) * innerHeight) + 'px';
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 1750);
}
function flash(op = 0.45) { const f = $('flash'); f.style.transition = 'none'; f.style.opacity = op; requestAnimationFrame(() => { f.style.transition = 'opacity .6s'; f.style.opacity = 0; }); }
// ---------------------------------------------------------------- 手機 / 窄螢幕 (觸控) 操作
// 偵測到觸控裝置或窄螢幕時：左下角虛擬搖桿移動警衛、右下角按鈕 (按住查看停車證 / 放行 / 拒絕)、左上角暫停。
const mqCoarse = window.matchMedia('(pointer: coarse)');
// iOS Safari 底部網址列：fixed 元素的底部可能被網址列蓋住 → 依「實際可視高度」(visualViewport) 調整 HUD 高度，搖桿與放行鈕才會在網址列之上
function fitViewport() {
  const vv = window.visualViewport;
  const h = Math.min(window.innerHeight, vv ? vv.height + vv.offsetTop : window.innerHeight, document.documentElement.clientHeight || 1e9);
  document.documentElement.style.setProperty('--vvh', Math.round(h) + 'px');
}
fitViewport();
window.addEventListener('resize', fitViewport);
window.addEventListener('orientationchange', () => setTimeout(fitViewport, 300));
if (window.visualViewport) { window.visualViewport.addEventListener('resize', fitViewport); window.visualViewport.addEventListener('scroll', fitViewport); }
let touchUI = false;
const joy = { x: 0, z: 0, id: null };
function applyTouchUI() {
  touchUI = mqCoarse.matches || window.innerWidth < 820;
  document.body.classList.toggle('touch', touchUI);
  document.body.classList.toggle('portrait', window.innerHeight > window.innerWidth);
  $('zoomCap').innerHTML = touchUI ? '放大檢視：擋風玻璃左側（駕駛側）　·　放開【查看停車證】返回　·　判斷後點【放行】或【拒絕】'
    : '放大檢視：擋風玻璃左側（駕駛側）　·　放開空白鍵返回　·　判斷後按 <kbd>J</kbd> 放行 / <kbd>K</kbd> 拒絕';
}
const JOY_TIP = '🕹 <b>虛擬搖桿</b>（左下角）：按住圓圈、往想去的方向拖曳，警衛就會走過去；拖得越遠走得越快，放開就停下。';
function touchify(html) {   // 把鍵盤說明換成觸控說明
  if (!touchUI || !html) return html;
  return html
    .replace(/按 <kbd>[JK]<\/kbd> 或點/g, '點')
    .replace(/用 <kbd>W<\/kbd>.*?（或方向鍵）移動/, '用左下角<b>搖桿</b>移動')
    .replace(/判斷後按 <kbd>J<\/kbd> 放行　<kbd>K<\/kbd> 拒絕/, '判斷後點【放行】或【拒絕】')
    .replace(/按住 <kbd>空白鍵?<\/kbd> 查看停車證/g, '按住【查看停車證】')
    .replace(/按住 <kbd>空白鍵?<\/kbd>/g, '按住【查看停車證】')
    .replace(/<kbd>空白鍵?<\/kbd>/g, '【查看停車證】');
}
function initTouch() {
  const base = $('joy'), knob = $('joyKnob'), R = 46;
  const set = (e) => {
    const r = base.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > R) { dx = dx / l * R; dy = dy / l * R; }
    joy.x = dx / R; joy.z = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const end = (e) => { if (joy.id !== e.pointerId) return; joy.id = null; joy.x = joy.z = 0; knob.style.transform = 'translate(0,0)'; };
  base.addEventListener('pointerdown', (e) => { e.preventDefault(); initAudio(); joy.id = e.pointerId; try { base.setPointerCapture(e.pointerId); } catch {} set(e); });
  base.addEventListener('pointermove', (e) => { if (joy.id === e.pointerId) set(e); });
  base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
  $('btnPause').addEventListener('click', () => togglePause());
  $('lvlName').addEventListener('click', () => { if (phase === 'play') togglePause(); });   // 點關卡名稱也能暫停 (再從暫停選單重新開始或回主選單選關)
  window.addEventListener('resize', () => { applyTouchUI(); if (level?.free && (phase === 'play' || phase === 'paused')) cam7Apply(); });
  window.addEventListener('orientationchange', applyTouchUI);
  mqCoarse.addEventListener?.('change', applyTouchUI);
  document.addEventListener('contextmenu', (e) => { if (touchUI) e.preventDefault(); });
  applyTouchUI();
}

function showScreen(html) { html = touchify(html); const s = $('screen'); s.innerHTML = html; s.classList.remove('hidden'); }
function hideScreen() { $('screen').classList.add('hidden'); $('screen').innerHTML = ''; }
function setMsg(html) { html = touchify(html); const m = $('msg'); if (!html) { m.classList.add('hidden'); return; } if (m.innerHTML !== html) m.innerHTML = html; m.classList.remove('hidden'); }

function addScore(delta, text, c, cls) {
  S.score += delta;
  if (!level.tut) toast(`${delta > 0 ? '+' : ''}${delta === 0 ? '' : delta} ${text}`.trim(), cls, c.x, c.H + 0.6, c.z);
  else toast(text, cls, c.x, c.H + 0.6, c.z);
}

// ---------------------------------------------------------------- 判定
function decide(pass) {
  if (phase !== 'play') return;
  const c = lane[0];
  if (!c || !c.ready) return;
  lane.shift();
  c.ready = false;
  zoomHeld = false;
  if (pass) {
    c.state = 'entering';
    sfx.click();
    if (level.free) { /* 交通迷：自動放行，不計分 */ }
    else if (c.valid) { S.passOk++; addScore(10, '放行正確', c, 'good'); sfx.good(); }
    else { S.passBad++; addScore(-15, '放入違規車輛！', c, 'bad'); sfx.bad(); flash(0.25); }
  } else {
    puff(c.x, 0.5, c.z);
    removeCar(c);
    if (c.valid) { S.rejBad++; addScore(-10, '誤拒合規車輛', c, 'bad'); sfx.bad(); flash(0.2); }
    else { S.rejOk++; addScore(0, '正確攔下', c, 'good'); sfx.good(); }
  }
  if (level.tut) {
    const spec = c.spec;
    if (spec && spec.ok !== pass) setMsg(`✋ 這輛車應該要<b>${spec.ok ? '放行' : '拒絕'}</b>。再注意看看停車證！`);
    S.tutIdx++; S.spawnDelay = 1.6;
    if (spec && spec.ok === pass) { S.tutGood++; setMsg('✔ 答對了！準備迎接下一輛車…'); }
  }
}

// 出校門的車 (第五關)：不用檢查、不會撞警衛；沿校園路走在車道右側，到校門口右轉或左轉
function spawnExitCar() {
  const type = wpick(CAR_TYPES), color = pick(CAR_COLORS);
  const o = makeCarObject(type, color, 'valid', false);
  const c = {
    ...o, type, kind: 'valid', L: o.meta.L, Wd: o.meta.W, H: o.meta.H,
    route: level.free && Math.random() < 0.4 ? 4 + Math.floor(Math.random() * 2) : pick(EXIT_ROUTES), s: 0, x: 0, z: 0, yaw: 0, v: 3, ts: 1e9, state: 'exiting', ready: false, off: level.exitOff || 0, exit: true,
  };
  c.s = c.s0 = EXIT_INFO[c.route - 2].s0;   // 誠愛樓出口的路線從牆內開始 (s 與校園出口路線在校門口對齊)
  applyPose(c);
  W.scene.add(c.root); cars.push(c);
  return c;
}

function startRush(c, evade = false) {
  if (evade) {   // 脫離隊伍：往前車比較少的那一側繞出去
    const ahead = lane.slice(0, lane.indexOf(c));
    const mean = ahead.length ? ahead.reduce((a, x) => a + x.off, 0) / ahead.length : 0;
    c.offTarget = mean > 0 ? -3.3 : 3.3;
    c.evade = true;
  }
  lane = lane.filter((x) => x !== c);
  c.ready = false; c.state = 'rushing'; c.v = Math.max(c.v, 1);
  S.rushes++;
  sfx.honk();
  if (c.valid) { addScore(5, c.evade ? '不耐煩插隊闖入（合規）' : '不耐煩闖入（合規）', c, 'info'); S.passOk++; }
  else { S.passBad++; addScore(-15, c.evade ? '違規車輛插隊闖入！' : '違規車輛闖入！', c, 'bad'); sfx.bad(); flash(0.3); }
  if (c.angry) c.angry.visible = false;
}

function damageGuard(amount, cause) {
  S.hp -= amount;
  guard.stun = 0.9;
  flash(0.55); sfx.crash();
  if (S.hp <= 0) { S.hp = 0; die(cause); }
}

function showDeadScreen(cause) {
  showScreen(`<div class="card"><h2>${cause === 'heat' ? '☀ 中暑倒下了…' : '🚗 被車輛撞倒了…'}</h2>
    <p>${cause === 'heat' ? '長時間暴露在烈日下，警衛體力耗盡。下次記得到陰影處休息。' : '闖入的車輛撞倒了站在車道上的警衛。'}</p>
    <div class="stats"><span>本關分數</span><b>${S.score}</b></div>
    <div class="row"><button class="btn go" id="bRetry">重新挑戰本關</button><button class="btn alt" id="bMenu">回主選單</button></div></div>`);
  $('bRetry').onclick = () => { sfx.click(); startLevel(level.id); };
  $('bMenu').onclick = () => { sfx.click(); toMenu(); };
}

function die(cause) {
  if (phase === 'dead') return;
  phase = 'dead'; zooming = false; $('zoom').classList.add('hidden');
  S.cause = cause; guard.fall = 0; sfx.faint();
  startAmbulance(cause);   // 警衛倒下：救護車從左下方開來，停妥 1 秒後才出現結果畫面
}

// ---------------------------------------------------------------- 救護車 (警衛中暑或被撞倒時)
let AMB = null;
let AMB_TEX = null;
function ambTextures() {
  if (AMB_TEX) return AMB_TEX;
  // 車身側面斜條紋：紅線夾螢光黃帶，後段是紅黃交錯的棋盤格 (u 方向 0=車頭、1=車尾)
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#d6f23c'; g.fillRect(0, 96, 1024, 64);
  g.fillStyle = '#d2232a'; g.fillRect(0, 78, 1024, 14); g.fillRect(0, 164, 1024, 14);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) {
    g.fillStyle = (r + k) % 2 ? '#d6f23c' : '#d2232a';
    g.fillRect(660 + k * 44, 96 + r * 40 - 16, 44, 40);
  }
  const stripe = new THREE.CanvasTexture(cv); stripe.colorSpace = THREE.SRGBColorSpace;
  const c2 = document.createElement('canvas'); c2.width = c2.height = 128;
  const h = c2.getContext('2d'); h.fillStyle = '#d2232a'; h.fillRect(46, 8, 36, 112); h.fillRect(8, 46, 112, 36);
  const cross = new THREE.CanvasTexture(c2); cross.colorSpace = THREE.SRGBColorSpace;
  const c3 = document.createElement('canvas'); c3.width = 256; c3.height = 128;
  const k = c3.getContext('2d'); k.fillStyle = k.strokeStyle = '#1f3fa8'; k.font = '900 100px "Arial Black", "Noto Sans CJK TC", sans-serif'; k.textAlign = 'center'; k.textBaseline = 'middle'; k.lineJoin = 'round'; k.lineWidth = 9; k.strokeText('✱119', 128, 70); k.fillText('✱119', 128, 70);   // 粗體：填色再描邊加粗
  const n119 = new THREE.CanvasTexture(c3); n119.colorSpace = THREE.SRGBColorSpace;
  const c4 = document.createElement('canvas'); c4.width = 512; c4.height = 256;
  const e = c4.getContext('2d'); e.translate(512, 0); e.scale(-1, 1); e.fillStyle = '#d2232a'; e.font = 'bold 250px sans-serif'; e.textAlign = 'center'; e.textBaseline = 'middle'; e.fillText('119', 256, 136);
  const emt = new THREE.CanvasTexture(c4); emt.colorSpace = THREE.SRGBColorSpace;
  const c5 = document.createElement('canvas'); c5.width = 512; c5.height = 192;
  const r = c5.getContext('2d'); r.fillStyle = '#d6f23c'; r.fillRect(0, 0, 512, 192);
  r.fillStyle = '#d2232a';   // 車尾紅黃 V 形反光條 (尖端朝上)
  for (let i = -2; i < 5; i++) { r.beginPath(); r.moveTo(256 + i * 0 - 0, 0); r.closePath();
    const y0 = i * 70 - 30; r.beginPath(); r.moveTo(0, y0 + 96); r.lineTo(256, y0); r.lineTo(512, y0 + 96); r.lineTo(512, y0 + 96 + 34); r.lineTo(256, y0 + 34); r.lineTo(0, y0 + 96 + 34); r.closePath(); r.fill(); }
  const rear = new THREE.CanvasTexture(c5); rear.colorSpace = THREE.SRGBColorSpace;
  AMB_TEX = { stripe, cross, n119, emt, rear };
  return AMB_TEX;
}
function makeAmbulance() {
  const o = makeCarObject('van', '#f7f8fa', 'none', false);   // 廂型車車身漆成白色
  const { root, meta, own } = o;
  const L = meta.L, Wd = meta.W, H = meta.H || 1.9;
  const tex = ambTextures();
  const white = new THREE.MeshStandardMaterial({ color: '#f7f8fa', roughness: 0.4, metalness: 0.2 }); own.push(white);
  // 高頂車廂：側面輪廓依擋風玻璃的斜度向上延伸 (前緣)，後緣依後窗斜度，底部與車尾齊平；不是方塊
  const y0 = H - 0.1, y1 = H + 0.38;
  const zf0 = 0.98 - 0.385 * (y0 - 1.92), zf1 = 0.98 - 0.385 * (y1 - 1.92);   // 擋風玻璃線 (z=0.98,y=1.92)，每升 1 m 後退 0.385 m
  const rs = (2.42 - 2.30) / (1.92 - 1.14), zr0 = -2.30 + rs * (y0 - 1.92), zr1 = -2.30 + rs * (y1 - 1.92);   // 後緣沿後窗玻璃線 (z=-2.30,y=1.92 → z=-2.42,y=1.14) 向上延伸，不突出
  const shp = new THREE.Shape(); shp.moveTo(zr0, y0); shp.lineTo(zf0, y0); shp.lineTo(zf1, y1); shp.lineTo(zr1, y1); shp.closePath();
  const hg = new THREE.ExtrudeGeometry(shp, { depth: Wd * 0.98, bevelEnabled: false });
  hg.rotateY(-Math.PI / 2); hg.translate(Wd * 0.49, 0, 0); own.push(hg);
  const hump = new THREE.Mesh(hg, white);
  hump.castShadow = true; root.add(hump);
  const sm = new THREE.MeshBasicMaterial({ map: tex.stripe, transparent: true, toneMapped: false, side: THREE.DoubleSide }); own.push(sm);
  const cm = new THREE.MeshBasicMaterial({ map: tex.cross, transparent: true, toneMapped: false, side: THREE.DoubleSide }); own.push(cm);
  for (const sx of [1, -1]) {
    const st = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.9, L * 0.9 / 4), sm);
    st.position.set(sx * (Wd / 2 + 0.012), 0.72, 0); st.rotation.y = sx * Math.PI / 2; st.scale.x = sx; root.add(st);
    const cr = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), cm);
    cr.position.set(sx * (Wd / 2 + 0.014), 1.02, L * 0.12); cr.rotation.y = sx * Math.PI / 2; root.add(cr);
  }
  // 車頂紅色警示燈 (前後各一排，左右交替閃爍) + 光暈
  const lights = [];
  for (const [zz, sgn] of [[0.62, 1], [-1.95, -1]]) for (const sx of [-1, 1]) {
    const mat = new THREE.MeshBasicMaterial({ color: '#ff2a2a', toneMapped: false }); own.push(mat);
    const b = new THREE.Mesh(new THREE.BoxGeometry(Wd * 0.4, 0.1, 0.16), mat);
    b.position.set(sx * Wd * 0.22, H + 0.4, zz + sgn * 0.1); root.add(b);
    const sp = new THREE.SpriteMaterial({ map: HEAD_TEX(), color: '#ff3030', transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0.9 }); own.push(sp);
    const gl = new THREE.Sprite(sp); gl.scale.set(1.5, 1.5, 1); gl.position.copy(b.position); gl.position.y += 0.08; root.add(gl);
    lights.push({ mat, sp, phase: sx > 0 ? 0 : 1 });
  }
  const tm = new THREE.MeshBasicMaterial({ map: tex.n119, transparent: true, toneMapped: false, side: THREE.DoubleSide }); own.push(tm);
  const em = new THREE.MeshBasicMaterial({ map: tex.emt, transparent: true, toneMapped: false }); own.push(em);
  for (const sx of [1, -1]) {   // 側面窗上藍色 119
    const p = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.55), tm);
    p.position.set(sx * (Wd / 2 + 0.016), 1.5, -L / 3); p.rotation.y = sx * Math.PI / 2; root.add(p);
  }
  const rm = new THREE.MeshBasicMaterial({ map: tex.rear, toneMapped: false, side: THREE.DoubleSide }); own.push(rm);
  const rp = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 0.94, 0.62), rm);   // 車尾下緣 V 形反光條
  rp.rotation.y = Math.PI; rp.scale.y = -1; rp.position.set(0, 0.62, -L / 2 - 0.02); root.add(rp);
  const gm2 = new THREE.MeshBasicMaterial({ color: '#1b2229' }); own.push(gm2);
  for (const sx of [-1, 1]) {   // 車尾雙開門玻璃窗
    const w = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 0.38, 0.62), gm2); w.rotation.y = Math.PI; w.position.set(sx * Wd * 0.22, 1.42, -L / 2 - 0.02); root.add(w);
  }
  const tl = new THREE.MeshBasicMaterial({ color: '#d21f1f', toneMapped: false }); own.push(tl);
  for (const sx of [-1, 1]) {   // 車尾上方、下方紅色尾燈
    const u = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.05), tl); u.position.set(sx * Wd * 0.36, H + 0.05, -L / 2 - 0.03); root.add(u);
    const d = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.05), tl); d.position.set(sx * Wd * 0.44, 0.72, -L / 2 - 0.03); root.add(d);
  }
  const hood = new THREE.Mesh(new THREE.PlaneGeometry(Wd * 0.94, Wd * 0.47), em);   // 引擎蓋紅色反向 119
  const hs = (1.16 - 1.02) / (L / 2 - 1.28), hz0 = L * 0.37;   // 引擎蓋由擋風玻璃底 (z=1.28, y=1.16) 向車頭斜降到 (L/2, 1.02)：字貼著斜面，不被蓋面切掉
  hood.rotation.x = -Math.PI / 2 + Math.atan(hs); hood.position.set(0, 1.16 - (hz0 - 1.28) * hs + 0.03, hz0); root.add(hood);
  if (o.sticker) o.sticker.visible = false;
  return { ...o, lights, L, Wd };
}
function clearAmbulance() {
  if (!AMB) return;
  disposeCarObject(AMB.o); AMB = null;
}
function startAmbulance(cause) {
  clearAmbulance();
  const o = makeAmbulance();
  const stopX = 0.4, z = 7.3;   // 固定停車點 (不隨警衛倒下的位置變動)：畫面中下方，車頭離誠愛樓有一段距離
  const D = 28, T = 4.0;   // 從 28 公尺外 (左下方畫面外) 開來，減速停妥
  o.root.position.set(stopX - D, 0, z); o.root.rotation.y = Math.PI / 2;
  W.scene.add(o.root);
  AMB = { o, cause, stopX, z, D, T, t: 0, wait: 0, done: false, x: stopX - D };
  sfx.siren(6);
}
function updateAmbulance(dt) {
  if (!AMB) return;
  const a = AMB; a.t += dt;
  const u = Math.min(1, a.t / a.T), x = a.stopX - a.D * (1 - u) * (1 - u);
  const dx = x - a.x; a.x = x;
  a.o.root.position.x = x;
  a.o.wheels.forEach((w) => { w.rotation.x += dx / (a.o.meta.wr || 0.34); });
  for (const l of a.o.lights) { const on = (Math.floor(a.t * 5) + l.phase) % 2 === 0; l.mat.color.set(on ? '#ff3030' : '#5a1212'); l.sp.opacity = on ? 0.95 : 0.05; }
  if (u >= 1 && !a.done) {
    a.wait += dt;
    if (a.wait >= 1.0) { a.done = true; showDeadScreen(a.cause); }   // 停妥後 1 秒才出現結果畫面
  }
}

// ---------------------------------------------------------------- 放大檢視
function drawZoom(c, tms = 0) {
  const cv = $('zoomCanvas'), g = cv.getContext('2d'), w = cv.width, h = cv.height;
  const sun = level.env === 'sun', night = level.env === 'night';
  const bg = g.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, sun ? '#4b6a86' : night ? '#1c2636' : '#3b4a58'); bg.addColorStop(0.7, '#1b2733'); bg.addColorStop(1, '#0a0f15');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // 擋風玻璃反光
  g.fillStyle = `rgba(255,255,255,${sun ? 0.13 : 0.07})`;
  g.beginPath(); g.moveTo(w * 0.05, 0); g.lineTo(w * 0.38, 0); g.lineTo(w * 0.12, h); g.lineTo(0, h); g.fill();
  g.beginPath(); g.moveTo(w * 0.55, 0); g.lineTo(w * 0.7, 0); g.lineTo(w * 0.46, h); g.lineTo(w * 0.36, h); g.fill();
  // 儀表板暗影與 A 柱
  const dash = g.createLinearGradient(0, h * 0.78, 0, h);
  dash.addColorStop(0, 'rgba(0,0,0,0)'); dash.addColorStop(1, 'rgba(0,0,0,.85)');
  g.fillStyle = dash; g.fillRect(0, h * 0.78, w, h * 0.22);
  g.fillStyle = '#0b0d10'; g.beginPath(); g.moveTo(w, 0); g.lineTo(w, h); g.lineTo(w * 0.93, h); g.lineTo(w * 0.965, 0); g.fill();
  // 玻璃上的灰塵
  let ds = (c.zseed ||= 1 + Math.floor(Math.random() * 2e9)) % 2147483647;   // 固定亂數：員工證搖晃時每格重畫，灰塵不能閃爍
  const dr = () => (ds = (ds * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${dr() * 0.07})`; g.fillRect(dr() * w, dr() * h, 2 + dr() * 3, 2); }
  if (c.kind === 'staffOk' || c.kind === 'staffFake') {   // 沒貼停車證：駕駛的手拿著員工證，稍微搖晃
    const t = tms / 1000;
    const sx = Math.sin(t * 2.1) * 9 + Math.sin(t * 3.7 + 1) * 4, sy = Math.sin(t * 1.6 + 0.8) * 6 + Math.sin(t * 4.1) * 2, rot = -0.06 + Math.sin(t * 1.9 + 0.4) * 0.045;
    if (!c.idCanvas) { c.idCanvas = document.createElement('canvas'); c.idCanvas.width = 420; c.idCanvas.height = 264; drawStaffId(c.idCanvas.getContext('2d'), 420, 264, c.school[0], c.school[1], c.serial);
      if (night || c.school[0] === GHOST_SCHOOL[0]) { const q = c.idCanvas.getContext('2d'); q.globalCompositeOperation = 'source-atop'; q.fillStyle = c.school[0] === GHOST_SCHOOL[0] ? 'rgba(3,9,6,0.9)' : c.glareMesh ? 'rgba(3,9,6,0.88)' : 'rgba(4,8,14,0.5)'; q.fillRect(0, 0, 420, 264); q.globalCompositeOperation = 'source-over'; } }   // 紙仙壇的證件：壓暗 90%
    const ghost = c.school && c.school[0] === GHOST_SCHOOL[0];
    if (ghost) {   // 紙仙壇：看超過 1 秒，擋風玻璃上隱約透出墨綠色的「吶喊」臉
      const el = (tms - zoomT0) / 1000, a = Math.max(0, Math.min(1, (el - 1) / 1.6)) * 0.26;
      if (a > 0) {
        if (!c.ghostCanvas) {
          const fc = c.ghostCanvas = document.createElement('canvas'); fc.width = 360; fc.height = 560;
          const f = fc.getContext('2d'); f.fillStyle = '#35575f';
          f.beginPath(); f.moveTo(180, 16);
          f.bezierCurveTo(262, 16, 292, 120, 280, 230); f.bezierCurveTo(272, 330, 232, 420, 180, 500);
          f.bezierCurveTo(128, 420, 88, 330, 80, 230); f.bezierCurveTo(68, 120, 98, 16, 180, 16); f.fill();
          f.beginPath(); f.moveTo(180, 480); f.bezierCurveTo(150, 520, 60, 530, 0, 560); f.lineTo(360, 560); f.bezierCurveTo(300, 530, 210, 520, 180, 480); f.fill();   // 肩膀
          for (const sx of [-1, 1]) {   // 兩手按在臉頰
            f.save(); f.translate(180 + sx * 108, 300); f.rotate(sx * 0.2); f.beginPath(); f.ellipse(0, 0, 34, 70, 0, 0, Math.PI * 2); f.fill(); f.restore();
          }
          f.globalCompositeOperation = 'destination-out'; f.fillStyle = '#000';
          for (const ex of [138, 222]) { f.beginPath(); f.ellipse(ex, 190, 25, 33, 0, 0, Math.PI * 2); f.fill(); }   // 眼窩
          for (const nx of [168, 192]) { f.beginPath(); f.ellipse(nx, 268, 4, 9, 0, 0, Math.PI * 2); f.fill(); }      // 鼻孔
          f.beginPath(); f.ellipse(180, 372, 31, 60, 0, 0, Math.PI * 2); f.fill();                                    // 張大的嘴
          f.lineWidth = 6; f.strokeStyle = '#000'; f.lineCap = 'round';
          f.beginPath(); f.moveTo(112, 150); f.quadraticCurveTo(138, 128, 164, 146); f.moveTo(196, 146); f.quadraticCurveTo(222, 128, 248, 150); f.stroke();   // 眉
          for (const sx of [-1, 1]) { f.beginPath(); f.moveTo(180 + sx * 100, 262); f.lineTo(180 + sx * 106, 322); f.moveTo(180 + sx * 118, 262); f.lineTo(180 + sx * 124, 322); f.stroke(); }   // 指縫
        }
        g.save(); g.globalAlpha = a; g.translate(w * 0.74 + Math.sin(el * 0.9) * 5, h * 0.05); const k = h * 0.8 / 560; g.scale(k, k);
        g.drawImage(c.ghostCanvas, -180, 0); g.restore();
      }
    }
    g.save();
    g.translate(w * 0.36 + sx, h * 0.36 + sy); g.rotate(rot);
    // 手的結構 (參考真人照片)：握拳，證件立在拳頭上方——證件下緣夾在「拇指 (在證件前面)」與「食指側面 (在證件後面)」之間；
    // 四根手指彎曲、橫向疊在證件下方，指尖朝左；手背往右下方接手腕與袖子。
    const skin0 = ghost ? '#4a6a72' : '#d6a07a', skinD0 = ghost ? '#34505a' : '#b98059', skinL0 = ghost ? '#58797f' : '#e4b794';   // 紙仙壇：介於藍綠之間的灰青色
    const dm = (hx, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hx.substr(i, 2), 16) * f).toString(16).padStart(2, '0')).join('');   // 夜間壓暗
    const nf = night ? (ghost || c.glareMesh ? 0.35 : 0.5) : 1;
    const skin = dm(skin0, nf), skinD = dm(skinD0, nf), skinL = dm(skinL0, nf), sleeve = dm('#4a6a8f', nf), cuff = dm('#e8e8e2', nf);
    const cap = (x1, y1, x2, y2, r, col) => { g.strokeStyle = col; g.lineWidth = r * 2; g.lineCap = 'round'; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
    // 前臂 + 袖口 (往右下方)
    g.fillStyle = sleeve; g.beginPath(); g.moveTo(140, 330); g.lineTo(270, 330); g.lineTo(380, 700); g.lineTo(190, 700); g.closePath(); g.fill();
    g.fillStyle = cuff; g.beginPath(); g.moveTo(138, 322); g.lineTo(272, 322); g.lineTo(279, 350); g.lineTo(134, 350); g.closePath(); g.fill();
    g.fillStyle = skinD; g.beginPath(); g.moveTo(130, 160); g.lineTo(250, 160); g.lineTo(276, 330); g.lineTo(140, 330); g.closePath(); g.fill();   // 手腕
    // 手背 (拳頭右半部)
    g.fillStyle = skin; g.beginPath(); g.moveTo(40, 150); g.lineTo(215, 130); g.quadraticCurveTo(268, 200, 262, 320); g.lineTo(60, 360); g.closePath(); g.fill();
    // 四根彎曲的手指，由上而下 (食指在最上，靠在證件後方)；指尖朝左
    const fingers = [[-70, 158], [-50, 214], [-30, 270], [-12, 322]];
    const sh = (x) => 150 - (150 - x) * 0.8;                  // 手指縮短 1/5 (指根固定在右側，指尖往右縮)
    fingers.forEach(([x0, y], i) => {
      const x = sh(x0);
      cap(x, y, 150, y + 4, 26, i % 2 ? skin : skinL);
      cap(x, y + 22, 150, y + 26, 3, skinD);                 // 指縫陰影
      g.fillStyle = skinD; g.beginPath(); g.ellipse(sh(x0 + 62), y, 3, 18, 0, 0, Math.PI * 2); g.fill();   // 指節紋
      g.fillStyle = skinD; g.beginPath(); g.ellipse(sh(x0 + 86), y, 3, 16, 0, 0, Math.PI * 2); g.fill();
    });
    // 證件 (下緣靠在四指上)
    g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 22; g.shadowOffsetY = 9;
    g.drawImage(c.idCanvas, -210, -132);
    g.shadowColor = 'transparent';
    g.lineCap = 'butt';
    g.restore();
  }
  if (c.kind !== 'none' && c.kind !== 'staffOk' && c.kind !== 'staffFake') {
    g.save();
    g.translate(w * 0.5, h * 0.5); g.rotate(-0.025);
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 24; g.shadowOffsetY = 10;
    g.translate(-290, -218);
    // 在暫存畫布繪製後貼上，確保陰影套用
    const tmp = document.createElement('canvas'); tmp.width = 580; tmp.height = 436;
    drawSticker(tmp.getContext('2d'), 580, 436, c.kind, c.serial);
    if (night) { const q = tmp.getContext('2d'); q.globalCompositeOperation = 'source-atop'; q.fillStyle = c.glareMesh ? 'rgba(3,9,6,0.88)' : 'rgba(4,8,14,0.5)'; q.fillRect(0, 0, 580, 436); }   // 夜間：停車證調暗
    g.drawImage(tmp, 0, 0);
    g.restore();
  }
  if (c.glareMesh && night) {   // 夜間反光車：證件與手壓暗 (紙仙壇不論是否反光車都固定壓 90%)
  } else if (c.glareMesh) {   // 反光車：反光會擋住停車證 (斜向亮帶 + 薄霧，只留部分縫隙可辨識)
    g.fillStyle = 'rgba(214,232,246,0.38)'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(244,250,255,0.88)';
    for (const [x, ww] of [[0.05, 0.16], [0.40, 0.10], [0.62, 0.20]]) { g.beginPath(); g.moveTo(w * x, 0); g.lineTo(w * (x + ww), 0); g.lineTo(w * (x + ww - 0.3), h); g.lineTo(w * (x - 0.3), h); g.fill(); }
  }
  // 玻璃表面反光 (最上層)
  const sh = g.createLinearGradient(0, 0, w, h);
  sh.addColorStop(0, 'rgba(255,255,255,.10)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(255,255,255,.05)');
  g.fillStyle = sh; g.fillRect(0, 0, w, h);
  if (sun) { const gl = g.createRadialGradient(w * 0.85, h * 0.08, 5, w * 0.85, h * 0.08, w * 0.45); gl.addColorStop(0, 'rgba(255,245,210,.55)'); gl.addColorStop(1, 'rgba(255,245,210,0)'); g.fillStyle = gl; g.fillRect(0, 0, w, h); }
}

// ---------------------------------------------------------------- 流程
let freeNight = false;   // 川流不息：目前是否為夜晚
function setFreeNight(v) {
  freeNight = v; W.setEnv(v ? 'night' : 'sun');
  cars.forEach((c) => c.heads && c.heads.forEach((h) => { h.visible = v; }));
  $('btnDN').textContent = v ? '☀ 切換白天' : '🌙 切換夜晚';
}
function applyLevelEnv() {
  W.setEnv(level.free && freeNight ? 'night' : level.env);
  shade.mode = level.shade;
  W.overlayMat.uniforms.uMode.value = { none: 0, static: 1, clouds: 2 }[level.shade];
  setCloudCount(level.clouds || 3);
  updateClouds(0); W.syncClouds();
  const ll = W.scene.getObjectByName('lane_lines');   // 第三關起地面標線消失
  if (ll) ll.visible = !level.loose && !level.fixed;
  A.booth.visible = barrier.group.visible = exitBarrier.group.visible = !!level.fixed;
  barrier.open = barrier.target = 0; barrier.group.rotation.z = 0;
}

function resetCarsAndState() {
  clearAmbulance();
  [...cars].forEach(removeCar);
  cars = []; lane = [];
  fx.splice(0).forEach((f) => { W.scene.remove(f.s); f.s.material.dispose(); });
  guard.x = -1.9; guard.z = 3; guard.yaw = Math.PI; guard.vx = guard.vz = 0; guard.kx = guard.kz = 0; guard.stun = 0; guard.fall = 0;
  guard.root.rotation.set(0, guard.yaw, 0); guard.root.position.set(guard.x, 0, guard.z);
  if (level?.fixed) { guard.x = BOOTH_GUARD.x; guard.z = BOOTH_GUARD.z; guard.yaw = -Math.PI / 2; guard.root.rotation.set(0, guard.yaw, 0); guard.root.position.set(guard.x, BOOTH_GUARD.y, guard.z); }
  Object.assign(S, {
    ghostSeen: false, ghostAt: rand(30, 65), t: 0, score: 0, hp: 100, spawnTimer: 1.2, exitTimer: 4, spawnDelay: 1.0, tutIdx: 0, tutGood: 0, ending: false,
    passOk: 0, passBad: 0, rejOk: 0, rejBad: 0, waitSec: 0, waitN: 0, rushes: 0, hits: 0, cause: null, cloudT: 0, walk: 0, sunSec: 0, danger: 0,
    tutSpawned: null, tutFinishing: false, inShade: false,
  });
  zoomHeld = false; zooming = false; zoomCar = null;
  $('zoom').classList.add('hidden');
  $('toasts').innerHTML = '';
  $('heat').style.opacity = 0;
}

function toMenu() {
  phase = 'menu';
  level = LEVELS[1];
  resetCarsAndState();
  applyLevelEnv();
  $('hud').classList.add('hidden');
  document.body.classList.remove('free');
  showScreen(`<div class="card">
    <h1>校門守護者</h1>
    <div class="sub">站崗的一天 · 烈日 · 車流 · 路怒症</div>
    <p>你是一名校門警衛。審核每一輛駛入校門的車輛，<br>憑擋風玻璃上的停車證決定<b>放行</b>或<b>拒絕</b>。</p>
    <div class="row">
      <button class="btn go" id="bTut">教學關（建議新手）</button>
      <button class="btn" id="bStart">直接開始：第一關</button>
    </div>
    <div class="row" style="margin-top:8px"><span style="color:#9fb2c6;align-self:center;font-size:14px">選擇關卡：</span>
      ${LEVELS.slice(1).map((l) => `<button class="btn alt small" data-lv="${l.id}">${l.name.split('｜')[0]}</button>`).join('')}
    </div>
    ${touchUI ? `<div class="keys">
      <span>🕹 左下角搖桿</span><span>移動警衛</span>
      <span>【查看停車證】（按住）</span><span>走到車輛駕駛側後，放大查看停車證</span>
      <span>【放行】【拒絕】</span><span>判斷後點擊</span>
      <span>⏸ 左上角</span><span>暫停</span>
    </div><p class="sub" style="margin:10px 0 0;font-size:13px">📱 建議將手機<b>橫向</b>使用，畫面更寬</p>` : `<div class="keys">
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / 方向鍵</span><span>移動警衛</span>
      <span><kbd>空白</kbd>（按住）</span><span>走到車輛駕駛側後，放大查看停車證</span>
      <span><kbd>J</kbd></span><span>放行　（也可點畫面按鈕）</span>
      <span><kbd>K</kbd></span><span>拒絕</span>
      <span><kbd>P</kbd> / <kbd>Esc</kbd>　<kbd>M</kbd></span><span>暫停　/　靜音</span>
    </div>`}</div>`);
  $('bTut').onclick = () => { initAudio(); sfx.click(); startLevel(0); };
  $('bStart').onclick = () => { initAudio(); sfx.click(); startLevel(1); };
  document.querySelectorAll('[data-lv]').forEach((b) => { b.onclick = () => { initAudio(); sfx.click(); startLevel(+b.dataset.lv); }; });
}

function startLevel(id) {
  level = LEVELS[id];
  freeNight = false;
  resetCarsAndState();
  applyLevelEnv();
  phase = 'intro';
  $('hud').classList.remove('hidden');
  $('lvlName').textContent = level.name;
  $('hudL').classList.toggle('solo', !!(level.tut || level.free));
  $('timeRow').classList.toggle('hidden', !!(level.tut || level.free));
  $('scoreRow').classList.toggle('hidden', !!(level.tut || level.free));
  $('hpBox').classList.toggle('hidden', !level.heat);
  $('rules').classList.toggle('hidden', !!level.free);
  if (!window.__rulesInit) {   // 規則面板可收折；手機 (觸控) 預設收起，避免遮住畫面與體力條
    window.__rulesInit = true;
    const rp = $('rules');
    if (document.body.classList.contains('touch')) rp.classList.add('shut');
    rp.addEventListener('click', () => rp.classList.toggle('shut'));   // 整個規則框都可點，點一下收折/展開
  }
  document.body.classList.toggle('free', !!level.free);
  $('btnDN').textContent = '🌙 切換夜晚';
  $('rulesStaff').classList.toggle('hidden', !level.staff);
  $('ownSchool').textContent = OWN_SCHOOL + '／附設醫院';
  $('ruleOk').innerHTML = `✔ 綠色 · ${CURRENT_YEAR}年度 · 汽車證`; $('ruleNo').innerHTML = `✘ 未貼證　✘ 過期(${CURRENT_YEAR - 1})<br>✘ 機車專用　✘ 藍色訪客證`;
  setMsg('');
  updateHud();
  const body = level.tut
    ? `<p>跟著提示，練習一次完整的檢查流程：<b>移動 → 放大查看 → 放行／拒絕</b>。</p>
       <div class="ruleBox"><b>放行規則</b><br>✔ <span style="color:#7ee2a0">綠色</span>、<b>${CURRENT_YEAR}年度</b>、<b>汽車</b>停車證，貼在擋風玻璃左側（駕駛側）<br>
       ✘ 沒貼證、過期（${CURRENT_YEAR - 1}）、機車專用、藍色訪客證 → 一律拒絕</div>`
    : level.free ? `<p>${level.desc}</p>` : `<p>${level.desc}</p>
       <div class="ruleBox">⏱ 本關時間 ${level.time} 秒<br>${level.rule ? `<span style="color:#ffd36b">${level.rule}</span><br>` : ''}放行合規車輛 <b style="color:#7ee2a0">+10</b>　誤拒合規車輛 <b style="color:#ff9a90">−10</b>　放進違規車輛 <b style="color:#ff9a90">−15</b></div>`;
  showScreen(`<div class="card"><h2>${level.name}</h2>${body}
    <div class="row"><button class="btn go" id="bGo">開始 <kbd>Enter</kbd></button><button class="btn alt" id="bBack">回主選單</button></div></div>`);
  $('bGo').onclick = beginPlay;
  $('btnDN').onclick = () => { if (phase === 'play' && level.free) { sfx.click(); setFreeNight(!freeNight); } };
  $('bBack').onclick = () => { sfx.click(); toMenu(); };
}

function beginPlay() {
  if (phase !== 'intro') return;
  initAudio(); sfx.click();
  hideScreen();
  phase = 'play';
  W.camOpt.fov = level.free ? CAM7_FOV : FOV_STD; W.resize();
  W.setTower(!!(level.free || level.fixed));   // 玻璃大樓：只在交通迷與第六關顯示
  if (level.free) cam7Apply();
  else if (level.fixed) { W.camera.position.set(CAM6_POS[0], CAM6_POS[1], CAM6_POS[2]); W.camera.lookAt(CAM6_LOOK[0], CAM6_LOOK[1], CAM6_LOOK[2]); }   // 第六關：鏡頭拉近、對準警衛亭
  else { W.camera.position.copy(W.CAM_BASE); W.camera.lookAt(W.CAM_LOOK); }
  if (level.tut) setMsg(touchUI ? '歡迎來到校門！<br>' + JOY_TIP : '歡迎來到校門！第一輛車正在駛來…');
}

// ---------------------------------------------------------------- 現況 vs 理想校門 對照
const RUN_KEY = 'schoolguard.runs.v2';   // v2：加入夜間關後關卡編號改變 (7 = 理想校門)
function loadRuns() { try { return JSON.parse(localStorage.getItem(RUN_KEY) || '{}') || {}; } catch { return {}; } }
function saveRun(lv, decided) {
  if (!decided) return;
  const runs = loadRuns();
  runs[lv.id] = { n: decided, t: Math.min(S.t, lv.time), walk: S.walk, sun: S.sunSec, danger: S.danger, hits: S.hits, wait: S.waitN ? S.waitSec / S.waitN : 0 };
  try { localStorage.setItem(RUN_KEY, JSON.stringify(runs)); } catch {}
}
// 第 2~6 關 (現況：警衛站在校門兩側) 與第 7 關 (中島式警衛亭) 的「每 10 輛車」平均值對照
function compareHtml() {
  const runs = loadRuns(), cur = runs[7];
  const OLD_IDS = [2, 3, 4, 5, 6];
  const old = OLD_IDS.map((i) => runs[i]).filter(Boolean);
  if (!cur) return '';
  if (!old.length) return '<div class="ruleBox">📊 <b>現況對照</b>：還沒有第 2～6 關（警衛站在校門兩側）的紀錄。先玩過那幾關，這裡就會並排顯示差異。</div>';
  const sum = (k) => old.reduce((a, r) => a + r[k], 0), n = sum('n');
  const per = (v, nn) => (nn ? (v / nn) * 10 : 0);
  const rows = [
    ['走動距離（公尺）', per(sum('walk'), n), per(cur.walk, cur.n)],
    ['烈日曝曬（秒）', per(sum('sun'), n), per(cur.sun, cur.n)],
    ['離車頭過近（次）', per(sum('danger'), n), per(cur.danger, cur.n)],
    ['被車輛撞到（次）', per(sum('hits'), n), per(cur.hits, cur.n)],
  ];
  const f = (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0));
  const body = rows.map(([lab, a, b]) => `<span>${lab}</span><b>${f(a)}　→　<span style="color:#7ee2a0">${f(b)}</span></b>`).join('');
  return `<div class="ruleBox" style="margin-top:14px"><b>📊 現況 vs 中島式警衛亭</b>（每處理 10 輛車的平均）<br>
    <span style="color:#9fb2c6;font-size:12px">現況 = 你玩過的第 ${old.length ? OLD_IDS.filter((i) => runs[i]).join('、') : ''} 關（共 ${n} 輛）；右邊 = 本關（${cur.n} 輛）。兩邊車流是隨機的，並非完全相同的車輛，僅供粗略比較。</span>
    <div class="stats" style="margin:8px 0 2px">${body}</div></div>`;
}

function endLevel() {
  phase = 'result';
  zooming = false; $('zoom').classList.add('hidden');
  const total = S.passOk + S.passBad + S.rejOk + S.rejBad;
  const good = S.passOk + S.rejOk;
  const acc = total ? good / total : 0;
  let rank = acc >= 0.92 && S.passBad === 0 ? 'S' : acc >= 0.8 ? 'A' : acc >= 0.6 ? 'B' : 'C';
  // 等待審核太久要降評價：平均每輛車停好後等多久才被處理 (包含結束時還在等的車)；避免放行 1~2 輛後故意把其餘車輛擋在門外
  const avgWait = S.waitN ? S.waitSec / S.waitN : 0;
  const waitDrop = avgWait > 14 ? 2 : avgWait > 8 ? 1 : 0;
  const RANKS = ['S', 'A', 'B', 'C'];
  if (waitDrop) rank = RANKS[Math.min(3, RANKS.indexOf(rank) + waitDrop)];
  const hasNext = level.id < LEVELS.length - 1;
  const decided = total;
  if (level.id >= 1 && level.id <= 7) saveRun(level, decided);
  const cmp = level.id === 7 ? compareHtml() : '';
  showScreen(`<div class="card"><h2>${level.name}　結束</h2>
    <div class="rank">${rank}</div>
    <div style="color:#9fb2c6">判斷正確率 ${(acc * 100).toFixed(0)}%</div>
    ${waitDrop ? `<div style="color:#ff9b8a">車輛等候審核過久（平均 ${avgWait.toFixed(1)} 秒），評價降 ${waitDrop} 級</div>` : ''}
    <div class="stats">
      <span>總分</span><b>${S.score}</b>
      <span>判斷結果</span><b class="jr"><i>放行 ${S.passOk}</i><i>攔下 ${S.rejOk}</i><i>誤拒 ${S.rejBad}</i><i>誤放 ${S.passBad}</i></b>
      <span>等候審核平均</span><b>${avgWait.toFixed(1)} 秒<span class="sub">（累積 ${S.waitSec.toFixed(0)} 秒）</span></b>
      ${level.impatient ? `<span>不耐煩闖入</span><b>${S.rushes}</b>` : ''}
      ${level.heat ? `<span>剩餘體力</span><b>${Math.round(S.hp)}</b>` : ''}
      <span>走動距離</span><b>${S.walk.toFixed(0)} 公尺</b>
      ${level.heat ? `<span>烈日曝曬</span><b>${S.sunSec.toFixed(0)} 秒</b>` : ''}
      ${level.fixed ? '' : `<span>離車頭過近<span class="sub">（危險！）</span></span><b>${S.danger} 次</b>`}
    </div>
    ${cmp}
    <div class="row">${hasNext ? '<button class="btn go" id="bNext">下一關 <kbd>Enter</kbd></button>' : ''}
    <button class="btn" id="bAgain">再玩一次</button><button class="btn alt" id="bMenu">主選單</button></div></div>`);
  if (hasNext) $('bNext').onclick = () => { sfx.click(); startLevel(level.id + 1); };
  if (level.id === 7) showScreenExtra('🎉 計分關卡全部完成！下一關「川流不息」是沒有任何任務的休閒模式。');
  else if (!hasNext) showScreenExtra('🎉 全部關卡完成！感謝你守護校門的辛勞。');
  $('bAgain').onclick = () => { sfx.click(); startLevel(level.id); };
  $('bMenu').onclick = () => { sfx.click(); toMenu(); };
}
function showScreenExtra(t) { const c = document.querySelector('#screen .card'); if (c) c.insertAdjacentHTML('beforeend', `<p style="color:#ffd36b;margin-top:14px">${t}</p>`); }

function tutorialDone() {
  phase = 'result';
  showScreen(`<div class="card"><h2>🎓 教學完成！</h2>
    <p>你答對了 <b>${S.tutGood}</b> / ${TUT.length} 輛。</p>
    <div class="ruleBox">接下來的關卡：<br>
      ☁ 第 1 關：陰天，輕鬆練習<br>
      ☀ 第 2 關：熱情的沙漠，烈日讓體力下降，到<b>陰影</b>休息；開始出現持<b>員工證</b>的車<br>
      ⛅ 第 3 關：雲朵飄移，陰影位置會變<br>
      😠 第 4 關：不耐煩的駕駛，<b>別站在車道上</b><br>
      🌙 第 5 關：夜勤校門，視線差，證件偏暗；校內有出校的車<br>
      🚗 第 6 關：車水馬龍，所有狀況同時出現<br>
      🏢 第 7 關：理想校門，警衛室加擋桿，不用曬太陽、不用奔波</div>
    <div class="row"><button class="btn go" id="bNext">開始第一關 <kbd>Enter</kbd></button><button class="btn" id="bAgain">再練習一次</button><button class="btn alt" id="bMenu">主選單</button></div></div>`);
  $('bNext').onclick = () => { sfx.click(); startLevel(1); };
  $('bAgain').onclick = () => { sfx.click(); startLevel(0); };
  $('bMenu').onclick = () => { sfx.click(); toMenu(); };
}

function togglePause() {
  if (phase === 'play') {
    phase = 'paused'; zooming = false; $('zoom').classList.add('hidden');
    showScreen(`<div class="card"><h2>⏸ 暫停</h2><div class="row"><button class="btn go" id="bResume">繼續 <kbd>P</kbd></button><button class="btn" id="bRestart">重新開始本關</button><button class="btn alt" id="bMenu">主選單</button></div></div>`);
    $('bResume').onclick = togglePause;
    $('bRestart').onclick = () => startLevel(level.id);
    $('bMenu').onclick = toMenu;
  } else if (phase === 'paused') { hideScreen(); phase = 'play'; }
}

// ---------------------------------------------------------------- 輸入
const MOVE = { KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
window.addEventListener('keydown', (e) => {
  if (e.repeat && e.code !== 'Space') { if (MOVE[e.code]) e.preventDefault(); return; }
  if (e.code === 'Space' || MOVE[e.code]) e.preventDefault();
  keys[e.code] = true;
  if (e.code === 'KeyM') { muted = toggleMute(); toast(muted ? '🔇 靜音' : '🔊 開啟聲音', 'info', 0, 3, 0); }
  if (e.code === 'Enter') {
    if (phase === 'intro') beginPlay();
    else if (phase === 'result') { const b = $('bNext'); if (b) b.click(); }
  }
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyN' && level?.free && phase === 'play') setFreeNight(!freeNight);
  if (phase === 'play') {
    if (e.code === 'KeyJ') { initAudio(); decide(true); }
    if (e.code === 'KeyK') { initAudio(); decide(false); }
    if (e.code === 'Space' && !e.repeat) { initAudio(); zoomHeld = true; }   // 長按的重複事件不算：放行/拒絕後要重新按一次才會再看
  }
});
// iOS Safari 會忽略 viewport 的 user-scalable=no：兩指縮放 (pinch) 要用 gesture 事件與多點觸控擋掉
['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault(), { passive: false }));
['touchstart', 'touchmove'].forEach((n) => document.addEventListener(n, (e) => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false }));
document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
window.addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'Space') zoomHeld = false; });
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; zoomHeld = false; });
$('btnPass').addEventListener('click', () => decide(true));
$('btnReject').addEventListener('click', () => decide(false));
const bz = $('btnZoom');
bz.addEventListener('pointerdown', (e) => { e.preventDefault(); initAudio(); zoomHeld = true; try { bz.setPointerCapture(e.pointerId); } catch {} });
['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => bz.addEventListener(ev, () => { zoomHeld = false; }));

// ---------------------------------------------------------------- 更新
// 進/出校門的車在馬路上直行時，前方同線道若有背景車流，要跟車 (不穿越)；回傳可前進到的最大弧長
function trafficLimitS(c) {
  const hx = Math.sin(c.yaw);
  if (Math.abs(hx) < 0.7) {   // 轉彎中：主要由馬路車流讓它；但正前方若有背景車就先停住，不要壓上去
    const fx = hx, fz = Math.cos(c.yaw);
    for (const q of traffic) {
      const rx = q.root.position.x - c.x, rz = q.root.position.z - c.z;
      const along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
      if (along > 0 && along < (c.L + q.meta.L) / 2 + 3.0 && lat < (c.L + q.meta.L) / 2 * 0.5 + 1.6 && lat < 2.6) { c.frz = (c.frz || 0) + 1 / 60; if (c.frz < 2.0) return c.s; return 1e9; }   // 停太久就慢慢開，免得和對方互卡
    }
    c.frz = 0;
    return 1e9;
  }
  const dir = Math.sign(hx);
  let lim = 1e9;
  for (const q of traffic) {
    if (Math.abs(q.root.position.z - c.z) > 2.0) continue;
    const ahead = (q.root.position.x - c.x) * dir;
    if (ahead <= 0 || ahead > 30) continue;
    lim = Math.min(lim, c.s + Math.max(0, ahead - (c.L + q.meta.L) / 2 - 1.5));
  }
  return lim;
}

// 進場的左轉車 (route 1/7，從 +X 側朝 -X 行駛、左轉橫越近側兩條往 +X 的線道)：轉彎前先看對向來車，有車快到路口就停在彎道起點外等
function leftTurnBlocked(c) {
  const a0 = S_ARC0[c.route], p0 = poseAt(a0, c.route), xe = -2.7;   // 彎道起點的 x / 彎道終點 (進校門車道) 的 x
  for (const q of traffic) {
    const pz = q.root.position.z, px = q.root.position.x;
    if (pz !== LANE_Z[0] && pz !== LANE_Z[1]) continue;              // 只看往 +X 的對向線道
    if (q.wait) continue;                                            // 在停止線前等紅燈的車不算
    if (px < xe - 28 || px > p0.x + 4) continue;                      // 太遠、或已經通過路口
    if (q.vc < 2 && px < xe - 8) continue;                           // 龜速爬行且離路口還遠：不算
    return true;
  }
  return false;
}

// 出校門的車要先讓馬路車流：右轉要併入近側外線道 (LANE_Z[0]) (前方 14 m ~ 後方 22 m 有車就等)，左轉要橫越近側兩線道並併入 z=-39 線道
function exitMustYield(c) {
  for (const q of traffic) {
    if (q.wait) continue;   // 在停止線前等紅燈的車不算
    const px = q.root.position.x, pz = q.root.position.z;
    if (q.vc < 2 && px < (c.route === 2 || c.route === 4 ? -5 : -14)) continue;   // 離出校車的路線還很遠、又在龜速爬行的車：不算 (出校車會先到)
    if (c.route === 2 || c.route === 4) { if (pz === LANE_Z[0] && px > -17 && px < 5) return true; }   // 右轉：只看左側來車 (外側車道)，沒車就直接轉
    else if ((pz === LANE_Z[0] || pz === LANE_Z[1]) && px > -22 && px < 8) return true;
    else if (pz === LANE_Z[2] && px > -6 && px < 20) return true;
  }
  return false;
}

// 誠愛樓出入口的會車：進入的左轉車要橫越出校車道；出來的車要併入出校車道
const exitCrossBusy = () => cars.some((o) => o.state === 'exiting' && o.route < 4 && o.s >= EXIT_BUSY.s0 && o.s <= EXIT_BUSY.s1);
const bldInCommitted = () => cars.some((o) => o.route >= 6 && o.state === 'entering' && o.s >= BLD_IN.sDiv - o.L / 2 - 0.7 && o.s <= BLD_IN.sCross + o.L / 2);
const campusExitNearMerge = (info) => cars.some((o) => o.state === 'exiting' && o.route < 4 && o.s >= info.sMerge - 16 && o.s <= info.sMerge + 2);

// 進場車正在校門口轉彎、會與出校車道交會 (交通迷：只有從右邊左轉進來、橫越出校車道的車才算；排在警衛亭前等的車不算)
function inBusyNow() {
  return cars.some((x) => x.state !== 'exiting' && x.s + x.L / 2 >= S_ARC0[x.route] - 1 && x.s <= S_ARC1 + 9 && (!level.free || (x.x > -0.8 && x.z < -12 && x.z > -28.4)));
}
function updateCars(dt) {
  updateBarrier(dt);
  // 目標位置 (沿路徑弧長)
  // 校門口會車：出校的車正在轉彎穿過校門口時，尚未進入彎道的進場車先在外面等；反之亦然
  const exitBusy = cars.some((x) => x.state === 'exiting' && !(x.holdS !== undefined && x.s <= x.holdS + 0.3) && x.s >= EXIT_INFO[x.route - 2].sGate - x.L / 2 - 1 && x.s <= EXIT_INFO[x.route - 2].sArcEnd + x.L / 2);
  const inBusy = inBusyNow();
  if (level.free) lane.sort((a, b) => (a.sigHold ? 1 : 0) - (b.sigHold ? 1 : 0));   // 在路口外等紅燈的車排到後面，不擋住其他路線的車
  if (level.free) {   // 同一條路線 (同一線道) 的車，要照實際的前後順序排隊：否則「排到後面的等紅燈車」會讓空間上在它後面的車跑到它前面，直接穿過它開到停止線
    for (let fam = 0; fam < 2; fam++) {
      const idx = [];
      lane.forEach((c, i) => { if (c.route % 6 === fam) idx.push(i); });
      const cs = idx.map((i) => lane[i]).sort((p, q) => q.s - p.s);
      idx.forEach((i, k) => { lane[i] = cs[k]; });
    }
  }
  lane.forEach((c, i) => {
    c.ts = i === 0 ? (level.fixed ? FRONT_S6 : FRONT_S) - c.L / 2 + c.stopD : Math.min(lane[i - 1].ts - lane[i - 1].L / 2 - GAP - c.L / 2, lane[i - 1].s - (lane[i - 1].L + c.L) / 2 - 0.6);   // 前車臨時煞停時，後車也不能壓上去
    // 警衛站在車前方時，車輛會在撞到警衛前停下 (只往前限制，不會倒車)
    const { lx, lz } = toLocal(c, guard.x, guard.z);
    if (Math.abs(lx) < c.Wd / 2 + 0.55 && lz > 0) c.ts = Math.min(c.ts, c.s + Math.max(0, lz - c.L / 2 - 0.55));
    if (level.free && c.s < S_ARC1) c.ts = Math.min(c.ts, trafficLimitS(c));
    else if (c.s < S_ARC0[c.route]) c.ts = Math.min(c.ts, trafficLimitS(c));   // 前方有背景車流：跟車
    if (level.free && c.state === 'queue' && c.route % 6 === 1) {   // 左轉：對向有車就先等 (已進入彎道的車不受影響)
      const lim = S_ARC0[c.route] - c.L / 2 - 1.2;
      if (c.s <= lim + 0.4 && leftTurnBlocked(c)) c.ts = Math.min(c.ts, Math.max(lim, c.s));
    }
    c.sigHold = false;
    if (level.free && c.state === 'queue' && c.s < S_ARC0[c.route]) {   // 紅綠燈：進場車在路口外的停止線前等
      const dir = c.route % 6 === 0 ? 1 : -1, line = dir > 0 ? SIG.lineA : SIG.lineB;
      if (c.sigS === undefined) {
        c.sigS = 0;
        for (let q = 0; q < S_ARC0[c.route]; q += 0.1) { const pp = poseAt(q, c.route); c.sigS = q; if ((line - (pp.x + Math.sin(pp.yaw) * c.L / 2) - dir * 0.4) * dir <= 0) break; }
        c.sigS = Math.max(0, c.sigS - 0.1);
      }
      const st = sigState(dir), d = c.sigS - c.s;
      if (d > -0.3 && sigStop(dir, d, c.v)) { const t0 = c.ts; c.ts = Math.min(c.ts, Math.max(c.s, c.sigS)); c.sigHold = c.ts < t0 - 0.05 || c.s >= c.sigS - 0.3; }
      if (!c.sigHold) {   // 同一路線前方有在等紅燈的車：排在後面
        for (const h of lane) { if (h !== c && h.sigHold && h.route % 6 === c.route % 6 && h.s > c.s) { c.ts = Math.min(c.ts, h.ts - (h.L + c.L) / 2 - 0.8); c.sigHold = true; } }
      }
    }
    if (level.free && c.state === 'queue' && Math.abs(Math.sin(c.yaw)) > 0.9) {   // 同上：搶黃燈停在斑馬線上的進場車，停在原位等綠燈
      const dir = Math.sin(c.yaw) > 0 ? 1 : -1, line = dir > 0 ? SIG.lineA : SIG.lineB, zEdge = dir > 0 ? ZEBRA_A_EDGE : ZEBRA_B_EDGE;
      const inZone = (c.x + dir * c.L / 2 - line) * dir > 0 && (zEdge - (c.x - dir * c.L / 2)) * dir > 0;
      const gr = sigState(dir) === 'g';
      if (inZone && !gr && c.v < 0.3) c.zl = true;
      if (!inZone || gr) c.zl = false;
      if (c.zl) { c.ts = Math.min(c.ts, c.s); c.sigHold = true; }
    }
    const holdS = S_ARC0[c.route] - 3 - c.L / 2;
    c.held = false;
    if (exitBusy && c.s < holdS + 0.05) { const t0 = c.ts; c.ts = Math.min(c.ts, Math.max(c.s, holdS)); c.held = c.ts < t0 - 0.05; }   // 在校門外等出校車輛：尚未到檢查位置
    if (level.free && c.state === 'queue' && c.ts < c.s) c.ts = c.s;   // 交通迷：等紅燈的車被排到隊伍後面時，前一輛車其實在它後面；目標點不能比目前位置更後面 (否則車子會一路倒退、被推到幾萬公尺外而消失)
  });
  for (const c of [...cars]) {
    if (level.free && c.state === 'queue' && c.s < -40) { removeCar(c); continue; }   // 保險：交通迷的進場車若被推到出生點很後面 (異常)，直接回收，不讓它占住進場隊列、擋住後面的車
    if (c.state === 'queue') {
      const dist = c.ts - c.s;
      if (dist > 0.03) {
        let vmax = Math.min(9, Math.sqrt(2 * 4.5 * dist) + 0.15);
        const a0 = S_ARC0[c.route];
        if (c.s < a0) vmax = Math.min(vmax, Math.sqrt(TURN_V * TURN_V + 2 * 4.5 * (a0 - c.s)));
        else if (c.s < S_ARC1) vmax = Math.min(vmax, TURN_V);
        c.v += clamp(vmax - c.v, -9 * dt, 4.5 * dt);
        c.s = Math.min(c.ts, c.s + c.v * dt);
      } else { c.s = c.ts; c.v = 0; }
      const isFront = lane[0] === c;
      const stopS = (level.fixed ? FRONT_S6 : FRONT_S) - c.L / 2 + c.stopD;
      if (isFront && c.v === 0 && Math.abs(c.s - c.ts) < 0.04 && !c.ready && !c.held && !c.sigHold && (!level.fixed || c.s > stopS - 0.3)) {
        c.ready = true; S.waitN++;
        c.patience = level.patience ? level.patience * rand(0.85, 1.15) : 0;
        c.maxPatience = c.patience;
        if (c.angry && c.impatient) c.angry.visible = false;
      }
      if (c.bolt && !isFront && phase === 'play' && dist < 0.6 && c.v < 0.3) {   // 在隊伍裡停著等
        c.qwait += dt;
        if (c.angry && c.qwait > c.qLimit * 0.5) c.angry.visible = true;
        if (c.qwait > c.qLimit * 0.5 && !c.honked) { c.honked = true; sfx.honk(); }
        if (c.qwait > c.qLimit * 0.75 && Math.floor(c.qwait * 8) % 7 === 0) c.shake += dt;
        if (c.qwait >= c.qLimit) { startRush(c, true); continue; }
      }
      if (c.ready && c.impatient && level.patience && phase === 'play') {
        c.patience -= dt;
        if (c.angry && c.patience < c.maxPatience * 0.5) c.angry.visible = true;
        if (c.patience < c.maxPatience * 0.5 && !c.honked) { c.honked = true; sfx.honk(); }
        if (c.patience < c.maxPatience * 0.25) { c.shake += dt; if (Math.floor(c.shake * 8) % 6 === 0) sfx.honk(); }
        if (c.patience <= 0 && !level.noRush) startRush(c);
      }
    } else if (c.state === 'exiting') {
      const info = EXIT_INFO[c.route - 2];
      let ts = 1e9;
      for (const o of cars) {   // 前車 (同路線，或另一條出口路線但還在共用路段)
        if (o.state === 'exiting' && c.route < 4 && o.route >= 4 && o.s < EXIT_INFO[o.route - 2].sMerge) continue;   // 誠愛樓出來、還沒併入出校車道的車要讓主線：不算前車 (否則兩車互等)
        if (o !== c && o.state === 'exiting' && o.s > c.s && (o.route === c.route || o.s <= info.sGate + o.L)) ts = Math.min(ts, o.s - o.L / 2 - GAP - c.L / 2);
      }
      const { lx, lz } = toLocal(c, guard.x, guard.z);   // 警衛擋在前面：停下來等 (不會撞)
      if (!level.fixed && Math.abs(lx) < c.Wd / 2 + 0.6 && lz > 0) ts = Math.min(ts, c.s + lz - c.L / 2 - 0.7);
      ts = Math.min(ts, trafficLimitS(c));   // 出校後在馬路上：前方有背景車流要跟車
      if (c.route >= 4 && c.s < info.sMergeHold + 0.05 && campusExitNearMerge(info)) ts = Math.min(ts, Math.max(c.s, info.sMergeHold));   // 誠愛樓出來的車：先讓車道上的出校車
      if (c.route < 4 && c.s < EXIT_BUSY.hold + 0.05 && bldInCommitted()) ts = Math.min(ts, Math.max(c.s, EXIT_BUSY.hold));   // 有車要左轉進誠愛樓：先讓它過
      if (c.holdS === undefined) {   // 出校車在路邊等待時，車頭停在路緣內側約 1.5 m (z=-20.3)，不要探出路面讓馬路上的車不敢前進
        let sh = info.sGate - c.L / 2 - 1.5;
        for (let q = info.sGate - 6; q < info.sArcEnd; q += 0.1) { const pp = poseAt(q, c.route); if (pp.z + Math.cos(pp.yaw) * c.L / 2 < -20.3) break; sh = q; }
        c.holdS = sh;
      }
      const sHold = c.holdS;           // 進場車正通過校門口：等一下
      if (inBusy && c.s < sHold + 0.05) ts = Math.min(ts, sHold);
      if (level.free && c.s < sHold + 0.05) {   // 交通迷：出校的車要等出校綠燈 (且綠燈剩下的時間夠開進馬路)，並先讓馬路上的車流
        const [es, rem] = sigInfo(0);
        if (es !== 'g' || rem - SIG.Y < 3.0 || exitMustYield(c)) ts = Math.min(ts, Math.max(c.s, sHold));
      }   // 交通迷：出校的車先讓馬路上的車流
      ts = Math.max(ts, c.s);
      let vmax = 6.5;
      if (c.s > info.sGate - 6 && c.s < info.sArcEnd) vmax = 4.5;
      const dist = ts - c.s;
      if (dist > 0.03) { vmax = Math.min(vmax, Math.sqrt(2 * 4.5 * dist) + 0.15); c.v += clamp(vmax - c.v, -9 * dt, 4 * dt); c.s = Math.min(ts, c.s + c.v * dt); }
      else c.v = 0;
      if (c.s >= info.end - 3) { removeCar(c); continue; }
    } else if (c.state === 'entering' || c.state === 'rushing') {
      const rush = c.state === 'rushing';
      const acc = rush ? 9 : 6;
      let vm = rush ? 13 : 9;
      let bldStop = 1e9;   // 左轉進誠愛樓：轉彎減速；出校車道有車時，在轉彎前等
      if (c.route >= 6) {
        if (c.s > BLD_IN.sDiv - 7 && c.s < BLD_IN.sCross + 2) vm = Math.min(vm, 4.2);
        const holdB = BLD_IN.sDiv - c.L / 2 - 0.5;
        if (c.s < holdB + 0.05 && exitCrossBusy()) bldStop = holdB;
      }
      const waitBar = !rush && level.fixed && barrier.open < 0.85 && c.z + c.L / 2 > BARRIER_Z - 0.55 && c.z - c.L / 2 < BARRIER_Z;   // 擋桿還沒升起
      if (waitBar) c.v = 0; else c.v = Math.min(vm, c.v + acc * dt);
      if (bldStop < 1e8) c.v = Math.min(c.v, Math.sqrt(2 * 5 * Math.max(0, bldStop - c.s)) + 0.05);
      c.s += c.v * dt;
      if (bldStop < 1e8) c.s = Math.min(c.s, bldStop);
      if (level.free) {   // 前方有車：不追撞 (只比較還在同一條路上的車)
        for (const o of cars) {
          if (o === c || (o.state !== 'entering' && o.state !== 'queue') || o.s <= c.s) continue;
          if ((o.route >= 6) !== (c.route >= 6) && c.s >= BLD_IN.sDiv - 0.5) continue;
          const lim = o.s - (o.L + c.L) / 2 - 0.8;
          if (c.s > lim) { c.s = Math.max(c.s - c.v * dt, lim); c.v = Math.min(c.v, o.v || 0); }
        }
      }
      if (c.offTarget !== undefined) c.off += clamp(c.offTarget - c.off, -2.4 * dt, 2.4 * dt);   // 側移繞過前車
      // 衝撞警衛 (以車身方向的矩形判定)
      if (rush && !c.hitGuard && phase === 'play') {
        const { lx, lz, cs, sn } = toLocal(c, guard.x, guard.z);
        if (Math.abs(lx) < c.Wd / 2 + 0.3 && Math.abs(lz) < c.L / 2 + 0.3) {
          c.hitGuard = true; S.hits++;
          const dir = lx >= 0 ? 1 : -1;
          guard.kx = dir * cs * 7 + sn * 1.5; guard.kz = -dir * sn * 7 + cs * 1.5;
          toast('被撞到了！-35', 'bad', guard.x, 2.2, guard.z);
          damageGuard(35, 'hit');
        }
      }
      if (c.z - c.L / 2 > DESPAWN_Z || c.s > ROUTE_END[c.route] - 3 || (c.route >= 6 && c.x - c.L / 2 > 6.4)) { removeCar(c); continue; }
    }
    // 視覺
    const shakeX = ((c.ready && c.impatient && c.patience < (c.maxPatience || 0) * 0.25) || (c.bolt && c.state === 'queue' && c.qwait > c.qLimit * 0.75)) ? Math.sin(performance.now() * 0.05) * 0.04 : 0;
    applyPose(c, shakeX);
    if (c.glareMesh) {   // 離警衛越近，擋風玻璃反光越強
      const { lx, lz } = toLocal(c, guard.x, guard.z);
      const d = Math.hypot(lx, lz - c.L * 0.15);
      const a = 0.18 + 0.78 * (1 - clamp((d - 1.5) / 9, 0, 1));
      c.glareMesh.material.opacity += (a - c.glareMesh.material.opacity) * Math.min(1, dt * 8);
    }
    c.wheels.forEach((w) => { w.rotation.x += c.v * dt / c.meta.wr; });
    if (c.angry && c.angry.visible) c.angry.position.y = c.H + 0.9 + Math.sin(performance.now() * 0.012) * 0.08;
  }
}

function updateSpawn(dt) {
  if (S.ending) return;
  if (level.tut) {
    if (S.tutIdx >= TUT.length) {
      if (lane.length === 0 && !S.tutFinishing) { S.tutFinishing = true; setTimeout(() => { if (phase === 'play') tutorialDone(); S.tutFinishing = false; }, 1400); }
      return;
    }
    S.spawnDelay -= dt;
    if (lane.length === 0 && S.spawnDelay <= 0 && !S.tutSpawned?.has(S.tutIdx)) {
      (S.tutSpawned ||= new Set()).add(S.tutIdx);
      spawnLaneCar(TUT[S.tutIdx]);
    }
    return;
  }
  if (level.exits) {
    S.exitTimer -= dt;
    if (S.exitTimer <= 0) {
      const ex = cars.filter((x) => x.state === 'exiting');
      if (ex.length < 3 && !ex.some((x) => x.s - (x.s0 || 0) < 8)) { spawnExitCar(); S.exitTimer = rand(level.exits[0], level.exits[1]); }
      else S.exitTimer = 1;
    }
  }
  S.spawnTimer -= dt;
  if (S.spawnTimer <= 0 && lane.length < (level.free ? 3 : 4)) {   // 交通迷：校門外最多排 3 輛，免得進場車排到路上擋住車流
    if (level.free && traffic.some((q) => { const w = 7.5; return (Math.abs(q.root.position.x + 70) < w * 1.6 && Math.abs(q.root.position.z + 24.75) < 3.6) || (Math.abs(q.root.position.x - 70) < w * 1.6 && Math.abs(q.root.position.z + 30.25) < 3.6); })) { S.spawnTimer = 0.4; return; }   // 出生點附近有背景車流：等一下再進場
    spawnLaneCar();
    // 交通迷：進場間隔隨機 (指數分布，有時連著來、有時隔很久)，不是固定節奏、也不是一有空位就一起湧進來
    S.spawnTimer = level.free ? clamp(-Math.log(1 - Math.random()) * 9, 3, 32) : rand(level.spawn[0], level.spawn[1]);
  }
}

function updateGuard(dt) {
  if (level?.fixed) {   // 第六關：警衛在警衛室裡，不能移動
    guard.x = BOOTH_GUARD.x; guard.z = BOOTH_GUARD.z; guard.yaw = -Math.PI / 2; guard.kx = guard.kz = 0;
    guard.root.position.set(guard.x, BOOTH_GUARD.y, guard.z); guard.root.rotation.set(0, guard.yaw, 0);
    animateGuard(dt, false);
    return;
  }
  let mx = 0, mz = 0;
  const canMove = phase === 'play' && !zooming && guard.stun <= 0;
  if (canMove) {
    for (const k in MOVE) if (keys[k]) { mx += MOVE[k][0]; mz += MOVE[k][1]; }
  }
  let mag = 1;
  if (canMove && mx === 0 && mz === 0 && Math.hypot(joy.x, joy.z) > 0.18) {   // 虛擬搖桿：可類比控制速度
    mx = joy.x; mz = joy.z; mag = Math.min(1, Math.hypot(joy.x, joy.z) * 1.25);
  }
  const len = Math.hypot(mx, mz);
  const moving = len > 0;
  if (moving) { mx /= len; mz /= len; }
  if (moving && phase === 'play') S.walk += GUARD_SPEED * mag * dt;   // 警衛走動距離 (公尺)
  guard.x += (mx * GUARD_SPEED * mag + guard.kx) * dt;
  guard.z += (mz * GUARD_SPEED * mag + guard.kz) * dt;
  guard.kx *= Math.max(0, 1 - 6 * dt); guard.kz *= Math.max(0, 1 - 6 * dt);
  guard.stun = Math.max(0, guard.stun - dt);
  guard.x = clamp(guard.x, BOUNDS.x0, BOUNDS.x1);
  guard.z = clamp(guard.z, level?.loose ? BOUNDS_LOOSE_Z0 : BOUNDS.z0, BOUNDS.z1);
  pushOutOfCars();
  let target = guard.yaw;
  if (zooming) target = -Math.PI / 2;
  else if (moving) target = Math.atan2(mx, mz);
  let d = target - guard.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  guard.yaw += d * Math.min(1, dt * 14);
  guard.root.position.set(guard.x, 0, guard.z);
  guard.root.rotation.y = guard.yaw;
  if (phase === 'dead') {
    guard.fall = Math.min(1, guard.fall + dt * 1.2);
    guard.root.rotation.x = -guard.fall * Math.PI / 2 * 0.98;
    guard.root.position.y = guard.fall * 0.18;
  } else if (phase !== 'paused') {
    guard.root.rotation.x = 0; guard.root.position.y = 0;
    if (guard.stun > 0) guard.root.rotation.x = Math.sin(guard.stun * 14) * 0.15 - 0.2;
  }
  animateGuard(dt, moving && phase === 'play');
  if (moving && phase === 'play' && Math.floor(guard.phase / Math.PI) !== Math.floor((guard.phase - dt * 9) / Math.PI)) sfx.step();
}

let zoomHintT = 0;
function updateZoom(dt) {
  const c = lane[0];
  const can = phase === 'play' && c && c.ready && inZone(c);
  if (c && can) c.sawZone = true;
  const want = phase === 'play' && zoomHeld && can;
  if (want && !zooming) { zooming = true; zoomCar = c; zoomT0 = performance.now(); drawZoom(c, performance.now()); $('zoom').classList.remove('hidden'); sfx.zoom(); }
  if (!want && zooming) { zooming = false; $('zoom').classList.add('hidden'); }
  if (zooming && c) c.zoomed = true;
  if (zooming && c && (c.kind === 'staffOk' || c.kind === 'staffFake')) drawZoom(c, performance.now());   // 員工證：手拿著搖晃，每格重畫
  // 目前沒有車等著檢查：按住空白鍵不留著「待命」，否則下一輛車一停好就會自己彈出停車證
  if (zoomHeld && !zooming && !(c && c.ready)) { zoomHeld = false; if (zoomHintT <= 0) { zoomHintT = 1.5; toast('目前沒有等待檢查的車輛', 'info', guard.x, 2.3, guard.z); } }
  zoomHintT -= dt;
  if (phase === 'play' && zoomHeld && !can && zoomHintT <= 0) {
    zoomHintT = 1.5;
    toast('先走到車輛駕駛側（畫面右邊）靠近車身', 'info', guard.x, 2.3, guard.z);
  }
}

function updateHeat(dt) {
  if (!level.heat || phase !== 'play') return;
  const sh = shadeAt(guard.x, guard.z) > 0.5;
  S.inShade = sh;
  if (!sh) S.sunSec += dt;   // 曝曬秒數
  S.hp = clamp(S.hp + (sh ? RECOVER : -DRAIN) * dt, 0, 100);
  if (S.hp <= 0) die('heat');
}

function updateHud(dt = 0.016) {
  $('score').textContent = S.score;
  if (!level.tut) {
    const left = Math.max(0, Math.ceil(level.time - S.t));
    $('timer').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }
  if (level.heat) {
    $('hpFill').style.width = S.hp + '%';
    $('hpNum').textContent = Math.round(S.hp);
    $('hpBox').classList.toggle('low', S.hp < 35);
    const st = $('hpState');
    if (phase === 'play') {
      st.textContent = S.inShade ? '🌳 在陰影中休息，體力回復中' : '☀ 曝曬中，體力下降！到陰影處休息';
      st.className = S.inShade ? 'shade' : '';
    }
    const target = phase === 'play' && !S.inShade ? (1 - S.hp / 100) * 0.9 : 0;
    const h = $('heat');
    h.style.opacity = (parseFloat(h.style.opacity || 0) + (target - parseFloat(h.style.opacity || 0)) * Math.min(1, dt * 3)).toFixed(3);
  }
  document.body.classList.toggle('zooming', zooming);
  document.body.classList.toggle('dead', phase === 'dead');   // 警衛倒下：放行/查看/拒絕按鈕隱藏 (同搖桿)
  $('joy').classList.toggle('hidden', !(touchUI && phase === 'play' && !level?.fixed && !zooming));
  $('btnPause').classList.toggle('hidden', !(touchUI && (phase === 'play' || phase === 'paused')));
  // 提示
  const c = lane[0];
  let p;
  if (phase !== 'play' || level.free) p = '';
  else if (!c || !c.ready) p = lane.length ? '車輛駛近中…' : '等待來車…';
  else if (zooming) p = '判斷後按 <kbd>J</kbd> 放行　<kbd>K</kbd> 拒絕';
  else if (inZone(c)) p = '按住 <kbd>空白鍵</kbd> 查看停車證';
  else p = '走到車輛<b>駕駛側</b>（畫面右邊）靠近車身';
  const pe = $('prompt');
  p = touchify(p);
  if (p) { if (pe.innerHTML !== p) pe.innerHTML = p; pe.classList.remove('hidden'); } else pe.classList.add('hidden');
  const can = phase === 'play' && c && c.ready;
  $('btnPass').disabled = !can; $('btnReject').disabled = !can;
  $('btnZoom').disabled = !(phase === 'play' && c && c.ready && inZone(c));

  // 教學：搖桿提示 (虛擬搖桿閃爍，直到玩家第一次拖動它)
  if (level.tut && Math.hypot(joy.x, joy.z) > 0.3) S.joyUsed = true;
  $('joy').classList.toggle('hint', !!(level.tut && touchUI && phase === 'play' && !S.joyUsed));
  // 教學訊息
  if (level.tut && phase === 'play') {
    if (S.tutIdx < TUT.length) {
      const sp = TUT[S.tutIdx];
      if (!c) { if (S.tutIdx > 0 && !S.keepMsg) { /* 保留上一則回饋 */ } }
      else if (!c.ready) setMsg(S.tutIdx === 0 ? (touchUI ? JOY_TIP + '<br>第一輛車正在駛來，由左往右行駛，在校門口右轉進入、停在停止線前。' : '第一輛車正在駛來：車輛從馬路由左往右行駛，在校門口右轉進入，停在停止線前。') : '下一輛車駛近中…');
      else if (!c.sawZone) setMsg('① 用 <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>（或方向鍵）移動，走到車輛<b>駕駛側</b>（畫面右邊，車子與車庫入口之間），貼近車身。');
      else if (!c.zoomed) setMsg('② 按住 <kbd>空白鍵</kbd>，放大查看擋風玻璃<b>左側</b>（駕駛側）的停車證。');
      else setMsg('③ ' + sp.decide);
    }
  }
}

// ---- 高架橋上偶爾駛過的列車 (純裝飾)：雙向雙軌，各自獨立排程，兩個方向可以交會
//   台鐵靠左行駛：往 +x 的列車走遠側軌 (z=-51.8)，往 -x 的列車走近側軌 (z=-47.8)；兩軌中心距 4.0 m、車體寬 2.9 m
const TRAIN_SLOTS = [{ dir: 1, z: -51.8 }, { dir: -1, z: -47.8 }].map((q, i) => ({ ...q, set: null, cur: null, t: 4 + i * 7 + Math.random() * 10, x: 0, v: 24 }));
function updateTrain(dt) {
  for (const [si, sl] of TRAIN_SLOTS.entries()) {
    if (!sl.set) { sl.set = makeTrains(); W.scene.add(sl.set.emu, sl.set.chu, sl.set.ptn, sl.set.pyu); }
    if (!sl.cur) {
      sl.t -= dt;
      if (sl.t > 0) continue;
      const q = Math.random();   // 電聯車 (兩種) 最常見、莒光號次之、普悠瑪最少見
      sl.cur = q < 0.35 ? sl.set.emu : q < 0.70 ? sl.set.ptn : q < 0.90 ? sl.set.chu : sl.set.pyu;
      sl.v = (sl.cur === sl.set.chu ? 19 : sl.cur === sl.set.pyu ? 26 : 24) + Math.random() * 7;
      sl.x = -sl.dir * (105 + sl.cur.userData.len / 2);
      sl.cur.rotation.y = !sl.cur.userData.dirless && sl.dir < 0 ? Math.PI : 0;   // 莒光號機車在前
      sl.cur.visible = true;
    }
    sl.x += sl.dir * sl.v * dt;
    if (Math.abs(sl.x) > 105 + sl.cur.userData.len / 2 + 2 && Math.sign(sl.x) === sl.dir) { sl.cur.visible = false; sl.cur = null; sl.t = 12 + Math.random() * 25; trainSoundStop(si); continue; }
    sl.cur.position.set(sl.x, 7.0, sl.z);   // 軌面 y=7.0
    {  // 夜間：行進方向的前端亮頭燈、後端亮紅色尾燈
      const nt = level?.env === 'night' || (level?.free && freeNight), ends = sl.cur.userData.ends, wm = sl.cur.userData.winMat;
    if (wm) { wm.emissive.set(nt ? '#ffd48a' : '#000000'); wm.emissiveIntensity = nt ? 1.15 : 0; }  // 夜間車窗透出燈光
         
      if (ends) { const lead = sl.dir * (sl.cur.rotation.y ? -1 : 1);
        for (const e of [1, -1]) { ends[e].head.forEach((h) => { h.visible = nt && e === lead; }); ends[e].tail.forEach((t) => { t.visible = nt && e !== lead; }); } }
    }
    if (dt > 0 && phase !== 'menu') trainSound(si, sl.cur === sl.set.chu ? 'chu' : sl.cur === sl.set.pyu ? 'pyu' : 'emu',   // 兩種一般電聯車共用電聯車音效；普悠瑪用自己的音效
       sl.x, sl.z, sl.dir, sl.v, dt, sl.cur.userData.len);
  }
}

function update(dt) {
  W.updateSky(dt);
  updateTraffic(dt);
  updateSignals(dt);
  updateTrain(dt);
  if (phase === 'menu' || phase === 'intro' || phase === 'loading') {
    // 緩慢呼吸的鏡頭
    if (W.camOpt.fov !== FOV_STD) { W.camOpt.fov = FOV_STD; W.resize(); }
    W.setTower(false);
    const t = performance.now() * 0.0002;
    W.camera.position.set(W.CAM_BASE.x + Math.sin(t) * 0.8, W.CAM_BASE.y, W.CAM_BASE.z);
    W.camera.lookAt(W.CAM_LOOK);
    if (phase === 'menu' && shade.mode === 'clouds') { S.cloudT += dt; updateClouds(S.cloudT); W.syncClouds(); }
  }
  if (phase === 'play') {
    S.t += dt;
    if (!level.tut && !level.free && lane[0] && lane[0].ready) S.waitSec += dt;   // 車輛停好、等警衛審核的累積秒數
    if (!level.tut && !level.free && S.t >= level.time) { S.ending = true; endLevel(); }
    updateSpawn(dt);
    if (level.free) {   // 交通迷：排在最前面、停好的車自動通過審查
      const c0 = lane[0];
      if (c0 && c0.ready) { c0.autoT = (c0.autoT || 0) + dt; if (c0.autoT > 1.0) decide(true); }
    } else { updateZoom(dt); updateHeat(dt); updateDanger(dt); }
  }
  if (phase === 'play' || phase === 'dead' || phase === 'result') {
    updateCars(dt);
  }
  if (phase === 'dead') updateAmbulance(dt);
  if (shade.mode === 'clouds') { updateClouds(S.t); W.syncClouds(); }
  updateGuard(dt);
  for (let i = fx.length - 1; i >= 0; i--) {
    const f = fx[i]; f.t += dt;
    const k = f.t / f.dur;
    f.s.position.y += f.vy * dt; f.s.scale.setScalar(f.g0 * (1 + k * 1.2)); f.s.material.opacity = Math.max(0, 0.9 * (1 - k));
    if (k >= 1) { W.scene.remove(f.s); f.s.material.dispose(); fx.splice(i, 1); }
  }
  if (phase !== 'loading') updateHud(dt);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (phase !== 'paused') update(dt); else updateGuardPaused();
  W.renderer.render(W.scene, W.camera);
  requestAnimationFrame(frame);
}
function updateGuardPaused() { /* 暫停: 畫面凍結 */ }

// ---------------------------------------------------------------- 啟動
(async function boot() {
  try {
    A = await loadAll();
    ['valid', 'expired', 'motor', 'visitor'].forEach((k) => { STICKER_TEX[k] = stickerTexture(k); });
    W.setupScene(A.scene);
    initGuard();
    initTouch();
    level = LEVELS[1];
    Object.assign(S, { t: 0, score: 0, hp: 100, cloudT: 0 });
    toMenu();
    $('loading').remove();
    requestAnimationFrame(frame);
  } catch (err) {
    console.error(err);
    $('loading').textContent = '載入失敗：' + err.message;
  }
})();

// 測試用掛鉤
// ---- 彩蛋：交通迷模式 (高視角) 下點擊誠愛樓挖空處的大樹
{
  const EGG_C = new THREE.Vector3(8.6, 13.6, -9.8), EGG_R = 2.1, eggRay = new THREE.Raycaster(), eggP = new THREE.Vector2(), eggS = new THREE.Sphere(EGG_C, EGG_R), eggHit = new THREE.Vector3();
  const cv = W.renderer.domElement;
  const eggAt = (e) => {
    if (!level?.free) return false;
    const r = cv.getBoundingClientRect();
    eggP.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    eggRay.setFromCamera(eggP, W.camera);
    return !!eggRay.ray.intersectSphere(eggS, eggHit);
  };
  let box = null;
  const close = () => { if (box) { box.remove(); box = null; } };
  cv.addEventListener('pointermove', (e) => { cv.style.cursor = eggAt(e) ? 'pointer' : ''; });
  cv.addEventListener('click', (e) => {
    if (!eggAt(e) || box) return;
    box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:rgba(5,9,14,.6)';
    box.innerHTML = `<div style="max-width:min(86vw,460px);background:#16222e;border:1px solid #3d566e;border-radius:14px;padding:22px 26px;color:#e6eef6;box-shadow:0 12px 40px rgba(0,0,0,.5);font:15px/1.7 system-ui,'Noto Sans TC',sans-serif;text-align:center">
      <div style="font-size:34px">🌳</div>
      <div style="font-size:22px;font-weight:700;margin:4px 0 10px">校門守護者</div>
      <div>創作者：<b>Abby Wang</b></div>
      <div style="color:#9fb2c6;font-size:14px">2026-12-19</div>
      <div style="margin-top:10px;padding-top:10px;border-top:1px solid #2c4156;color:#c8d6e3;font-size:14px">本遊戲由 <b>AI（Claude）</b>製作：<br>程式碼與所有 3D 圖形素材皆由 AI 生成。</div>
      <div style="margin-top:14px;color:#7f93a6;font-size:12px">點一下任意處關閉</div></div>`;
    box.addEventListener('click', close);
    document.body.appendChild(box);
  });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
}

window.__game = {
  die, get amb() { return AMB; },
  W, SIG, sigState, sigInfo, get exitBarrierOpen() { return exitBarrier.open; }, exitMustYield, get inBusyDbg() { return inBusyNow(); }, spawn: (spec) => spawnLaneCar(spec),
  get phase() { return phase; }, S, guard, get lane() { return lane; }, spawnTrain() { if (!train) updateTrain(0); trainT = 0; },
  get train() { return train; }, get slots() { return TRAIN_SLOTS; },
  get traffic() { return traffic; }, forceTrain(slot, kind, x, v = 0.001) { const sl = TRAIN_SLOTS[slot]; updateTrain(0); if (sl.cur) { sl.cur.visible = false; sl.cur = null; } sl.t = 0; updateTrain(0); sl.cur.visible = false; sl.cur = sl.set[kind]; sl.cur.rotation.y = !sl.cur.userData.dirless && sl.dir < 0 ? Math.PI : 0; sl.cur.visible = true; sl.x = x; sl.v = v; }, get cars() { return cars; }, startLevel, beginPlay, decide, LEVELS, spawnExit: (r) => { const c = spawnExitCar(); if (r) { c.route = r; applyPose(c); } return c; },
  sim(sec) { for (let t = 0; t < sec; t += 0.05) update(0.05); },
  park(c) { c.s = c.ts; c.v = 0; applyPose(c); }, teleportGuard(x, z) { guard.x = x; guard.z = z; }, setHold(v) { zoomHeld = v; }, shadeAt, inZone,
};

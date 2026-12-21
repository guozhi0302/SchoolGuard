// 停車證圖樣 (程式繪製)。同一支函式同時用於 3D 場景上的小貼紙與放大檢視。
// 依今天日期自動判斷：學年度 9 月到隔年 8 月 (例如 2026/9～2027/8 → 民國 115 年度)
export const CURRENT_YEAR = (() => { const d = new Date(), y = d.getFullYear(), m = d.getMonth() + 1; return (m >= 9 ? y : y - 1) - 1911; })();
export const KINDS = ['valid', 'expired', 'motor', 'visitor', 'none', 'staffOk', 'staffFake'];
// 員工識別證 (第二關起)：沒貼停車證、但出示員工證——本校 (逸仙大學) 放行，其他學校一律拒絕
export const OWN_SCHOOL = '逸仙醫學大學';   // 逸仙 = 中山先生的號
export const OWN_SCHOOLS = [[OWN_SCHOOL, '#1f7a41'], [OWN_SCHOOL + '附設醫院', '#17756f']];   // 本校與附設醫院的員工證都放行
export const GHOST_SCHOOL = ['紙仙壇', '#2b4a3a'];   // 只在夜間關出現的外校
export const FAKE_SCHOOLS = [['國立逸仙大學', '#1f4c97'], ['逸仙科學院', '#8a1f2d'], ['迄汕大學', '#7a4b1f']];

const FONT = "'Noto Sans TC','Microsoft JhengHei','PingFang TC',sans-serif";

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawSticker(ctx, w, h, kind, serial = 'A0231') {
  if (kind === 'none') return;
  const visitor = kind === 'visitor';
  const base = visitor ? '#2f6fd0' : '#2e9e5a';
  const dark = visitor ? '#1f4c97' : '#1f7a41';
  ctx.save();
  // 白邊
  rr(ctx, 0, 0, w, h, w * 0.05); ctx.fillStyle = '#fbfbf6'; ctx.fill();
  const m = w * 0.03;
  rr(ctx, m, m, w - 2 * m, h - 2 * m, w * 0.035); ctx.fillStyle = base; ctx.fill();
  ctx.save();
  rr(ctx, m, m, w - 2 * m, h - 2 * m, w * 0.035); ctx.clip();
  // 斜紋防偽底
  ctx.globalAlpha = 0.10; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = w * 0.012;
  for (let i = -h; i < w + h; i += w * 0.05) { ctx.beginPath(); ctx.moveTo(i, h); ctx.lineTo(i + h, 0); ctx.stroke(); }
  ctx.globalAlpha = 1;
  // 標題列
  ctx.fillStyle = dark; ctx.fillRect(m, m, w - 2 * m, h * 0.22);
  ctx.restore();
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${h * 0.14}px ${FONT}`;
  ctx.fillText(visitor ? '訪客臨時證' : '校園停車證', w / 2, h * 0.135);

  if (visitor) {
    ctx.font = `900 ${h * 0.34}px ${FONT}`;
    ctx.fillText('訪 客', w / 2, h * 0.52);
    ctx.font = `700 ${h * 0.13}px ${FONT}`;
    ctx.fillText('當日有效 · 限登記區域', w / 2, h * 0.76);
  } else {
    const year = kind === 'expired' ? CURRENT_YEAR - 1 : CURRENT_YEAR;
    ctx.textAlign = 'left';
    ctx.font = `900 ${h * 0.34}px ${FONT}`;
    const yw = ctx.measureText(String(year)).width;
    const x0 = w * 0.285;
    ctx.fillText(String(year), x0, h * 0.53);
    ctx.font = `700 ${h * 0.10}px ${FONT}`;
    ctx.fillText('年度', x0 + yw + w * 0.012, h * 0.60);
    // 車種徽章
    const moto = kind === 'motor';
    rr(ctx, w * 0.07, h * 0.37, w * 0.19, h * 0.3, h * 0.05);
    ctx.fillStyle = moto ? '#fbe9e7' : '#ffffff'; ctx.fill();
    ctx.fillStyle = moto ? '#c62828' : '#1f7a41';
    ctx.textAlign = 'center';
    ctx.font = `900 ${h * 0.14}px ${FONT}`;
    ctx.fillText(moto ? '機車' : '汽車', w * 0.165, h * 0.52);
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${h * 0.11}px ${FONT}`;
    ctx.fillText(moto ? '機車專用' : '全年通行', w / 2, h * 0.79);
  }
  // 編號 + 條碼
  ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `600 ${h * 0.075}px ${FONT}`;
  ctx.fillText('No. ' + serial, w * 0.07, h * 0.915);
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  for (let i = 0; i < 26; i++) {
    const bw = ((i * 7 + serial.charCodeAt(i % serial.length)) % 3 + 1) * w * 0.004;
    ctx.fillRect(w * 0.52 + i * w * 0.017, h * 0.86, bw, h * 0.09);
  }
  // 全像貼紙反光
  const g = ctx.createLinearGradient(w * 0.78, h * 0.25, w * 0.95, h * 0.55);
  g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(.5, 'rgba(255,230,120,.5)'); g.addColorStop(1, 'rgba(120,200,255,.2)');
  ctx.fillStyle = g; rr(ctx, w * 0.895, h * 0.27, w * 0.055, h * 0.3, 4); ctx.fill();
  ctx.restore();
}

// 員工識別證 (橫式卡片)，school = 學校名稱，color = 標題列顏色
// 各單位的部門名稱：外校的部門要符合該單位的性質 (本校與附設醫院用醫院／醫學大學的部門)
const UNITS_DEFAULT = ['護理部', '總務處', '醫學系', '資訊室', '行政中心', '藥劑部'];
const UNITS = new Proxy({
  '逸仙醫學大學': ['醫學系', '護理學系', '藥學系', '教務處', '圖書館', '學生事務處'],
  '逸仙醫學大學附設醫院': ['護理部', '藥劑部', '資訊室', '胸腔外科', '放射線科', '總務室'],
  '國立逸仙大學': ['海洋科學系', '機械與機電工程學系', '企業管理學系', '圖書與資訊處', '教務處', '電機工程學系'],
  '逸仙科學院': ['航空研究所', '資通電研究所', '化學研究所', '系統研究所', '材料暨光電研究所', '政風室'],
  '迄汕大學': ['外國語文學系', '教務處', '體育室', '資訊工程學系', '總務處', '學生事務處'],
  '紙仙壇': ['祭祀組', '紙紮工坊', '乩務部', '香火管理處', '冥錢出納組', '引魂組'],
}, { get: (t, k) => t[k] || UNITS_DEFAULT });

export function drawStaffId(ctx, w, h, school, color, serial = 'A0231') {
  ctx.save();
  rr(ctx, 0, 0, w, h, w * 0.045); ctx.fillStyle = '#f7f7f2'; ctx.fill();
  ctx.lineWidth = w * 0.006; ctx.strokeStyle = 'rgba(0,0,0,.25)'; ctx.stroke();
  // 標題列
  ctx.save(); rr(ctx, 0, 0, w, h, w * 0.045); ctx.clip();
  ctx.fillStyle = color; ctx.fillRect(0, 0, w, h * 0.27);
  ctx.globalAlpha = 0.12; ctx.fillStyle = '#fff';
  for (let i = -h; i < w + h; i += w * 0.06) { ctx.beginPath(); ctx.moveTo(i, h * 0.27); ctx.lineTo(i + h * 0.27, 0); ctx.lineTo(i + h * 0.27 + w * 0.025, 0); ctx.lineTo(i + w * 0.025, h * 0.27); ctx.fill(); }
  ctx.restore();
  // 校徽 + 校名
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(w * 0.085, h * 0.135, h * 0.095, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color; ctx.font = `900 ${h * 0.13}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(school.replace(/^國立/, '')[0], w * 0.085, h * 0.142);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'left';
  const fs = school.length > 8 ? h * 0.088 : school.length > 6 ? h * 0.115 : h * 0.15;
  ctx.font = `900 ${fs}px ${FONT}`; ctx.fillText(school, w * 0.17, h * 0.115);
  ctx.font = `700 ${h * 0.07}px ${FONT}`; ctx.fillText('員工識別證  STAFF ID', w * 0.17, h * 0.21);
  // 照片框
  ctx.fillStyle = '#dfe3e6'; ctx.fillRect(w * 0.06, h * 0.35, w * 0.25, h * 0.46);
  ctx.fillStyle = '#9aa3aa'; ctx.beginPath(); ctx.arc(w * 0.185, h * 0.50, h * 0.095, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(w * 0.185, h * 0.78, w * 0.1, h * 0.17, 0, Math.PI, 0); ctx.fill();
  // 文字欄
  ctx.fillStyle = '#222'; ctx.font = `800 ${h * 0.115}px ${FONT}`;
  const names = ['陳怡君', '林志明', '張雅婷', '黃建宏', '李淑芬', '吳俊傑'];
  const n = serial.charCodeAt(serial.length - 1) % names.length;
  ctx.fillText(school === '紙仙壇' ? '？？？' : names[n], w * 0.36, h * 0.42);
  ctx.font = `600 ${h * 0.085}px ${FONT}`; ctx.fillStyle = '#444';
  ctx.fillText(UNITS[school][n], w * 0.36, h * 0.56);
  ctx.fillText('編號 ' + serial, w * 0.36, h * 0.69);
  // 條碼
  ctx.fillStyle = '#222';
  for (let i = 0; i < 30; i++) {
    const bw = ((i * 5 + serial.charCodeAt(i % serial.length)) % 3 + 1) * w * 0.0045;
    ctx.fillRect(w * 0.36 + i * w * 0.0195, h * 0.77, bw, h * 0.14);
  }
  ctx.restore();
}

export function stickerLabel(kind) {
  return { valid: '有效停車證', expired: `過期 (${CURRENT_YEAR - 1}年度)`, motor: '機車專用證', visitor: '藍色訪客證', none: '未貼證', staffOk: '本校員工證', staffFake: '非本校員工證' }[kind];
}
export const isValidKind = (k) => k === 'valid' || k === 'staffOk';

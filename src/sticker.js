// 停車證圖樣 (程式繪製)。同一支函式同時用於 3D 場景上的小貼紙與放大檢視。
export const CURRENT_YEAR = 115;
export const KINDS = ['valid', 'expired', 'motor', 'visitor', 'none'];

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

export function stickerLabel(kind) {
  return { valid: '有效停車證', expired: '過期 (114年度)', motor: '機車專用證', visitor: '藍色訪客證', none: '未貼證' }[kind];
}
export const isValidKind = (k) => k === 'valid';

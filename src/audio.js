let ctx = null;
let muted = false;
export function initAudio() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* ignore */ } }
  if (ctx && ctx.state === 'suspended') ctx.resume();
  if (ctx && !warmed) warmUp();
}
let warmed = false;
/** 事先建好所有列車聲音節點 (全部靜音)，並讓音訊輸出持續有極微弱的訊號：
 *  列車出現時不再臨時建立/啟動節點、也不會讓音訊輸出從「完全靜音」突然喚醒 (手機上這會造成「啪」的一聲)。 */
function warmUp() {
  warmed = true;
  try {
    const nb = getNoise(), s = ctx.createBufferSource(); s.buffer = nb; s.loop = true;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 400;
    const g = ctx.createGain(); g.gain.value = 0.0006; s.connect(fl).connect(g).connect(ctx.destination); s.start();
    for (let slot = 0; slot < 2; slot++) for (const kind of Object.keys(TRAIN)) pool[slot + kind] = makeVoice(kind);
  } catch (e) { /* ignore */ }
}
export function toggleMute() { muted = !muted; return muted; }
function tone(freq, dur, type = 'sine', vol = 0.12, when = 0, slideTo = null) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + when;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
export const sfx = {
  good() { tone(660, .12, 'sine', .13); tone(990, .18, 'sine', .13, .1); },
  bad() { tone(150, .28, 'sawtooth', .12, 0, 90); },
  honk() { tone(380, .22, 'square', .07); tone(480, .22, 'square', .06); },
  crash() { tone(90, .4, 'sawtooth', .2, 0, 40); tone(300, .12, 'square', .1); },
  click() { tone(520, .05, 'triangle', .08); },
  zoom() { tone(300, .08, 'triangle', .06, 0, 600); },
  faint() { tone(400, .8, 'sine', .12, 0, 80); },
  siren(sec = 5) { for (let i = 0; i * 0.5 < sec; i++) tone(i % 2 ? 640 : 880, .5, 'triangle', .045, i * 0.5); },   // 救護車警笛：高低兩音交替
  step() { tone(120, .05, 'triangle', .03); },
};

// ---------------------------------------------------------------- 列車音效 (純合成、隨距離與左右位置變化)
//   三種列車各有不同聲音：emu 電聯車 (電力變頻高音嗡鳴 + 輕快雙音喇叭)、chu 莒光號 (機車牽引：低沉震動 + 厚重接縫聲 + 低音氣笛)、
//   pyu 普悠瑪 (傾斜式電聯車：更輕更尖的風切聲 + 明亮短促雙響笛)。
const TRAIN = {
  emu: { rumbleF: 260, rumbleG: 0.55, whooshF: 1500, whooshG: 0.30, whineBase: 300, whineK: 12, whineWave: 'sine', whineG: 0.07, hum: 0, clackSp: 19.5, clackF: 340, clackG: 1.9, clackT: 110,
    horn: [[520, 0.28, 0], [415, 0.55, 0.3]], hornWave: 'square', hornG: 0.05 },
  chu: { rumbleF: 150, rumbleG: 0.95, whooshF: 900, whooshG: 0.22, whineBase: 0, whineK: 0, whineWave: 'sine', whineG: 0, hum: 58, clackSp: 21.5, clackF: 190, clackG: 2.8, clackT: 80,
    horn: [[233, 1.3, 0], [311, 1.3, 0]], hornWave: 'sawtooth', hornG: 0.045 },
  pyu: { rumbleF: 220, rumbleG: 0.4, whooshF: 2300, whooshG: 0.38, whineBase: 520, whineK: 16, whineWave: 'triangle', whineG: 0.06, hum: 0, clackSp: 20, clackF: 420, clackG: 1.4, clackT: 130,
    horn: [[660, 0.18, 0], [880, 0.18, 0.26], [660, 0.18, 0.62], [880, 0.35, 0.88]], hornWave: 'square', hornG: 0.04 },
};
let noiseBuf = null;
function trim(b, len) { const o = ctx.createBuffer(1, len, ctx.sampleRate); o.getChannelData(0).set(b.getChannelData(0).subarray(0, len)); return o; }
function getNoise() {
  if (noiseBuf || !ctx) return noiseBuf;
  const n = ctx.sampleRate * 2, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  const xf = Math.floor(ctx.sampleRate * 0.05);          // 結尾 50 ms 與開頭做等功率交叉淡化 → 循環接縫不會有「啪」的一聲
  for (let i = 0; i < xf; i++) { const t = i / xf, a = Math.cos(t * Math.PI / 2), c = Math.sin(t * Math.PI / 2); d[n - xf + i] = d[n - xf + i] * a + d[i] * c; }
  return (noiseBuf = b.length > 0 ? trim(b, n - xf) : b);
}
const voices = [];
const pool = {};
function makeVoice(kind) {
  const P = TRAIN[kind], nb = getNoise();
  const master = ctx.createGain(); master.gain.value = 0;
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (pan) { master.connect(pan); pan.connect(ctx.destination); } else master.connect(ctx.destination);
  const loopNoise = (type, f, q, g) => {
    const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const gn = ctx.createGain(); gn.gain.value = g; s.connect(fl).connect(gn).connect(master); s.start();
    return { s, fl, gn };
  };
  const rumble = loopNoise('lowpass', P.rumbleF, 0.7, P.rumbleG);
  const whoosh = loopNoise('bandpass', P.whooshF, 0.6, P.whooshG);
  const oscs = [];
  const addOsc = (type, f, g) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const gn = ctx.createGain(); gn.gain.value = g; o.connect(gn).connect(master); o.start(); oscs.push({ o, gn }); return { o, gn }; };
  const whine = P.whineBase ? addOsc(P.whineWave, P.whineBase, P.whineG) : null;
  let hum = null, lfo = null;
  if (P.hum) {   // 機車柴油/電動機的低頻震動：鋸齒波 + 慢速顫動
    hum = addOsc('sawtooth', P.hum, 0.05);
    lfo = ctx.createOscillator(); lfo.frequency.value = 7; const lg = ctx.createGain(); lg.gain.value = 0.03; lfo.connect(lg).connect(hum.gn.gain); lfo.start(); oscs.push({ o: lfo, gn: lg });
  }
  return { kind, P, master, pan, rumble, whoosh, whine, hum, oscs, srcs: [rumble.s, whoosh.s], dist: 0, horned: false, clackAcc: 0, pending: 0 };
}
function killVoice(v) {
  try { v.srcs.forEach((s) => s.stop()); v.oscs.forEach((q) => q.o.stop()); v.master.disconnect(); } catch (e) { /* ignore */ }
}
const CLACK_K = 1.1 / 0.9 / 0.8;   // 「喀噠」維持原本的實際音量：其他音效整體再降 20% (master 0.2835→0.2268)，喀噠就補回 1/0.8
function clack(v, amp) {
  amp *= CLACK_K;   // 一次「喀噠」：輪子過軌道接縫 = 短促的濾波雜訊 (金屬敲擊) + 低頻「咚」(車體震動)
  const t0 = ctx.currentTime, P = v.P, nb = getNoise();
  const s = ctx.createBufferSource(); s.buffer = nb; s.playbackRate.value = 0.7 + Math.random() * 0.6;
  const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = P.clackF * (0.85 + Math.random() * 0.3); fl.Q.value = 1.6;
  const g = ctx.createGain(); g.gain.setValueAtTime(P.clackG * amp, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
  s.connect(fl).connect(g).connect(v.master); s.start(t0, Math.random()); s.stop(t0 + 0.13);
  const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(P.clackT * 1.4, t0); o.frequency.exponentialRampToValueAtTime(P.clackT * 0.7, t0 + 0.09);
  const og = ctx.createGain(); og.gain.setValueAtTime(0.5 * P.clackG * amp, t0); og.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
  o.connect(og).connect(v.master); o.start(t0); o.stop(t0 + 0.12);
}
function horn(v) {
  const t0 = ctx.currentTime, P = v.P;
  for (const [f, dur, when] of P.horn) {
    const o = ctx.createOscillator(); o.type = P.hornWave; o.frequency.value = f;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = f * 3;
    const g = ctx.createGain(); const a = t0 + when;
    g.gain.setValueAtTime(0.0001, a); g.gain.exponentialRampToValueAtTime(P.hornG, a + 0.05); g.gain.setValueAtTime(P.hornG, a + dur - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, a + dur);
    o.connect(fl).connect(g).connect(v.master); o.start(a); o.stop(a + dur + 0.05);
  }
}
/** 每幀呼叫：slot = 軌道編號、kind = 'emu' | 'chu' | 'pyu'、x/z = 列車位置、dir = 行進方向 (±1)、v = 速度 (m/s)。
 *  停止呼叫 (列車駛離或遊戲暫停) 時聲音會在約 0.3 秒內淡出。 */
export function trainSound(slot, kind, x, z, dir, v, dt = 0.0167, len = 0) {
  if (!ctx || muted || ctx.state !== 'running') return;
  let vo = voices[slot];
  if (vo && vo.kind !== kind) { silence(vo); vo = voices[slot] = null; }
  if (!vo) { vo = pool[slot + kind] || (pool[slot + kind] = makeVoice(kind)); voices[slot] = vo; vo.born = undefined; vo.init = false; vo.clackAcc = 0; }
  const now = ctx.currentTime, P = vo.P;
  const dx = Math.max(0, Math.abs(x) - (len || 0) / 2);       // 與列車「最近一端」的水平距離 (車頭還沒到就開始聽得到)
  const d = Math.hypot(dx, z - 3);                            // 與警衛 (原點附近) 的距離
  const near = 2.6 / (1 + (d / 28) * (d / 28));               // 越近越大聲，遠處漸弱
  const fadeIn = Math.pow(Math.min(1, Math.max(0, (118 - d) / 58)), 3);   // 列車剛出現時 (d≈105~118) 幾乎無聲，駛近過程中音量漸漸變大
  if (vo.born === undefined) vo.born = now;
  const amp = near * fadeIn * Math.min(1, (now - vo.born) / 2.0);   // 另外保險：新聲音節點前 2 秒也從 0 慢慢升起，避免啟動時的爆音
  const vr = dir * v * (x / Math.max(d, 1)) * -1;            // 朝警衛接近時為正 → 都卜勒：接近音調偏高、遠離偏低
  const dop = 1 / (1 - Math.max(-1, Math.min(1, vr / 90)) * 0.12);   // (誇張一點讓差異聽得出來)
  const first = !vo.init; vo.init = true;                      // 第一次更新：參數直接設到目標值 (不從預設值「掃」過去，否則會有由低到高的啪聲)
  const ap = (prm, val, tc) => { if (first) { prm.cancelScheduledValues(now); prm.setValueAtTime(val, now); } else prm.setTargetAtTime(val, now, tc); };
  vo.master.gain.cancelScheduledValues(now); vo.master.gain.setTargetAtTime(Math.min(1, amp) * 0.2268, now, 0.12);
  vo.master.gain.setTargetAtTime(0, now + 0.3, 0.1);          // 若 0.3 秒內沒有新的更新，就淡出
  const sp = Math.min(1, v / 26);
  if (vo.pan) ap(vo.pan.pan, Math.max(-1, Math.min(1, x / 45)), 0.1);
  ap(vo.whoosh.gn.gain, P.whooshG * (0.35 + 0.9 * sp), 0.1);
  ap(vo.whoosh.fl.frequency, P.whooshF * dop, 0.1);
  ap(vo.rumble.fl.frequency, P.rumbleF * (0.8 + 0.5 * sp), 0.1);
  if (vo.whine) ap(vo.whine.o.frequency, (P.whineBase + P.whineK * v) * dop, 0.1);
  if (vo.hum) ap(vo.hum.o.frequency, P.hum * (0.85 + 0.3 * sp) * dop, 0.1);
  // 過軌道接縫的「喀噠、喀噠」：每隔一節車廂的長度出現一組 (前後轉向架各一下)
  vo.clackAcc += v * dt;
  if (vo.clackAcc >= P.clackSp) { vo.clackAcc -= P.clackSp; if (now - vo.born < 2) return; clack(vo, 1); setTimeout(() => { if (ctx && !muted && voices[slot] === vo) clack(vo, 0.8); }, 120); }
}
/** 列車駛離後釋放該軌道的聲音節點 */
export function trainSoundStop(slot) {
  const vo = voices[slot]; if (!vo) return; voices[slot] = null;
  silence(vo);
}
function silence(vo) { vo.master.gain.cancelScheduledValues(ctx.currentTime); vo.master.gain.setTargetAtTime(0, ctx.currentTime, 0.1); }

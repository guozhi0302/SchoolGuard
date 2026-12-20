let ctx = null;
let muted = false;
export function initAudio() {
  if (!ctx) { try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* ignore */ } }
  if (ctx && ctx.state === 'suspended') ctx.resume();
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
  step() { tone(120, .05, 'triangle', .03); },
};

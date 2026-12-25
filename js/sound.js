// Sons du jeu, entièrement synthétisés (Web Audio) : aucun fichier à charger.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('peduro:muet') === '1'; } catch { /* stockage indisponible */ }

export const isMuted = () => muted;
export function setMuted(v) {
  muted = v;
  try { localStorage.setItem('peduro:muet', v ? '1' : '0'); } catch { /* idem */ }
}

/** À appeler depuis un clic : les navigateurs n'autorisent le son qu'après un geste. */
export function unlock() {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
}

const ready = () => ctx && !muted && ctx.state === 'running';

let noiseBuf = null;
function noise() {
  if (!noiseBuf) {
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuf;
}

function click(at, { freq = 2600, q = 3, vol = 0.25, dur = 0.035 } = {}) {
  const src = ctx.createBufferSource();
  src.buffer = noise();
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(at, Math.random() * 0.3, dur + 0.02);
}

function tone(at, freq, dur, { type = 'triangle', vol = 0.16, to = null } = {}) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, at + dur);
  o.connect(g).connect(ctx.destination);
  o.start(at); o.stop(at + dur + 0.03);
}

const notes = (list, step, opts) => list.forEach((f, i) => tone(ctx.currentTime + i * step, f, opts.dur || step * 1.6, opts));

export const sfx = {
  /** Dés secoués dans le gobelet. */
  rattle(dur = 0.9) {
    if (!ready()) return;
    const t0 = ctx.currentTime;
    for (let t = 0; t < dur; t += 0.03 + Math.random() * 0.045) {
      click(t0 + t, { freq: 1500 + Math.random() * 2600, q: 2, vol: 0.1 + Math.random() * 0.16 });
    }
  },
  /** Gobelet posé sur la table. */
  thump() {
    if (!ready()) return;
    const t = ctx.currentTime;
    tone(t, 130, 0.22, { type: 'sine', vol: 0.5, to: 45 });
    click(t, { freq: 500, q: 0.8, vol: 0.3, dur: 0.06 });
  },
  /** Dés qui roulent sur le feutre. */
  spill(n = 5) {
    if (!ready()) return;
    const t0 = ctx.currentTime;
    for (let i = 0; i < n * 3; i++) click(t0 + 0.05 + Math.random() * 0.75, { freq: 900 + Math.random() * 1400, q: 1.5, vol: 0.07 + Math.random() * 0.1, dur: 0.03 });
  },
  bid() { if (ready()) notes([523, 659], 0.07, { vol: 0.13 }); },
  turn() { if (ready()) notes([784, 1047], 0.11, { type: 'sine', vol: 0.16, dur: 0.35 }); },
  dudo() { if (ready()) notes([392, 311, 233], 0.13, { type: 'sawtooth', vol: 0.11, dur: 0.3 }); },
  calza() { if (ready()) notes([523, 659, 784, 1047], 0.08, { type: 'square', vol: 0.08, dur: 0.2 }); },
  /** Un dé compté à la révélation : la note monte à chaque dé. */
  tick(i = 0) {
    if (!ready()) return;
    const t = ctx.currentTime;
    click(t, { freq: 3200, q: 4, vol: 0.2 });
    tone(t, 520 * Math.pow(1.06, i), 0.12, { type: 'sine', vol: 0.12 });
  },
  lose() { if (ready()) tone(ctx.currentTime, 220, 0.5, { type: 'triangle', vol: 0.2, to: 90 }); },
  gain() { if (ready()) notes([659, 880, 1319], 0.09, { type: 'sine', vol: 0.15, dur: 0.3 }); },
  win() { if (ready()) notes([523, 659, 784, 1047, 784, 1047, 1319], 0.13, { type: 'triangle', vol: 0.17, dur: 0.4 }); },
};

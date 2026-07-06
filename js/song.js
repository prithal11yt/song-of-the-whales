// Whale "songs" — synthesized impressions built from each species' real
// vocal character (pitch range, sweeps, rhythm). Not recordings; an
// interpretation you can play offline. Everything is WebAudio, no files.
let ctx = null, master = null, verb = null;
let muted = false;
try { muted = localStorage.getItem("whale-muted") === "1"; } catch (_) {}
let current = null; // handle to stop the playing song

export const isMuted = () => muted;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.9;

  // a long, watery reverb tail from generated noise
  verb = ctx.createConvolver();
  const len = ctx.sampleRate * 3.2;
  const imp = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = imp.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4);
  }
  verb.buffer = imp;
  const verbGain = ctx.createGain();
  verbGain.gain.value = 0.85;
  verb.connect(verbGain); verbGain.connect(master);
  master.connect(ctx.destination);

  startAmbience();
}

export function toggleMute() {
  muted = !muted;
  try { localStorage.setItem("whale-muted", muted ? "1" : "0"); } catch (_) {}
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.1);
  return muted;
}

// deep, slow ocean rumble underneath everything
function startAmbience() {
  const g = ctx.createGain();
  g.gain.value = 0.06;
  g.connect(master);
  const o = ctx.createOscillator();
  o.type = "sine";
  o.frequency.value = 42;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 0.06;
  const lg = ctx.createGain();
  lg.gain.value = 8;
  lfo.connect(lg); lg.connect(o.frequency);
  o.connect(g); o.start(); lfo.start();

  const n = ctx.createBufferSource();
  const buf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  n.buffer = buf; n.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = "lowpass"; f.frequency.value = 220;
  const ng = ctx.createGain(); ng.gain.value = 0.03;
  n.connect(f); f.connect(ng); ng.connect(master);
  n.start();
}

function routes() {
  const dry = ctx.createGain(); dry.gain.value = 0.9; dry.connect(master);
  const wet = ctx.createGain(); wet.gain.value = 1.0; wet.connect(verb);
  return { dry, wet };
}
function fan(node) { const { dry, wet } = routes(); node.connect(dry); node.connect(wet); }

export function stopSong() {
  if (current) { current.stop(); current = null; }
}

// Play one species' song. Returns roughly when it ends (ms) for UI.
export function playSong(spec) {
  if (!ctx || muted) return 0;
  stopSong();
  const s = spec.song;
  const t0 = ctx.currentTime + 0.05;
  let t = t0;
  const stops = [];

  const voiceMoan = (start, freq, sweep, dur, wob) => {
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(freq, start);
    o.frequency.linearRampToValueAtTime(freq + sweep, start + dur * 0.5);
    o.frequency.linearRampToValueAtTime(freq + sweep * 0.15, start + dur);
    // vibrato
    const vib = ctx.createOscillator(); vib.frequency.value = wob;
    const vg = ctx.createGain(); vg.gain.value = freq * 0.03;
    vib.connect(vg); vg.connect(o.frequency); vib.start(start); vib.stop(start + dur);
    // gentle harmonic for body
    const h = ctx.createOscillator(); h.type = "sine";
    h.frequency.setValueAtTime(freq * 2, start);
    h.frequency.linearRampToValueAtTime((freq + sweep) * 2, start + dur * 0.5);
    const hg = ctx.createGain(); hg.gain.value = 0;
    hg.gain.setValueAtTime(0, start);
    hg.gain.linearRampToValueAtTime(0.12, start + dur * 0.3);
    hg.gain.linearRampToValueAtTime(0, start + dur);
    h.connect(hg); fan(hg); h.start(start); h.stop(start + dur + 0.1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.exponentialRampToValueAtTime(0.5, start + Math.min(0.4, dur * 0.25));
    g.gain.setValueAtTime(0.5, start + dur * 0.7);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    o.connect(g); fan(g);
    o.start(start); o.stop(start + dur + 0.1);
    stops.push(o);
  };

  const voiceClick = (start, freq) => {
    const o = ctx.createOscillator(); o.type = "square"; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5, start);
    g.gain.exponentialRampToValueAtTime(0.0001, start + 0.05);
    o.connect(g); fan(g); o.start(start); o.stop(start + 0.06);
    stops.push(o);
  };

  for (let i = 0; i < s.notes; i++) {
    if (s.type === "clicks") {
      voiceClick(t, s.base + (Math.random() - 0.5) * 120);
      t += s.gap + (i % 5 === 4 ? 0.25 : 0); // coda-like grouping
    } else {
      const dir = (s.type === "upcall") ? 1 : (Math.random() > 0.4 ? 1 : -1);
      const drift = (i / s.notes - 0.5) * s.sweep * 0.6;
      voiceMoan(t, s.base + drift, s.sweep * dir, s.noteLen, s.wobble);
      t += s.noteLen + s.gap;
    }
  }

  current = { stop: () => stops.forEach((o) => { try { o.stop(); } catch (_) {} }) };
  return (t - t0) * 1000;
}

// All sound is synthesised; no audio files.
let ctx = null, master, dry, reverb, noise;
let ambient, static_;
let volume = 0.7;
const voices = {};          // continuous anomaly sounds, by type
let chimeTimer = 2, dripTimer = 5, stepSide = 1;

export function setVolume(v) {
  volume = v;
  if (master) master.gain.value = v;
}

const gainNode = (value, to) => {
  const g = ctx.createGain();
  g.gain.value = value;
  g.connect(to);
  return g;
};

function oscillator(type, freq, to) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  o.connect(to);
  o.start();
  return o;
}

function filter(type, freq, q, to) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.connect(to);
  return f;
}

function noiseSource(to, loop = false) {
  const s = ctx.createBufferSource();
  s.buffer = noise;
  s.loop = loop;
  s.connect(to);
  return s;
}

// Envelope + stereo position + reverb send for a one-shot sound
function shot(vol, dur, { pan = 0, delay = 0, attack = 0.005, wet = 0.4 } = {}) {
  const t = ctx.currentTime + delay;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  g.connect(p);
  p.connect(dry);
  p.connect(gainNode(wet, reverb));
  return { g, t, end: t + dur + 0.05 };
}

function tone(freq, vol, dur, opts = {}) {
  if (!ctx) return;
  const { g, t, end } = shot(vol, dur, opts);
  const o = ctx.createOscillator();
  o.type = opts.type ?? 'sine';
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  o.connect(g);
  o.start(t);
  o.stop(end);
}

function burst(freq, vol, dur, opts = {}) {
  if (!ctx) return;
  const { g, t } = shot(vol, dur, opts);
  const f = filter(opts.type ?? 'bandpass', freq, opts.q ?? 1, g);
  if (opts.to) f.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  const source = noiseSource(f);
  source.start(t, Math.random() * 0.5);
  source.stop(t + dur);
}

function build() {
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  const limiter = ctx.createDynamicsCompressor();
  limiter.connect(ctx.destination);
  master = gainNode(volume, limiter);
  dry = gainNode(1, master);

  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  // Large concrete hall: decaying stereo noise as the impulse response
  const length = ctx.sampleRate * 2.8;
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = impulse.getChannelData(c);
    for (let i = 0; i < length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  reverb = ctx.createConvolver();
  reverb.buffer = impulse;
  reverb.connect(gainNode(0.5, master));

  // Ambience: a slow detuned chord over moving air
  ambient = gainNode(1, dry);
  const pad = filter('lowpass', 320, 0.7, gainNode(0.05, ambient));
  [55, 55.4, 82.4, 110.7].forEach((f, i) => oscillator(i < 2 ? 'sawtooth' : 'sine', f, pad));
  oscillator('sine', 0.05, gainNode(130, pad.frequency));
  const air = filter('bandpass', 420, 0.6, gainNode(0.05, ambient));
  noiseSource(air, true).start();
  oscillator('sine', 0.08, gainNode(220, air.frequency));

  // Crackle that rises as signal integrity falls
  static_ = gainNode(0, dry);
  noiseSource(filter('highpass', 3500, 0.5, static_), true).start();

  const voice = setup => {
    const pan = ctx.createStereoPanner();
    pan.connect(dry);
    pan.connect(gainNode(0.5, reverb));
    const level = gainNode(0, pan);
    setup(level);
    return { pan, level };
  };
  voices.OBSERVER = voice(out => {
    const low = filter('lowpass', 260, 4, out);
    oscillator('sawtooth', 46, low);
    oscillator('sawtooth', 46.7, low);
  });
  voices.RESONATOR = voice(out => {
    const throb = gainNode(0.5, out);
    oscillator('sine', 0.6, gainNode(0.5, throb.gain));
    oscillator('sine', 98, throb);
    oscillator('sine', 147.5, gainNode(0.6, throb));
  });
  voices.ECHO = voice(out => {
    const f = filter('bandpass', 900, 12, out);
    noiseSource(f, true).start();
    oscillator('sine', 0.23, gainNode(400, f.frequency));
  });
}

export function initAudio() {
  const wake = () => {
    try {
      if (!ctx) build();
      if (ctx.state === 'suspended') ctx.resume();
    } catch (e) { console.warn('[LIMINAL] audio unavailable', e); ctx = null; }
  };
  document.addEventListener('keydown', wake);
  document.addEventListener('mousedown', wake);
}

// Volume and stereo position of a point as heard by the player
function hear(player, p, range) {
  const dx = p.x - player.x, dy = p.y - player.y, d = Math.hypot(dx, dy) || 0.001;
  return {
    near: Math.max(0, 1 - d / range) ** 2,
    pan: Math.max(-1, Math.min(1, (dy * player.dirX - dx * player.dirY) / d)) * 0.8,
  };
}

export function updateSoundscape(player, anomalies, delta, playing) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const set = (param, v) => param.setTargetAtTime(v, t, 0.2);
  set(ambient.gain, playing ? 1 : 0.35);
  set(static_.gain, playing ? Math.max(0, 0.7 - player.signal / 100) * 0.09 : 0);

  const loudness = { OBSERVER: 0.16, RESONATOR: 0.2, ECHO: 0.07 };
  for (const type in voices) {
    const points = anomalies.filter(a => a.type === type)
      .flatMap(a => type === 'ECHO' ? a.trail.filter(Boolean) : [a]);
    let best = { near: 0, pan: 0 };
    for (const p of points) {
      const h = hear(player, p, 9);
      if (h.near > best.near) best = h;
    }
    set(voices[type].level.gain, playing ? best.near * loudness[type] : 0);
    set(voices[type].pan.pan, best.pan);
  }
  if (!playing) return;

  chimeTimer -= delta;
  if (chimeTimer <= 0) {
    chimeTimer = 0.9 + Math.random() * 1.4;
    for (const a of anomalies.filter(x => x.type === 'WANDERER')) {
      const h = hear(player, a, 10);
      if (h.near > 0.01) {
        const note = [523, 622, 784, 932][Math.floor(Math.random() * 4)];
        tone(note, h.near * 0.14, 1.4, { pan: h.pan, wet: 1 });
      }
    }
  }

  // Distant drips and metal groans
  dripTimer -= delta;
  if (dripTimer <= 0) {
    dripTimer = 4 + Math.random() * 9;
    const pan = Math.random() * 2 - 1;
    if (Math.random() < 0.7) tone(1500 + Math.random() * 900, 0.04, 0.12, { pan, to: 700, wet: 1 });
    else burst(180, 0.25, 1.6, { pan, q: 18, to: 110, attack: 0.5, wet: 1 });
  }
}

export function playStep() {
  stepSide = -stepSide;
  const pitch = 0.9 + Math.random() * 0.2;
  burst(420 * pitch, 0.22, 0.11, { type: 'lowpass', pan: stepSide * 0.15, wet: 0.5 });
  burst(2600 * pitch, 0.035, 0.05, { pan: stepSide * 0.15 });
}

export function playDoor(player, door, opening) {
  const { near, pan } = hear(player, { x: door.x + 0.5, y: door.y + 0.5 }, 9);
  if (!near) return;
  burst(opening ? 900 : 2400, near * 0.3, 0.45, { pan, to: opening ? 2600 : 700, attack: 0.05 });
  tone(70, near * 0.45, 0.25, { pan, delay: 0.36, to: 40 });
}

export function playShutter(player, cell, opening) {
  const { near, pan } = hear(player, { x: cell[0] + 0.5, y: cell[1] + 0.5 }, 16);
  if (!near) return;
  burst(1800, near * 0.5, 0.18, { pan, q: 6 });
  tone(opening ? 190 : 110, near * 0.4, 0.3, { pan, type: 'square', to: 55 });
}

export function playScanTick() {
  tone(1180 + Math.random() * 120, 0.05, 0.06, { wet: 0.2 });
}

export function playScanSuccess() {
  [220, 330, 440, 660, 880].forEach((f, i) => tone(f, 0.1, 1.2, { delay: i * 0.13, wet: 0.9 }));
}

export function playDisplacement() {
  tone(520, 0.2, 1.5, { type: 'sawtooth', to: 35, wet: 0.8 });
  burst(5000, 0.25, 1.3, { to: 120, q: 0.7 });
}

export function playLift() {
  tone(45, 0.4, 2.2, { type: 'sawtooth', to: 90, attack: 0.4 });
  burst(220, 0.3, 2.2, { type: 'lowpass', attack: 0.5 });
  tone(880, 0.12, 0.8, { delay: 2.1, wet: 0.9 });
}

export function playPaper() {
  [0, 0.07, 0.16].forEach(delay => burst(3800, 0.1, 0.08, { delay, q: 0.8 }));
}

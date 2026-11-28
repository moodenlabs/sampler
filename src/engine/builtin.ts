import type { SampleCategory, SampleRecord } from '../types';
import { cloneChannels } from '../utils/audioBuffer';

// ─── Built-in sample synthesis ─────────────────────────────────────────
// Every built-in sample is synthesized from scratch at runtime (no third-
// party audio, no licensing concerns) using OfflineAudioContext DSP.

export interface BuiltinSpec {
  id: string;
  name: string;
  category: SampleCategory;
  duration: number;
  build: (ctx: OfflineAudioContext) => void;
}

const SR = 44100;

// ─── helpers ───────────────────────────────────────────────────────────

function whiteNoise(ctx: BaseAudioContext, duration: number): AudioBufferSourceNode {
  const len = Math.max(1, Math.ceil(duration * ctx.sampleRate));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

function gain(ctx: BaseAudioContext, value = 1): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/** Percussive envelope: instant attack, exponential-ish decay. */
function hitEnv(g: GainNode, t0: number, peak: number, decay: number): void {
  const p = g.gain;
  p.setValueAtTime(0.0001, t0);
  p.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + 0.002);
  p.exponentialRampToValueAtTime(0.0001, t0 + decay);
}

function osc(
  ctx: BaseAudioContext,
  type: OscillatorType,
  freq: number,
): OscillatorNode {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  return o;
}

function bq(
  ctx: BaseAudioContext,
  type: BiquadFilterType,
  frequency: number,
  q = 1,
): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = frequency;
  f.Q.value = q;
  return f;
}

function connectChain(nodes: AudioNode[], dest: AudioNode): void {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  nodes[nodes.length - 1].connect(dest);
}

function manualBuffer(
  ctx: BaseAudioContext,
  duration: number,
  fill: (data: Float32Array, sr: number) => void,
  channels = 2,
): AudioBufferSourceNode {
  const buf = ctx.createBuffer(channels, Math.max(1, Math.ceil(duration * ctx.sampleRate)), ctx.sampleRate);
  for (let c = 0; c < channels; c++) fill(buf.getChannelData(c), ctx.sampleRate);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  return src;
}

/** Karplus-Strong plucked string. */
function karplusStrong(ctx: BaseAudioContext, freq: number, duration: number, damp = 0.996, brightness = 0.5): AudioBufferSourceNode {
  return manualBuffer(ctx, duration, (d, sr) => {
    const N = Math.max(2, Math.round(sr / freq));
    const delay = new Float32Array(N);
    for (let i = 0; i < N; i++) delay[i] = Math.random() * 2 - 1;
    // pre-filter the excitation for a mellower attack
    let prev = 0;
    for (let i = 0; i < N; i++) {
      prev = prev + brightness * (delay[i] - prev);
      delay[i] = prev;
    }
    let idx = 0;
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const cur = delay[idx];
      const nxt = delay[(idx + 1) % N];
      const v = damp * 0.5 * (cur + nxt);
      delay[idx] = v;
      d[i] = cur;
      last = cur;
      idx = (idx + 1) % N;
    }
    void last;
  }, 1);
}

// ─── Drum ──────────────────────────────────────────────────────────────

function buildKick(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 1.0);
  const body = osc(ctx, 'sine', 120);
  body.frequency.setValueAtTime(160, 0);
  body.frequency.exponentialRampToValueAtTime(46, 0.09);
  const bodyEnv = gain(ctx, 0);
  hitEnv(bodyEnv, 0, 1.0, 0.42);
  body.connect(bodyEnv).connect(out);

  const click = whiteNoise(ctx, 0.02);
  const clickF = bq(ctx, 'highpass', 1200);
  const clickEnv = gain(ctx, 0);
  hitEnv(clickEnv, 0, 0.5, 0.02);
  click.connect(clickF).connect(clickEnv).connect(out);

  const drive = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 1.6);
  }
  drive.curve = curve;
  out.connect(drive).connect(ctx.destination);

  body.start(0);
  click.start(0);
}

function buildSnare(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.9);
  const noise = whiteNoise(ctx, 0.35);
  const bp = bq(ctx, 'bandpass', 1900, 0.8);
  const noiseEnv = gain(ctx, 0);
  hitEnv(noiseEnv, 0, 0.9, 0.22);
  noise.connect(bp).connect(noiseEnv).connect(out);

  const tone1 = osc(ctx, 'triangle', 196);
  const tone2 = osc(ctx, 'triangle', 278);
  const toneEnv = gain(ctx, 0);
  hitEnv(toneEnv, 0, 0.45, 0.12);
  tone1.connect(toneEnv);
  tone2.connect(toneEnv);
  toneEnv.connect(out);

  out.connect(ctx.destination);
  noise.start(0);
  tone1.start(0);
  tone2.start(0);
  tone1.stop(0.35);
  tone2.stop(0.35);
}

function buildClap(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.85);
  const pre = gain(ctx, 1);
  const bp = bq(ctx, 'bandpass', 1300, 1.2);
  const hp = bq(ctx, 'highpass', 700);
  pre.connect(bp).connect(hp).connect(out);
  out.connect(ctx.destination);
  for (const offset of [0, 0.012, 0.024, 0.036]) {
    const n = whiteNoise(ctx, 0.06);
    const e = gain(ctx, 0);
    hitEnv(e, offset, 0.7, offset === 0.036 ? 0.22 : 0.035);
    n.connect(e).connect(pre);
    n.start(offset);
    n.stop(offset + 0.4);
  }
}

function buildHatClosed(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.55);
  const n = whiteNoise(ctx, 0.12);
  const hp = bq(ctx, 'highpass', 7500, 0.7);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 1, 0.055);
  n.connect(hp).connect(e).connect(out);
  out.connect(ctx.destination);
  n.start(0);
}

function buildHatOpen(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.45);
  const n = whiteNoise(ctx, 0.7);
  const hp = bq(ctx, 'highpass', 6200, 0.7);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 1, 0.5);
  n.connect(hp).connect(e).connect(out);
  out.connect(ctx.destination);
  n.start(0);
}

function buildTom(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.9);
  const o = osc(ctx, 'sine', 190);
  o.frequency.setValueAtTime(210, 0);
  o.frequency.exponentialRampToValueAtTime(98, 0.25);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 0.9, 0.4);
  const n = whiteNoise(ctx, 0.03);
  const ne = gain(ctx, 0);
  hitEnv(ne, 0, 0.2, 0.03);
  n.connect(ne).connect(out);
  o.connect(e).connect(out);
  out.connect(ctx.destination);
  o.start(0);
  n.start(0);
}

// ─── Percussion ────────────────────────────────────────────────────────

function buildShaker(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.7);
  const n = whiteNoise(ctx, 0.15);
  const bp = bq(ctx, 'bandpass', 6500, 1.4);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.012);
  e.gain.exponentialRampToValueAtTime(0.0001, 0.09);
  n.connect(bp).connect(e).connect(out);
  out.connect(ctx.destination);
  n.start(0);
}

function buildCowbell(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.6);
  const o1 = osc(ctx, 'square', 540);
  const o2 = osc(ctx, 'square', 800);
  const bp = bq(ctx, 'bandpass', 2400, 1.2);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 0.8, 0.28);
  o1.connect(bp);
  o2.connect(bp);
  bp.connect(e).connect(out);
  out.connect(ctx.destination);
  o1.start(0);
  o2.start(0);
  o1.stop(0.35);
  o2.stop(0.35);
}

function buildRim(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.8);
  const n = whiteNoise(ctx, 0.05);
  const bp = bq(ctx, 'bandpass', 2400, 4);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 1, 0.045);
  const click = osc(ctx, 'triangle', 420);
  const ce = gain(ctx, 0);
  hitEnv(ce, 0, 0.35, 0.03);
  n.connect(bp).connect(e).connect(out);
  click.connect(ce).connect(out);
  out.connect(ctx.destination);
  n.start(0);
  click.start(0);
  click.stop(0.1);
}

// ─── Bass ──────────────────────────────────────────────────────────────

function buildSubBass(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.85);
  const o = osc(ctx, 'sine', 55);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.01);
  e.gain.setValueAtTime(1, 0.7);
  e.gain.exponentialRampToValueAtTime(0.0001, 1.05);
  const drive = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 1.3);
  }
  drive.curve = curve;
  o.connect(e).connect(drive).connect(out);
  out.connect(ctx.destination);
  o.start(0);
  o.stop(1.1);
}

function buildAcidBass(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.55);
  const o = osc(ctx, 'sawtooth', 55);
  const o2 = osc(ctx, 'square', 55);
  o2.detune.value = -8;
  const lp = bq(ctx, 'lowpass', 400, 8);
  lp.frequency.setValueAtTime(300, 0);
  lp.frequency.exponentialRampToValueAtTime(3800, 0.06);
  lp.frequency.exponentialRampToValueAtTime(300, 0.55);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.01);
  e.gain.exponentialRampToValueAtTime(0.0001, 0.6);
  const mix = gain(ctx, 0.5);
  o.connect(mix);
  o2.connect(mix);
  mix.connect(lp).connect(e).connect(out);
  out.connect(ctx.destination);
  o.start(0);
  o2.start(0);
  o.stop(0.65);
  o2.stop(0.65);
}

function buildPluckBass(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.75);
  const o = osc(ctx, 'sawtooth', 82.41); // E2
  const lp = bq(ctx, 'lowpass', 900, 6);
  lp.frequency.setValueAtTime(2400, 0);
  lp.frequency.exponentialRampToValueAtTime(400, 0.3);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.006);
  e.gain.exponentialRampToValueAtTime(0.0001, 0.5);
  o.connect(lp).connect(e).connect(out);
  out.connect(ctx.destination);
  o.start(0);
  o.stop(0.55);
}

// ─── Synth ─────────────────────────────────────────────────────────────

function buildSawLead(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.4);
  const o1 = osc(ctx, 'sawtooth', 220);
  const o2 = osc(ctx, 'sawtooth', 220);
  o2.detune.value = 9;
  const o3 = osc(ctx, 'sawtooth', 220);
  o3.detune.value = -11;
  const lp = bq(ctx, 'lowpass', 2600, 2.5);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.02);
  e.gain.setValueAtTime(1, 0.8);
  e.gain.exponentialRampToValueAtTime(0.0001, 1.4);
  const mix = gain(ctx, 0.34);
  o1.connect(mix);
  o2.connect(mix);
  o3.connect(mix);
  mix.connect(lp).connect(e).connect(out);
  out.connect(ctx.destination);
  for (const o of [o1, o2, o3]) {
    o.start(0);
    o.stop(1.5);
  }
}

function buildPluckSynth(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.5);
  const o = osc(ctx, 'triangle', 329.63); // E4
  const o2 = osc(ctx, 'sawtooth', 329.63 * 2);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(0.8, 0.005);
  e.gain.exponentialRampToValueAtTime(0.0001, 0.45);
  const e2 = gain(ctx, 0);
  e2.gain.setValueAtTime(0.0001, 0);
  e2.gain.exponentialRampToValueAtTime(0.25, 0.004);
  e2.gain.exponentialRampToValueAtTime(0.0001, 0.12);
  const lp = bq(ctx, 'lowpass', 5000, 1);
  o.connect(e).connect(lp);
  o2.connect(e2).connect(lp);
  lp.connect(out);
  out.connect(ctx.destination);
  o.start(0);
  o2.start(0);
  o.stop(0.55);
  o2.stop(0.3);
}

function buildDigitalBell(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.5);
  const carrier = osc(ctx, 'sine', 660);
  const mod = osc(ctx, 'sine', 660 * 3.5);
  const modGain = gain(ctx, 800);
  mod.connect(modGain).connect(carrier.frequency);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 0.9, 1.4);
  carrier.connect(e).connect(out);
  out.connect(ctx.destination);
  mod.start(0);
  carrier.start(0);
  mod.stop(1.5);
  carrier.stop(1.5);
}

// ─── Piano ─────────────────────────────────────────────────────────────

function buildPiano(ctx: OfflineAudioContext, freq: number, duration: number): void {
  const out = gain(ctx, 0.42);
  const partials = 18;
  const mix = gain(ctx, 1 / Math.sqrt(partials));
  for (let p = 1; p <= partials; p++) {
    const f = freq * p * (1 + 0.0004 * p * p); // slight inharmonicity
    if (f > 16000) break;
    const o = osc(ctx, 'sine', f);
    const e = gain(ctx, 0);
    const amp = 1 / Math.pow(p, 1.35);
    const decay = duration * Math.pow(0.82, p - 1) + 0.15;
    e.gain.setValueAtTime(0.0001, 0);
    e.gain.exponentialRampToValueAtTime(Math.max(0.0005, amp), 0.004 + p * 0.0006);
    e.gain.exponentialRampToValueAtTime(0.0001, decay);
    o.connect(e).connect(mix);
    o.start(0);
    o.stop(duration + 0.1);
  }
  // hammer noise
  const n = whiteNoise(ctx, 0.02);
  const ne = gain(ctx, 0);
  hitEnv(ne, 0, 0.12, 0.02);
  const hp = bq(ctx, 'highpass', 2000);
  n.connect(hp).connect(ne).connect(mix);
  n.start(0);
  mix.connect(out);
  out.connect(ctx.destination);
}

function buildRhodes(ctx: OfflineAudioContext): void {
  const freq = 261.63; // C4
  const out = gain(ctx, 0.5);
  const carrier = osc(ctx, 'sine', freq);
  const mod = osc(ctx, 'sine', freq * 14);
  const modEnv = gain(ctx, 0);
  modEnv.gain.setValueAtTime(700, 0);
  modEnv.gain.exponentialRampToValueAtTime(1, 0.35);
  mod.connect(modEnv).connect(carrier.frequency);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(0.9, 0.006);
  e.gain.exponentialRampToValueAtTime(0.0001, 1.6);
  carrier.connect(e).connect(out);
  out.connect(ctx.destination);
  mod.start(0);
  carrier.start(0);
  mod.stop(1.7);
  carrier.stop(1.7);
}

// ─── Guitar (Karplus-Strong) ───────────────────────────────────────────

function buildGuitar(ctx: OfflineAudioContext, freq: number, duration: number, damp: number, brightness: number): void {
  const src = karplusStrong(ctx, freq, duration, damp, brightness);
  const out = gain(ctx, 0.8);
  const lp = bq(ctx, 'lowpass', 6500, 0.7);
  src.connect(lp).connect(out);
  out.connect(ctx.destination);
  src.start(0);
}

// ─── Vocal (formant synthesis) ─────────────────────────────────────────

function buildVocal(
  ctx: OfflineAudioContext,
  formants: [number, number, number],
  duration: number,
  f0 = 130,
): void {
  const out = gain(ctx, 0.75);
  const pulse = manualBuffer(ctx, duration, (d, sr) => {
    // band-limited-ish glottal pulse train with vibrato
    let phase = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / sr;
      const vib = 1 + 0.012 * Math.sin(2 * Math.PI * 5.5 * t);
      phase += (f0 * vib) / sr;
      if (phase >= 1) phase -= 1;
      // decaying pulse shape
      const x = phase * 2 - 1;
      d[i] = Math.exp(-6 * phase) * (x < 0 ? -1 : 1) * 0.6 + (Math.random() * 2 - 1) * 0.02;
    }
  }, 1);

  const formantGains = [1, 0.55, 0.28];
  const mix = gain(ctx, 1);
  formants.forEach((f, i) => {
    const bp = bq(ctx, 'bandpass', f, i === 0 ? 8 : 11);
    const g = gain(ctx, formantGains[i]);
    pulse.connect(bp).connect(g).connect(mix);
  });
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.06);
  e.gain.setValueAtTime(1, duration * 0.55);
  e.gain.exponentialRampToValueAtTime(0.0001, duration * 0.95);
  mix.connect(e).connect(out);
  out.connect(ctx.destination);
  pulse.start(0);
}

// ─── FX ────────────────────────────────────────────────────────────────

function buildRiser(ctx: OfflineAudioContext): void {
  const dur = 2;
  const out = gain(ctx, 0.55);
  const n = whiteNoise(ctx, dur);
  const bp = bq(ctx, 'bandpass', 300, 3);
  bp.frequency.setValueAtTime(300, 0);
  bp.frequency.exponentialRampToValueAtTime(9000, dur * 0.95);
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, dur * 0.92);
  e.gain.exponentialRampToValueAtTime(0.0001, dur);
  n.connect(bp).connect(e).connect(out);

  const o = osc(ctx, 'sawtooth', 110);
  o.frequency.exponentialRampToValueAtTime(880, dur * 0.95);
  const olp = bq(ctx, 'lowpass', 2000, 4);
  const oe = gain(ctx, 0);
  oe.gain.setValueAtTime(0.0001, 0);
  oe.gain.exponentialRampToValueAtTime(0.3, dur * 0.9);
  oe.gain.exponentialRampToValueAtTime(0.0001, dur);
  o.connect(olp).connect(oe).connect(out);

  out.connect(ctx.destination);
  n.start(0);
  o.start(0);
  o.stop(dur);
}

function buildImpact(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.9);
  const o = osc(ctx, 'sine', 90);
  o.frequency.setValueAtTime(120, 0);
  o.frequency.exponentialRampToValueAtTime(30, 0.5);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 1.0, 0.9);
  o.connect(e).connect(out);

  const n = whiteNoise(ctx, 0.5);
  const lp = bq(ctx, 'lowpass', 4000);
  lp.frequency.setValueAtTime(6000, 0);
  lp.frequency.exponentialRampToValueAtTime(300, 0.4);
  const ne = gain(ctx, 0);
  hitEnv(ne, 0, 0.5, 0.45);
  n.connect(lp).connect(ne).connect(out);

  const drive = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 1.5);
  }
  drive.curve = curve;
  out.connect(drive).connect(ctx.destination);
  o.start(0);
  n.start(0);
  o.stop(1);
}

function buildZap(ctx: OfflineAudioContext): void {
  const out = gain(ctx, 0.6);
  const o = osc(ctx, 'sine', 3000);
  o.frequency.exponentialRampToValueAtTime(90, 0.28);
  const e = gain(ctx, 0);
  hitEnv(e, 0, 0.9, 0.3);
  const shape = ctx.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const x = (i / 1023) * 2 - 1;
    curve[i] = Math.tanh(x * 3);
  }
  shape.curve = curve;
  o.connect(e).connect(shape).connect(out);
  out.connect(ctx.destination);
  o.start(0);
  o.stop(0.35);
}

// ─── Ambient ───────────────────────────────────────────────────────────

function buildAmbientPad(ctx: OfflineAudioContext): void {
  const dur = 3.2;
  const out = gain(ctx, 0.4);
  const notes = [110, 164.81, 220, 277.18];
  const mix = gain(ctx, 0.28);
  for (const f of notes) {
    for (const det of [-7, 6]) {
      const o = osc(ctx, 'sawtooth', f);
      o.detune.value = det;
      const lp = bq(ctx, 'lowpass', 900, 1.5);
      lp.frequency.setValueAtTime(500, 0);
      lp.frequency.linearRampToValueAtTime(1400, dur * 0.6);
      const g = gain(ctx, 0.5);
      o.connect(lp).connect(g).connect(mix);
      o.start(0);
      o.stop(dur);
    }
  }
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 0.7);
  e.gain.setValueAtTime(1, dur * 0.7);
  e.gain.exponentialRampToValueAtTime(0.0001, dur);

  // built-in space: feedback delay acts as a cheap reverb
  const delay = ctx.createDelay(1);
  delay.delayTime.value = 0.18;
  const fb = gain(ctx, 0.45);
  const lp = bq(ctx, 'lowpass', 3000);
  mix.connect(e);
  e.connect(out);
  e.connect(delay);
  delay.connect(lp).connect(fb).connect(delay);
  delay.connect(out);

  out.connect(ctx.destination);
}

function buildVinyl(ctx: OfflineAudioContext): void {
  const dur = 2.5;
  const out = gain(ctx, 0.5);
  const n = manualBuffer(ctx, dur, (d) => {
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.35;
  }, 1);
  const hp = bq(ctx, 'highpass', 1800);
  const e = gain(ctx, 0.22);
  n.connect(hp).connect(e).connect(out);

  // sparse crackles
  const crackle = manualBuffer(ctx, dur, (d) => {
    for (let i = 0; i < d.length; i++) d[i] = 0;
    const count = Math.floor(d.length / 4000);
    for (let k = 0; k < count; k++) {
      const pos = Math.floor(Math.random() * (d.length - 60));
      const amp = (Math.random() * 2 - 1) * (0.4 + Math.random() * 0.5);
      for (let j = 0; j < 40; j++) {
        d[pos + j] += amp * Math.exp(-j / 6) * (Math.random() > 0.5 ? 1 : -1);
      }
    }
  }, 1);
  const ce = gain(ctx, 0.7);
  crackle.connect(ce).connect(out);
  out.connect(ctx.destination);
  n.start(0);
  crackle.start(0);
}

function buildAtmosphere(ctx: OfflineAudioContext): void {
  const dur = 3.5;
  const out = gain(ctx, 0.4);
  const mix = gain(ctx, 0.3);
  const freqs = [87.31, 130.81, 174.61, 261.63, 349.23];
  freqs.forEach((f, i) => {
    const o = osc(ctx, i % 2 === 0 ? 'sine' : 'triangle', f);
    o.detune.value = (i - 2) * 4;
    const g = gain(ctx, 0.4 / (i + 1));
    const trem = osc(ctx, 'sine', 0.2 + i * 0.13);
    const tremG = gain(ctx, 0.35);
    trem.connect(tremG).connect(g.gain);
    o.connect(g).connect(mix);
    o.start(0);
    trem.start(0);
    o.stop(dur);
    trem.stop(dur);
  });
  const e = gain(ctx, 0);
  e.gain.setValueAtTime(0.0001, 0);
  e.gain.exponentialRampToValueAtTime(1, 1.1);
  e.gain.setValueAtTime(1, dur * 0.75);
  e.gain.exponentialRampToValueAtTime(0.0001, dur);
  mix.connect(e).connect(out);
  out.connect(ctx.destination);
}

// ─── registry ──────────────────────────────────────────────────────────

export const BUILTIN_SPECS: BuiltinSpec[] = [
  { id: 'kick', name: 'Kick 909 Punch', category: 'drum', duration: 0.5, build: buildKick },
  { id: 'snare', name: 'Snare Tight', category: 'drum', duration: 0.4, build: buildSnare },
  { id: 'hat-closed', name: 'HiHat Closed', category: 'drum', duration: 0.15, build: buildHatClosed },
  { id: 'hat-open', name: 'HiHat Open', category: 'drum', duration: 0.7, build: buildHatOpen },
  { id: 'tom', name: 'Floor Tom', category: 'drum', duration: 0.55, build: buildTom },

  { id: 'shaker', name: 'Shaker', category: 'percussion', duration: 0.16, build: buildShaker },
  { id: 'cowbell', name: 'Cowbell', category: 'percussion', duration: 0.4, build: buildCowbell },
  { id: 'rim', name: 'Rimshot', category: 'percussion', duration: 0.1, build: buildRim },
  { id: 'clap', name: 'Hand Clap', category: 'percussion', duration: 0.45, build: buildClap },

  { id: 'sub-bass', name: 'Sub Bass A1', category: 'bass', duration: 1.15, build: buildSubBass },
  { id: 'acid-bass', name: 'Acid Bass', category: 'bass', duration: 0.7, build: buildAcidBass },
  { id: 'pluck-bass', name: 'Pluck Bass E2', category: 'bass', duration: 0.6, build: buildPluckBass },

  { id: 'saw-lead', name: 'Saw Lead', category: 'synth', duration: 1.5, build: buildSawLead },
  { id: 'pluck-synth', name: 'Pluck Synth', category: 'synth', duration: 0.6, build: buildPluckSynth },
  { id: 'digital-bell', name: 'Digital Bell', category: 'synth', duration: 1.6, build: buildDigitalBell },

  { id: 'piano-c4', name: 'Piano C4', category: 'piano', duration: 1.8, build: (c) => buildPiano(c, 261.63, 1.8) },
  { id: 'piano-c2', name: 'Piano C2', category: 'piano', duration: 2.4, build: (c) => buildPiano(c, 65.41, 2.4) },
  { id: 'rhodes-c4', name: 'Rhodes C4', category: 'piano', duration: 1.8, build: buildRhodes },

  { id: 'guitar-nylon', name: 'Nylon G3', category: 'guitar', duration: 1.6, build: (c) => buildGuitar(c, 196, 1.6, 0.9955, 0.55) },
  { id: 'guitar-steel', name: 'Steel E3', category: 'guitar', duration: 1.6, build: (c) => buildGuitar(c, 164.81, 1.6, 0.9965, 0.75) },
  { id: 'guitar-bass', name: 'Bass Guitar A1', category: 'guitar', duration: 1.4, build: (c) => buildGuitar(c, 55, 1.4, 0.9975, 0.35) },

  { id: 'voice-ah', name: 'Voice Ah', category: 'vocal', duration: 1.1, build: (c) => buildVocal(c, [730, 1090, 2440], 1.1) },
  { id: 'voice-oh', name: 'Voice Oh', category: 'vocal', duration: 1.1, build: (c) => buildVocal(c, [450, 840, 2400], 1.1, 118) },
  { id: 'vox-chop', name: 'Vox Chop', category: 'vocal', duration: 0.45, build: (c) => buildVocal(c, [700, 1150, 2500], 0.45, 165) },

  { id: 'riser', name: 'Riser 2s', category: 'fx', duration: 2, build: buildRiser },
  { id: 'impact', name: 'Impact', category: 'fx', duration: 1, build: buildImpact },
  { id: 'zap', name: 'Zap Down', category: 'fx', duration: 0.35, build: buildZap },

  { id: 'ambient-pad', name: 'Ambient Pad', category: 'ambient', duration: 3.2, build: buildAmbientPad },
  { id: 'vinyl', name: 'Vinyl Crackle', category: 'ambient', duration: 2.5, build: buildVinyl },
  { id: 'atmosphere', name: 'Atmosphere', category: 'ambient', duration: 3.5, build: buildAtmosphere },
];

export function builtinSampleId(spec: BuiltinSpec): string {
  return `builtin-${spec.id}`;
}

export async function renderBuiltin(spec: BuiltinSpec): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(spec.duration * SR) + 128, SR);
  spec.build(ctx);
  return await ctx.startRendering();
}

export function specToRecord(spec: BuiltinSpec, buf: AudioBuffer): SampleRecord {
  const channels = cloneChannels(buf);
  return {
    id: builtinSampleId(spec),
    name: spec.name,
    category: spec.category,
    origin: 'builtin',
    favorite: false,
    createdAt: Date.now(),
    duration: buf.length / buf.sampleRate,
    sampleRate: buf.sampleRate,
    numberOfChannels: channels.length,
    channels,
    originalChannels: null,
  };
}

export const BUILTIN_CATEGORIES: SampleCategory[] = [
  'drum',
  'percussion',
  'bass',
  'synth',
  'piano',
  'guitar',
  'vocal',
  'fx',
  'ambient',
];

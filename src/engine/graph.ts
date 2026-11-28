import type {
  DelayFx,
  FilterFx,
  DistortionFx,
  MasterState,
  PadFx,
  ReverbFx,
} from '../types';

// ─── Shared audio-graph helpers (used by live engine + offline render) ─

export interface BypassStage {
  input: GainNode;
  output: GainNode;
  /** true → signal goes through dry path only */
  setBypass(bypassed: boolean, when?: number): void;
}

export function createBypassStage(
  ctx: BaseAudioContext,
  makeProcessor: (input: AudioNode) => AudioNode,
): BypassStage & { processor: AudioNode } {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const processor = makeProcessor(input);
  input.connect(dry);
  dry.connect(output);
  processor.connect(wet);
  wet.connect(output);
  dry.gain.value = 0;
  wet.gain.value = 1;
  const now = () => (ctx as AudioContext).currentTime ?? 0;
  return {
    input,
    output,
    processor,
    setBypass(bypassed: boolean, when?: number) {
      const t = when ?? now();
      dry.gain.setTargetAtTime(bypassed ? 1 : 0, t, 0.012);
      wet.gain.setTargetAtTime(bypassed ? 0 : 1, t, 0.012);
    },
  };
}

export function setParam(p: AudioParam, v: number, when?: number, smooth = true): void {
  if (!smooth) {
    p.value = v;
    return;
  }
  const t = when ?? 0;
  try {
    p.setTargetAtTime(v, t, 0.015);
  } catch {
    p.value = v;
  }
}

export function applyFilterFx(filter: BiquadFilterNode, fx: FilterFx, when?: number): void {
  filter.type = fx.type;
  setParam(filter.frequency, fx.frequency, when);
  setParam(filter.Q, fx.q, when);
}

export function makeDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const k = Math.max(0, amount);
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

export function applyDistortionFx(shaper: WaveShaperNode, fx: DistortionFx): void {
  const amount = Math.max(0, fx.amount);
  shaper.curve = makeDistortionCurve(amount);
  shaper.oversample = '2x';
}

// ─── Reverb impulse response ──────────────────────────────────────────

export function createImpulseResponse(
  ctx: BaseAudioContext,
  decay: number,
  preDelay: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const pre = Math.max(0, preDelay) * sr;
  const tail = Math.max(0.1, decay) * sr;
  const length = Math.min(Math.floor(pre + tail + sr * 0.05), sr * 10);
  const buf = ctx.createBuffer(2, length, sr);
  const decayCoef = 3.5 / Math.max(0.1, decay);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    // one-pole lowpass state for a smoother, less fizzy tail
    let lp = 0;
    for (let i = 0; i < length; i++) {
      if (i < pre) {
        d[i] = 0;
        continue;
      }
      const t = (i - pre) / sr;
      const noise = Math.random() * 2 - 1;
      lp += 0.55 * (noise - lp); // darken tail
      const env = Math.exp(-decayCoef * t);
      d[i] = lp * env * 0.6;
    }
    // subtle early reflections
    const er = [0.011, 0.019, 0.031, 0.043];
    for (const e of er) {
      const idx = Math.floor((pre + e * sr) % length);
      if (idx < length) d[idx] += (c === 0 ? 0.35 : -0.32) * Math.exp(-e * 6);
    }
  }
  return buf;
}

// ─── Reverb bus ───────────────────────────────────────────────────────

export interface ReverbBus {
  input: GainNode;
  convolver: ConvolverNode;
  wet: GainNode;
  setEnabled(on: boolean, when?: number): void;
  setWet(v: number, when?: number): void;
  setDecay(decay: number, preDelay: number): void;
}

export function createReverbBus(ctx: BaseAudioContext, fx: ReverbFx): ReverbBus {
  const input = ctx.createGain();
  const convolver = ctx.createConvolver();
  const wet = ctx.createGain();
  convolver.normalize = true;
  convolver.buffer = createImpulseResponse(ctx, fx.decay, fx.preDelay);
  input.connect(convolver);
  convolver.connect(wet);
  let lastDecay = fx.decay;
  let lastPre = fx.preDelay;
  return {
    input,
    convolver,
    wet,
    setEnabled(on, when) {
      wet.gain.setTargetAtTime(on ? fx.wet : 0, when ?? (ctx as AudioContext).currentTime ?? 0, 0.02);
    },
    setWet(v, when) {
      wet.gain.setTargetAtTime(v, when ?? (ctx as AudioContext).currentTime ?? 0, 0.02);
    },
    setDecay(decay, preDelay) {
      if (Math.abs(decay - lastDecay) < 0.01 && Math.abs(preDelay - lastPre) < 0.005) return;
      lastDecay = decay;
      lastPre = preDelay;
      convolver.buffer = createImpulseResponse(ctx, decay, preDelay);
    },
  };
}

// ─── Delay bus ────────────────────────────────────────────────────────

export interface DelayBus {
  input: GainNode;
  delay: DelayNode;
  feedback: GainNode;
  wet: GainNode;
  setParams(fx: DelayFx, when?: number): void;
}

export function createDelayBus(ctx: BaseAudioContext, fx: DelayFx): DelayBus {
  const input = ctx.createGain();
  const delay = ctx.createDelay(2.0);
  const feedback = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  const wet = ctx.createGain();
  filter.type = 'lowpass';
  filter.frequency.value = fx.filterFreq;
  delay.delayTime.value = fx.time;
  feedback.gain.value = fx.feedback;
  wet.gain.value = fx.enabled ? fx.wet : 0;
  input.connect(delay);
  delay.connect(filter);
  filter.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  return {
    input,
    delay,
    feedback,
    wet,
    setParams(f, when) {
      setParam(delay.delayTime, Math.min(1.9, Math.max(0.005, f.time)), when);
      setParam(feedback.gain, Math.min(0.95, Math.max(0, f.feedback)), when);
      setParam(filter.frequency, f.filterFreq, when);
      setParam(wet.gain, f.enabled ? f.wet : 0, when, true);
    },
  };
}

// ─── Master graph ─────────────────────────────────────────────────────

export interface MasterGraph {
  /** dry mix bus — pad outputs land here */
  input: GainNode;
  filterStage: BypassStage;
  filter: BiquadFilterNode;
  distStage: BypassStage;
  shaper: WaveShaperNode;
  outGain: GainNode;
  limiter: DynamicsCompressorNode;
  limiterStage: BypassStage;
  reverb: ReverbBus;
  delay: DelayBus;
  reverbSend: GainNode;
  delaySend: GainNode;
  connect(destination: AudioNode): void;
  apply(master: MasterState, fx: { reverb: ReverbFx; delay: DelayFx }, when?: number): void;
}

export function createMasterGraph(
  ctx: BaseAudioContext,
  master: MasterState,
  fx: { reverb: ReverbFx; delay: DelayFx },
): MasterGraph {
  const input = ctx.createGain();
  const postSum = ctx.createGain();

  // dry path + sends
  input.connect(postSum);
  const reverbSend = ctx.createGain();
  const delaySend = ctx.createGain();
  input.connect(reverbSend);
  input.connect(delaySend);

  const reverb = createReverbBus(ctx, fx.reverb);
  const delay = createDelayBus(ctx, fx.delay);
  reverbSend.connect(reverb.input);
  delaySend.connect(delay.input);
  reverb.wet.connect(postSum);
  delay.wet.connect(postSum);

  const filterStage = createBypassStage(ctx, (src) => {
    const f = ctx.createBiquadFilter();
    src.connect(f);
    return f;
  });
  const filter = filterStage.processor as BiquadFilterNode;
  postSum.connect(filterStage.input);

  const distStage = createBypassStage(ctx, (src) => {
    const s = ctx.createWaveShaper();
    s.curve = makeDistortionCurve(0);
    s.oversample = '2x';
    src.connect(s);
    return s;
  });
  const shaper = distStage.processor as WaveShaperNode;
  filterStage.output.connect(distStage.input);

  const outGain = ctx.createGain();
  distStage.output.connect(outGain);

  const limiterStage = createBypassStage(ctx, (src) => {
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -6;
    comp.knee.value = 4;
    comp.ratio.value = 12;
    comp.attack.value = 0.003;
    comp.release.value = 0.12;
    src.connect(comp);
    return comp;
  });
  const limiter = limiterStage.processor as DynamicsCompressorNode;
  outGain.connect(limiterStage.input);

  const graph: MasterGraph = {
    input,
    filterStage,
    filter,
    distStage,
    shaper,
    outGain,
    limiter,
    limiterStage,
    reverb,
    delay,
    reverbSend,
    delaySend,
    connect(destination) {
      limiterStage.output.connect(destination);
    },
    apply(m, f, when) {
      setParam(outGain.gain, Math.max(0, m.volume), when);
      filterStage.setBypass(!m.filter.enabled, when);
      if (m.filter.enabled) applyFilterFx(filter, m.filter, when);
      distStage.setBypass(!m.distortion.enabled, when);
      if (m.distortion.enabled) applyDistortionFx(shaper, m.distortion);
      limiterStage.setBypass(!m.limiter, when);
      setParam(reverbSend.gain, m.reverbSend, when);
      setParam(delaySend.gain, m.delaySend, when);
      reverb.setDecay(f.reverb.decay, f.reverb.preDelay);
      reverb.setWet(f.reverb.enabled ? f.reverb.wet : 0, when);
      delay.setParams(f.delay, when);
    },
  };
  return graph;
}

// ─── Per-pad insert chain ─────────────────────────────────────────────

export interface PadChain {
  input: GainNode;
  pitchStage: (BypassStage & { worklet: AudioWorkletNode | null }) | null;
  filterStage: BypassStage;
  filter: BiquadFilterNode;
  distStage: BypassStage;
  shaper: WaveShaperNode;
  pan: StereoPannerNode;
  sendReverb: GainNode;
  sendDelay: GainNode;
  /** pan → analyser — connect this to the mix bus (analyser stays in-path so it is pulled). */
  output: AnalyserNode;
  analyser: AnalyserNode;
  apply(pad: {
    volume: number;
    pan: number;
    mute: boolean;
    fx: PadFx;
  }, when?: number): void;
}

export function createPadChain(ctx: BaseAudioContext, workletNode: AudioWorkletNode | null): PadChain {
  const input = ctx.createGain();
  input.gain.value = 1;

  // pitch shift stage (worklet with dry bypass)
  let pitchStage: PadChain['pitchStage'] = null;
  if (workletNode) {
    const stage = createBypassStage(ctx, (src) => {
      src.connect(workletNode);
      return workletNode;
    });
    pitchStage = Object.assign(stage, { worklet: workletNode });
    input.connect(stage.input);
  }

  const filterStage = createBypassStage(ctx, (src) => {
    const f = ctx.createBiquadFilter();
    src.connect(f);
    return f;
  });
  const filter = filterStage.processor as BiquadFilterNode;

  const distStage = createBypassStage(ctx, (src) => {
    const s = ctx.createWaveShaper();
    s.curve = makeDistortionCurve(0);
    s.oversample = '2x';
    src.connect(s);
    return s;
  });
  const shaper = distStage.processor as WaveShaperNode;

  const head: AudioNode = pitchStage ? pitchStage.output : input;
  head.connect(filterStage.input);
  filterStage.output.connect(distStage.input);

  const pan = ctx.createStereoPanner();
  distStage.output.connect(pan);

  const sendReverb = ctx.createGain();
  const sendDelay = ctx.createGain();
  sendReverb.gain.value = 0;
  sendDelay.gain.value = 0;

  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.5;
  analyser.channelCount = 2;
  analyser.channelCountMode = 'explicit';
  pan.connect(analyser);

  return {
    input,
    pitchStage,
    filterStage,
    filter,
    distStage,
    shaper,
    pan,
    sendReverb,
    sendDelay,
    output: analyser,
    analyser,
    apply(pad, when) {
      const t = when ?? (ctx as AudioContext).currentTime ?? 0;
      setParam(input.gain, pad.mute ? 0 : Math.max(0, pad.volume), t);
      setParam(pan.pan, Math.max(-1, Math.min(1, pad.pan ?? 0)), t);
      filterStage.setBypass(!pad.fx.filter.enabled, t);
      if (pad.fx.filter.enabled) applyFilterFx(filter, pad.fx.filter, t);
      distStage.setBypass(!pad.fx.distortion.enabled, t);
      if (pad.fx.distortion.enabled) applyDistortionFx(shaper, pad.fx.distortion);
      if (pitchStage) {
        pitchStage.setBypass(!pad.fx.pitchShift.enabled, t);
        const ratio = Math.pow(2, pad.fx.pitchShift.semitones / 12);
        try {
          pitchStage.worklet?.parameters.get('ratio')?.setTargetAtTime(ratio, t, 0.01);
        } catch {
          /* ignore */
        }
      }
      setParam(sendReverb.gain, pad.fx.reverbSend, t);
      setParam(sendDelay.gain, pad.fx.delaySend, t);
    },
  };
}

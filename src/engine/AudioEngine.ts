import type { MasterState, Pad, PadFx, ReverbFx, DelayFx, SampleRecord } from '../types';
import { cloneChannels, createBuffer } from '../utils/audioBuffer';
import { semitoneRatio } from '../utils/math';
import {
  createMasterGraph,
  createPadChain,
  type MasterGraph,
  type PadChain,
} from './graph';

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
}

export interface EngineLevel {
  rms: number;
  peak: number;
}

import METER_URL from './worklets/meter-processor.js?url';
import PITCH_URL from './worklets/pitch-processor.js?url';

export class AudioEngine {
  ctx: AudioContext | null = null;
  private initPromise: Promise<void> | null = null;
  private master: MasterGraph | null = null;
  private padChains = new Map<number, PadChain>();
  private buffers = new Map<string, AudioBuffer>();
  private recordChannels = new Map<string, { channels: Float32Array<ArrayBuffer>[]; sampleRate: number }>();
  private voices = new Map<number, Voice[]>();
  private previewVoice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;
  private previewGain: GainNode | null = null;
  private meterNodes = new Map<string, AudioWorkletNode>();
  private padAnalysers = new Map<number, AnalyserNode>();
  private meterRafs = new Map<string, number>();
  private meterHandlers = new Map<string, (l: EngineLevel) => void>();
  private lastFx: { reverb: ReverbFx; delay: DelayFx } | null = null;
  private lastMaster: MasterState | null = null;

  /** Notified when a pad is triggered (visual flash). */
  onPadTrigger: ((padId: number) => void) | null = null;

  get isInitialized(): boolean {
    return this.ctx !== null;
  }

  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      this.ctx = ctx;
      try {
        await ctx.audioWorklet.addModule(METER_URL);
      } catch (e) {
        console.warn('meter worklet failed to load', e);
      }
      try {
        await ctx.audioWorklet.addModule(PITCH_URL);
      } catch (e) {
        console.warn('pitch worklet failed to load', e);
      }
      this.buildGraph();
      // resume in case a context was created before a user gesture
      if (ctx.state === 'suspended') void ctx.resume();
    })();
    return this.initPromise;
  }

  private buildGraph(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const master: MasterState = this.lastMaster ?? {
      volume: 0.85,
      limiter: true,
      filter: { enabled: false, type: 'lowpass', frequency: 20000, q: 0.7 },
      distortion: { enabled: false, amount: 0 },
      reverbSend: 0,
      delaySend: 0,
    };
    const fx = this.lastFx ?? {
      reverb: { enabled: true, decay: 2, preDelay: 0.01, wet: 0.25 },
      delay: { enabled: false, time: 0.3, feedback: 0.35, wet: 0.25, filterFreq: 4000 },
    };
    const graph = createMasterGraph(ctx, master, fx);
    graph.connect(ctx.destination);
    this.master = graph;

    // master meter (AudioWorklet) — terminate into a silent gain so the node is pulled
    try {
      const meter = new AudioWorkletNode(ctx, 'level-meter', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const sink = ctx.createGain();
      sink.gain.value = 0;
      graph.outGain.connect(meter);
      meter.connect(sink);
      sink.connect(ctx.destination);
      this.meterNodes.set('master', meter);
    } catch {
      /* meter optional */
    }

    for (let id = 0; id < 16; id++) {
      let worklet: AudioWorkletNode | null = null;
      try {
        worklet = new AudioWorkletNode(ctx, 'pitch-shift', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
      } catch {
        worklet = null;
      }
      const chain = createPadChain(ctx, worklet);
      chain.output.connect(graph.input);
      chain.sendReverb.connect(graph.reverb.input);
      chain.sendDelay.connect(graph.delay.input);
      this.padChains.set(id, chain);
      this.padAnalysers.set(id, chain.analyser);
    }

    // dedicated preview path (library audition) — dry into mix bus
    this.previewGain = ctx.createGain();
    this.previewGain.gain.value = 1;
    this.previewGain.connect(graph.input);
    graph.apply(master, fx, 0);
  }

  async resume(): Promise<void> {
    await this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        /* ignore */
      }
    }
  }

  // ─── Buffers ────────────────────────────────────────────────────────

  /** Register sample PCM so it can be triggered (idempotent). */
  loadSample(record: SampleRecord): void {
    if (!this.ctx) return;
    const key = record.id;
    this.recordChannels.set(key, {
      channels: record.channels,
      sampleRate: record.sampleRate,
    });
    // (re)build AudioBuffer lazily on demand
    this.buffers.delete(key);
  }

  loadSamples(records: SampleRecord[]): void {
    for (const r of records) this.loadSample(r);
  }

  dropSample(id: string): void {
    this.recordChannels.delete(id);
    this.buffers.delete(id);
  }

  getBuffer(id: string | null): AudioBuffer | null {
    if (!id || !this.ctx) return null;
    const cached = this.buffers.get(id);
    if (cached) return cached;
    const rec = this.recordChannels.get(id);
    if (!rec) return null;
    const buf = createBuffer(this.ctx, rec.channels, rec.sampleRate);
    this.buffers.set(id, buf);
    return buf;
  }

  // ─── State sync ─────────────────────────────────────────────────────

  setMaster(master: MasterState, fx: { reverb: ReverbFx; delay: DelayFx }): void {
    this.lastMaster = master;
    this.lastFx = fx;
    if (this.master && this.ctx) this.master.apply(master, fx, this.ctx.currentTime);
  }

  syncPad(pad: Pad): void {
    const chain = this.padChains.get(pad.id);
    if (chain && this.ctx) chain.apply(pad, this.ctx.currentTime);
  }

  syncAll(pads: Pad[], master: MasterState, fx: { reverb: ReverbFx; delay: DelayFx }): void {
    for (const p of pads) this.syncPad(p);
    this.setMaster(master, fx);
  }

  // ─── Metering ───────────────────────────────────────────────────────

  onMeter(id: 'master' | `pad${number}`, handler: (level: EngineLevel) => void): () => void {
    this.meterHandlers.set(id, handler);
    const node = this.meterNodes.get(id);
    if (node instanceof AudioWorkletNode) {
      node.port.onmessage = (ev: MessageEvent) => {
        const h = this.meterHandlers.get(id);
        if (h) h(ev.data as EngineLevel);
      };
    } else {
      // analyser-based pad meters
      const padId = Number(String(id).replace('pad', ''));
      const analyser = this.padAnalysers.get(padId);
      if (analyser) {
        const data = new Float32Array(analyser.fftSize);
        let raf = 0;
        const pump = () => {
          const h = this.meterHandlers.get(id);
          if (!h) return;
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            sum += data[i] * data[i];
            const a = data[i] < 0 ? -data[i] : data[i];
            if (a > peak) peak = a;
          }
          h({ rms: Math.sqrt(sum / data.length), peak });
          raf = requestAnimationFrame(pump);
          this.meterRafs.set(id, raf);
        };
        raf = requestAnimationFrame(pump);
        const prev = this.meterRafs.get(id);
        if (prev) cancelAnimationFrame(prev);
        this.meterRafs.set(id, raf);
      }
    }
    return () => {
      this.meterHandlers.delete(id);
      const raf = this.meterRafs.get(id);
      if (raf) {
        cancelAnimationFrame(raf);
        this.meterRafs.delete(id);
      }
    };
  }

  getPadAnalyser(padId: number): AnalyserNode | null {
    return this.padAnalysers.get(padId) ?? null;
  }

  // ─── Triggering ─────────────────────────────────────────────────────

  private stopVoices(padId: number, when: number, fade = 0.004): void {
    const list = this.voices.get(padId);
    if (!list) return;
    for (const v of list) {
      try {
        v.gain.gain.cancelScheduledValues(when);
        v.gain.gain.setTargetAtTime(0, when, Math.max(0.001, fade));
        v.source.stop(when + 0.05);
      } catch {
        /* already stopped */
      }
    }
    this.voices.set(padId, []);
  }

  triggerPad(pad: Pad, when?: number): void {
    if (!this.ctx || !this.master) return;
    const buf = this.getBuffer(pad.sampleId);
    if (!buf) return;
    const ctx = this.ctx;
    const t = when ?? ctx.currentTime;
    const chain = this.padChains.get(pad.id);
    if (!chain) return;

    this.stopVoices(pad.id, t);

    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.playbackRate.value = semitoneRatio(pad.pitch);
    source.loop = pad.mode === 'loop';
    const voiceGain = ctx.createGain();
    voiceGain.gain.value = 1;
    source.connect(voiceGain);
    voiceGain.connect(chain.input);

    const voice: Voice = { source, gain: voiceGain, startedAt: t };
    const list = this.voices.get(pad.id) ?? [];
    list.push(voice);
    this.voices.set(pad.id, list);

    source.onended = () => {
      const cur = this.voices.get(pad.id);
      if (cur) {
        const idx = cur.indexOf(voice);
        if (idx >= 0) cur.splice(idx, 1);
      }
      try {
        voiceGain.disconnect();
      } catch {
        /* noop */
      }
    };

    if (pad.mode === 'loop') {
      source.start(t);
    } else {
      source.start(t);
    }
    this.onPadTrigger?.(pad.id);
  }

  stopPad(padId: number): void {
    if (!this.ctx) return;
    this.stopVoices(padId, this.ctx.currentTime, 0.008);
  }

  stopAllVoices(): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    for (const id of Array.from(this.voices.keys())) this.stopVoices(id, t, 0.008);
    this.stopPreview();
  }

  // ─── Preview ────────────────────────────────────────────────────────

  previewSample(sampleId: string, when?: number): void {
    if (!this.ctx || !this.previewGain) return;
    const buf = this.getBuffer(sampleId);
    if (!buf) return;
    this.stopPreview();
    const ctx = this.ctx;
    const t = when ?? ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 1;
    source.connect(g);
    g.connect(this.previewGain);
    source.onended = () => {
      try {
        g.disconnect();
      } catch {
        /* noop */
      }
      if (this.previewVoice?.source === source) this.previewVoice = null;
    };
    source.start(t);
    this.previewVoice = { source, gain: g };
  }

  stopPreview(): void {
    if (!this.previewVoice || !this.ctx) return;
    try {
      this.previewVoice.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.005);
      this.previewVoice.source.stop(this.ctx.currentTime + 0.05);
    } catch {
      /* noop */
    }
    this.previewVoice = null;
  }

  // ─── Editor playback ────────────────────────────────────────────────

  private editorVoice: { source: AudioBufferSourceNode; gain: GainNode } | null = null;

  playEditorRange(
    sampleId: string,
    startSample: number,
    endSample: number,
    opts: { loop?: boolean } = {},
  ): boolean {
    if (!this.ctx || !this.previewGain) return false;
    const buf = this.getBuffer(sampleId);
    if (!buf) return false;
    this.stopEditorPlayback();
    const ctx = this.ctx;
    const sr = buf.sampleRate;
    const offset = Math.max(0, startSample / sr);
    const dur = Math.max(0.01, (endSample - startSample) / sr);
    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.loop = !!opts.loop;
    if (opts.loop) {
      source.loopStart = offset;
      source.loopEnd = offset + dur;
    }
    const g = ctx.createGain();
    source.connect(g);
    g.connect(this.previewGain);
    source.onended = () => {
      try {
        g.disconnect();
      } catch {
        /* noop */
      }
      if (this.editorVoice?.source === source) this.editorVoice = null;
    };
    if (opts.loop) source.start(ctx.currentTime, offset);
    else source.start(ctx.currentTime, offset, dur);
    this.editorVoice = { source, gain: g };
    return true;
  }

  stopEditorPlayback(): void {
    if (!this.editorVoice || !this.ctx) return;
    try {
      this.editorVoice.source.stop();
    } catch {
      /* noop */
    }
    this.editorVoice = null;
  }

  isEditorPlaying(): boolean {
    return this.editorVoice !== null;
  }

  /** Play an arbitrary (possibly edited) buffer through the preview path. */
  playBuffer(buf: AudioBuffer, opts: { startSample?: number; endSample?: number; loop?: boolean } = {}): boolean {
    if (!this.ctx || !this.previewGain) return false;
    this.stopEditorPlayback();
    const ctx = this.ctx;
    const sr = buf.sampleRate;
    const offset = Math.max(0, (opts.startSample ?? 0) / sr);
    const end = opts.endSample !== undefined ? opts.endSample / sr : buf.length / sr;
    const dur = Math.max(0.01, end - offset);
    const source = ctx.createBufferSource();
    source.buffer = buf;
    const g = ctx.createGain();
    source.connect(g);
    g.connect(this.previewGain);
    if (opts.loop) {
      source.loop = true;
      source.loopStart = offset;
      source.loopEnd = offset + dur;
      source.onended = () => {
        try {
          g.disconnect();
        } catch {
          /* noop */
        }
        if (this.editorVoice?.source === source) this.editorVoice = null;
      };
      source.start(ctx.currentTime, offset);
    } else {
      source.onended = () => {
        try {
          g.disconnect();
        } catch {
          /* noop */
        }
        if (this.editorVoice?.source === source) this.editorVoice = null;
      };
      source.start(ctx.currentTime, offset, dur);
    }
    this.editorVoice = { source, gain: g };
    return true;
  }
}

export const audioEngine = new AudioEngine();

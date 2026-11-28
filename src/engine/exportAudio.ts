import { Mp3Encoder } from '@breezystack/lamejs';
import type { Pad, ProjectState, SampleRecord } from '../types';
import { cloneChannels, encodeWav } from '../utils/audioBuffer';
import { createMasterGraph, createPadChain } from './graph';

import PITCH_URL from './worklets/pitch-processor.js?url';

export interface MixdownOptions {
  project: ProjectState;
  samples: Map<string, SampleRecord>;
  bars: number;
  sampleRate: number;
  onProgress?: (progress: number, label: string) => void;
}

function scheduleOfflinePad(
  ctx: BaseAudioContext,
  pad: Pad,
  buffer: AudioBuffer,
  chain: ReturnType<typeof createPadChain>,
  when: number,
): void {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = Math.pow(2, pad.pitch / 12);
  source.loop = pad.mode === 'loop';
  const g = ctx.createGain();
  source.connect(g);
  g.connect(chain.input);
  if (pad.mode === 'loop') source.start(when);
  else source.start(when);
}

/** Render the full project mix (pattern looped for `bars` bars) offline. */
export async function renderMixdown(opts: MixdownOptions): Promise<AudioBuffer> {
  const { project, samples, bars, sampleRate, onProgress } = opts;
  const bpm = Math.max(40, Math.min(240, project.bpm));
  const stepDur = 60 / bpm / 4;
  const totalSteps = Math.max(1, Math.round(bars) * 16);
  const swingOf = (step: number) =>
    step % 2 === 0 || project.swing <= 0 ? 0 : (project.swing / 100) * (stepDur / 3);
  const tail = 2.5;
  const totalSec = 0.05 + (totalSteps - 1) * stepDur + stepDur + swingOf(totalSteps - 1) + tail;

  onProgress?.(0.05, 'Preparing renderer');
  const ctx = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);

  try {
    await ctx.audioWorklet.addModule(PITCH_URL);
  } catch {
    /* pitch worklet optional for export */
  }

  const graph = createMasterGraph(ctx, project.master, project.fx);
  graph.connect(ctx.destination);
  graph.apply(project.master, project.fx, 0);

  const pattern = project.patterns.find((p) => p.id === project.activePatternId) ?? project.patterns[0];
  if (!pattern) throw new Error('No pattern to render');

  const buffers = new Map<string, AudioBuffer>();
  const makeBuffer = (record: SampleRecord): AudioBuffer => {
    const cached = buffers.get(record.id);
    if (cached) return cached;
    const buf = ctx.createBuffer(record.numberOfChannels, Math.max(1, record.channels[0].length), record.sampleRate);
    for (let c = 0; c < record.numberOfChannels; c++) buf.copyToChannel(record.channels[c], c);
    buffers.set(record.id, buf);
    return buf;
  };

  onProgress?.(0.15, 'Building channels');
  const chains: Map<number, ReturnType<typeof createPadChain>> = new Map();
  const padBuffers = new Map<number, AudioBuffer>();
  for (const pad of project.pads) {
    if (!pad.sampleId) continue;
    const record = samples.get(pad.sampleId);
    if (!record) continue;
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
    chain.apply(pad, 0);
    chains.set(pad.id, chain);
    padBuffers.set(pad.id, makeBuffer(record));
  }

  onProgress?.(0.3, 'Scheduling pattern');
  const startTime = 0.05;
  for (let step = 0; step < totalSteps; step++) {
    const when = startTime + step * stepDur + swingOf(step);
    const laneStep = step % pattern.steps;
    for (const pad of project.pads) {
      if (pad.mute) continue;
      if (!pattern.lanes[pad.id]?.[laneStep]) continue;
      const chain = chains.get(pad.id);
      const buf = padBuffers.get(pad.id);
      if (!chain || !buf) continue;
      scheduleOfflinePad(ctx, pad, buf, chain, when);
    }
  }

  onProgress?.(0.4, 'Rendering audio');
  const rendered = await ctx.startRendering();
  onProgress?.(0.75, 'Rendering complete');
  return rendered;
}

// ─── Encoders ─────────────────────────────────────────────────────────

export interface EncodedAudio {
  data: ArrayBuffer | Uint8Array;
  mimeType: string;
  extension: string;
}

export function encodeWavBuffer(buf: AudioBuffer, bitDepth: 16 | 24): EncodedAudio {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
  return {
    data: encodeWav(channels, buf.sampleRate, bitDepth),
    mimeType: 'audio/wav',
    extension: 'wav',
  };
}

export async function encodeMp3(
  buf: AudioBuffer,
  bitrate: 128 | 192 | 320,
  onProgress?: (p: number) => void,
): Promise<EncodedAudio> {
  const channels = Math.min(2, buf.numberOfChannels);
  const sr = buf.sampleRate;
  const encoder = new Mp3Encoder(channels, sr, bitrate);
  const left = floatToInt16(buf.getChannelData(0));
  const right = channels > 1 ? floatToInt16(buf.getChannelData(1)) : null;

  const blockSize = 1152 * 24;
  const parts: Uint8Array[] = [];
  let offset = 0;
  const total = left.length;

  await new Promise<void>((resolve) => {
    const pump = () => {
      const end = Math.min(total, offset + blockSize);
      const l = left.subarray(offset, end);
      const r = right ? right.subarray(offset, end) : undefined;
      const chunk = right && r ? encoder.encodeBuffer(l, r) : encoder.encodeBuffer(l);
      if (chunk.length > 0) parts.push(new Uint8Array(chunk));
      offset = end;
      if (offset < total) {
        onProgress?.(offset / total);
        setTimeout(pump, 0);
      } else {
        const endChunk = encoder.flush();
        if (endChunk.length > 0) parts.push(new Uint8Array(endChunk));
        onProgress?.(1);
        resolve();
      }
    };
    pump();
  });

  let size = 0;
  for (const p of parts) size += p.length;
  const out = new Uint8Array(size);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return { data: out, mimeType: 'audio/mpeg', extension: 'mp3' };
}

function floatToInt16(input: Float32Array): Int16Array {
  const out = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const v = input[i] < -1 ? -1 : input[i] > 1 ? 1 : input[i];
    out[i] = v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff);
  }
  return out;
}

// ─── Download helper ──────────────────────────────────────────────────

export function downloadAudio(encoded: EncodedAudio, fileName: string): void {
  const blob =
    encoded.data instanceof Uint8Array
      ? new Blob([encoded.data.slice().buffer as ArrayBuffer], { type: encoded.mimeType })
      : new Blob([encoded.data], { type: encoded.mimeType });
  downloadBlob(blob, fileName);
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** Export a single sample record as WAV/MP3. */
export async function exportSample(
  record: SampleRecord,
  format: 'wav' | 'mp3',
  opts: { bitDepth?: 16 | 24; mp3Bitrate?: 128 | 192 | 320; sampleRate?: number } = {},
  onProgress?: (p: number) => void,
): Promise<EncodedAudio> {
  const ctx = new OfflineAudioContext(2, 1, opts.sampleRate ?? record.sampleRate);
  const buf = ctx.createBuffer(record.numberOfChannels, record.channels[0].length, record.sampleRate);
  for (let c = 0; c < record.numberOfChannels; c++) buf.copyToChannel(record.channels[c], c);
  if (format === 'wav') return encodeWavBuffer(buf, opts.bitDepth ?? 16);
  return await encodeMp3(buf, opts.mp3Bitrate ?? 192, onProgress);
}

export { cloneChannels };

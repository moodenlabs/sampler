import { clamp } from './math';

// ─── AudioBuffer creation helpers ─────────────────────────────────────

export function createBuffer(
  ctx: BaseAudioContext,
  channels: Float32Array<ArrayBuffer>[],
  sampleRate: number,
): AudioBuffer {
  const numberOfChannels = Math.max(1, channels.length);
  const length = channels[0]?.length ?? 0;
  const buf = ctx.createBuffer(numberOfChannels, length, sampleRate);
  for (let c = 0; c < numberOfChannels; c++) {
    buf.copyToChannel(channels[c] ?? new Float32Array(length), c);
  }
  return buf;
}

export function cloneChannels(buf: AudioBuffer): Float32Array<ArrayBuffer>[] {
  const out: Float32Array<ArrayBuffer>[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) {
    out.push(new Float32Array(buf.getChannelData(c)));
  }
  return out;
}

export function bufferFromChannels(
  channels: Float32Array<ArrayBuffer>[],
  sampleRate: number,
  ctx: BaseAudioContext,
): AudioBuffer {
  return createBuffer(ctx, channels, sampleRate);
}

// ─── Non-destructive style ops (always return NEW buffers) ────────────

export function sliceBuffer(buf: AudioBuffer, start: number, end: number): AudioBuffer {
  const s = clamp(Math.floor(start), 0, buf.length);
  const e = clamp(Math.ceil(end), s, buf.length);
  const len = e - s;
  const out = new AudioBuffer({
    numberOfChannels: buf.numberOfChannels,
    length: Math.max(1, len),
    sampleRate: buf.sampleRate,
  });
  for (let c = 0; c < buf.numberOfChannels; c++) {
    out.copyToChannel(buf.getChannelData(c).subarray(s, e).slice(), c);
  }
  return out;
}

export function concatBuffers(a: AudioBuffer, b: AudioBuffer): AudioBuffer {
  const sampleRate = a.sampleRate;
  const numberOfChannels = Math.max(a.numberOfChannels, b.numberOfChannels);
  const out = new AudioBuffer({
    numberOfChannels,
    length: a.length + b.length,
    sampleRate,
  });
  for (let c = 0; c < numberOfChannels; c++) {
    const dst = out.getChannelData(c);
    const ca = c < a.numberOfChannels ? a.getChannelData(c) : null;
    const cb = c < b.numberOfChannels ? b.getChannelData(c) : null;
    if (ca) dst.set(ca, 0);
    else dst.fill(0, 0, a.length);
    if (cb) dst.set(cb, a.length);
    else dst.fill(0, a.length, a.length + b.length);
  }
  return out;
}

/** Delete sample range [start, end) and join the edges. */
export function deleteRange(buf: AudioBuffer, start: number, end: number): AudioBuffer {
  const s = clamp(Math.floor(start), 0, buf.length);
  const e = clamp(Math.ceil(end), s, buf.length);
  if (e <= s) return sliceBuffer(buf, 0, buf.length);
  const left = sliceBuffer(buf, 0, s);
  const right = sliceBuffer(buf, e, buf.length);
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  return concatBuffers(left, right);
}

/** Insert a copy of [start, end) right after the end position. */
export function duplicateRange(buf: AudioBuffer, start: number, end: number): AudioBuffer {
  const s = clamp(Math.floor(start), 0, buf.length);
  const e = clamp(Math.ceil(end), s, buf.length);
  if (e <= s) return sliceBuffer(buf, 0, buf.length);
  const head = sliceBuffer(buf, 0, e);
  const piece = sliceBuffer(buf, s, e);
  const tail = sliceBuffer(buf, e, buf.length);
  const mid = concatBuffers(head, piece);
  return tail.length ? concatBuffers(mid, tail) : mid;
}

export function reverseRange(buf: AudioBuffer, start?: number, end?: number): AudioBuffer {
  const s = start === undefined ? 0 : clamp(Math.floor(start), 0, buf.length);
  const e = end === undefined ? buf.length : clamp(Math.ceil(end), s, buf.length);
  const out = sliceBuffer(buf, 0, buf.length);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const data = out.getChannelData(c);
    const piece = data.subarray(s, e);
    for (let i = 0, j = piece.length - 1; i < j; i++, j--) {
      const t = piece[i];
      piece[i] = piece[j];
      piece[j] = t;
    }
  }
  return out;
}

export type FadeDir = 'in' | 'out';

export function fadeRange(
  buf: AudioBuffer,
  dir: FadeDir,
  start?: number,
  end?: number,
): AudioBuffer {
  const s = start === undefined ? 0 : clamp(Math.floor(start), 0, buf.length);
  const e = end === undefined ? buf.length : clamp(Math.ceil(end), s, buf.length);
  const out = sliceBuffer(buf, 0, buf.length);
  const len = e - s;
  if (len <= 1) return out;
  for (let c = 0; c < out.numberOfChannels; c++) {
    const data = out.getChannelData(c);
    for (let i = 0; i < len; i++) {
      const t = i / (len - 1);
      const g = dir === 'in' ? t : 1 - t;
      data[s + i] *= g;
    }
  }
  return out;
}

export function gainRange(
  buf: AudioBuffer,
  gainDb: number,
  start?: number,
  end?: number,
): AudioBuffer {
  const g = Math.pow(10, gainDb / 20);
  const s = start === undefined ? 0 : clamp(Math.floor(start), 0, buf.length);
  const e = end === undefined ? buf.length : clamp(Math.ceil(end), s, buf.length);
  const out = sliceBuffer(buf, 0, buf.length);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const data = out.getChannelData(c);
    for (let i = s; i < e; i++) data[i] *= g;
  }
  return out;
}

export function normalizeBuffer(buf: AudioBuffer, targetDb = -1): AudioBuffer {
  let peak = 0;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak < 1e-8) return sliceBuffer(buf, 0, buf.length);
  const g = Math.pow(10, targetDb / 20) / peak;
  const out = sliceBuffer(buf, 0, buf.length);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < d.length; i++) d[i] *= g;
  }
  return out;
}

/** Linear-interpolation resample. rate > 1 → shorter/higher. */
export function resampleBuffer(buf: AudioBuffer, rate: number): AudioBuffer {
  if (Math.abs(rate - 1) < 1e-6) return sliceBuffer(buf, 0, buf.length);
  const newLen = Math.max(1, Math.round(buf.length / rate));
  const out = new AudioBuffer({
    numberOfChannels: buf.numberOfChannels,
    length: newLen,
    sampleRate: buf.sampleRate,
  });
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const src = buf.getChannelData(c);
    const dst = out.getChannelData(c);
    for (let i = 0; i < newLen; i++) {
      const pos = i * rate;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = src[Math.min(i0, src.length - 1)];
      const b = src[Math.min(i0 + 1, src.length - 1)];
      dst[i] = a + (b - a) * frac;
    }
  }
  return out;
}

/**
 * Normalized overlap-add time stretch (keeps pitch, changes length).
 * rate > 1 → longer output.
 */
export function timeStretchBuffer(buf: AudioBuffer, rate: number): AudioBuffer {
  if (Math.abs(rate - 1) < 1e-4) return sliceBuffer(buf, 0, buf.length);
  rate = clamp(rate, 0.25, 4);
  const grain = 4096;
  const win = new Float32Array(grain);
  for (let i = 0; i < grain; i++) {
    win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (grain - 1));
  }
  const hopIn = grain / 2;
  const hopOut = Math.max(1, Math.round(hopIn * rate));
  const targetLen = Math.max(1, Math.round(buf.length * rate));
  const workLen = targetLen + grain; // scratch room for the last grains
  const numberOfChannels = buf.numberOfChannels;
  const outCh: Float32Array[] = [];
  const norm = new Float32Array(workLen);
  for (let c = 0; c < numberOfChannels; c++) outCh.push(new Float32Array(workLen));

  for (let pos = 0; pos + grain <= buf.length + hopIn; pos += hopIn) {
    const outPos = Math.round((pos / hopIn) * hopOut);
    if (outPos + grain > workLen) break;
    for (let c = 0; c < numberOfChannels; c++) {
      const src = buf.getChannelData(c);
      const dst = outCh[c];
      const avail = Math.min(grain, buf.length - pos);
      for (let i = 0; i < avail; i++) {
        dst[outPos + i] += src[pos + i] * win[i];
      }
    }
    for (let i = 0; i < grain; i++) norm[outPos + i] += win[i];
  }

  const out = new AudioBuffer({
    numberOfChannels,
    length: targetLen,
    sampleRate: buf.sampleRate,
  });
  for (let c = 0; c < numberOfChannels; c++) {
    const dst = out.getChannelData(c);
    const src = outCh[c];
    for (let i = 0; i < targetLen; i++) {
      const n = norm[i];
      dst[i] = n > 1e-6 ? src[i] / n : 0;
    }
  }
  return out;
}

/**
 * Pitch shift keeping duration: resample by ratio then stretch back.
 */
export function pitchShiftBuffer(buf: AudioBuffer, semitones: number): AudioBuffer {
  if (Math.abs(semitones) < 0.01) return sliceBuffer(buf, 0, buf.length);
  const ratio = Math.pow(2, semitones / 12);
  const tmp = resampleBuffer(buf, 1 / ratio); // length/ratio, pitch * ratio
  const stretched = timeStretchBuffer(tmp, ratio);
  if (stretched.length === buf.length) return stretched;
  if (stretched.length > buf.length) return sliceBuffer(stretched, 0, buf.length);
  // pad the 1–2 sample shortfall with silence
  const pad = new AudioBuffer({
    numberOfChannels: buf.numberOfChannels,
    length: buf.length - stretched.length,
    sampleRate: buf.sampleRate,
  });
  return concatBuffers(stretched, pad);
}

// ─── Waveform peaks (cached min/max pyramid) ──────────────────────────

const peaksCache = new WeakMap<AudioBuffer, { bucket: number; mins: Float32Array; maxs: Float32Array }>();

function getPeaksCached(buf: AudioBuffer): { bucket: number; mins: Float32Array; maxs: Float32Array } {
  let entry = peaksCache.get(buf);
  if (!entry) {
    const bucket = 64;
    const n = Math.ceil(buf.length / bucket);
    const mins = new Float32Array(n);
    const maxs = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let b = 0; b < n; b++) {
        const s = b * bucket;
        const e = Math.min(s + bucket, d.length);
        let mn = Infinity;
        let mx = -Infinity;
        for (let i = s; i < e; i++) {
          const v = d[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
        if (mn === Infinity) {
          mn = 0;
          mx = 0;
        }
        if (c === 0) {
          mins[b] = mn;
          maxs[b] = mx;
        } else {
          if (mn < mins[b]) mins[b] = mn;
          if (mx > maxs[b]) maxs[b] = mx;
        }
      }
    }
    entry = { bucket, mins, maxs };
    peaksCache.set(buf, entry);
  }
  return entry;
}

export interface PixelPeaks {
  mins: Float32Array;
  maxs: Float32Array;
}

/** Min/max per pixel column for [startSample, endSample) rendered into width px. */
export function computePeaks(buf: AudioBuffer, start: number, end: number, width: number): PixelPeaks {
  const w = Math.max(1, Math.floor(width));
  const mins = new Float32Array(w);
  const maxs = new Float32Array(w);
  const { bucket, mins: bmins, maxs: bmaxs } = getPeaksCached(buf);
  const s0 = clamp(Math.floor(start), 0, buf.length);
  const s1 = clamp(Math.ceil(end), s0, buf.length);
  const span = Math.max(1, s1 - s0);
  for (let x = 0; x < w; x++) {
    const a = s0 + Math.floor((x * span) / w);
    const b = s0 + Math.floor(((x + 1) * span) / w);
    let mn = Infinity;
    let mx = -Infinity;
    const ba0 = Math.floor(a / bucket);
    const ba1 = Math.max(ba0, Math.floor((b - 1) / bucket));
    for (let bi = ba0; bi <= ba1; bi++) {
      if (bi < 0 || bi >= bmins.length) continue;
      if (bmins[bi] < mn) mn = bmins[bi];
      if (bmaxs[bi] > mx) mx = bmaxs[bi];
    }
    // refine edges for sub-bucket accuracy when zoomed far in
    if (span / w < bucket) {
      mn = Infinity;
      mx = -Infinity;
      const from = Math.max(a, 0);
      const to = Math.min(Math.max(b, a + 1), buf.length);
      // sample across the pixel window (bounded work when zoomed way in)
      const step = Math.max(1, Math.floor((to - from) / 512));
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = from; i < to; i += step) {
          const v = d[i];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
        }
      }
    }
    mins[x] = mn === Infinity ? 0 : mn;
    maxs[x] = mx === -Infinity ? 0 : mx;
  }
  return { mins, maxs };
}

// ─── WAV encoding (PCM) ───────────────────────────────────────────────

export function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 = 16,
): ArrayBuffer {
  const numberOfChannels = channels.length;
  const length = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numberOfChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  if (bitDepth === 16) {
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < numberOfChannels; c++) {
        const v = clamp(channels[c][i], -1, 1);
        view.setInt16(offset, v < 0 ? Math.round(v * 0x8000) : Math.round(v * 0x7fff), true);
        offset += 2;
      }
    }
  } else {
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < numberOfChannels; c++) {
        const v = clamp(channels[c][i], -1, 1);
        const intVal = Math.round(v * 0x7fffff);
        view.setUint8(offset, intVal & 0xff);
        view.setUint8(offset + 1, (intVal >> 8) & 0xff);
        view.setUint8(offset + 2, (intVal >> 16) & 0xff);
        offset += 3;
      }
    }
  }
  return buffer;
}

/** Decode an audio file ArrayBuffer using an AudioContext. */
export async function decodeAudioData(ctx: BaseAudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  // copy — decodeAudioData detaches the buffer
  const copy = data.slice(0);
  return await ctx.decodeAudioData(copy);
}

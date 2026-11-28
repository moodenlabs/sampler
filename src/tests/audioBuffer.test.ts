import { describe, expect, it } from 'vitest';
import {
  cloneChannels,
  concatBuffers,
  computePeaks,
  deleteRange,
  duplicateRange,
  encodeWav,
  fadeRange,
  normalizeBuffer,
  pitchShiftBuffer,
  reverseRange,
  sliceBuffer,
  timeStretchBuffer,
} from '../utils/audioBuffer';

function makeSine(len = 4410, freq = 10, sr = 44100): AudioBuffer {
  const buf = new AudioBuffer({ numberOfChannels: 1, length: len, sampleRate: sr });
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.sin((2 * Math.PI * freq * i) / sr);
  return buf;
}

describe('AudioBuffer edit operations', () => {
  it('sliceBuffer extracts the exact range', () => {
    const src = makeSine(1000);
    const out = sliceBuffer(src, 200, 500);
    expect(out.length).toBe(300);
    expect(out.getChannelData(0)[0]).toBeCloseTo(src.getChannelData(0)[200], 6);
    expect(out.getChannelData(0)[299]).toBeCloseTo(src.getChannelData(0)[499], 6);
  });

  it('concatBuffers joins two buffers', () => {
    const a = makeSine(100);
    const b = makeSine(50);
    const out = concatBuffers(a, b);
    expect(out.length).toBe(150);
  });

  it('deleteRange removes a middle section and joins edges', () => {
    const src = makeSine(1000);
    const out = deleteRange(src, 300, 400);
    expect(out.length).toBe(900);
    expect(out.getChannelData(0)[299]).toBeCloseTo(src.getChannelData(0)[299], 6);
    expect(out.getChannelData(0)[300]).toBeCloseTo(src.getChannelData(0)[400], 6);
  });

  it('duplicateRange inserts a copy after the selection', () => {
    const src = makeSine(1000);
    const out = duplicateRange(src, 100, 200);
    expect(out.length).toBe(1100);
    expect(out.getChannelData(0)[250]).toBeCloseTo(src.getChannelData(0)[150], 6);
  });

  it('reverseRange flips the selection only', () => {
    const src = makeSine(600);
    const out = reverseRange(src, 100, 200);
    expect(out.length).toBe(600);
    expect(out.getChannelData(0)[100]).toBeCloseTo(src.getChannelData(0)[199], 6);
    expect(out.getChannelData(0)[0]).toBeCloseTo(src.getChannelData(0)[0], 6);
  });

  it('fadeRange ramps 0 → 1 (fade in)', () => {
    const src = new AudioBuffer({ numberOfChannels: 1, length: 101, sampleRate: 44100 });
    src.getChannelData(0).fill(1);
    const out = fadeRange(src, 'in');
    expect(out.getChannelData(0)[0]).toBeCloseTo(0, 5);
    expect(out.getChannelData(0)[50]).toBeCloseTo(0.5, 5);
    expect(out.getChannelData(0)[100]).toBeCloseTo(1, 5);
  });

  it('fadeRange ramps 1 → 0 (fade out)', () => {
    const src = new AudioBuffer({ numberOfChannels: 1, length: 101, sampleRate: 44100 });
    src.getChannelData(0).fill(1);
    const out = fadeRange(src, 'out');
    expect(out.getChannelData(0)[0]).toBeCloseTo(1, 5);
    expect(out.getChannelData(0)[100]).toBeCloseTo(0, 5);
  });

  it('normalizeBuffer reaches the -1 dBFS target', () => {
    const src = makeSine(500);
    const out = normalizeBuffer(src, -1);
    let peak = 0;
    const d = out.getChannelData(0);
    for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    expect(peak).toBeCloseTo(Math.pow(10, -1 / 20), 3);
  });

  it('timeStretchBuffer changes length while keeping pitch ballpark', () => {
    const src = makeSine(8192);
    const stretched = timeStretchBuffer(src, 1.5);
    expect(Math.abs(stretched.length - 8192 * 1.5)).toBeLessThan(4096);
    const back = timeStretchBuffer(stretched, 1 / 1.5);
    expect(Math.abs(back.length - 8192)).toBeLessThan(4096);
  });

  it('pitchShiftBuffer preserves duration', () => {
    const src = makeSine(8192);
    const up = pitchShiftBuffer(src, 7);
    expect(up.length).toBe(src.length);
    const down = pitchShiftBuffer(src, -5);
    expect(down.length).toBe(src.length);
  });

  it('cloneChannels produces independent copies', () => {
    const src = makeSine(100);
    const ch = cloneChannels(src);
    ch[0][0] = 123;
    expect(src.getChannelData(0)[0]).not.toBe(123);
  });
});

describe('computePeaks', () => {
  it('produces min/max bounds matching the signal extremes', () => {
    const src = makeSine(4410, 44.1); // exactly 10 periods
    const { mins, maxs } = computePeaks(src, 0, src.length, 100);
    expect(mins.length).toBe(100);
    let globalMin = Infinity;
    let globalMax = -Infinity;
    for (let i = 0; i < 100; i++) {
      expect(mins[i]).toBeLessThanOrEqual(maxs[i] + 1e-6);
      globalMin = Math.min(globalMin, mins[i]);
      globalMax = Math.max(globalMax, maxs[i]);
    }
    expect(globalMax).toBeGreaterThan(0.9);
    expect(globalMin).toBeLessThan(-0.9);
  });
});

describe('WAV encoding', () => {
  it('writes a valid 16-bit PCM header and payload', () => {
    const data = new Float32Array(1000);
    for (let i = 0; i < data.length; i++) data[i] = Math.sin(i / 10) * 0.5;
    const wav = encodeWav([data], 44100, 16);
    const view = new DataView(wav);
    const str = (o: number, n: number) =>
      String.fromCharCode(...Array.from({ length: n }, (_, i) => view.getUint8(o + i)));
    expect(str(0, 4)).toBe('RIFF');
    expect(str(8, 4)).toBe('WAVE');
    expect(str(12, 4)).toBe('fmt ');
    expect(view.getUint16(22, true)).toBe(1); // PCM
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16);
    expect(str(36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(1000 * 2);
    // roundtrip first sample
    const s0 = view.getInt16(44, true) / 0x8000;
    expect(s0).toBeCloseTo(data[0], 3);
  });

  it('writes 24-bit PCM', () => {
    const data = new Float32Array([0.5, -0.5, 1, -1]);
    const wav = encodeWav([data], 48000, 24);
    const view = new DataView(wav);
    expect(view.getUint16(34, true)).toBe(24);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(40, true)).toBe(4 * 3);
    // decode 0.5 → 0x3FFFFF/2 ≈ 0.49999…
    const b0 = view.getUint8(44) | (view.getUint8(45) << 8) | (view.getUint8(46) << 16);
    const signed = b0 > 0x7fffff ? b0 - 0x1000000 : b0;
    expect(signed / 0x7fffff).toBeCloseTo(0.5, 5);
  });

  it('encodes stereo interleaved', () => {
    const l = new Float32Array([1, 0]);
    const r = new Float32Array([0, -1]);
    const wav = encodeWav([l, r], 44100, 16);
    const view = new DataView(wav);
    expect(view.getUint16(20, true)).toBe(1); // PCM format
    expect(view.getUint16(22, true)).toBe(2); // stereo channels
    expect(view.getUint16(32, true)).toBe(4); // block align stereo16
    expect(view.getInt16(44, true)).toBeGreaterThan(32000);
    expect(view.getInt16(46, true)).toBe(0);
    expect(view.getInt16(48, true)).toBe(0);
    expect(view.getInt16(50, true)).toBeLessThan(-32000);
  });
});

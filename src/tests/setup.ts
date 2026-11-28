// Test environment polyfills: minimal AudioBuffer + fake IndexedDB.

import 'fake-indexeddb/auto';

class TestAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  private readonly data: Float32Array<ArrayBuffer>[];

  constructor(init: { numberOfChannels?: number; length?: number; sampleRate?: number }) {
    this.numberOfChannels = Math.max(1, init.numberOfChannels ?? 1);
    this.length = Math.max(0, init.length ?? 0);
    this.sampleRate = init.sampleRate ?? 44100;
    this.duration = this.length / this.sampleRate;
    this.data = [];
    for (let i = 0; i < this.numberOfChannels; i++) this.data.push(new Float32Array(this.length));
  }

  getChannelData(channel: number): Float32Array<ArrayBuffer> {
    return this.data[channel];
  }

  copyToChannel(source: Float32Array<ArrayBufferLike>, channel: number, offset = 0): void {
    this.data[channel].set(source.subarray(0, Math.max(0, this.length - offset)), offset);
  }

  copyFromChannel(destination: Float32Array<ArrayBuffer>, channel: number, offset = 0): void {
    destination.set(this.data[channel].subarray(offset, offset + destination.length));
  }
}

(globalThis as unknown as { AudioBuffer: unknown }).AudioBuffer = TestAudioBuffer;

// localStorage stub for settings tests
if (typeof globalThis.localStorage === 'undefined') {
  const map = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    clear: () => map.clear(),
  };
}

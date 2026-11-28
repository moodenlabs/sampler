// AudioWorklet: master / channel level meter (RMS + peak).
// Posts aggregated levels to the main thread ~20 times per second.

class LevelMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._sum = 0;
    this._count = 0;
    this._peak = 0;
    this._blockPeak = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (input && input.length > 0) {
      for (let c = 0; c < input.length; c++) {
        const ch = input[c];
        for (let i = 0; i < ch.length; i++) {
          const v = ch[i];
          this._sum += v * v;
          this._count++;
          const a = v < 0 ? -v : v;
          if (a > this._blockPeak) this._blockPeak = a;
        }
      }
    }
    // report roughly every 1024 samples
    if (this._count >= 1024) {
      const rms = this._count > 0 ? Math.sqrt(this._sum / this._count) : 0;
      const peak = this._blockPeak;
      this.port.postMessage({ rms, peak });
      this._sum = 0;
      this._count = 0;
      this._blockPeak = 0;
    }
    return true;
  }
}

registerProcessor('level-meter', LevelMeterProcessor);

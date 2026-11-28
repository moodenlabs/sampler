// AudioWorklet: real-time pitch shifter (delay-based, dual crossfaded taps).
//
// Two delay taps ramp through a small delay range [0..M]; each tap wraps its
// ramp once per period P. The wrap of a tap happens exactly when its crossfade
// gain is zero (sin²/cos² complementary gains), so resets are inaudible.
// Instantaneous playback rate = 1 - d'(t) = ratio, giving pitch shift.

class PitchShiftProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: 'ratio',
        defaultValue: 1,
        minValue: 0.25,
        maxValue: 4,
        automationRate: 'k-rate',
      },
    ];
  }

  constructor() {
    super();
    this.ringSize = 4096; // covers max delay (<= ~15 ms) with margin
    this.rings = [];
    this.writePos = 0;
    this.phi = 0; // ramp phase in samples
    this.ratioSmooth = 1;
    this.maxDelay = Math.min(660, this.ringSize / 2); // ~15 ms at 44.1k, refined on first process
  }

  _ring(ch) {
    let r = this.rings[ch];
    if (!r) {
      r = new Float32Array(this.ringSize);
      this.rings[ch] = r;
    }
    return r;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const target = parameters.ratio[0];
    const nCh = output.length;
    const sr = sampleRate;
    const maxDelay = Math.min(this.ringSize / 2 - 8, Math.floor(sr * 0.015));
    const Pmax = Math.floor(sr * 0.12);

    for (let i = 0; i < output[0].length; i++) {
      // smooth ratio (≈20 ms) so parameter changes never click
      this.ratioSmooth += (target - this.ratioSmooth) * 0.002;
      const r = this.ratioSmooth;

      // ramp period keeps delay excursion within maxDelay
      const diff = Math.abs(1 - r);
      let P = Pmax;
      if (diff > 1e-6) {
        P = Math.max(32, Math.min(Pmax, Math.floor(maxDelay / diff)));
      }
      this.phi += 1;
      if (this.phi >= P) this.phi -= P;
      const phi2 = this.phi + P / 2 >= P ? this.phi + P / 2 - P : this.phi + P / 2;

      let d1;
      let d2;
      if (r <= 1) {
        d1 = (1 - r) * this.phi;
        d2 = (1 - r) * phi2;
      } else {
        d1 = maxDelay - (r - 1) * this.phi;
        d2 = maxDelay - (r - 1) * phi2;
      }
      if (d1 < 0) d1 = 0;
      if (d2 < 0) d2 = 0;

      const w = (Math.PI * this.phi) / P;
      const g1 = Math.sin(w) * Math.sin(w);
      const g2 = 1 - g1;

      // write input
      const wp = this.writePos;
      for (let c = 0; c < nCh; c++) {
        const inp = input && input[c] ? input[c] : null;
        const out = output[c];
        const ring = this._ring(c);
        ring[wp] = inp ? inp[i] : 0;

        const p1 = wp - d1;
        const p2 = wp - d2;
        const i1 = p1 < 0 ? p1 + this.ringSize : p1 >= this.ringSize ? p1 - this.ringSize : p1;
        const i2 = p2 < 0 ? p2 + this.ringSize : p2 >= this.ringSize ? p2 - this.ringSize : p2;
        out[i] = g1 * ring[i1] + g2 * ring[i2];
      }
      this.writePos = wp + 1 >= this.ringSize ? 0 : wp + 1;
    }
    return true;
  }
}

registerProcessor('pitch-shift', PitchShiftProcessor);

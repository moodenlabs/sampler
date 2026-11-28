/**
 * Boots the production bundle inside happy-dom to surface runtime errors
 * that would produce a blank screen in the browser.
 *
 * Usage: node scripts/smoke.mjs
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

// ─── happy-dom setup ──────────────────────────────────────────────────
const { Window } = await import('happy-dom');
const window = new Window({
  url: 'http://localhost:4173/sampler/',
  settings: {
    // parse HTML only — the bundle is imported manually below
    disableJavaScriptFileLoading: true,
    disableJavaScriptEvaluation: true,
    disableCSSFileLoading: true,
    disableIframePageLoading: true,
  },
});
const document = window.document;

// load the real served page so #root and <head> assets exist
const pageUrl = process.env.SMOKE_URL ?? 'http://localhost:4173/sampler/';
const html = await (await fetch(pageUrl)).text();
document.write(html);
document.close?.();

const errors = [];
const logs = [];
window.addEventListener('error', (e) => errors.push(`window.error: ${e.message ?? e}`));
window.onerror = (msg) => errors.push(`onerror: ${msg}`);
const origError = console.error;
console.error = (...args) => {
  logs.push(args.map(String).join(' '));
  origError(...args);
};

// ─── global shims ─────────────────────────────────────────────────────
const g = globalThis;
function setGlobal(key, value) {
  try {
    Object.defineProperty(g, key, { value, configurable: true, writable: true });
  } catch {
    try {
      g[key] = value;
    } catch {
      /* read-only global — skip */
    }
  }
}
setGlobal('window', window);
setGlobal('document', document);
setGlobal('navigator', window.navigator);
setGlobal('location', window.location);
setGlobal('localStorage', window.localStorage);
setGlobal('sessionStorage', window.sessionStorage);
setGlobal('history', window.history);
for (const key of [
  'HTMLElement',
  'HTMLCanvasElement',
  'HTMLInputElement',
  'HTMLButtonElement',
  'Element',
  'Node',
  'Event',
  'CustomEvent',
  'MouseEvent',
  'KeyboardEvent',
  'PointerEvent',
  'DOMRect',
  'MutationObserver',
  'CSSStyleDeclaration',
]) {
  if (window[key] !== undefined) setGlobal(key, window[key]);
}
setGlobal('requestAnimationFrame', window.requestAnimationFrame.bind(window));
setGlobal('cancelAnimationFrame', window.cancelAnimationFrame.bind(window));
setGlobal('getComputedStyle', window.getComputedStyle.bind(window));
g.matchMedia =
  window.matchMedia?.bind(window) ??
  (() => ({
    matches: false,
    media: '',
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }));
g.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
g.IntersectionObserver = class IntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
g.PointerEvent = window.PointerEvent ?? window.MouseEvent;
g.CSS = window.CSS ?? { supports: () => false };
g.isSecureContext = true;

// ─── Web Audio stubs ──────────────────────────────────────────────────
function fakeParam(value = 1) {
  return {
    value,
    defaultValue: value,
    setValueAtTime() { return this; },
    linearRampToValueAtTime() { return this; },
    exponentialRampToValueAtTime() { return this; },
    setTargetAtTime() { return this; },
    cancelScheduledValues() { return this; },
    cancelAndHoldAtTime() { return this; },
  };
}

class FakeAudioBuffer {
  constructor({ numberOfChannels = 1, length = 0, sampleRate = 44100 } = {}) {
    this.numberOfChannels = numberOfChannels;
    this.length = length;
    this.sampleRate = sampleRate;
    this.duration = length / sampleRate;
    this._data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  getChannelData(c) { return this._data[c]; }
  copyToChannel(src, c, offset = 0) { this._data[c].set(src.subarray(0, Math.max(0, this.length - offset)), offset); }
  copyFromChannel(dst, c, offset = 0) { dst.set(this._data[c].subarray(offset, offset + dst.length)); }
}

class FakeAudioNode {
  constructor(name = 'node') {
    this._name = name;
    this.gain = fakeParam(1);
    this.frequency = fakeParam(350);
    this.Q = fakeParam(1);
    this.delayTime = fakeParam(0);
    this.pan = fakeParam(0);
    this.threshold = fakeParam(-24);
    this.knee = fakeParam(30);
    this.ratio = fakeParam(12);
    this.attack = fakeParam(0.003);
    this.release = fakeParam(0.25);
    this.playbackRate = fakeParam(1);
    this.detune = fakeParam(0);
    this.curve = null;
    this.oversample = 'none';
    this.buffer = null;
    this.normalize = true;
    this.fftSize = 2048;
    this.smoothingTimeConstant = 0.8;
    this.channelCount = 2;
    this.channelCountMode = 'max';
    this.type = 'lowpass';
    this.loop = false;
    this.loopStart = 0;
    this.loopEnd = 0;
    this.onended = null;
    this._connected = [];
  }
  connect(n) { this._connected.push(n); return n ?? this; }
  disconnect() { this._connected = []; }
  start() {}
  stop() {}
  getFloatTimeDomainData(arr) { arr.fill(0); }
  getByteFrequencyData(arr) { arr.fill(0); }
}

class FakeAudioParamMap {
  constructor() { this._m = new Map(); }
  get(k) {
    if (!this._m.has(k)) this._m.set(k, fakeParam(1));
    return this._m.get(k);
  }
}

class FakeAudioWorkletNode extends FakeAudioNode {
  constructor(ctx, name) {
    super(name);
    this.port = { postMessage() {}, onmessage: null, addEventListener() {}, removeEventListener() {} };
    this.parameters = new FakeAudioParamMap();
  }
}

class FakeAudioContext {
  constructor() {
    this.state = 'suspended';
    this.currentTime = 0;
    this.sampleRate = 44100;
    this.destination = new FakeAudioNode('destination');
    this.audioWorklet = { addModule: async () => undefined };
    this.baseLatency = 0.01;
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
  createGain() { return new FakeAudioNode('gain'); }
  createBiquadFilter() { return new FakeAudioNode('biquad'); }
  createWaveShaper() { return new FakeAudioNode('shaper'); }
  createConvolver() { return new FakeAudioNode('convolver'); }
  createStereoPanner() { return new FakeAudioNode('panner'); }
  createDelay() { return new FakeAudioNode('delay'); }
  createDynamicsCompressor() { return new FakeAudioNode('comp'); }
  createAnalyser() { return new FakeAudioNode('analyser'); }
  createBufferSource() { return new FakeAudioNode('source'); }
  createOscillator() { return new FakeAudioNode('osc'); }
  createBuffer(ch, len, sr) { return new FakeAudioBuffer({ numberOfChannels: ch, length: len, sampleRate: sr }); }
  createPeriodicWave() { return {}; }
  decodeAudioData() { return Promise.resolve(new FakeAudioBuffer({ length: 1 })); }
}

g.AudioContext = FakeAudioContext;
g.webkitAudioContext = FakeAudioContext;
g.OfflineAudioContext = undefined; // builtin synthesis will fail soft (caught)
g.AudioWorkletNode = FakeAudioWorkletNode;
g.AudioBuffer = FakeAudioBuffer;
g.AudioNode = FakeAudioNode;
g.AudioParam = Object;
g.BaseAudioContext = FakeAudioContext;
g.OfflineAudioContext = class OfflineAudioContext extends FakeAudioContext {
  constructor(ch, len, sr) {
    super();
    this._len = len;
    this.sampleRate = sr;
  }
  startRendering() { return Promise.resolve(new FakeAudioBuffer({ numberOfChannels: 2, length: this._len, sampleRate: this.sampleRate })); }
};

// ─── boot the built bundle ────────────────────────────────────────────
const assetsDir = join(process.cwd(), 'dist', 'assets');
const entry = readdirSync(assetsDir).find((f) => /^index-.*\.js$/.test(f));
if (!entry) {
  console.error('dist/assets/index-*.js not found — run `npm run build` first');
  process.exit(2);
}

try {
  await import(join(assetsDir, entry));
} catch (e) {
  errors.push(`module import: ${e?.stack ?? e}`);
}

// let React render + initApp run
await new Promise((r) => setTimeout(r, 1500));

const root = document.getElementById('root');
const rootHtml = root ? root.innerHTML : '';
const veil = document.querySelector('.loading-veil');
const app = document.querySelector('.app');
const bodyBg = window.getComputedStyle(document.body).backgroundColor;

console.log('──────────────────────────────────────');
console.log('entry          :', entry);
console.log('#root children :', root ? root.childElementCount : 'NO #root');
console.log('root html len  :', rootHtml.length);
console.log('loading veil   :', veil ? 'YES' : 'no');
console.log('.app layout    :', app ? 'YES' : 'no');
console.log('body background:', bodyBg);
console.log('title          :', document.title);
if (rootHtml && !app && !veil) console.log('root snippet   :', rootHtml.slice(0, 300));
console.log('console.error  :', logs.length);
for (const l of logs.slice(0, 10)) console.log('  !', l.slice(0, 400));
console.log('errors         :', errors.length);
for (const e of errors.slice(0, 10)) console.log('  ✗', String(e).slice(0, 600));
console.log('──────────────────────────────────────');
process.exit(errors.length || (!app && !veil) ? 1 : 0);

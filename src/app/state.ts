import type {
  Pad,
  PadFx,
  Pattern,
  ProjectState,
  SampleRecord,
  UiState,
} from '../types';
import { PAD_COLORS } from '../types';
import { uid } from '../utils/math';
import { Store } from './store';

export function createDefaultPadFx(): PadFx {
  return {
    filter: { enabled: false, type: 'lowpass', frequency: 20000, q: 0.7 },
    distortion: { enabled: false, amount: 0 },
    pitchShift: { enabled: false, semitones: 0 },
    reverbSend: 0,
    delaySend: 0,
  };
}

export function createPad(id: number): Pad {
  return {
    id,
    sampleId: null,
    name: `Pad ${id + 1}`,
    color: PAD_COLORS[id % PAD_COLORS.length],
    volume: 0.85,
    pan: 0,
    pitch: 0,
    mode: 'oneshot',
    mute: false,
    fx: createDefaultPadFx(),
  };
}

export function createPattern(name: string, steps: 16 | 32 | 64 = 16): Pattern {
  return {
    id: uid('pat'),
    name,
    steps,
    lanes: Array.from({ length: 16 }, () => Array.from({ length: steps }, () => false)),
  };
}

export function createDefaultProject(name = 'Untitled Beat'): ProjectState {
  const now = Date.now();
  return {
    id: uid('proj'),
    name,
    createdAt: now,
    updatedAt: now,
    bpm: 120,
    swing: 0,
    loop: true,
    pads: Array.from({ length: 16 }, (_, i) => createPad(i)),
    patterns: [createPattern('Pattern 1')],
    activePatternId: '',
    master: {
      volume: 0.85,
      limiter: true,
      filter: { enabled: false, type: 'lowpass', frequency: 20000, q: 0.7 },
      distortion: { enabled: false, amount: 0 },
      reverbSend: 0,
      delaySend: 0,
    },
    fx: {
      reverb: { enabled: true, decay: 2, preDelay: 0.01, wet: 0.25 },
      delay: { enabled: false, time: 0.3, feedback: 0.35, wet: 0.25, filterFreq: 4000 },
    },
    sampleIds: [],
  };
}

// fix activePatternId for a fresh project
// normalize legacy/partial project data on load
export function withActivePattern(p: ProjectState): ProjectState {
  let next = p;
  if (!p.activePatternId || !p.patterns.some((x) => x.id === p.activePatternId)) {
    next = { ...next, activePatternId: p.patterns[0]?.id ?? '' };
  }
  const pads = next.pads.map((pad, i) => {
    let fixed = pad;
    if (typeof pad.pan !== 'number') fixed = { ...fixed, pan: 0 };
    if (!pad.fx) fixed = { ...fixed, fx: createDefaultPadFx() };
    if (pad.id !== i) fixed = { ...fixed, id: i };
    return fixed;
  });
  if (pads.some((pad, i) => pad !== next.pads[i])) next = { ...next, pads };
  if (!next.master) next = { ...next, master: createDefaultProject().master };
  if (!next.fx) next = { ...next, fx: createDefaultProject().fx };
  if (!Array.isArray(next.patterns) || !next.patterns.length) {
    const fresh = createDefaultProject();
    next = { ...next, patterns: fresh.patterns, activePatternId: fresh.activePatternId };
  }
  return next;
}

export const projectStore = new Store<ProjectState>(withActivePattern(createDefaultProject()));

export interface SamplesState {
  list: SampleRecord[];
  map: Map<string, SampleRecord>;
  loading: boolean;
}

export const samplesStore = new Store<SamplesState>({
  list: [],
  map: new Map(),
  loading: true,
});

export function defaultUiState(): UiState {
  return {
    ready: false,
    saveStatus: 'saved',
    saveError: null,
    rightTab: 'inspector',
    mobileTab: 'pads',
    selectedPad: 0,
    selectedSampleId: null,
    libraryTab: 'builtin',
    librarySearch: '',
    libraryCategory: 'all',
    libraryLoading: false,
    editorSampleId: null,
    editor: { zoom: 1, scroll: 0, selection: null },
    panels: {
      left: 272,
      right: 312,
      bottom: 268,
      pads: 288,
      leftCollapsed: false,
      rightCollapsed: false,
      bottomCollapsed: false,
    },
    dialog: 'none',
    toasts: [],
    render: { active: false, label: '', progress: 0 },
    padFlash: {},
    previewFlash: {},
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    bootPhase: '시작 중…',
  };
}

export const uiStore = new Store<UiState>(defaultUiState());

export const transportStore = new Store<{ playing: boolean; step: number }>({
  playing: false,
  step: -1,
});

/** editor history status, published by WaveformEditor for the header buttons */
export const editorStatusStore = new Store<{ canUndo: boolean; canRedo: boolean }>({
  canUndo: false,
  canRedo: false,
});

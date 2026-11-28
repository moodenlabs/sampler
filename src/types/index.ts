// ─── SAMPLER domain types ────────────────────────────────────────────

export type SampleCategory =
  | 'drum'
  | 'percussion'
  | 'bass'
  | 'synth'
  | 'piano'
  | 'guitar'
  | 'vocal'
  | 'fx'
  | 'ambient'
  | 'user';

export type SampleOrigin = 'builtin' | 'user';

/** A stored audio sample (audio data lives in IndexedDB, never in localStorage). */
export interface SampleRecord {
  id: string;
  name: string;
  category: SampleCategory;
  origin: SampleOrigin;
  favorite: boolean;
  createdAt: number;
  duration: number;
  sampleRate: number;
  numberOfChannels: number;
  /** Decimated channel data — stored in IDB as Float32Array[]. */
  channels: Float32Array<ArrayBuffer>[];
  /** Original untouched audio, kept so edits can be reverted. */
  originalChannels: Float32Array<ArrayBuffer>[] | null;
  sourceFileName?: string;
}

/** Lightweight sample metadata used inside project files (no PCM). */
export interface SampleMeta {
  id: string;
  name: string;
  category: SampleCategory;
  duration: number;
  sampleRate: number;
  numberOfChannels: number;
}

export type PadMode = 'oneshot' | 'loop';

export interface FilterFx {
  enabled: boolean;
  type: BiquadFilterType;
  frequency: number;
  q: number;
}

export interface DistortionFx {
  enabled: boolean;
  amount: number; // 0..100
}

export interface PitchShiftFx {
  enabled: boolean;
  semitones: number; // -12..12
}

export interface PadFx {
  filter: FilterFx;
  distortion: DistortionFx;
  pitchShift: PitchShiftFx;
  reverbSend: number; // 0..1
  delaySend: number; // 0..1
}

export interface Pad {
  id: number; // 0..15
  sampleId: string | null;
  name: string;
  color: string;
  volume: number; // 0..1
  pan: number; // -1 (L) .. 1 (R)
  pitch: number; // -12..12 semitones (playbackRate based)
  mode: PadMode;
  mute: boolean;
  fx: PadFx;
}

export interface Pattern {
  id: string;
  name: string;
  steps: 16 | 32 | 64;
  /** lanes[padId][step] */
  lanes: boolean[][];
}

export interface ReverbFx {
  enabled: boolean;
  decay: number; // 0.2..8 seconds
  preDelay: number; // 0..0.2 s
  wet: number; // 0..1
}

export interface DelayFx {
  enabled: boolean;
  time: number; // 0.01..1.5 s
  feedback: number; // 0..0.9
  wet: number; // 0..1
  filterFreq: number; // 200..8000 Hz (feedback path)
}

export interface MasterState {
  volume: number; // 0..1
  limiter: boolean;
  filter: FilterFx;
  distortion: DistortionFx;
  reverbSend: number; // 0..1 amount of mix bus sent to reverb
  delaySend: number; // 0..1
}

export interface ProjectState {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  bpm: number; // 40..240
  swing: number; // 0..100
  loop: boolean;
  pads: Pad[];
  patterns: Pattern[];
  activePatternId: string;
  master: MasterState;
  fx: { reverb: ReverbFx; delay: DelayFx };
  /** ids of every sample referenced by pads / available to the project file */
  sampleIds: string[];
}

export type SaveStatus = 'saved' | 'saving' | 'dirty' | 'error';

export type RightTab = 'inspector' | 'fx' | 'mixer';
export type MobileTab = 'library' | 'editor' | 'pads' | 'sequencer' | 'mixer';
export type LibraryTab = 'builtin' | 'user';
export type DialogKind =
  | 'none'
  | 'export'
  | 'projects'
  | 'install'
  | 'newProject'
  | 'about';

export interface Selection {
  start: number; // samples
  end: number; // samples (exclusive, always > start)
}

export interface EditorViewState {
  zoom: number; // 1 = fit whole sample
  scroll: number; // 0..1 viewport left edge (fraction of sample)
  selection: Selection | null;
}

export interface RenderProgress {
  active: boolean;
  label: string;
  progress: number; // 0..1
}

export interface ToastMsg {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

export interface UiState {
  ready: boolean;
  saveStatus: SaveStatus;
  saveError: string | null;
  rightTab: RightTab;
  mobileTab: MobileTab;
  selectedPad: number;
  selectedSampleId: string | null;
  libraryTab: LibraryTab;
  librarySearch: string;
  libraryCategory: SampleCategory | 'all';
  libraryLoading: boolean;
  editorSampleId: string | null;
  editor: EditorViewState;
  panels: {
    left: number; // px width
    right: number;
    bottom: number; // px height of sequencer zone
    pads: number; // px height of pad zone (center split)
    leftCollapsed: boolean;
    rightCollapsed: boolean;
    bottomCollapsed: boolean;
  };
  dialog: DialogKind;
  toasts: ToastMsg[];
  render: RenderProgress;
  /** padId -> nonce, increments when pad is triggered for visual flash */
  padFlash: Record<number, number>;
  /** sampleId -> nonce for library preview flash */
  previewFlash: Record<string, number>;
  online: boolean;
  /** human-readable boot phase, shown on the loading veil and mirrored to window.__SAMPLER_PHASE__ */
  bootPhase: string;
}

declare global {
  interface Window {
    /** set as soon as the entry module executes */
    __SAMPLER_BOOTED__?: boolean;
    /** set when initApp finishes (ready: true) */
    __SAMPLER_READY__?: boolean;
    /** last boot phase label */
    __SAMPLER_PHASE__?: string;
  }
}

export interface ExportOptions {
  kind: 'sample' | 'mixdown';
  format: 'wav' | 'mp3';
  sampleRate: number;
  bitDepth: 16 | 24;
  mp3Bitrate: 128 | 192 | 320;
  bars: number; // mixdown only
}

export const PAD_COLORS = [
  '#A78BFA',
  '#7DD3FC',
  '#F472B6',
  '#34D399',
  '#FBBF24',
  '#FB7185',
  '#60A5FA',
  '#C084FC',
  '#2DD4BF',
  '#F97316',
  '#818CF8',
  '#4ADE80',
  '#FACC15',
  '#F43F5E',
  '#38BDF8',
  '#A3E635',
];

export const CATEGORY_LABELS: Record<SampleCategory, string> = {
  drum: 'Drum',
  percussion: 'Percussion',
  bass: 'Bass',
  synth: 'Synth',
  piano: 'Piano',
  guitar: 'Guitar',
  vocal: 'Vocal',
  fx: 'FX',
  ambient: 'Ambient',
  user: 'Imported',
};

export const KEY_TO_PAD: Record<string, number> = {
  '1': 0, '2': 1, '3': 2, '4': 3,
  q: 4, w: 5, e: 6, r: 7,
  a: 8, s: 9, d: 10, f: 11,
  z: 12, x: 13, c: 14, v: 15,
};

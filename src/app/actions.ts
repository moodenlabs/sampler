import { audioEngine } from '../engine/AudioEngine';
import { sequencer } from '../engine/sequencer';
import { BUILTIN_SPECS, builtinSampleId, renderBuiltin, specToRecord } from '../engine/builtin';
import * as db from '../storage/db';
import { loadPreferences, savePreferences } from '../storage/settings';
import { exportProjectFile, importProjectFile } from '../storage/projectFile';
import type {
  Pad,
  Pattern,
  ProjectState,
  SampleCategory,
  SampleRecord,
  SaveStatus,
  ToastMsg,
  UiState,
} from '../types';
import { cloneChannels } from '../utils/audioBuffer';
import { sanitizeFileName, uid } from '../utils/math';
import {
  projectStore,
  samplesStore,
  transportStore,
  uiStore,
  createPad,
  createPattern,
  createDefaultProject,
  withActivePattern,
} from './state';

// ─── helpers ──────────────────────────────────────────────────────────

export function updateUi(patch: Partial<UiState> | ((ui: UiState) => Partial<UiState>)): void {
  uiStore.setState((ui) => (typeof patch === 'function' ? { ...ui, ...patch(ui) } : { ...ui, ...patch }));
}

/** Track boot progress: shown on the loading veil and mirrored for the HTML watchdog. */
function setBootPhase(label: string): void {
  window.__SAMPLER_PHASE__ = label;
  updateUi({ bootPhase: label });
}

let toastSeq = 0;
export function pushToast(kind: ToastMsg['kind'], text: string, ms = 3200): void {
  const id = ++toastSeq;
  updateUi((ui) => ({ toasts: [...ui.toasts, { id, kind, text }] }));
  setTimeout(() => {
    updateUi((ui) => ({ toasts: ui.toasts.filter((t) => t.id !== id) }));
  }, ms);
}

export function setSaveStatus(status: SaveStatus, error: string | null = null): void {
  updateUi({ saveStatus: status, saveError: error });
}

export function updateProject(fn: (p: ProjectState) => ProjectState): void {
  projectStore.setState((prev) => {
    const next = fn(prev);
    return next === prev ? prev : { ...next, updatedAt: Date.now() };
  });
}

export function getActivePattern(p: ProjectState): Pattern {
  return p.patterns.find((x) => x.id === p.activePatternId) ?? p.patterns[0];
}

// ─── autosave ─────────────────────────────────────────────────────────

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let restoring = false;
let lastSavedJson = '';

async function persistNow(): Promise<void> {
  const p = projectStore.getState();
  try {
    setSaveStatus('saving');
    const toStore: ProjectState = { ...p, updatedAt: Date.now() };
    await db.putProject(toStore);
    await db.setMeta('lastProjectId', p.id);
    lastSavedJson = JSON.stringify(p);
    setSaveStatus('saved');
  } catch (e) {
    const msg = e instanceof Error ? e.message : '저장에 실패했습니다';
    setSaveStatus('error', msg);
    pushToast('error', `자동 저장 실패: ${msg}`, 5000);
  }
}

export async function flushSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  await persistNow();
}

function scheduleAutosave(): void {
  if (restoring) return;
  updateUi({ saveStatus: 'dirty' });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void persistNow();
  }, 700);
}

// ─── engine binding ───────────────────────────────────────────────────

function bindEngine(): void {
  projectStore.subscribe(() => {
    const p = projectStore.getState();
    sequencer.setState({ bpm: p.bpm, swing: p.swing, loop: p.loop, pads: p.pads });
    sequencer.setPattern(getActivePattern(p));
    if (audioEngine.isInitialized) {
      audioEngine.syncAll(p.pads, p.master, p.fx);
    }
    scheduleAutosave();
  });
}

function bindSamples(): void {
  const synced = new Set<string>();
  samplesStore.subscribe(() => {
    const { list } = samplesStore.getState();
    const current = new Set(list.map((s) => s.id));
    for (const rec of list) {
      if (!synced.has(rec.id)) {
        audioEngine.loadSample(rec);
        synced.add(rec.id);
      }
    }
    for (const id of Array.from(synced)) {
      if (!current.has(id)) {
        audioEngine.dropSample(id);
        synced.delete(id);
      }
    }
  });
}

// ─── transport ────────────────────────────────────────────────────────

let transportRaf = 0;
function pumpTransport(): void {
  const playing = sequencer.playing;
  const step = sequencer.getVisualStep();
  const cur = transportStore.getState();
  if (cur.playing !== playing || cur.step !== step) {
    transportStore.setState({ playing, step });
  }
  transportRaf = requestAnimationFrame(pumpTransport);
}

export function togglePlay(): void {
  void audioEngine.resume();
  if (sequencer.playing) {
    sequencer.stop();
  } else {
    sequencer.primeVisual();
    sequencer.start();
    if (!sequencer.playing) {
      pushToast('info', '재생할 패드에 샘플을 배정하세요');
    }
  }
  transportStore.setState({ playing: sequencer.playing, step: sequencer.getVisualStep() });
}

export function stopPlayback(): void {
  sequencer.stop();
  audioEngine.stopAllVoices();
  transportStore.setState({ playing: false, step: -1 });
}

// ─── pad operations ───────────────────────────────────────────────────

export function triggerPad(padId: number): void {
  void audioEngine.resume();
  const p = projectStore.getState();
  const pad = p.pads[padId];
  if (!pad) return;
  audioEngine.triggerPad(pad);
  updateUi((ui) => ({ padFlash: { ...ui.padFlash, [padId]: (ui.padFlash[padId] ?? 0) + 1 } }));
}

export function updatePad(padId: number, patch: Partial<Pad>): void {
  updateProject((p) => ({
    ...p,
    pads: p.pads.map((pad) => (pad.id === padId ? { ...pad, ...patch } : pad)),
  }));
  const pad = projectStore.getState().pads[padId];
  if (pad) audioEngine.syncPad(pad);
}

export function assignSampleToPad(padId: number, sampleId: string, silent = false): void {
  const record = samplesStore.getState().map.get(sampleId);
  if (!record) {
    pushToast('error', '샘플을 찾을 수 없습니다');
    return;
  }
  updateProject((p) => {
    const pads = p.pads.map((pad) => {
      if (pad.id !== padId) return pad;
      const name = /^Pad \d+$/.test(pad.name) ? record.name : pad.name;
      return { ...pad, sampleId, name };
    });
    const sampleIds = p.sampleIds.includes(sampleId) ? p.sampleIds : [...p.sampleIds, sampleId];
    return { ...p, pads, sampleIds };
  });
  if (!silent) pushToast('success', `"${record.name}" → ${projectStore.getState().pads[padId].name}`);
}

export function clearPad(padId: number): void {
  updatePad(padId, { sampleId: null });
}

export function resetPad(padId: number): void {
  updateProject((p) => ({
    ...p,
    pads: p.pads.map((pad) => (pad.id === padId ? createPad(padId) : pad)),
  }));
  const pad = projectStore.getState().pads[padId];
  if (pad) audioEngine.syncPad(pad);
}

export function selectPad(padId: number): void {
  updateUi({ selectedPad: padId });
}

// ─── sample operations ────────────────────────────────────────────────

export function setSamplesList(list: SampleRecord[]): void {
  const map = new Map(list.map((s) => [s.id, s]));
  samplesStore.setState({ list, map, loading: false });
}

function addSampleToState(rec: SampleRecord): void {
  samplesStore.setState((st) => {
    const list = [...st.list.filter((s) => s.id !== rec.id), rec];
    const map = new Map(st.map);
    map.set(rec.id, rec);
    return { ...st, list, map };
  });
}

export async function importFiles(
  files: File[] | FileList,
  opts: { category?: SampleCategory; assignToPad?: number } = {},
): Promise<void> {
  const arr = Array.from(files).filter((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac|m4a|aac)$/i.test(f.name));
  if (!arr.length) {
    pushToast('error', '오디오 파일을 찾을 수 없습니다 (MP3, WAV, OGG)');
    return;
  }
  updateUi({ libraryLoading: true });
  await audioEngine.resume();
  const ctx = audioEngine.ctx;
  if (!ctx) {
    updateUi({ libraryLoading: false });
    pushToast('error', '오디오 엔진을 초기화할 수 없습니다');
    return;
  }
  let ok = 0;
  let firstId: string | null = null;
  for (const file of arr) {
    try {
      const ab = await file.arrayBuffer();
      const buf = await ctx.decodeAudioData(ab);
      const channels = cloneChannels(buf);
      const rec: SampleRecord = {
        id: uid('smp'),
        name: sanitizeFileName(file.name.replace(/\.[^.]+$/, '')),
        category: opts.category ?? 'user',
        origin: 'user',
        favorite: false,
        createdAt: Date.now(),
        duration: buf.length / buf.sampleRate,
        sampleRate: buf.sampleRate,
        numberOfChannels: channels.length,
        channels,
        originalChannels: null,
        sourceFileName: file.name,
      };
      await db.putSample(rec);
      addSampleToState(rec);
      audioEngine.loadSample(rec);
      ok++;
      if (!firstId) firstId = rec.id;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushToast('error', `"${file.name}" 불러오기 실패: ${msg}`);
    }
  }
  updateUi({ libraryLoading: false });
  if (ok > 0) {
    pushToast('success', `${ok}개 샘플 가져오기 완료`);
    if (opts.assignToPad !== undefined && firstId) {
      assignSampleToPad(opts.assignToPad, firstId, true);
    }
  }
}

export async function updateSampleRecord(id: string, patch: Partial<SampleRecord>): Promise<void> {
  const cur = samplesStore.getState().map.get(id);
  if (!cur) return;
  const next: SampleRecord = { ...cur, ...patch, id: cur.id };
  await db.putSample(next);
  addSampleToState(next);
  audioEngine.dropSample(id);
  audioEngine.loadSample(next);
}

export async function toggleFavorite(id: string): Promise<void> {
  const cur = samplesStore.getState().map.get(id);
  if (!cur) return;
  await updateSampleRecord(id, { favorite: !cur.favorite });
}

export async function deleteSample(id: string): Promise<void> {
  const rec = samplesStore.getState().map.get(id);
  if (!rec) return;
  if (rec.origin === 'builtin') {
    pushToast('info', '내장 샘플은 삭제할 수 없습니다');
    return;
  }
  await db.deleteSampleRecord(id);
  samplesStore.setState((st) => {
    const list = st.list.filter((s) => s.id !== id);
    const map = new Map(st.map);
    map.delete(id);
    return { ...st, list, map };
  });
  audioEngine.dropSample(id);
  // clear references
  const p = projectStore.getState();
  const usesPad = p.pads.some((pad) => pad.sampleId === id);
  if (usesPad || p.sampleIds.includes(id)) {
    updateProject((proj) => ({
      ...proj,
      pads: proj.pads.map((pad) => (pad.sampleId === id ? { ...pad, sampleId: null } : pad)),
      sampleIds: proj.sampleIds.filter((s) => s !== id),
    }));
  }
  if (uiStore.getState().editorSampleId === id) {
    updateUi({ editorSampleId: null, editor: { zoom: 1, scroll: 0, selection: null } });
  }
  pushToast('success', `"${rec.name}" 삭제됨`);
}

// ─── built-in library ─────────────────────────────────────────────────

export async function ensureBuiltinSamples(): Promise<void> {
  const existing = new Set(samplesStore.getState().map.keys());
  const missing = BUILTIN_SPECS.filter((s) => !existing.has(builtinSampleId(s)));
  if (!missing.length) return;
  updateUi({ libraryLoading: true });
  for (const spec of missing) {
    try {
      const buf = await renderBuiltin(spec);
      const rec = specToRecord(spec, buf);
      await db.putSample(rec);
      addSampleToState(rec);
      audioEngine.loadSample(rec);
    } catch (e) {
      console.warn('builtin sample failed', spec.id, e);
    }
    // yield so UI stays responsive
    await new Promise((r) => setTimeout(r, 0));
  }
  updateUi({ libraryLoading: false });
}

// ─── pattern operations ───────────────────────────────────────────────

export function addPattern(): void {
  updateProject((p) => {
    const pat = createPattern(`Pattern ${p.patterns.length + 1}`);
    return { ...p, patterns: [...p.patterns, pat], activePatternId: pat.id };
  });
}

export function duplicatePattern(id: string): void {
  updateProject((p) => {
    const src = p.patterns.find((x) => x.id === id);
    if (!src) return p;
    const copy: Pattern = {
      id: uid('pat'),
      name: `${src.name} copy`,
      steps: src.steps,
      lanes: src.lanes.map((lane) => [...lane]),
    };
    return { ...p, patterns: [...p.patterns, copy], activePatternId: copy.id };
  });
}

export function deletePattern(id: string): void {
  updateProject((p) => {
    if (p.patterns.length <= 1) return p;
    const patterns = p.patterns.filter((x) => x.id !== id);
    const activePatternId = p.activePatternId === id ? patterns[0].id : p.activePatternId;
    return { ...p, patterns, activePatternId };
  });
}

export function setActivePattern(id: string): void {
  updateProject((p) => (p.patterns.some((x) => x.id === id) ? { ...p, activePatternId: id } : p));
}

export function setPatternSteps(steps: 16 | 32 | 64): void {
  updateProject((p) => ({
    ...p,
    patterns: p.patterns.map((pat) => {
      if (pat.id !== p.activePatternId || pat.steps === steps) return pat;
      const lanes = pat.lanes.map((lane) => {
        const next = Array.from({ length: steps }, (_, i) => lane[i] ?? false);
        return next;
      });
      return { ...pat, steps, lanes };
    }),
  }));
}

export function toggleStep(padId: number, step: number): void {
  updateProject((p) => {
    const pat = getActivePattern(p);
    if (step >= pat.steps) return p;
    const lanes = pat.lanes.map((lane, i) => {
      if (i !== padId) return lane;
      const next = [...lane];
      next[step] = !next[step];
      return next;
    });
    return { ...p, patterns: p.patterns.map((x) => (x.id === pat.id ? { ...x, lanes } : x)) };
  });
}

export function setStep(padId: number, step: number, value: boolean): void {
  updateProject((p) => {
    const pat = getActivePattern(p);
    if (step >= pat.steps || pat.lanes[padId][step] === value) return p;
    const lanes = pat.lanes.map((lane, i) => {
      if (i !== padId) return lane;
      const next = [...lane];
      next[step] = value;
      return next;
    });
    return { ...p, patterns: p.patterns.map((x) => (x.id === pat.id ? { ...x, lanes } : x)) };
  });
}

// ─── project operations ───────────────────────────────────────────────

export async function collectProjectSamples(p: ProjectState): Promise<SampleRecord[]> {
  const ids = new Set<string>(p.sampleIds);
  for (const pad of p.pads) if (pad.sampleId) ids.add(pad.sampleId);
  const map = samplesStore.getState().map;
  const out: SampleRecord[] = [];
  for (const id of ids) {
    const rec = map.get(id) ?? (await db.getSample(id));
    if (rec) out.push(rec);
  }
  return out;
}

export async function newProject(name = 'Untitled Beat'): Promise<void> {
  await flushSave();
  sequencer.stop();
  transportStore.setState({ playing: false, step: -1 });
  const p = withActivePattern(createDefaultProject(name));
  restoring = true;
  projectStore.setState(p);
  restoring = false;
  updateUi({ editorSampleId: null, editor: { zoom: 1, scroll: 0, selection: null }, selectedPad: 0 });
  await persistNow();
  pushToast('success', '새 프로젝트 생성됨');
}

export async function openProject(id: string): Promise<void> {
  if (id === projectStore.getState().id) return;
  await flushSave();
  const p = await db.getProject(id);
  if (!p) {
    pushToast('error', '프로젝트를 찾을 수 없습니다');
    return;
  }
  sequencer.stop();
  transportStore.setState({ playing: false, step: -1 });
  restoring = true;
  projectStore.setState(withActivePattern(p));
  restoring = false;
  updateUi({ editorSampleId: null, editor: { zoom: 1, scroll: 0, selection: null } });
  await db.setMeta('lastProjectId', p.id);
  pushToast('success', `"${p.name}" 열림`);
}

export async function renameProject(name: string): Promise<void> {
  const trimmed = name.trim() || 'Untitled Beat';
  updateProject((p) => ({ ...p, name: trimmed }));
}

export async function duplicateProject(id?: string): Promise<ProjectState> {
  const srcId = id ?? projectStore.getState().id;
  const src = id && id !== projectStore.getState().id ? await db.getProject(id) : projectStore.getState();
  if (!src) throw new Error('프로젝트를 찾을 수 없습니다');
  const copy: ProjectState = {
    ...src,
    id: uid('proj'),
    name: `${src.name} copy`,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    patterns: src.patterns.map((p) => ({ ...p, lanes: p.lanes.map((l) => [...l]) })),
    pads: src.pads.map((p) => ({ ...p, fx: { ...p.fx, filter: { ...p.fx.filter }, distortion: { ...p.fx.distortion }, pitchShift: { ...p.fx.pitchShift } } })),
  };
  await db.putProject(copy);
  void srcId;
  pushToast('success', `"${copy.name}" 복제됨`);
  return copy;
}

export async function deleteProject(id: string): Promise<void> {
  await db.deleteProjectRecord(id);
  if (id === projectStore.getState().id) {
    await newProject();
  }
  pushToast('success', '프로젝트 삭제됨');
}

export async function listProjects(): Promise<ProjectState[]> {
  const all = await db.getAllProjects();
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

// ─── import / export project files ────────────────────────────────────

export async function importSamplerFile(file: File): Promise<void> {
  await audioEngine.resume();
  const ctx = audioEngine.ctx;
  if (!ctx) throw new Error('오디오 엔진이 준비되지 않았습니다');
  await flushSave();
  const { project, importedSamples } = await importProjectFile(file, async (buf) => {
    return await ctx.decodeAudioData(buf.slice(0));
  });
  // refresh sample cache
  const all = await db.getAllSamples();
  setSamplesList(all);
  audioEngine.loadSamples(all);
  restoring = true;
  projectStore.setState(withActivePattern(project));
  restoring = false;
  await db.setMeta('lastProjectId', project.id);
  pushToast('success', `프로젝트 가져오기 완료 (샘플 ${importedSamples}개)`);
}

export async function exportSamplerFile(): Promise<void> {
  const p = projectStore.getState();
  const samples = await collectProjectSamples(p);
  const prefs = loadPreferences();
  const blob = await exportProjectFile(p, samples, prefs);
  const { downloadBlob } = await import('../engine/exportAudio');
  downloadBlob(blob, `${sanitizeFileName(p.name)}.sampler`);
  pushToast('success', `내보내기 완료 — 샘플 ${samples.length}개 포함`);
}

// ─── boot ─────────────────────────────────────────────────────────────

let booted = false;

export async function initApp(): Promise<void> {
  if (booted) return;
  booted = true;

  setBootPhase('설정 불러오는 중…');
  bindEngine();
  bindSamples();

  // restore UI preferences
  const prefs = loadPreferences();
  if (prefs.panels) {
    uiStore.setState((ui) => ({ ...ui, panels: { ...ui.panels, ...prefs.panels } }));
  }
  if (prefs.rightTab === 'fx' || prefs.rightTab === 'mixer' || prefs.rightTab === 'inspector') {
    updateUi({ rightTab: prefs.rightTab });
  }

  setBootPhase('프로젝트 복원 중…');
  try {
    const lastId = await db.getMeta<string>('lastProjectId');
    const stored = lastId ? await db.getProject(lastId) : undefined;
    restoring = true;
    if (stored) {
      projectStore.setState(withActivePattern(stored));
    } else {
      const fresh = withActivePattern(createDefaultProject());
      projectStore.setState(fresh);
      await db.putProject(fresh);
      await db.setMeta('lastProjectId', fresh.id);
    }
    restoring = false;

    const samples = await db.getAllSamples();
    setSamplesList(samples);
  } catch (e) {
    restoring = false;
    const msg = e instanceof Error ? e.message : String(e);
    pushToast('error', `복원 실패: ${msg} — 새 프로젝트로 시작합니다`, 6000);
    projectStore.setState(withActivePattern(createDefaultProject()));
    setSamplesList([]);
  }

  // engine + bindings
  setBootPhase('오디오 엔진 초기화 중…');
  await audioEngine.init();
  // PCM registered before the AudioContext existed must be loaded now
  audioEngine.loadSamples(samplesStore.getState().list);
  setBootPhase('패드 · 시퀀서 연결 중…');
  const p = projectStore.getState();
  sequencer.setState({ bpm: p.bpm, swing: p.swing, loop: p.loop, pads: p.pads });
  sequencer.setPattern(getActivePattern(p));
  audioEngine.syncAll(p.pads, p.master, p.fx);
  audioEngine.onPadTrigger = (padId) => {
    updateUi((ui) => ({ padFlash: { ...ui.padFlash, [padId]: (ui.padFlash[padId] ?? 0) + 1 } }));
  };

  transportRaf = requestAnimationFrame(pumpTransport);

  // unlock audio on first gesture
  const unlock = () => {
    void audioEngine.resume();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  // network state
  window.addEventListener('online', () => updateUi({ online: true }));
  window.addEventListener('offline', () => updateUi({ online: false }));

  // flush pending save on hide
  window.addEventListener('pagehide', () => {
    void persistNow();
  });

  window.__SAMPLER_READY__ = true;
  updateUi({ ready: true, online: navigator.onLine, bootPhase: '완료' });

  // build the built-in library in the background
  setTimeout(() => {
    void ensureBuiltinSamples();
  }, 300);
}

export { savePreferences };

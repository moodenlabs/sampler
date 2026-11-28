import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowUpDown,
  Copy,
  Maximize2,
  Pause,
  Play,
  Redo2,
  Repeat,
  RotateCcw,
  Save,
  Scissors,
  Split,
  Square,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { editorStatusStore, samplesStore, uiStore } from '../app/state';
import { pushToast, setSamplesList, updateSampleRecord, updateUi } from '../app/actions';
import { useStore } from '../app/store';
import { audioEngine } from '../engine/AudioEngine';
import type { SampleRecord } from '../types';
import {
  cloneChannels,
  computePeaks,
  deleteRange,
  duplicateRange,
  fadeRange,
  normalizeBuffer,
  pitchShiftBuffer,
  reverseRange,
  sliceBuffer,
  timeStretchBuffer,
} from '../utils/audioBuffer';
import { clamp } from '../utils/math';
import { Modal } from '../components/ui';

const RULER_H = 18;
const HIST_MAX = 40;

function buildBuffer(rec: SampleRecord): AudioBuffer {
  const buf = new AudioBuffer({
    numberOfChannels: rec.numberOfChannels,
    length: Math.max(1, rec.channels[0].length),
    sampleRate: rec.sampleRate,
  });
  for (let c = 0; c < rec.numberOfChannels; c++) buf.copyToChannel(rec.channels[c], c);
  return buf;
}

interface History {
  stack: AudioBuffer[];
  idx: number;
}

export function WaveformEditor() {
  const sampleId = useStore(uiStore, (s) => s.editorSampleId);
  const record = useStore(samplesStore, (s) => (sampleId ? s.map.get(sampleId) : undefined));
  const view = useStore(uiStore, (s) => s.editor);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const histRef = useRef<History>({ stack: [], idx: -1 });
  const initialRef = useRef<AudioBuffer | null>(null);
  const dragRef = useRef<{
    mode: 'new' | 'start' | 'end' | 'move';
    anchor: number;
    grab: number;
  } | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  const [work, setWork] = useState<AudioBuffer | null>(null);
  const [dirty, setDirty] = useState(false);
  const [canUndoS, setCanUndoS] = useState(false);
  const [canRedoS, setCanRedoS] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [loopPlay, setLoopPlay] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [stretchDlg, setStretchDlg] = useState(false);
  const [pitchDlg, setPitchDlg] = useState(false);
  const [stretchRate, setStretchRate] = useState(1.5);
  const [pitchSemi, setPitchSemi] = useState(7);

  // publish history status for header undo/redo buttons
  useEffect(() => {
    editorStatusStore.setState({ canUndo: canUndoS, canRedo: canRedoS });
  }, [canUndoS, canRedoS]);

  // ─── load sample into editor ──────────────────────────────────────
  useEffect(() => {
    if (!sampleId || !record) {
      setWork(null);
      initialRef.current = null;
      histRef.current = { stack: [], idx: -1 };
      setDirty(false);
      setCanUndoS(false);
      setCanRedoS(false);
      return;
    }
    const buf = buildBuffer(record);
    initialRef.current = buf;
    histRef.current = { stack: [buf], idx: 0 };
    setWork(buf);
    setDirty(false);
    setCanUndoS(false);
    setCanRedoS(false);
    setPlaying(false);
    audioEngine.stopEditorPlayback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sampleId]);

  // ─── resize observer ──────────────────────────────────────────────
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // ─── geometry helpers ─────────────────────────────────────────────
  const len = work?.length ?? 0;
  const zoom = view.zoom;
  const scroll = view.scroll;
  const visLen = len > 0 ? len / Math.max(1, zoom) : 0;
  const maxScroll = len > visLen ? len - visLen : 0;
  const visStart = clamp(scroll * maxScroll, 0, Math.max(0, maxScroll));
  const visEnd = visStart + visLen;

  const xToSample = useCallback(
    (x: number) => {
      if (size.w <= 0 || len <= 0) return 0;
      const t = x / size.w;
      return clamp(visStart + t * (visEnd - visStart), 0, len);
    },
    [size.w, len, visStart, visEnd],
  );

  const sampleToX = useCallback(
    (s: number) => {
      if (size.w <= 0 || visLen <= 0) return 0;
      return ((s - visStart) / visLen) * size.w;
    },
    [size.w, visLen, visStart],
  );

  // ─── canvas draw ──────────────────────────────────────────────────
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.w <= 0 || size.h <= 0) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.floor(size.w * dpr);
    canvas.height = Math.floor(size.h * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const w = size.w;
    const h = size.h;

    // background
    ctx.fillStyle = '#121317';
    ctx.fillRect(0, 0, w, h);

    if (!work) return;

    const waveTop = RULER_H;
    const waveH = h - waveTop;
    const midY = waveTop + waveH / 2;

    // ── time ruler ──
    ctx.fillStyle = '#17181C';
    ctx.fillRect(0, 0, w, RULER_H);
    ctx.strokeStyle = '#383A43';
    ctx.beginPath();
    ctx.moveTo(0, RULER_H + 0.5);
    ctx.lineTo(w, RULER_H + 0.5);
    ctx.stroke();

    const sr = work.sampleRate;
    const spanSec = visLen / sr;
    const targetTicks = Math.max(4, Math.floor(w / 90));
    const rawStep = spanSec / targetTicks;
    const niceSteps = [0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 30, 60];
    const secStep = niceSteps.find((s) => s >= rawStep) ?? 60;
    ctx.fillStyle = '#92949E';
    ctx.font = '9px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    const firstT = Math.ceil(visStart / sr / secStep) * secStep;
    for (let t = firstT; t * sr <= visEnd; t += secStep) {
      const x = sampleToX(t * sr);
      if (x < -20 || x > w + 20) continue;
      ctx.strokeStyle = '#383A43';
      ctx.beginPath();
      ctx.moveTo(x + 0.5, RULER_H - 5);
      ctx.lineTo(x + 0.5, RULER_H);
      ctx.stroke();
      const label = t >= 1 ? `${t.toFixed(secStep < 1 ? 1 : 0)}s` : `${(t * 1000).toFixed(0)}ms`;
      ctx.fillText(label, x + 3, 3);
    }

    // ── grid (center + dB lines) ──
    ctx.strokeStyle = '#26272e';
    ctx.beginPath();
    ctx.moveTo(0, midY + 0.5);
    ctx.lineTo(w, midY + 0.5);
    ctx.stroke();

    // ── waveform peaks ──
    const peaks = computePeaks(work, visStart, visEnd, Math.max(1, Math.floor(w)));
    const half = waveH / 2 - 4;
    const drawWave = (color: string, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      for (let x = 0; x < w; x++) {
        const mn = peaks.mins[x];
        const mx = peaks.maxs[x];
        const y1 = midY - mx * half;
        const y2 = midY - mn * half;
        const hh = Math.max(1, y2 - y1);
        ctx.fillRect(x, y1, 1, hh);
      }
      ctx.globalAlpha = 1;
    };

    const sel = view.selection;
    if (sel && sel.end > sel.start) {
      const sx = sampleToX(sel.start);
      const ex = sampleToX(sel.end);
      // dim outside
      ctx.fillStyle = 'rgba(10,11,14,0.55)';
      if (sx > 0) ctx.fillRect(0, waveTop, sx, waveH);
      if (ex < w) ctx.fillRect(ex, waveTop, w - ex, waveH);
      drawWave('#A78BFA', 0.55);
      // selection in full color
      ctx.save();
      ctx.beginPath();
      ctx.rect(Math.max(0, sx), waveTop, Math.min(w, ex) - Math.max(0, sx), waveH);
      ctx.clip();
      drawWave('#C4B5FD', 1);
      ctx.restore();
      // selection tint
      ctx.fillStyle = 'rgba(167,139,250,0.10)';
      ctx.fillRect(sx, waveTop, ex - sx, waveH);
      // handles
      ctx.fillStyle = '#A78BFA';
      ctx.fillRect(sx - 1, waveTop, 2, waveH);
      ctx.fillRect(ex - 1, waveTop, 2, waveH);
      ctx.fillStyle = '#17181C';
      ctx.fillRect(sx - 5, waveTop + waveH / 2 - 8, 10, 16);
      ctx.fillRect(ex - 5, waveTop + waveH / 2 - 8, 10, 16);
      ctx.fillStyle = '#A78BFA';
      ctx.fillRect(sx - 1, waveTop + waveH / 2 - 5, 2, 10);
      ctx.fillRect(ex - 1, waveTop + waveH / 2 - 5, 2, 10);
    } else {
      drawWave('#A78BFA', 0.95);
    }

    // edges
    ctx.strokeStyle = '#383A43';
    ctx.strokeRect(0.5, waveTop + 0.5, w - 1, waveH - 1);
  }, [work, size, zoom, scroll, view.selection, visStart, visEnd, sampleToX, len]);

  // ─── zoom / scroll ────────────────────────────────────────────────
  const setZoomAt = useCallback(
    (newZoom: number, anchorFrac: number) => {
      if (len <= 0) return;
      const z = clamp(newZoom, 1, Math.max(1, len / 64));
      const visOld = len / zoom;
      const anchorSample = visStart + anchorFrac * visOld;
      const visNew = len / z;
      const maxS = len - visNew;
      const nextScroll = maxS <= 0 ? 0 : clamp((anchorSample - anchorFrac * visNew) / maxS, 0, 1);
      updateUi({ editor: { ...view, zoom: z, scroll: nextScroll } });
    },
    [len, zoom, visStart, view],
  );

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!work) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const frac = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        // horizontal scroll
        const dx = e.shiftKey ? e.deltaY : e.deltaX;
        const maxS = len - visLen;
        if (maxS > 0) {
          const next = clamp(visStart + (dx / Math.max(1, rect.width)) * visLen, 0, maxS);
          updateUi({ editor: { ...view, scroll: len - visLen <= 0 ? 0 : next / maxS } });
        }
        return;
      }
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      setZoomAt(zoom * factor, frac);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [work, zoom, visStart, visLen, len, view, setZoomAt]);

  // ─── pointer selection ────────────────────────────────────────────
  const onPointerDown = (e: React.PointerEvent) => {
    if (!work) return;
    const el = wrapRef.current!;
    el.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      pinchRef.current = {
        dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y),
        zoom,
      };
      dragRef.current = null;
      return;
    }
    const rect = el.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const s = xToSample(x);
    const sel = view.selection;
    const startEdge = sel ? Math.abs(sampleToX(sel.start) - x) : Infinity;
    const endEdge = sel ? Math.abs(sampleToX(sel.end) - x) : Infinity;
    if (sel && startEdge <= 9) {
      dragRef.current = { mode: 'start', anchor: sel.end, grab: 0 };
    } else if (sel && endEdge <= 9) {
      dragRef.current = { mode: 'end', anchor: sel.start, grab: 0 };
    } else if (sel && s >= sel.start && s <= sel.end) {
      dragRef.current = { mode: 'move', anchor: sel.start, grab: s - sel.start };
    } else {
      dragRef.current = { mode: 'new', anchor: s, grab: 0 };
      updateUi({ editor: { ...view, selection: { start: Math.floor(s), end: Math.floor(s) } } });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    if (pinchRef.current && pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (pinchRef.current.dist > 10) {
        const factor = dist / pinchRef.current.dist;
        const mid = (pts[0].x + pts[1].x) / 2;
        const rect = wrapRef.current!.getBoundingClientRect();
        setZoomAt(pinchRef.current.zoom * factor, clamp((mid - rect.left) / rect.width, 0, 1));
      }
      return;
    }
    const drag = dragRef.current;
    if (!drag || !work) return;
    const rect = wrapRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const s = Math.floor(xToSample(x));
    const sel = view.selection;
    if (drag.mode === 'new') {
      const a = Math.min(drag.anchor, s);
      const b = Math.max(drag.anchor, s);
      updateUi({ editor: { ...view, selection: { start: a, end: b } } });
    } else if (drag.mode === 'start' && sel) {
      updateUi({
        editor: { ...view, selection: { start: clamp(s, 0, sel.end), end: sel.end } },
      });
    } else if (drag.mode === 'end' && sel) {
      updateUi({
        editor: { ...view, selection: { start: sel.start, end: clamp(s, sel.start, len) } },
      });
    } else if (drag.mode === 'move' && sel) {
      const width = sel.end - sel.start;
      let ns = clamp(s - drag.grab, 0, len - width);
      updateUi({ editor: { ...view, selection: { start: ns, end: ns + width } } });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    try {
      wrapRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && drag.mode === 'new') {
      const sel = uiStore.getState().editor.selection;
      if (sel && sel.end - sel.start < 4) {
        updateUi({ editor: { ...uiStore.getState().editor, selection: null } });
      }
    }
  };

  // ─── edit ops ─────────────────────────────────────────────────────
  const pushOp = useCallback((next: AudioBuffer) => {
    const h = histRef.current;
    h.stack = h.stack.slice(0, h.idx + 1);
    h.stack.push(next);
    if (h.stack.length > HIST_MAX) h.stack.shift();
    h.idx = h.stack.length - 1;
    setWork(next);
    setDirty(true);
    setCanUndoS(h.idx > 0);
    setCanRedoS(false);
    updateUi({ editor: { ...uiStore.getState().editor, selection: null } });
  }, []);

  const undo = useCallback(() => {
    const h = histRef.current;
    if (h.idx <= 0) return;
    h.idx--;
    setWork(h.stack[h.idx]);
    setDirty(true);
    setCanUndoS(h.idx > 0);
    setCanRedoS(true);
    updateUi({ editor: { ...uiStore.getState().editor, selection: null } });
  }, []);

  const redo = useCallback(() => {
    const h = histRef.current;
    if (h.idx >= h.stack.length - 1) return;
    h.idx++;
    setWork(h.stack[h.idx]);
    setDirty(true);
    setCanUndoS(true);
    setCanRedoS(h.idx < h.stack.length - 1);
    updateUi({ editor: { ...uiStore.getState().editor, selection: null } });
  }, []);

  const sel = view.selection;
  const hasSel = !!sel && sel.end > sel.start;

  const requireWork = (): AudioBuffer | null => {
    if (!work) return null;
    return work;
  };

  const opTrim = () => {
    const w = requireWork();
    if (!w || !sel) return pushToast('info', '영역을 선택하세요');
    pushOp(sliceBuffer(w, sel.start, sel.end));
  };
  const opDelete = () => {
    const w = requireWork();
    if (!w || !sel) return pushToast('info', '영역을 선택하세요');
    pushOp(deleteRange(w, sel.start, sel.end));
  };
  const opDuplicate = () => {
    const w = requireWork();
    if (!w || !sel) return pushToast('info', '영역을 선택하세요');
    pushOp(duplicateRange(w, sel.start, sel.end));
  };
  const opReverse = () => {
    const w = requireWork();
    if (!w) return;
    pushOp(reverseRange(w, sel?.start, sel?.end));
  };
  const opFade = (dir: 'in' | 'out') => {
    const w = requireWork();
    if (!w) return;
    pushOp(fadeRange(w, dir, sel?.start, sel?.end));
  };
  const opNormalize = () => {
    const w = requireWork();
    if (!w) return;
    pushOp(normalizeBuffer(w));
  };

  const opSlice = async () => {
    const w = requireWork();
    const rec = record;
    if (!w || !rec) return;
    if (!sel) return pushToast('info', '분할할 영역을 선택하세요');
    const bounds = [0, sel.start, sel.end, w.length].filter((v, i, a) => i === 0 || v > a[i - 1]);
    if (bounds.length < 3) return pushToast('info', '올바른 영역을 선택하세요');
    const created: SampleRecord[] = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const piece = sliceBuffer(w, bounds[i], bounds[i + 1]);
      if (piece.length < 32) continue;
      const channels = cloneChannels(piece);
      const now = Date.now();
      created.push({
        id: `smp-${now.toString(36)}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        name: `${rec.name}-${i + 1}`,
        category: rec.category,
        origin: 'user',
        favorite: false,
        createdAt: now,
        duration: piece.length / piece.sampleRate,
        sampleRate: piece.sampleRate,
        numberOfChannels: channels.length,
        channels,
        originalChannels: null,
      });
    }
    if (!created.length) return pushToast('info', '분할할 조각이 너무 짧습니다');
    const { putSamples, getAllSamples } = await import('../storage/db');
    await putSamples(created);
    setSamplesList(await getAllSamples());
    pushToast('success', `${created.length}개 샘플로 분할 — 라이브러리에서 확인하세요`);
  };

  const saveWork = async () => {
    const w = requireWork();
    if (!w || !record) return;
    try {
      const channels = cloneChannels(w);
      const original =
        record.originalChannels ??
        (initialRef.current ? cloneChannels(initialRef.current) : null);
      await updateSampleRecord(record.id, {
        channels,
        duration: w.length / w.sampleRate,
        sampleRate: w.sampleRate,
        numberOfChannels: channels.length,
        originalChannels: original,
      });
      setDirty(false);
      pushToast('success', `"${record.name}" 저장됨`);
    } catch (e) {
      pushToast('error', `저장 실패: ${e instanceof Error ? e.message : e}`, 5000);
    }
  };

  const revertWork = () => {
    const rec = record;
    if (!rec) return;
    const source = rec.originalChannels ?? rec.channels;
    const buf = new AudioBuffer({
      numberOfChannels: source.length,
      length: Math.max(1, source[0].length),
      sampleRate: rec.sampleRate,
    });
    for (let c = 0; c < source.length; c++) buf.copyToChannel(source[c], c);
    pushOp(buf);
    pushToast('info', '원본으로 되돌렸습니다 — 저장하면 적용됩니다');
  };

  const playPause = () => {
    if (!work) return;
    void audioEngine.resume();
    if (playing) {
      audioEngine.stopEditorPlayback();
      setPlaying(false);
      return;
    }
    const start = hasSel ? sel!.start : 0;
    const end = hasSel ? sel!.end : work.length;
    audioEngine.playBuffer(work, { startSample: start, endSample: end, loop: loopPlay });
    setPlaying(true);
    if (!loopPlay) {
      const dur = ((end - start) / work.sampleRate) * 1000;
      window.setTimeout(() => setPlaying(false), dur + 60);
    }
  };

  const stopPlay = () => {
    audioEngine.stopEditorPlayback();
    setPlaying(false);
  };

  // expose undo/redo to header via custom events
  useEffect(() => {
    const onUndo = () => undo();
    const onRedo = () => redo();
    window.addEventListener('sampler-undo', onUndo);
    window.addEventListener('sampler-redo', onRedo);
    return () => {
      window.removeEventListener('sampler-undo', onUndo);
      window.removeEventListener('sampler-redo', onRedo);
    };
  }, [undo, redo]);

  // keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      if (!work) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        redo();
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveWork();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && hasSel) {
        e.preventDefault();
        opDelete();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, undo, redo, hasSel, sel]);

  const timeAt = (s: number) => (work ? (s / work.sampleRate).toFixed(3) : '0.000');
  const durSec = work ? work.length / work.sampleRate : 0;

  const zoomPct = Math.round(zoom * 100);

  const toolbarBtn = (
    icon: React.ReactNode,
    title: string,
    onClick: () => void,
    opts: { active?: boolean; disabled?: boolean } = {},
  ) => (
    <button
      className={`btn sm${opts.active ? ' active' : ''}`}
      title={title}
      onClick={onClick}
      disabled={opts.disabled}
      style={{ padding: '0 7px' }}
    >
      {icon}
    </button>
  );

  return (
    <div className="editor">
      <div className="editor-toolbar">
        {toolbarBtn(
          playing ? <Pause size={13} /> : <Play size={13} />,
          hasSel ? '선택 영역 재생' : '전체 재생',
          playPause,
          { disabled: !work, active: playing },
        )}
        {toolbarBtn(<Square size={12} />, '정지', stopPlay, { disabled: !playing })}
        {toolbarBtn(
          <Repeat size={13} />,
          '선택 영역 반복 재생',
          () => {
            setLoopPlay((v) => !v);
            if (playing) stopPlay();
          },
          { active: loopPlay },
        )}

        <div className="sep" />

        {toolbarBtn(<Scissors size={13} />, '선택 영역으로 자르기 (Trim)', opTrim, { disabled: !hasSel })}
        {toolbarBtn(<Split size={13} />, '선택 영역 분할 → 새 샘플 (Slice)', opSlice, { disabled: !hasSel })}
        {toolbarBtn(<Copy size={13} />, '선택 영역 복제 (Duplicate)', opDuplicate, { disabled: !hasSel })}
        {toolbarBtn(<Trash2 size={13} />, '선택 영역 삭제 (Delete)', opDelete, { disabled: !hasSel })}
        {toolbarBtn(<ArrowUpDown size={13} />, '선택 영역 반전 (Reverse)', opReverse, { disabled: !work })}
        {toolbarBtn(<TrendingUp size={13} />, '페이드 인', () => opFade('in'), { disabled: !work })}
        {toolbarBtn(<TrendingDown size={13} />, '페이드 아웃', () => opFade('out'), { disabled: !work })}
        {toolbarBtn(<Activity size={13} />, '노멀라이즈 (-1 dBFS)', opNormalize, { disabled: !work })}

        <div className="sep" />

        {toolbarBtn(<MoveHorizontalIcon />, '타임 스트레치 (길이 변경)', () => setStretchDlg(true), {
          disabled: !work,
        })}
        {toolbarBtn(<ArrowUpDown />, '피치 시프트 (음정 변경)', () => setPitchDlg(true), { disabled: !work })}

        <div className="sep" />

        {toolbarBtn(<Undo2 size={13} />, '실행 취소 (Ctrl+Z)', undo, { disabled: !canUndoS })}
        {toolbarBtn(<Redo2 size={13} />, '다시 실행 (Ctrl+Y)', redo, { disabled: !canRedoS })}
        {toolbarBtn(
          <Save size={13} />,
          '편집본 저장 (Ctrl+S)',
          () => void saveWork(),
          { disabled: !work || !dirty },
        )}
        {toolbarBtn(<RotateCcw size={13} />, '원본으로 되돌리기', revertWork, { disabled: !work || !record?.originalChannels })}

        <div className="spacer" />

        {toolbarBtn(<ZoomOut size={13} />, '축소', () => setZoomAt(zoom / 1.6, 0.5), { disabled: !work })}
        <span className="mono muted" style={{ fontSize: 10, minWidth: 38, textAlign: 'center' }}>
          {zoomPct}%
        </span>
        {toolbarBtn(<ZoomIn size={13} />, '확대', () => setZoomAt(zoom * 1.6, 0.5), { disabled: !work })}
        {toolbarBtn(<Maximize2 size={13} />, '전체 보기', () => updateUi({ editor: { ...view, zoom: 1, scroll: 0 } }), {
          disabled: !work || zoom === 1,
        })}
      </div>

      <div
        className="canvas-wrap"
        ref={wrapRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => {
          if (work) updateUi({ editor: { ...view, selection: { start: 0, end: work.length } } });
        }}
      >
        <canvas ref={canvasRef} />
        {!work && (
          <div className="canvas-empty">
            <strong>편집할 샘플이 없습니다</strong>
            <span>좌측 라이브러리에서 샘플을 클릭하세요 — MP3 / WAV / OGG을 업로드할 수도 있습니다.</span>
          </div>
        )}
      </div>

      <div className="editor-status">
        <span className="hl">{record?.name ?? '—'}</span>
        {record && (
          <>
            <span>
              {record.numberOfChannels === 1 ? 'mono' : 'stereo'} · {record.sampleRate} Hz
            </span>
            <span>길이 {durSec.toFixed(3)}s</span>
          </>
        )}
        {hasSel && (
          <>
            <span>
              선택 <span className="hl">{timeAt(sel!.start)}s</span> – <span className="hl">{timeAt(sel!.end)}s</span>
            </span>
            <span>
              {((sel!.end - sel!.start) / (work?.sampleRate ?? 1)).toFixed(3)}s ·{' '}
              {sel!.end - sel!.start} samples
            </span>
          </>
        )}
        {dirty && <span style={{ color: '#FBBF24' }}>● 미저장 편집</span>}
        <span style={{ marginLeft: 'auto' }}>휠: 확대 · 드래그: 선택 · 더블클릭: 전체 선택</span>
      </div>

      {stretchDlg && (
        <Modal
          title="Time Stretch"
          onClose={() => setStretchDlg(false)}
          footer={
            <>
              <button className="btn" onClick={() => setStretchDlg(false)}>
                취소
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const w = requireWork();
                  if (!w) return;
                  pushOp(timeStretchBuffer(w, stretchRate));
                  setStretchDlg(false);
                  pushToast('success', `길이 ${stretchRate > 1 ? '+' : ''}${((stretchRate - 1) * 100).toFixed(0)}% 적용`);
                }}
              >
                적용 (실행 취소 가능)
              </button>
            </>
          }
        >
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            오버랩-애드 알고리즘으로 음정을 유지한 채 길이를 변경합니다.
          </p>
          <div className="field">
            <div className="field-row">
              <span className="label" style={{ margin: 0 }}>
                배속
              </span>
              <span className="val mono">{stretchRate.toFixed(2)}×</span>
            </div>
            <input
              type="range"
              className="slider"
              min={0.5}
              max={2}
              step={0.01}
              value={stretchRate}
              onChange={(e) => setStretchRate(Number(e.target.value))}
            />
            <div className="muted" style={{ fontSize: 11 }}>
              결과 길이: {((work?.length ?? 0) / (work?.sampleRate ?? 1) * stretchRate).toFixed(2)}s
            </div>
          </div>
        </Modal>
      )}

      {pitchDlg && (
        <Modal
          title="Pitch Shift"
          onClose={() => setPitchDlg(false)}
          footer={
            <>
              <button className="btn" onClick={() => setPitchDlg(false)}>
                취소
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const w = requireWork();
                  if (!w) return;
                  pushOp(pitchShiftBuffer(w, pitchSemi));
                  setPitchDlg(false);
                  pushToast('success', `${pitchSemi > 0 ? '+' : ''}${pitchSemi} 반음 적용`);
                }}
              >
                적용 (실행 취소 가능)
              </button>
            </>
          }
        >
          <p className="muted" style={{ margin: 0, fontSize: 12 }}>
            길이를 유지한 채 음정을 이동합니다 (리샘플 + 타임 스트레치).
          </p>
          <div className="field">
            <div className="field-row">
              <span className="label" style={{ margin: 0 }}>
                반음 (semitones)
              </span>
              <span className="val mono">
                {pitchSemi > 0 ? '+' : ''}
                {pitchSemi}
              </span>
            </div>
            <input
              type="range"
              className="slider"
              min={-12}
              max={12}
              step={1}
              value={pitchSemi}
              onChange={(e) => setPitchSemi(Number(e.target.value))}
            />
            <div className="muted" style={{ fontSize: 11 }}>
              비율 {Math.pow(2, pitchSemi / 12).toFixed(3)}×
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function MoveHorizontalIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8L22 12L18 16" />
      <path d="M6 8L2 12L6 16" />
      <line x1="2" y1="12" x2="22" y2="12" />
    </svg>
  );
}

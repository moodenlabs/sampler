import { useEffect, useRef, useState } from 'react';
import { Eraser, RotateCcw } from 'lucide-react';
import { projectStore, samplesStore, transportStore, uiStore } from '../app/state';
import {
  assignSampleToPad,
  clearPad,
  importFiles,
  resetPad,
  selectPad,
  triggerPad,
  updatePad,
} from '../app/actions';
import { useStore } from '../app/store';
import { audioEngine } from '../engine/AudioEngine';
import type { Pad } from '../types';
import { KEY_TO_PAD } from '../types';

const PAD_KEYS = ['1', '2', '3', '4', 'Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'];

export function PadGrid() {
  const pads = useStore(projectStore, (s) => s.pads);
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const flash = useStore(uiStore, (s) => s.padFlash);
  const playing = useStore(transportStore, (s) => s.playing);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const padRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const flashTimers = useRef<Record<number, number>>({});

  // visual flash whenever a pad is triggered (click, key, or sequencer)
  useEffect(() => {
    for (const padIdStr of Object.keys(flash)) {
      const padId = Number(padIdStr);
      const nonce = flash[padId];
      if (!nonce) continue;
      const el = padRefs.current[padId];
      if (!el) continue;
      el.classList.add('flash');
      if (flashTimers.current[padId]) window.clearTimeout(flashTimers.current[padId]);
      flashTimers.current[padId] = window.setTimeout(() => {
        el.classList.remove('flash');
      }, 120);
    }
    return () => {
      for (const t of Object.values(flashTimers.current)) window.clearTimeout(t);
    };
  }, [flash]);

  // keyboard trigger
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      const key = e.key.toLowerCase();
      const padId = KEY_TO_PAD[key];
      if (padId === undefined) return;
      e.preventDefault();
      selectPad(padId);
      triggerPad(padId);
      padRefs.current[padId]?.classList.add('kbd-active');
    };
    const up = (e: KeyboardEvent) => {
      const padId = KEY_TO_PAD[e.key.toLowerCase()];
      if (padId === undefined) return;
      padRefs.current[padId]?.classList.remove('kbd-active');
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  return (
    <div className="pads">
      <div className="pad-grid">
        {pads.map((pad) => {
          const sample = pad.sampleId ? samplesStore.getState().map.get(pad.sampleId) : undefined;
          return (
            <button
              key={pad.id}
              ref={(el) => {
                padRefs.current[pad.id] = el;
              }}
              className={[
                'pad',
                selectedPad === pad.id ? 'selected' : '',
                !pad.sampleId ? 'empty' : '',
                pad.mute ? 'muted' : '',
                dragOver === pad.id ? 'dragover' : '',
                sample ? 'has-sample' : '',
              ].join(' ')}
              style={{ ['--pad-color' as string]: pad.color }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                selectPad(pad.id);
                triggerPad(pad.id);
              }}
              onClick={() => selectPad(pad.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                selectPad(pad.id);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDragOver(pad.id);
              }}
              onDragLeave={() => setDragOver((d) => (d === pad.id ? null : d))}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const sampleId = e.dataTransfer.getData('application/x-sampler-sample');
                if (sampleId) {
                  assignSampleToPad(pad.id, sampleId);
                  return;
                }
                if (e.dataTransfer.files?.length) {
                  void importFiles(e.dataTransfer.files, { assignToPad: pad.id });
                }
              }}
              title={
                pad.sampleId
                  ? `${pad.name} — ${sample?.name ?? '샘플 없음'} · 키 ${PAD_KEYS[pad.id]}`
                  : `빈 패드 — 샘플을 끌어다 놓으세요 · 키 ${PAD_KEYS[pad.id]}`
              }
            >
              <span className="pad-mode">{pad.mode === 'loop' ? 'loop' : '1-shot'}</span>
              <span className="pad-key">{PAD_KEYS[pad.id]}</span>
              <span className="pad-name">{pad.name}</span>
              <span className="pad-sample">{sample ? sample.name : '-drop sample'}</span>
              <span className="pad-indicator" />
            </button>
          );
        })}
      </div>
      <PadQuickBar pads={pads} playing={playing} />
    </div>
  );
}

function PadQuickBar({ pads, playing }: { pads: Pad[]; playing: boolean }) {
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const pad = pads[selectedPad];
  const padSampleId = pad?.sampleId ?? null;
  const sample = useStore(samplesStore, (s) => (padSampleId ? s.map.get(padSampleId) : undefined));

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '5px 8px',
        borderTop: '1px solid var(--border)',
        fontSize: 11,
        flexWrap: 'wrap',
      }}
    >
      <span className="section-title" style={{ margin: 0 }}>
        Pad {selectedPad + 1}
      </span>
      <span className="muted" style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {sample ? sample.name : '샘플 없음'}
      </span>
      <span className="badge">{pad?.mode === 'loop' ? 'LOOP' : 'ONE-SHOT'}</span>
      <span className="muted mono">vol {(100 * (pad?.volume ?? 0)).toFixed(0)}%</span>
      <span className="muted mono">
        pitch {pad && pad.pitch > 0 ? '+' : ''}
        {pad?.pitch ?? 0}st
      </span>
      <div style={{ flex: 1 }} />
      <button
        className="btn sm"
        title="패드 볼륨 0 ↔ 원래 값"
        onClick={() => updatePad(selectedPad, { volume: pad.volume > 0 ? 0 : 0.85 })}
      >
        {pad?.volume === 0 ? 'Unmute vol' : 'Mute vol'}
      </button>
      <button className="btn sm" title="패드 초기화" onClick={() => resetPad(selectedPad)}>
        <RotateCcw size={12} /> Reset
      </button>
      <button className="btn sm" title="샘플 제거" disabled={!pad?.sampleId} onClick={() => clearPad(selectedPad)}>
        <Eraser size={12} /> Clear
      </button>
      <label className="check" style={{ fontSize: 11 }}>
        <input
          type="checkbox"
          checked={!!pad?.mute}
          onChange={(e) => updatePad(selectedPad, { mute: e.target.checked })}
        />
        Mute
      </label>
      <select
        className="select"
        style={{ height: 24 }}
        value={pad?.mode ?? 'oneshot'}
        onChange={(e) => updatePad(selectedPad, { mode: e.target.value as 'oneshot' | 'loop' })}
        title="재생 모드"
      >
        <option value="oneshot">One-shot</option>
        <option value="loop">Loop</option>
      </select>
      {playing && <span className="pill saving">SEQ ON</span>}
    </div>
  );
}

/** Pad pad-level meter overlay component (used in mixer view). */
export function usePadLevel(padId: number): { rms: number; peak: number } {
  const [level, setLevel] = useState({ rms: 0, peak: 0 });
  useEffect(() => {
    let unsub: (() => void) | null = null;
    let alive = true;
    const attach = () => {
      if (!alive) return;
      if (!audioEngine.isInitialized) {
        setTimeout(attach, 300);
        return;
      }
      unsub = audioEngine.onMeter(`pad${padId}`, (l) => setLevel(l));
    };
    attach();
    return () => {
      alive = false;
      unsub?.();
    };
  }, [padId]);
  return level;
}

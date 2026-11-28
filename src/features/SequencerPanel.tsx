import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Copy,
  Repeat,
  Pause,
  Play,
  Plus,
  SkipForward,
  Square,
  Trash2,
} from 'lucide-react';
import { projectStore, transportStore, uiStore } from '../app/state';
import {
  addPattern,
  deletePattern,
  duplicatePattern,
  setActivePattern,
  setPatternSteps,
  setStep,
  stopPlayback,
  togglePlay,
  toggleStep,
  updateProject,
} from '../app/actions';
import { useStore } from '../app/store';
import { Dropdown } from '../components/ui';
import { getActivePattern } from '../app/actions';
import { PAD_COLORS } from '../types';

export function SequencerPanel() {
  const project = useStore(projectStore, (s) => s);
  const pattern = getActivePattern(project);
  const playing = useStore(transportStore, (s) => s.playing);
  const step = useStore(transportStore, (s) => s.step);
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const [painting, setPainting] = useState<boolean | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // auto-scroll playhead into view while playing
  useEffect(() => {
    if (!playing || step < 0 || !gridRef.current) return;
    const cell = gridRef.current.querySelector<HTMLElement>(`[data-step="${step}"]`);
    if (!cell) return;
    const wrap = gridRef.current;
    const cRect = cell.getBoundingClientRect();
    const wRect = wrap.getBoundingClientRect();
    if (cRect.right > wRect.right - 30) {
      wrap.scrollLeft += cRect.right - wRect.right + 80;
    } else if (cRect.left < wRect.left + 130) {
      wrap.scrollLeft -= wRect.left + 130 - cRect.left;
    }
  }, [step, playing]);

  useEffect(() => {
    const up = () => setPainting(null);
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, []);

  const bpm = project.bpm;
  const setBpm = (v: number) => updateProject((p) => ({ ...p, bpm: Math.max(40, Math.min(240, Math.round(v))) }));
  const swing = project.swing;
  const setSwing = (v: number) => updateProject((p) => ({ ...p, swing: Math.max(0, Math.min(100, Math.round(v))) }));

  const stepCount = pattern.steps;
  const headerCells = Array.from({ length: stepCount }, (_, i) => i);
  const rows = project.pads;

  return (
    <div className="sequencer">
      <div className="transport">
        <button
          className={`btn primary btn-play${playing ? ' active' : ''}`}
          onClick={togglePlay}
          title="재생 / 정지 (Space)"
          aria-label={playing ? '정지' : '재생'}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <button
          className="btn icon"
          onClick={stopPlayback}
          title="정지 & 처음으로"
          style={{ height: 34, width: 34 }}
        >
          <Square size={13} />
        </button>
        <button
          className="btn icon"
          onClick={() => {
            stopPlayback();
            window.setTimeout(togglePlay, 60);
          }}
          title="처음부터 다시 재생"
          style={{ height: 34, width: 34 }}
        >
          <SkipForward size={14} />
        </button>

        <div className="group">
          <span className="lbl">BPM</span>
          <input
            type="number"
            className="num"
            value={bpm}
            min={40}
            max={240}
            onChange={(e) => setBpm(Number(e.target.value))}
            style={{
              background: 'transparent',
              border: 0,
              font: 'inherit',
              fontFamily: 'var(--mono)',
              fontSize: 14,
              fontWeight: 700,
              width: 52,
              color: 'var(--text)',
            }}
            aria-label="BPM"
          />
          <input
            type="range"
            className="slider"
            style={{ width: 74 }}
            min={40}
            max={240}
            value={bpm}
            onChange={(e) => setBpm(Number(e.target.value))}
            aria-label="BPM slider"
          />
        </div>

        <div className="group">
          <span className="lbl">Swing</span>
          <span className="num swing mono">{swing}%</span>
          <input
            type="range"
            className="slider"
            style={{ width: 70 }}
            min={0}
            max={100}
            value={swing}
            onChange={(e) => setSwing(Number(e.target.value))}
            aria-label="Swing"
          />
        </div>

        <div className="group" title="패턴 반복 재생">
          <Repeat size={13} color={project.loop ? '#A78BFA' : '#92949E'} />
          <label className="check" style={{ fontSize: 11 }}>
            <input
              type="checkbox"
              checked={project.loop}
              onChange={(e) => updateProject((p) => ({ ...p, loop: e.target.checked }))}
            />
            Loop
          </label>
        </div>

        <div className="group pattern-select">
          <span className="lbl">Pattern</span>
          <Dropdown
            button={() => (
              <button className="btn sm" style={{ minWidth: 120, justifyContent: 'space-between' }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{pattern.name}</span>
                <ChevronDown size={12} />
              </button>
            )}
          >
            {(close) => (
              <>
                {project.patterns.map((p) => (
                  <button
                    key={p.id}
                    className="menu-item"
                    onClick={() => {
                      setActivePattern(p.id);
                      close();
                    }}
                  >
                    {p.name}
                    <span className="hint">{p.steps} steps</span>
                  </button>
                ))}
                <div className="menu-sep" />
                <button
                  className="menu-item"
                  onClick={() => {
                    addPattern();
                    close();
                  }}
                >
                  <Plus size={13} /> 새 패턴
                </button>
              </>
            )}
          </Dropdown>
          <button className="btn sm icon" title="패턴 복제" onClick={() => duplicatePattern(pattern.id)}>
            <Copy size={12} />
          </button>
          <button
            className="btn sm icon danger"
            title="패턴 삭제"
            disabled={project.patterns.length <= 1}
            onClick={() => deletePattern(pattern.id)}
          >
            <Trash2 size={12} />
          </button>
        </div>

        <div className="group">
          <span className="lbl">Steps</span>
          <div className="seg" style={{ height: 24 }}>
            {([16, 32, 64] as const).map((n) => (
              <button
                key={n}
                className={stepCount === n ? 'active' : ''}
                style={{ height: 22 }}
                onClick={() => setPatternSteps(n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        <div className="spacer" />
        <span className="mono muted" style={{ fontSize: 11 }}>
          {playing && step >= 0 ? `STEP ${String(step + 1).padStart(2, '0')}/${stepCount}` : 'STOPPED'}
        </span>
      </div>

      <div className="seq-grid-wrap" ref={gridRef}>
        <div className="seq-grid" style={{ ['--steps' as string]: stepCount }}>
          <div className="seq-corner" />
          {headerCells.map((i) => (
            <div
              key={`h${i}`}
              className={`seq-header-cell${i % 4 === 0 ? ' beat' : ''}${step === i && playing ? ' playing' : ''}`}
            >
              {i % 4 === 0 ? i / 4 + 1 : ''}
            </div>
          ))}

          {rows.map((pad) => (
            <SequenceRow
              key={pad.id}
              padId={pad.id}
              name={pad.name}
              color={pad.color}
              mute={pad.mute}
              selected={selectedPad === pad.id}
              lane={pattern.lanes[pad.id] ?? []}
              stepCount={stepCount}
              playing={playing}
              currentStep={step}
              painting={painting}
              setPainting={setPainting}
            />
          ))}
        </div>
      </div>

      <div className="seq-legend">
        <span>클릭: 켜기/끄기 · 드래그: 칠하기</span>
        <span>스텝 = 16분음표 · BPM 40–240</span>
        <span>Web Audio 룩어헤드 스케줄러로 정밀 타이밍</span>
      </div>
    </div>
  );
}

function SequenceRow({
  padId,
  name,
  color,
  mute,
  selected,
  lane,
  stepCount,
  playing,
  currentStep,
  painting,
  setPainting,
}: {
  padId: number;
  name: string;
  color: string;
  mute: boolean;
  selected: boolean;
  lane: boolean[];
  stepCount: number;
  playing: boolean;
  currentStep: number;
  painting: boolean | null;
  setPainting: (v: boolean | null) => void;
}) {
  return (
    <>
      <div
        className={`seq-row-label${selected ? ' selected' : ''}`}
        onClick={() => uiStore.setState((u) => ({ ...u, selectedPad: padId }))}
        title={`${name} — 클릭해서 채널 선택`}
      >
        <span className="swatch" style={{ background: color }} />
        <span className="nm">{name}</span>
        <button
          className={`mute${mute ? ' on' : ''}`}
          title="음소거"
          onClick={(e) => {
            e.stopPropagation();
            updateProject((p) => ({
              ...p,
              pads: p.pads.map((pd) => (pd.id === padId ? { ...pd, mute: !pd.mute } : pd)),
            }));
          }}
        >
          M
        </button>
      </div>
      {lane.slice(0, stepCount).map((on, i) => (
        <button
          key={i}
          data-step={i}
          className={[
            'seq-cell',
            on ? 'on' : '',
            i % 4 === 0 ? 'beat-start' : '',
            playing && currentStep === i ? 'playing' : '',
            mute ? 'muted-row' : '',
          ].join(' ')}
          style={{ ['--pad-color' as string]: color }}
          onPointerDown={(e) => {
            e.preventDefault();
            const next = !on;
            setPainting(next);
            setStep(padId, i, next);
          }}
          onPointerEnter={() => {
            if (painting !== null) setStep(padId, i, painting);
          }}
          title={`${name} · step ${i + 1}`}
        />
      ))}
    </>
  );
}

// re-export for convenience
export { toggleStep };

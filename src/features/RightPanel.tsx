import { useEffect, useState } from 'react';
import { Eraser, RotateCcw, Trash2 } from 'lucide-react';
import { projectStore, samplesStore, uiStore } from '../app/state';
import {
  assignSampleToPad,
  clearPad,
  pushToast,
  resetPad,
  updatePad,
  updateProject,
} from '../app/actions';
import { useStore } from '../app/store';
import { Knob, Segmented, Slider, Switch } from '../components/ui';
import type { FilterFx, Pad, ProjectState, RightTab } from '../types';
import { CATEGORY_LABELS } from '../types';
import { formatTime } from '../utils/format';
import { usePadLevel } from './PadGrid';
import { clamp } from '../utils/math';

export function RightPanel() {
  const tab = useStore(uiStore, (s) => s.rightTab);
  return (
    <>
      <div className="right-tabs" role="tablist">
        {(['inspector', 'fx', 'mixer'] as RightTab[]).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            className={tab === t ? 'active' : ''}
            onClick={() => uiStore.setState((u) => ({ ...u, rightTab: t }))}
          >
            {t === 'inspector' ? 'Inspector' : t === 'fx' ? 'Effects' : 'Mixer'}
          </button>
        ))}
      </div>
      <div className="right-body">
        {tab === 'inspector' && <Inspector />}
        {tab === 'fx' && <EffectsTab />}
        {tab === 'mixer' && <MixerTab />}
      </div>
    </>
  );
}

// ─── Inspector ────────────────────────────────────────────────────────

function Inspector() {
  const pads = useStore(projectStore, (s) => s.pads);
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const list = useStore(samplesStore, (s) => s.list);
  const pad = pads[selectedPad];
  const [nameDraft, setNameDraft] = useState(pad?.name ?? '');

  useEffect(() => {
    setNameDraft(pad?.name ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPad]);

  if (!pad) return null;
  const sample = pad.sampleId ? list.find((s) => s.id === pad.sampleId) : undefined;
  const sameCategory = list.slice(0, 300);

  return (
    <>
      <div className="section-title">
        <span>Pad {pad.id + 1}</span>
        <span style={{ display: 'flex', gap: 4 }}>
          <button className="btn sm" onClick={() => resetPad(pad.id)} title="패드 초기화">
            <RotateCcw size={11} /> Reset
          </button>
          <button
            className="btn sm"
            disabled={!pad.sampleId}
            onClick={() => clearPad(pad.id)}
            title="샘플 제거"
          >
            <Eraser size={11} /> Clear
          </button>
        </span>
      </div>

      <div className="pad-selector">
        {pads.map((p) => (
          <button
            key={p.id}
            className={p.id === selectedPad ? 'active' : ''}
            onClick={() => uiStore.setState((u) => ({ ...u, selectedPad: p.id }))}
            title={p.name}
            style={p.sampleId ? { borderColor: p.color, color: p.color } : undefined}
          >
            {p.id + 1}
          </button>
        ))}
      </div>

      <div className="card">
        <div className="card-head">
          <span>Sample</span>
          <div className="spacer" />
          {sample && <span className="badge">{CATEGORY_LABELS[sample.category]}</span>}
        </div>
        {sample ? (
          <div style={{ fontSize: 12 }}>
            <div style={{ fontWeight: 600 }}>{sample.name}</div>
            <div className="muted mono" style={{ fontSize: 10, marginTop: 2 }}>
              {formatTime(sample.duration)} · {sample.sampleRate} Hz ·{' '}
              {sample.numberOfChannels === 1 ? 'mono' : 'stereo'}
            </div>
          </div>
        ) : (
          <div className="muted" style={{ fontSize: 11 }}>
            라이브러리에서 패드로 샘플을 끌어다 놓으세요.
          </div>
        )}
        <div className="field">
          <span className="label">교체 — 라이브러리에서 선택</span>
          <select
            className="select"
            value={pad.sampleId ?? ''}
            onChange={(e) => {
              if (e.target.value) assignSampleToPad(pad.id, e.target.value);
              else clearPad(pad.id);
            }}
          >
            <option value="">— 없음 —</option>
            {sameCategory.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ({s.origin === 'builtin' ? 'Builtin' : 'User'})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="card">
        <div className="card-head">Pad Settings</div>
        <div className="field">
          <span className="label">이름</span>
          <input
            className="input"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={() => updatePad(pad.id, { name: nameDraft.trim() || pad.name })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
          />
        </div>
        <div className="field">
          <span className="label">색상</span>
          <div className="color-row">
            {(
              [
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
              ] as const
            ).map((c) => (
              <button
                key={c}
                className={pad.color === c ? 'active' : ''}
                style={{ background: c }}
                onClick={() => updatePad(pad.id, { color: c })}
                aria-label={`color ${c}`}
              />
            ))}
          </div>
        </div>
        <div className="knob-row">
          <Knob
            label="Volume"
            value={pad.volume}
            min={0}
            max={1}
            defaultValue={0.85}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => updatePad(pad.id, { volume: v })}
          />
          <Knob
            label="Pan"
            value={pad.pan ?? 0}
            min={-1}
            max={1}
            defaultValue={0}
            format={(v) => (Math.abs(v) < 0.02 ? 'C' : `${v < 0 ? 'L' : 'R'}${Math.round(Math.abs(v) * 100)}`)}
            onChange={(v) => updatePad(pad.id, { pan: v })}
          />
          <Knob
            label="Pitch"
            value={pad.pitch}
            min={-12}
            max={12}
            step={1}
            defaultValue={0}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}st`}
            onChange={(v) => updatePad(pad.id, { pitch: Math.round(v) })}
          />
          <div className="knob">
            <span className="name">Mode</span>
            <div className="seg" style={{ marginTop: 6 }}>
              <button
                className={pad.mode === 'oneshot' ? 'active' : ''}
                onClick={() => updatePad(pad.id, { mode: 'oneshot' })}
              >
                1-shot
              </button>
              <button
                className={pad.mode === 'loop' ? 'active' : ''}
                onClick={() => updatePad(pad.id, { mode: 'loop' })}
              >
                Loop
              </button>
            </div>
            <span className="val" />
          </div>
        </div>
        <div className="field-row">
          <label className="check">
            <input
              type="checkbox"
              checked={pad.mute}
              onChange={(e) => updatePad(pad.id, { mute: e.target.checked })}
            />
            Mute
          </label>
          <button
            className="btn sm danger"
            onClick={() => {
              clearPad(pad.id);
              resetPad(pad.id);
              pushToast('info', `Pad ${pad.id + 1} 초기화됨`);
            }}
          >
            <Trash2 size={11} /> 전체 초기화
          </button>
        </div>
      </div>

      <div className="card">
        <div className="card-head">Sends</div>
        <div className="knob-row">
          <Knob
            label="Reverb"
            value={pad.fx.reverbSend}
            min={0}
            max={1}
            defaultValue={0}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => updatePad(pad.id, { fx: { ...pad.fx, reverbSend: v } })}
          />
          <Knob
            label="Delay"
            value={pad.fx.delaySend}
            min={0}
            max={1}
            defaultValue={0}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => updatePad(pad.id, { fx: { ...pad.fx, delaySend: v } })}
          />
        </div>
        <div className="muted" style={{ fontSize: 10 }}>
          Effects 탭에서 마스터 리버브/딜레이를 켜세요.
        </div>
      </div>
    </>
  );
}

// ─── Effects ──────────────────────────────────────────────────────────

function EffectsTab() {
  const project = useStore(projectStore, (s) => s);
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const [target, setTarget] = useState<'master' | 'pad'>('master');
  const pad = project.pads[selectedPad];

  return (
    <>
      <Segmented
        value={target}
        onChange={setTarget}
        options={[
          { value: 'master', label: 'Master FX' },
          { value: 'pad', label: `Pad ${selectedPad + 1} FX` },
        ]}
      />

      {target === 'master' ? (
        <MasterFx project={project} />
      ) : pad ? (
        <PadFxEditor pad={pad} />
      ) : null}
    </>
  );
}

function SwitchRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="field-row">
      <span style={{ fontSize: 12, fontWeight: 600 }}>{label}</span>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function MasterFx({ project }: { project: ProjectState }) {
  const master = project.master;
  const fx = project.fx;

  const setMaster = (patch: Partial<ProjectState['master']>) =>
    updateProject((p) => ({ ...p, master: { ...p.master, ...patch } }));
  const setFx = (patch: Partial<ProjectState['fx']>) =>
    updateProject((p) => ({ ...p, fx: { ...p.fx, ...patch } }));

  return (
    <>
      <div className="card">
        <div className="card-head">Reverb (Send)</div>
        <SwitchRow
          label="Enabled"
          checked={fx.reverb.enabled}
          onChange={(v) => setFx({ reverb: { ...fx.reverb, enabled: v } })}
        />
        <div className="knob-row">
          <Knob
            label="Decay"
            value={fx.reverb.decay}
            min={0.2}
            max={8}
            defaultValue={2}
            format={(v) => `${v.toFixed(1)}s`}
            disabled={!fx.reverb.enabled}
            onChange={(v) => setFx({ reverb: { ...fx.reverb, decay: v } })}
          />
          <Knob
            label="Pre-delay"
            value={fx.reverb.preDelay}
            min={0}
            max={0.2}
            defaultValue={0.01}
            format={(v) => `${Math.round(v * 1000)}ms`}
            disabled={!fx.reverb.enabled}
            onChange={(v) => setFx({ reverb: { ...fx.reverb, preDelay: v } })}
          />
          <Knob
            label="Wet"
            value={fx.reverb.wet}
            min={0}
            max={1}
            defaultValue={0.25}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!fx.reverb.enabled}
            onChange={(v) => setFx({ reverb: { ...fx.reverb, wet: v } })}
          />
          <Knob
            label="Bus Send"
            value={master.reverbSend}
            min={0}
            max={1}
            defaultValue={0}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setMaster({ reverbSend: v })}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">Delay (Send)</div>
        <SwitchRow
          label="Enabled"
          checked={fx.delay.enabled}
          onChange={(v) => setFx({ delay: { ...fx.delay, enabled: v } })}
        />
        <div className="knob-row">
          <Knob
            label="Time"
            value={fx.delay.time}
            min={0.02}
            max={1.5}
            defaultValue={0.3}
            format={(v) => `${Math.round(v * 1000)}ms`}
            disabled={!fx.delay.enabled}
            onChange={(v) => setFx({ delay: { ...fx.delay, time: v } })}
          />
          <Knob
            label="Feedback"
            value={fx.delay.feedback}
            min={0}
            max={0.9}
            defaultValue={0.35}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!fx.delay.enabled}
            onChange={(v) => setFx({ delay: { ...fx.delay, feedback: v } })}
          />
          <Knob
            label="Wet"
            value={fx.delay.wet}
            min={0}
            max={1}
            defaultValue={0.25}
            format={(v) => `${Math.round(v * 100)}%`}
            disabled={!fx.delay.enabled}
            onChange={(v) => setFx({ delay: { ...fx.delay, wet: v } })}
          />
          <Knob
            label="Tone"
            value={fx.delay.filterFreq}
            min={400}
            max={8000}
            defaultValue={4000}
            format={(v) => `${(v / 1000).toFixed(1)}k`}
            disabled={!fx.delay.enabled}
            onChange={(v) => setFx({ delay: { ...fx.delay, filterFreq: v } })}
          />
        </div>
        <div className="field-row">
          <span className="muted" style={{ fontSize: 10 }}>
            Bus Send
          </span>
          <span className="val mono" style={{ fontSize: 11 }}>
            {Math.round(master.delaySend * 100)}%
          </span>
        </div>
        <Slider
          value={master.delaySend}
          min={0}
          max={1}
          onChange={(v) => setMaster({ delaySend: v })}
        />
      </div>

      <div className="card">
        <div className="card-head">Filter</div>
        <SwitchRow
          label="Enabled"
          checked={master.filter.enabled}
          onChange={(v) => setMaster({ filter: { ...master.filter, enabled: v } })}
        />
        <FilterControls
          filter={master.filter}
          disabled={!master.filter.enabled}
          onChange={(patch) => setMaster({ filter: { ...master.filter, ...patch } })}
        />
      </div>

      <div className="card">
        <div className="card-head">Distortion</div>
        <SwitchRow
          label="Enabled"
          checked={master.distortion.enabled}
          onChange={(v) => setMaster({ distortion: { ...master.distortion, enabled: v } })}
        />
        <div className="knob-row">
          <Knob
            label="Drive"
            value={master.distortion.amount}
            min={0}
            max={100}
            defaultValue={0}
            format={(v) => v.toFixed(0)}
            disabled={!master.distortion.enabled}
            onChange={(v) => setMaster({ distortion: { ...master.distortion, amount: v } })}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">Master Out</div>
        <div className="knob-row">
          <Knob
            label="Volume"
            value={master.volume}
            min={0}
            max={1}
            defaultValue={0.85}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setMaster({ volume: v })}
          />
          <div className="knob">
            <span className="name">Limiter</span>
            <div style={{ marginTop: 10 }}>
              <Switch checked={master.limiter} onChange={(v) => setMaster({ limiter: v })} label="Limiter" />
            </div>
            <span className="val">{master.limiter ? 'ON' : 'OFF'}</span>
          </div>
        </div>
      </div>
    </>
  );
}

function FilterControls({
  filter,
  disabled,
  onChange,
}: {
  filter: FilterFx;
  disabled?: boolean;
  onChange: (patch: Partial<FilterFx>) => void;
}) {
  return (
    <>
      <div className="field">
        <span className="label">Type</span>
        <select
          className="select"
          value={filter.type}
          disabled={disabled}
          onChange={(e) => onChange({ type: e.target.value as BiquadFilterType })}
        >
          <option value="lowpass">Low-pass</option>
          <option value="highpass">High-pass</option>
          <option value="bandpass">Band-pass</option>
          <option value="notch">Notch</option>
          <option value="peaking">Peaking</option>
          <option value="lowshelf">Low shelf</option>
          <option value="highshelf">High shelf</option>
        </select>
      </div>
      <div className="knob-row">
        <Knob
          label="Cutoff"
          value={filter.frequency}
          min={20}
          max={20000}
          defaultValue={20000}
          format={(v) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : `${v.toFixed(0)}`)}
          disabled={disabled}
          onChange={(v) => onChange({ frequency: v })}
        />
        <Knob
          label="Resonance"
          value={filter.q}
          min={0.1}
          max={18}
          defaultValue={0.7}
          format={(v) => v.toFixed(1)}
          disabled={disabled}
          onChange={(v) => onChange({ q: v })}
        />
      </div>
    </>
  );
}

function PadFxEditor({ pad }: { pad: Pad }) {
  const setFx = (patch: Partial<Pad['fx']>) => updatePad(pad.id, { fx: { ...pad.fx, ...patch } });
  return (
    <>
      <div className="card">
        <div className="card-head">
          <span>Filter</span>
          <div className="spacer" />
          <span className="badge">{pad.name}</span>
        </div>
        <SwitchRow
          label="Enabled"
          checked={pad.fx.filter.enabled}
          onChange={(v) => setFx({ filter: { ...pad.fx.filter, enabled: v } })}
        />
        <FilterControls
          filter={pad.fx.filter}
          disabled={!pad.fx.filter.enabled}
          onChange={(patch) => setFx({ filter: { ...pad.fx.filter, ...patch } })}
        />
      </div>

      <div className="card">
        <div className="card-head">Distortion</div>
        <SwitchRow
          label="Enabled"
          checked={pad.fx.distortion.enabled}
          onChange={(v) => setFx({ distortion: { ...pad.fx.distortion, enabled: v } })}
        />
        <div className="knob-row">
          <Knob
            label="Drive"
            value={pad.fx.distortion.amount}
            min={0}
            max={100}
            defaultValue={0}
            format={(v) => v.toFixed(0)}
            disabled={!pad.fx.distortion.enabled}
            onChange={(v) => setFx({ distortion: { ...pad.fx.distortion, amount: v } })}
          />
        </div>
      </div>

      <div className="card">
        <div className="card-head">Pitch Shift (Worklet)</div>
        <SwitchRow
          label="Enabled"
          checked={pad.fx.pitchShift.enabled}
          onChange={(v) => setFx({ pitchShift: { ...pad.fx.pitchShift, enabled: v } })}
        />
        <div className="knob-row">
          <Knob
            label="Semitones"
            value={pad.fx.pitchShift.semitones}
            min={-12}
            max={12}
            defaultValue={0}
            format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(0)}st`}
            disabled={!pad.fx.pitchShift.enabled}
            onChange={(v) => setFx({ pitchShift: { ...pad.fx.pitchShift, semitones: Math.round(v) } })}
          />
        </div>
        <div className="muted" style={{ fontSize: 10 }}>
          AudioWorklet 기반 실시간 피치 시프터 — 길이가 변하지 않습니다.
        </div>
      </div>

      <div className="card">
        <div className="card-head">Sends</div>
        <div className="knob-row">
          <Knob
            label="Reverb"
            value={pad.fx.reverbSend}
            min={0}
            max={1}
            defaultValue={0}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setFx({ reverbSend: v })}
          />
          <Knob
            label="Delay"
            value={pad.fx.delaySend}
            min={0}
            max={1}
            defaultValue={0}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => setFx({ delaySend: v })}
          />
        </div>
      </div>
    </>
  );
}

// ─── Mixer ────────────────────────────────────────────────────────────

function MixerTab() {
  const project = useStore(projectStore, (s) => s);
  const selectedPad = useStore(uiStore, (s) => s.selectedPad);
  const master = project.master;

  return (
    <div className="mixer">
      <div className="section-title">
        <span>Channels</span>
        <span className="muted">16 pads + master</span>
      </div>
      <div className="mixer-channels">
        {project.pads.map((pad) => (
          <ChannelStrip
            key={pad.id}
            pad={pad}
            selected={pad.id === selectedPad}
            onSelect={() => uiStore.setState((u) => ({ ...u, selectedPad: pad.id }))}
            onPatch={(patch) => updatePad(pad.id, patch)}
          />
        ))}
      </div>

      <div className="master-strip">
        <div className="section-title" style={{ marginBottom: 8 }}>
          <span>Master</span>
        </div>
        <div className="card">
          <div className="knob-row">
            <MasterKnob
              label="Volume"
              value={master.volume}
              min={0}
              max={1}
              defaultValue={0.85}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateProject((p) => ({ ...p, master: { ...p.master, volume: v } }))}
            />
            <MasterKnob
              label="Rev Send"
              value={master.reverbSend}
              min={0}
              max={1}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateProject((p) => ({ ...p, master: { ...p.master, reverbSend: v } }))}
            />
            <MasterKnob
              label="Dly Send"
              value={master.delaySend}
              min={0}
              max={1}
              defaultValue={0}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => updateProject((p) => ({ ...p, master: { ...p.master, delaySend: v } }))}
            />
            <div className="knob">
              <span className="name">Limiter</span>
              <div style={{ marginTop: 10 }}>
                <Switch
                  checked={master.limiter}
                  onChange={(v) => updateProject((p) => ({ ...p, master: { ...p.master, limiter: v } }))}
                  label="Limiter"
                />
              </div>
              <span className="val">{master.limiter ? 'ON' : 'OFF'}</span>
            </div>
          </div>
          <div className="muted" style={{ fontSize: 10 }}>
            자세한 이펙트는 Effects 탭에서 · 채널별 피치/모드는 Inspector에서 조절하세요.
          </div>
        </div>
      </div>
    </div>
  );
}

function MasterKnob(props: React.ComponentProps<typeof Knob>) {
  return <Knob {...props} />;
}

function ChannelStrip({
  pad,
  selected,
  onSelect,
  onPatch,
}: {
  pad: Pad;
  selected: boolean;
  onSelect: () => void;
  onPatch: (patch: Partial<Pad>) => void;
}) {
  const level = usePadLevel(pad.id);
  const pct = clamp(Math.max(0, 20 * Math.log10(Math.max(1e-6, level.rms)) + 60) * (100 / 60), 0, 100);

  return (
    <div className={`channel-strip${selected ? ' selected' : ''}`} onClick={onSelect}>
      <span className="ch-name" style={{ color: pad.color }} title={pad.name}>
        {pad.name}
      </span>
      <div className="meter" title={`RMS ${(level.rms * 100).toFixed(1)}%`}>
        <i style={{ height: `${pct}%` }} />
      </div>
      <input
        type="range"
        className="slider vol-mini"
        min={0}
        max={1}
        step={0.01}
        value={pad.volume}
        title={`볼륨 ${Math.round(pad.volume * 100)}%`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onPatch({ volume: Number(e.target.value) })}
      />
      <input
        type="range"
        className="slider pan-mini"
        min={-1}
        max={1}
        step={0.01}
        value={pad.pan ?? 0}
        title={`패닝 L/R ${Math.round((pad.pan ?? 0) * 100)}`}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => onPatch({ pan: Number(e.target.value) })}
      />
      <span className="muted" style={{ fontSize: 8 }}>
        PAN {Math.round((pad.pan ?? 0) * 100)}
      </span>
      <button
        className={`mute-btn${pad.mute ? ' on' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onPatch({ mute: !pad.mute });
        }}
      >
        M
      </button>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileArchive,
  FolderOpen,
  Music2,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { projectStore, samplesStore, uiStore } from '../app/state';
import {
  deleteProject,
  duplicateProject,
  flushSave,
  importSamplerFile,
  listProjects,
  newProject,
  openProject,
  pushToast,
  renameProject,
  updateUi,
} from '../app/actions';
import { useStore } from '../app/store';
import type { ExportOptions, ProjectState, SampleRecord } from '../types';
import { Modal, Segmented } from '../components/ui';
import { encodeMp3, encodeWavBuffer, exportSample, downloadAudio, renderMixdown } from '../engine/exportAudio';
import { downloadBlob } from '../engine/exportAudio';
import { formatDateTime, formatTime } from '../utils/format';
import { sanitizeFileName } from '../utils/math';

export function Dialogs() {
  const dialog = useStore(uiStore, (s) => s.dialog);
  return (
    <>
      {dialog === 'export' && <ExportDialog />}
      {dialog === 'projects' && <ProjectsDialog />}
      {dialog === 'about' && <AboutDialog />}
    </>
  );
}

// ─── Export ───────────────────────────────────────────────────────────

function ExportDialog() {
  const close = () => updateUi({ dialog: 'none' });
  const selectedSampleId = useStore(uiStore, (s) => s.selectedSampleId);
  const samples = useStore(samplesStore, (s) => s.list);
  const record = selectedSampleId ? samples.find((s) => s.id === selectedSampleId) : undefined;
  const render = useStore(uiStore, (s) => s.render);
  const [kind, setKind] = useState<ExportOptions['kind']>(record ? 'sample' : 'mixdown');
  const [format, setFormat] = useState<'wav' | 'mp3'>('wav');
  const [bitDepth, setBitDepth] = useState<16 | 24>(16);
  const [bitrate, setBitrate] = useState<128 | 192 | 320>(192);
  const [sampleRate, setSampleRate] = useState(44100);
  const [bars, setBars] = useState(4);
  const [sampleId, setSampleId] = useState(record?.id ?? samples[0]?.id ?? '');
  const selected = samples.find((s) => s.id === sampleId);

  const run = async () => {
    if (render.active) return;
    updateUi({ render: { active: true, label: '준비 중…', progress: 0.02 } });
    try {
      if (kind === 'sample') {
        if (!selected) throw new Error('샘플을 선택하세요');
        updateUi({ render: { active: true, label: '샘플 인코딩…', progress: 0.3 } });
        const encoded = await exportSample(
          selected,
          format,
          { bitDepth, mp3Bitrate: bitrate, sampleRate },
          (p) => updateUi({ render: { active: true, label: 'MP3 인코딩…', progress: 0.3 + p * 0.7 } }),
        );
        downloadAudio(encoded, `${sanitizeFileName(selected.name)}.${encoded.extension}`);
        pushToast('success', `샘플 내보내기 완료 (.${encoded.extension})`);
      } else {
        const p = projectStore.getState();
        const map = samplesStore.getState().map;
        const buf = await renderMixdown({
          project: p,
          samples: map,
          bars,
          sampleRate,
          onProgress: (prog, label) => updateUi({ render: { active: true, label, progress: prog * 0.7 } }),
        });
        let encoded;
        if (format === 'wav') {
          encoded = encodeWavBuffer(buf, bitDepth);
        } else {
          encoded = await encodeMp3(buf, bitrate, (mp) =>
            updateUi({ render: { active: true, label: 'MP3 인코딩…', progress: 0.7 + mp * 0.3 } }),
          );
        }
        downloadAudio(encoded, `${sanitizeFileName(p.name)}-mixdown.${encoded.extension}`);
        pushToast('success', `믹스다운 내보내기 완료 (${bars} bars, .${encoded.extension})`);
      }
      close();
    } catch (e) {
      pushToast('error', `내보내기 실패: ${e instanceof Error ? e.message : e}`, 6000);
    } finally {
      updateUi({ render: { active: false, label: '', progress: 0 } });
    }
  };

  return (
    <Modal
      title="오디오 내보내기"
      onClose={close}
      icon={<Download size={16} color="#A78BFA" />}
      footer={
        <>
          <button className="btn" onClick={close} disabled={render.active}>
            취소
          </button>
          <button className="btn primary" onClick={() => void run()} disabled={render.active || (kind === 'sample' && !selected)}>
            <Download size={13} /> {render.active ? '처리 중…' : '내보내기'}
          </button>
        </>
      }
    >
      <Segmented
        value={kind}
        onChange={setKind}
        options={[
          { value: 'sample', label: '개별 샘플' },
          { value: 'mixdown', label: '프로젝트 믹스다운' },
        ]}
      />

      {kind === 'sample' ? (
        <div className="field">
          <span className="label">샘플 선택</span>
          <select className="select" value={sampleId} onChange={(e) => setSampleId(e.target.value)}>
            {!samples.length && <option value="">사용 가능한 샘플 없음</option>}
            {samples.map((s: SampleRecord) => (
              <option key={s.id} value={s.id}>
                {s.name} · {formatTime(s.duration)}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <div className="form-grid">
          <span className="label">길이 (bars)</span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <input
              type="number"
              className="input"
              min={1}
              max={64}
              value={bars}
              onChange={(e) => setBars(Math.max(1, Math.min(64, Number(e.target.value) || 1)))}
              style={{ width: 70 }}
            />
            <input
              type="range"
              className="slider"
              min={1}
              max={32}
              value={bars}
              onChange={(e) => setBars(Number(e.target.value))}
            />
            <span className="muted mono" style={{ fontSize: 11 }}>
              ≈ {((bars * 16 * 60) / (projectStore.getState().bpm || 120)).toFixed(1)}s
            </span>
          </div>
          <span className="label">BPM</span>
          <span className="mono">{projectStore.getState().bpm} · 패턴 반복 재생으로 렌더링</span>
        </div>
      )}

      <div className="form-grid">
        <span className="label">포맷</span>
        <Segmented
          value={format}
          onChange={setFormat}
          options={[
            { value: 'wav', label: 'WAV (PCM)' },
            { value: 'mp3', label: 'MP3' },
          ]}
        />

        <span className="label">샘플 레이트</span>
        <select className="select" value={sampleRate} onChange={(e) => setSampleRate(Number(e.target.value))}>
          <option value={44100}>44.1 kHz</option>
          <option value={48000}>48 kHz</option>
          <option value={22050}>22.05 kHz</option>
        </select>

        {format === 'wav' ? (
          <>
            <span className="label">비트 깊이</span>
            <Segmented
              value={String(bitDepth) as '16' | '24'}
              onChange={(v) => setBitDepth(Number(v) as 16 | 24)}
              options={[
                { value: '16', label: '16-bit' },
                { value: '24', label: '24-bit' },
              ]}
            />
          </>
        ) : (
          <>
            <span className="label">MP3 비트레이트</span>
            <Segmented
              value={String(bitrate) as '128' | '192' | '320'}
              onChange={(v) => setBitrate(Number(v) as 128 | 192 | 320)}
              options={[
                { value: '128', label: '128k' },
                { value: '192', label: '192k' },
                { value: '320', label: '320k' },
              ]}
            />
          </>
        )}
      </div>

      <div className="muted" style={{ fontSize: 11 }}>
        {kind === 'mixdown'
          ? 'OfflineAudioContext로 전체 믹스(패드 + 이펙트 + 마스터)를 렌더링합니다.'
          : '현재 라이브러리의 원본 오디오를 그대로 인코딩합니다.'}
      </div>

      {render.active && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="field-row">
            <span style={{ fontSize: 11 }}>{render.label}</span>
            <span className="mono" style={{ fontSize: 11 }}>
              {Math.round(render.progress * 100)}%
            </span>
          </div>
          <div className="progress-bar">
            <i style={{ width: `${render.progress * 100}%` }} />
          </div>
        </div>
      )}
    </Modal>
  );
}

// ─── Projects ─────────────────────────────────────────────────────────

function ProjectsDialog() {
  const close = () => updateUi({ dialog: 'none' });
  const current = useStore(projectStore, (s) => s);
  const [list, setList] = useState<ProjectState[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async () => setList(await listProjects());
  useEffect(() => {
    void refresh();
  }, []);

  return (
    <Modal
      title="프로젝트 관리"
      onClose={close}
      icon={<FolderOpen size={16} color="#A78BFA" />}
      wide
      footer={
        <>
          <button className="btn" onClick={() => fileRef.current?.click()}>
            <Upload size={13} /> .sampler 불러오기
          </button>
          <div className="spacer" />
          <button
            className="btn primary"
            onClick={async () => {
              await newProject();
              void refresh();
              close();
            }}
          >
            <Plus size={13} /> 새 프로젝트
          </button>
        </>
      }
    >
      {list === null ? (
        <div className="lib-empty">
          <div className="spinner" />
        </div>
      ) : (
        <div className="project-list">
          {list.length === 0 && <div className="muted">저장된 프로젝트가 없습니다.</div>}
          {list.map((p) => (
            <div key={p.id} className={`project-row${p.id === current.id ? ' current' : ''}`}>
              <div className="info">
                {renaming === p.id ? (
                  <input
                    className="input"
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={async () => {
                      if (p.id === current.id) await renameProject(draft);
                      else if (draft.trim()) {
                        const copy = await duplicateProject(p.id);
                        void copy;
                      }
                      setRenaming(null);
                      void refresh();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <div className="nm">
                    {p.name} {p.id === current.id && <span className="badge">current</span>}
                  </div>
                )}
                <div className="dt">
                  {formatDateTime(p.updatedAt)} · {p.patterns.length} patterns ·{' '}
                  {p.pads.filter((x) => x.sampleId).length} pads loaded · {p.bpm} BPM
                </div>
              </div>
              <div className="acts">
                <button
                  className="btn sm"
                  disabled={p.id === current.id}
                  onClick={async () => {
                    await openProject(p.id);
                    void refresh();
                    close();
                  }}
                >
                  열기
                </button>
                <button
                  className="btn sm"
                  onClick={() => {
                    setRenaming(p.id);
                    setDraft(p.id === current.id ? current.name : `${p.name} copy`);
                  }}
                >
                  이름
                </button>
                <button
                  className="btn sm"
                  onClick={async () => {
                    await duplicateProject(p.id);
                    void refresh();
                  }}
                >
                  복제
                </button>
                <button
                  className="btn sm danger"
                  disabled={list.length <= 1}
                  onClick={async () => {
                    await deleteProject(p.id);
                    void refresh();
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <input
        ref={fileRef}
        type="file"
        accept=".sampler"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            await importSamplerFile(f);
            void refresh();
            close();
          } catch (err) {
            pushToast('error', `가져오기 실패: ${err instanceof Error ? err.message : err}`, 6000);
          }
        }}
      />
      <div className="muted" style={{ fontSize: 11 }}>
        .sampler 파일은 ZIP 기반 프로젝트 패키지입니다 (project.json + samples + patterns).
        브라우저·기기 간 이동이 가능합니다.
      </div>
    </Modal>
  );
}

// ─── About ────────────────────────────────────────────────────────────

function AboutDialog() {
  const close = () => updateUi({ dialog: 'none' });
  return (
    <Modal
      title="SAMPLER 정보"
      onClose={close}
      icon={<FileArchive size={16} color="#A78BFA" />}
      footer={
        <button className="btn primary" onClick={close}>
          확인
        </button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12 }}>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.1em' }}>
          SAMP<span style={{ color: 'var(--primary)' }}>L</span>ER
        </div>
        <div className="muted">Shape Your Sound. — Professional Web Sampling & Beatmaking Studio</div>
        <div className="divider" />
        <div className="form-grid">
          <span className="label">버전</span>
          <span className="mono">1.0.0</span>
          <span className="label">오디오 엔진</span>
          <span>Web Audio API · AudioWorklet · OfflineAudioContext</span>
          <span className="label">저장</span>
          <span>IndexedDB (프로젝트 · 샘플) + localStorage (UI 설정)</span>
          <span className="label">프로젝트 파일</span>
          <span className="mono">.sampler (ZIP)</span>
          <span className="label">설치</span>
          <span>PWA — Android / iOS 홈 화면 설치 지원</span>
        </div>
        <div className="divider" />
        <div className="muted" style={{ fontSize: 11 }}>
          모든 오디오는 브라우저에서 로컬로 처리됩니다. 서버 업로드 없음.
        </div>
      </div>
    </Modal>
  );
}

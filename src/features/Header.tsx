import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FilePlus2,
  FolderOpen,
  HardDriveDownload,
  HelpCircle,
  Menu,
  Redo2,
  Save,
  Undo2,
  Volume2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { projectStore, uiStore } from '../app/state';
import {
  exportSamplerFile,
  flushSave,
  importSamplerFile,
  newProject,
  pushToast,
  renameProject,
  updateUi,
} from '../app/actions';
import { useStore } from '../app/store';
import { Dropdown } from '../components/ui';
import { audioEngine } from '../engine/AudioEngine';
import { MasterMeter } from './MasterMeter';

interface HeaderProps {
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
}

export function Header({ onUndo, onRedo, canUndo, canRedo }: HeaderProps) {
  const project = useStore(projectStore, (s) => s);
  const saveStatus = useStore(uiStore, (s) => s.saveStatus);
  const online = useStore(uiStore, (s) => s.online);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(project.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);

  const commitName = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== project.name) void renameProject(draft);
    else setDraft(project.name);
  };

  const handleImport = async (file: File) => {
    try {
      await importSamplerFile(file);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushToast('error', `가져오기 실패: ${msg}`, 6000);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const exportCurrent = async () => {
    try {
      await exportSamplerFile();
    } catch (e) {
      pushToast('error', `내보내기 실패: ${e instanceof Error ? e.message : e}`, 6000);
    }
  };

  return (
    <header className="topbar">
      <div className="brand">
        <div className="logo" aria-hidden>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <rect x="1" y="6" width="2.4" height="4" rx="1" fill="#A78BFA" />
            <rect x="4.6" y="3" width="2.4" height="10" rx="1" fill="#A78BFA" />
            <rect x="8.2" y="5" width="2.4" height="6" rx="1" fill="#A78BFA" />
            <rect x="11.8" y="1.5" width="2.4" height="13" rx="1" fill="#A78BFA" />
          </svg>
        </div>
        <div className="name">
          SAMP<span>L</span>ER
        </div>
      </div>

      <div className="sep desktop-only" />

      <Dropdown
        button={() => (
          <button className="btn ghost">
            <Menu size={14} />
            <span className="desktop-only">File</span>
            <ChevronDown size={12} />
          </button>
        )}
      >
        {(close) => (
          <>
            <button
              className="menu-item"
              onClick={() => {
                close();
                void newProject();
              }}
            >
              <FilePlus2 size={14} /> 새 프로젝트
              <span className="hint">Ctrl+Alt+N</span>
            </button>
            <button
              className="menu-item"
              onClick={() => {
                close();
                updateUi({ dialog: 'projects' });
              }}
            >
              <FolderOpen size={14} /> 프로젝트 관리
            </button>
            <div className="menu-sep" />
            <button
              className="menu-item"
              onClick={() => {
                close();
                fileInputRef.current?.click();
              }}
            >
              <HardDriveDownload size={14} /> .sampler 불러오기…
            </button>
            <button
              className="menu-item"
              onClick={() => {
                close();
                void exportCurrent();
              }}
            >
              <Download size={14} /> .sampler 내보내기
            </button>
            <div className="menu-sep" />
            <button
              className="menu-item"
              onClick={async () => {
                close();
                await flushSave();
                pushToast('success', '프로젝트 저장됨');
              }}
            >
              <Save size={14} /> 지금 저장
              <span className="hint">Ctrl+S</span>
            </button>
          </>
        )}
      </Dropdown>

      <div className="project-name">
        {editing ? (
          <input
            ref={inputRef}
            className="input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraft(project.name);
                setEditing(false);
              }
            }}
            aria-label="프로젝트 이름"
          />
        ) : (
          <button
            className="input"
            style={{ textAlign: 'left', cursor: 'text', fontWeight: 600 }}
            onClick={() => {
              setDraft(project.name);
              setEditing(true);
            }}
            title="클릭하여 이름 변경"
          >
            {project.name}
          </button>
        )}
        <span
          className={`pill ${saveStatus}`}
          title={saveStatus === 'error' ? '저장 오류' : '자동 저장 상태'}
        >
          {saveStatus === 'saved' && '저장됨'}
          {saveStatus === 'saving' && '저장 중…'}
          {saveStatus === 'dirty' && '저장 대기'}
          {saveStatus === 'error' && '저장 오류'}
        </span>
      </div>

      <div className="spacer" />

      <div className="desktop-only" style={{ display: 'flex', gap: 4 }}>
        <button
          className="btn ghost icon"
          disabled={!canUndo}
          onClick={onUndo}
          title="실행 취소 (Ctrl+Z)"
        >
          <Undo2 size={15} />
        </button>
        <button
          className="btn ghost icon"
          disabled={!canRedo}
          onClick={onRedo}
          title="다시 실행 (Ctrl+Y)"
        >
          <Redo2 size={15} />
        </button>
      </div>

      <MasterMeter compact />

      <button
        className="btn ghost icon"
        title={online ? '온라인' : '오프라인 — 캐시된 리소스로 동작 중'}
        aria-label="네트워크 상태"
      >
        {online ? <Wifi size={14} /> : <WifiOff size={14} color="#FBBF24" />}
      </button>

      <button
        className="btn ghost icon"
        title="음량"
        onClick={() => {
          void audioEngine.resume();
          pushToast('info', '마스터 볼륨은 우측 Mixer 탭에서 조절합니다');
        }}
      >
        <Volume2 size={15} />
      </button>

      <Dropdown
        align="right"
        button={() => (
          <button className="btn ghost icon" title="도움말">
            <HelpCircle size={15} />
          </button>
        )}
      >
        {(close) => (
          <>
            <button
              className="menu-item"
              onClick={() => {
                close();
                window.location.hash = '#/install';
              }}
            >
              앱 설치 가이드 (PWA)
            </button>
            <button
              className="menu-item"
              onClick={() => {
                close();
                updateUi({ dialog: 'about' });
              }}
            >
              SAMPLER 정보
            </button>
            <div className="menu-sep" />
            <button
              className="menu-item"
              onClick={() => {
                close();
                void exportCurrent();
              }}
            >
              <Download size={14} /> 프로젝트 파일 저장
            </button>
          </>
        )}
      </Dropdown>

      <input
        ref={fileInputRef}
        type="file"
        accept=".sampler"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImport(f);
          e.target.value = '';
        }}
      />
    </header>
  );
}

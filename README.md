# SAMPLER

**Shape Your Sound.** — 웹 기반 샘플링 & 비트 메이킹 스튜디오 (v1.0)

브라우저에서 바로 실행되는 전문 샘플러입니다. 오디오를 불러오고 파형을 편집하고,
샘플을 잘라 패드에 배정하고, 시퀀서로 비트를 만들고, WAV/MP3로 내보냅니다.
설치 없이 시작할 수 있으며 PWA로 홈 화면에 설치할 수도 있습니다.

![stack](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![stack](https://img.shields.io/badge/TypeScript-5.9-3178C6?style=flat-square&logo=typescript&logoColor=white)
![stack](https://img.shields.io/badge/Vite-7-F9DC5E?style=flat-square&logo=vite&logoColor=black)

## 주요 기능

| 영역 | 내용 |
| --- | --- |
| **Audio Import** | MP3 / WAV / OGG 업로드, 드래그 앤 드롭, 다중 파일, 내장 샘플 라이브러리(9개 카테고리 28종 — 실행 시 합성), 사용자 라이브러리(검색·즐겨찾기·삭제) |
| **Waveform Editor** | Canvas 파형(실제 오디오 데이터), 확대/스크롤/선택, 구간 재생, Trim · Slice · Duplicate · Delete · Reverse · Fade · Normalize · Time Stretch · Pitch Shift, Undo/Redo, 원본 보존 & 복원 |
| **Pad Sampler** | 4×4 패드, 키보드 트리거(1234/QWER/ASDF/ZXCV), 패드별 볼륨·피치·팬·모드(One-shot/Loop)·색상·이름, 드래그 앤 드롭 배정, 멀티폴리 |
| **Sequencer** | 16/32/64 스텝, BPM 40–240, Swing, 패턴 생성·복제·삭제, 반복 재생, **Web Audio 룩어헤드 스케줄러** 타이밍 |
| **Effects** | Reverb(합성 IR) · Delay · Filter · Distortion · 실시간 Pitch Shift(AudioWorklet) · 마스터 FX, 패드별 션드 |
| **Mixer** | 16채널 + 마스터, 볼륨/팬/뮤트, 라이브 레벨 미터(AudioWorklet), Limiter |
| **내보내기** | WAV(16/24-bit PCM) · MP3(128/192/320k), 개별 샘플 & 프로젝트 믹스다운(OfflineAudioContext), 진행률 표시 |
| **저장** | IndexedDB 자동 저장 + 마지막 프로젝트 복원, `.sampler`(ZIP) 프로젝트 파일 내보내기/가져오기 |
| **PWA** | manifest + Service Worker + 아이콘, 오프라인 실행, 설치 가이드 페이지(`#/install`) |
| **반응형** | 데스크톱 다중 패널(리사이즈/접기) + 모바일 탭 레이아웃, 세로/가로 대응 |

## 시작하기 (Windows + VS Code)

> Node.js **20 이상** 필요합니다. ([nodejs.org](https://nodejs.org)에서 LTS 설치)

```powershell
# 1. 저장소 클론
git clone https://github.com/moodenlabs/sampler.git
cd sampler

# 2. 의존성 설치
npm install

# 3. 개발 서버 실행 (http://localhost:5173)
npm run dev
```

브라우저에서 `http://localhost:5173` 을 열면 스튜디오가 실행됩니다.
(오디오 재생은 브라우저 정책상 **첫 클릭/탭** 이후에 열립니다.)

### 명령어

| 명령어 | 설명 |
| --- | --- |
| `npm run dev` | 개발 서버 (핫 리로드) |
| `npm run build` | 타입체크 + 프로덕션 빌드 → `dist/` |
| `npm run build:fast` | 타입체크 생략, 빌드만 |
| `npm run preview` | 빌드 결과를 로컬 서버로 미리보기 (기본 4173 포트) |
| `npm run typecheck` | TypeScript 타입체크만 |
| `node scripts/gen-icons.mjs` | PWA 아이콘 PNG 재생성 |

## 배포 (GitHub Pages)

저장소 **Settings → Pages → Source** 를 **GitHub Actions** 로 설정하면,
`main` 브랜치에 push 할 때마다 자동으로 빌드·배포됩니다.

- 워크플로: `.github/workflows/deploy.yml`
- 기본 경로: `VITE_BASE=/sampler/` → `https://moodenlabs.github.io/sampler/`
- 룰 기반 라우팅이 없는 단일 페이지 + 해시 라우트(`#/install`)이므로 새로고침 404가 없습니다.
- 서비스 워커/manifest 경로는 base 경로를 따릅니다.

로컬에서 빌드 결과를 확인하려면:

```powershell
npm run build
npm run preview
```

> 커스텀 도메인(루트 배포)으로 바꾸려면 `vite.config.ts` 의 `VITE_BASE=/` 환경변수를 사용하세요.

## PWA 설치

앱 우상단 **도움말(?) → 앱 설치 가이드** 또는 직접 열기: `#/install`

- **Android (Chrome):** 메뉴(⋮) → **설치하기** / 홈 화면에 추가
- **iOS (Safari):** 공유 버튼 → **홈 화면에 추가** → 추가
- 설치 후 오프라인에서도 캐시된 앱 셸 + IndexedDB 프로젝트를 계속 사용할 수 있습니다.

## 프로젝트 파일 `.sampler`

ZIP 기반 패키지로, 다른 브라우저/기기로 그대로 옮길 수 있습니다.

```
my-beat.sampler
├── project.json      # 프로젝트 상태 (패드/패턴/BPM/이펙트)
├── settings.json     # UI 설정 스냅샷
├── patterns/         # 패턴 JSON (패턴별 파일)
└── samples/          # 샘플 WAV (PCM16) + 메타데이터
```

**File → .sampler 내보내기 / 불러오기** 로 사용합니다. 오디오는 브라우저 밖으로
전송되지 않으며(서버 없음) 모든 편집·저장은 로컬 IndexedDB에서 처리됩니다.

## 아키텍처

```
src/
├── app/          # 전역 스토어 (프로젝트/샘플/UI) + 액션 + 자동저장
├── components/   # 공용 UI (Knob, Modal, Toasts …)
├── engine/       # 오디오 엔진
│   ├── AudioEngine.ts      # AudioContext, 패드 보이스, 미터
│   ├── sequencer.ts        # 룩어헤드 스케줄러 (오디오 클록 기반)
│   ├── graph.ts            # 마스터/패드 FX 체인 (라이브·오프라인 공용)
│   ├── builtin.ts          # 내장 샘플 합성기 (28종)
│   ├── exportAudio.ts      # OfflineAudioContext 렌더 + WAV/MP3 인코딩
│   └── worklets/           # AudioWorklet: level-meter, pitch-shift
├── features/     # 화면별 컴포넌트 (Library/Editor/Pads/Sequencer/Right/Dialogs/Install)
├── storage/      # IndexedDB, .sampler (JSZip) 파일, UI 설정
├── pwa/          # Service Worker 등록
├── styles/       # 디자인 토큰 + 레이아웃/피처 CSS (Tailwind 미사용)
├── types/        # 도메인 타입
└── utils/        # 오디오 버퍼 편집, WAV 인코딩, 포맷팅
```

### 오디오 신호 흐름

```
Pad ──▶ BufferSource ─▶ [PitchShift(Worklet)] ─▶ Filter ─▶ Distortion ─▶ Pan ─┬─▶ MixBus
      └─▶ Reverb Send ─▶ Convolver ─────────────────────────────┐            │
      └─▶ Delay  Send ─▶ Delay+Feedback ────────────────────────┼─▶ PostSum ─┤
                                                                │            ▼
                                        Master Filter ─▶ Dist ─▶ Out ─▶ Limiter ─▶ Meter(Worklet) ─▶ Speakers
```

- 재생/편집/내보내기가 **동일한 그래프 구조**를 사용합니다.
- 시퀀서 타이밍은 `setInterval`이 아니라 `AudioContext.currentTime` 기준
  25ms 룩어헤드로 스케줄링합니다(밀림 없음).

## 브라우저 지원

- Chrome / Edge / Opera (최근 2년)
- Safari 17+ (macOS/iOS)
- Firefox 115+

AudioWorklet·IndexedDB·OfflineAudioContext를 지원하지 않는 구형 브라우저에서는
일부 기능이 제한될 수 있습니다.

## 테스트 체크리스트

배포 후 아래 항목을 직접 확인해 보세요.

1. WAV/MP3 업로드 → 파형 생성
2. 구간 선택 · Trim · Slice · Reverse · Fade · Undo/Redo
3. 편집 샘플 재생 · 저장 · 원본 복원
4. 16개 패드 클릭/키보드 트리거 · 멀티트리거
5. 시퀀서 재생, BPM/Swing/Loop, 패턴 복제·삭제·스텝 확장
6. 이펙트(Reverb/Delay/Filter/Distortion/Pitch) on/off & 파라미터
7. Mixer 볼륨/팬/뮤트 + 마스터 미터
8. WAV/MP3 믹스다운 내보내기 (진행률 표시)
9. 자동 저장 → 새로고침 복원
10. `.sampler` 내보내기 → 다른 브라우저/기기 가져오기
11. PWA 설치 (Android/iOS) · 오프라인 실행
12. 모바일 세로/가로 레이아웃

## 라이선스

내장 샘플은 앱 실행 시 **직접 합성**한 오디오입니다(외부 샘플팩 미사용).
코드 및 생성된 오디오의 사용 권한은 저장소 정책을 따릅니다.

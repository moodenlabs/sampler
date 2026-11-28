import { ArrowLeft, Download, Share, Smartphone } from 'lucide-react';

function AndroidFigure() {
  return (
    <svg viewBox="0 0 300 170" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Chrome 메뉴에서 설치 선택">
      <rect width="300" height="170" rx="8" fill="#121317" />
      {/* browser bar */}
      <rect x="12" y="10" width="276" height="26" rx="13" fill="#202127" stroke="#383A43" />
      <circle cx="26" cy="23" r="5" fill="#383A43" />
      <rect x="40" y="18" width="160" height="10" rx="5" fill="#292B32" />
      <text x="48" y="26" fill="#92949E" fontSize="7" fontFamily="monospace">
        …/sampler/
      </text>
      {/* menu panel */}
      <rect x="170" y="44" width="118" height="116" rx="8" fill="#202127" stroke="#383A43" />
      <rect x="180" y="54" width="98" height="22" rx="4" fill="#292B32" />
      <rect x="188" y="61" width="10" height="8" rx="2" fill="#A78BFA" />
      <text x="204" y="68" fill="#F4F4F5" fontSize="8" fontFamily="sans-serif">
        설치하기
      </text>
      <rect x="180" y="82" width="98" height="20" rx="4" fill="transparent" />
      <rect x="188" y="88" width="10" height="8" rx="2" fill="#92949E" />
      <text x="204" y="95" fill="#92949E" fontSize="8" fontFamily="sans-serif">
        홈 화면에 추가
      </text>
      <rect x="180" y="106" width="98" height="20" rx="4" fill="transparent" />
      <rect x="188" y="112" width="10" height="8" rx="2" fill="#92949E" />
      <text x="204" y="119" fill="#92949E" fontSize="8" fontFamily="sans-serif">
        새로고침
      </text>
      {/* highlight */}
      <rect x="178" y="52" width="102" height="26" rx="5" fill="none" stroke="#A78BFA" strokeWidth="1.5" />
      {/* three-dot */}
      <circle cx="278" cy="23" r="8" fill="#A78BFA" />
      <text x="275" y="26" fill="#17181C" fontSize="10" fontWeight="bold">
        ⋮
      </text>
      {/* pointer */}
      <path d="M150 120 L176 70" stroke="#A78BFA" strokeWidth="2" fill="none" />
      <path d="M176 70 l-2 8 l6 -3 z" fill="#A78BFA" />
      <text x="20" y="150" fill="#92949E" fontSize="8" fontFamily="sans-serif">
        Chrome 메뉴(⋮) → 설치하기
      </text>
    </svg>
  );
}

function IosFigure() {
  return (
    <svg viewBox="0 0 300 170" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Safari 공유 버튼에서 홈 화면에 추가">
      <rect width="300" height="170" rx="8" fill="#121317" />
      {/* browser bar */}
      <rect x="12" y="10" width="276" height="26" rx="13" fill="#202127" stroke="#383A43" />
      <rect x="40" y="18" width="150" height="10" rx="5" fill="#292B32" />
      <text x="48" y="26" fill="#92949E" fontSize="7" fontFamily="monospace">
        sampler
      </text>
      {/* share icon (iOS) */}
      <rect x="248" y="14" width="34" height="18" rx="9" fill="#292B32" />
      <g stroke="#A78BFA" strokeWidth="1.6" fill="none" strokeLinecap="round">
        <path d="M265 18 v9" />
        <path d="M261 21 l4 -4 l4 4" />
        <path d="M259 25 h12" />
      </g>
      <circle cx="265" cy="23" r="11" fill="none" stroke="#A78BFA" strokeWidth="1.5" />
      {/* share sheet */}
      <rect x="30" y="44" width="240" height="116" rx="12" fill="#202127" stroke="#383A43" />
      <rect x="42" y="56" width="60" height="60" rx="8" fill="#17181C" />
      <text x="55" y="92" fill="#A78BFA" fontSize="16" fontWeight="bold" fontFamily="sans-serif">
        S
      </text>
      <rect x="112" y="56" width="60" height="60" rx="8" fill="#17181C" />
      <rect x="128" y="74" width="28" height="18" rx="3" fill="#292B32" stroke="#92949E" />
      <text x="126" y="106" fill="#92949E" fontSize="6" fontFamily="sans-serif">
        북마크
      </text>
      <rect x="182" y="56" width="76" height="60" rx="8" fill="#17181C" />
      <g stroke="#A78BFA" strokeWidth="1.6" fill="none">
        <rect x="206" y="70" width="20" height="26" rx="3" />
        <path d="M210 94 h12" />
      </g>
      <text x="194" y="108" fill="#A78BFA" fontSize="7" fontWeight="bold" fontFamily="sans-serif">
        홈 화면에 추가
      </text>
      {/* highlight */}
      <rect x="180" y="54" width="80" height="64" rx="9" fill="none" stroke="#A78BFA" strokeWidth="1.5" />
      <text x="42" y="136" fill="#92949E" fontSize="8" fontFamily="sans-serif">
        공유 시트 → 홈 화면에 추가 → 추가
      </text>
    </svg>
  );
}

export function InstallGuide() {
  return (
    <div className="install-page">
      <div className="install-inner">
        <div className="install-hero">
          <div className="brand" style={{ gap: 14 }}>
            <div className="logo" style={{ width: 48, height: 48, borderRadius: 12 }}>
              <svg width="28" height="28" viewBox="0 0 16 16" fill="none">
                <rect x="1" y="6" width="2.4" height="4" rx="1" fill="#A78BFA" />
                <rect x="4.6" y="3" width="2.4" height="10" rx="1" fill="#A78BFA" />
                <rect x="8.2" y="5" width="2.4" height="6" rx="1" fill="#A78BFA" />
                <rect x="11.8" y="1.5" width="2.4" height="13" rx="1" fill="#A78BFA" />
              </svg>
            </div>
            <div>
              <h1>
                SAMP<span style={{ color: 'var(--primary)' }}>L</span>ER 설치
              </h1>
              <p>Shape Your Sound. — 브라우저 그대로, 앱처럼 설치해서 사용하세요.</p>
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button
            className="btn"
            onClick={() => {
              window.location.hash = '';
            }}
          >
            <ArrowLeft size={14} /> 스튜디오로 돌아가기
          </button>
        </div>

        <div className="install-note">
          SAMPLER는 PWA(Progressive Web App)입니다. 설치 후에는 <strong>홈 화면/앱 목록에서 바로 실행</strong>되고,
          캐시된 기능은 <strong>오프라인에서도 작동</strong>합니다. 프로젝트 데이터는 기기 브라우저의 IndexedDB에
          저장되므로 안전합니다.
        </div>

        <div className="install-grid">
          <div className="install-card">
            <h2>
              <Smartphone size={16} color="#A78BFA" /> Android — Chrome
            </h2>
            <div className="install-figure">
              <AndroidFigure />
            </div>
            <div className="install-step">
              <span className="num">1</span>
              <span className="txt">
                <strong>Chrome 브라우저</strong>에서 SAMPLER 사이트를 엽니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">2</span>
              <span className="txt">
                오른쪽 상단 <strong>메뉴(⋮)</strong> 버튼을 눌러 목록을 엽니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">3</span>
              <span className="txt">
                <strong>「앱 설치하기」(Install app)</strong> 또는 <strong>「홈 화면에 추가」</strong>를 선택합니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">4</span>
              <span className="txt">
                팝업에서 <strong>설치</strong>를 확인하면 완료됩니다. 앱 목록에 SAMPLER 아이콘이 추가됩니다.
              </span>
            </div>
            <div className="install-note">
              Chrome 메뉴에 「설치하기」가 보이지 않으면 사이트가 HTTPS로 정상 서비스 중인지 확인하세요.
              일부 브라우저(Samsung Internet 등)는 <strong>「홈 화면에 추가」</strong> 경로를 사용합니다.
            </div>
          </div>

          <div className="install-card">
            <h2>
              <Share size={16} color="#A78BFA" /> iOS — Safari
            </h2>
            <div className="install-figure">
              <IosFigure />
            </div>
            <div className="install-step">
              <span className="num">1</span>
              <span className="txt">
                <strong>Safari 브라우저</strong>(Chrome은 홈 화면 추가 미지원)에서 SAMPLER 사이트를 엽니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">2</span>
              <span className="txt">
                하단 툴바의 <strong>공유 버튼</strong>(사각형 + 화살표 아이콘)을 누릅니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">3</span>
              <span className="txt">
                공유 시트에서 <strong>「홈 화면에 추가」</strong>를 선택합니다.
              </span>
            </div>
            <div className="install-step">
              <span className="num">4</span>
              <span className="txt">
                우상단 <strong>「추가」</strong>를 누르면 홈 화면에 SAMPLER 아이콘이 추가됩니다.
              </span>
            </div>
            <div className="install-note">
              iOS는 Safari 전용 경로입니다. 추가된 앱은 전체 화면(Standalone)으로 실행되며,
              헤드폰/오디오 출력은 기기 볼륨으로 제어됩니다.
            </div>
          </div>
        </div>

        <div className="install-card">
          <h2>
            <Download size={16} color="#A78BFA" /> 설치 후 사용 팁
          </h2>
          <div className="install-grid" style={{ gap: 12 }}>
            <div className="install-note">
              <strong>오디오 잠금 해제:</strong> 첫 탭/클릭 시 브라우저가 오디오 재생을 허용합니다. 소리가
              나지 않으면 화면을 한 번 탭하세요.
            </div>
            <div className="install-note">
              <strong>백업 습관:</strong> 프로젝트 메뉴의 <strong>.sampler 내보내기</strong>로 파일을 저장하면
              다른 기기에서 그대로 이어서 작업할 수 있습니다.
            </div>
            <div className="install-note">
              <strong>오프라인:</strong> 한 번 실행한 뒤에는 캐시된 앱 셸로 오프라인 실행이 가능합니다. 내장
              샘플은 기기에 저장됩니다.
            </div>
            <div className="install-note">
              <strong>권장:</strong> 세로/가로 어느 화면에서나 4×4 패드와 시퀀서를 사용할 수 있습니다. 모바일은
              하단 탭으로 패널을 전환합니다.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

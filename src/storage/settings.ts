// UI-only preferences live in localStorage (never audio data).

const KEY = 'sampler-ui';

export interface UiPreferences {
  panels?: {
    left?: number;
    right?: number;
    bottom?: number;
    leftCollapsed?: boolean;
    rightCollapsed?: boolean;
    bottomCollapsed?: boolean;
  };
  rightTab?: string;
  libraryTab?: string;
}

export function loadPreferences(): UiPreferences {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as UiPreferences) : {};
  } catch {
    return {};
  }
}

export function savePreferences(prefs: UiPreferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // storage full / private mode — ignore
  }
}

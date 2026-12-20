// === THEME MODULE ===
// Preference ('light' | 'dark' | 'system') lives in localStorage 'app:theme'.
// The inline head boot paints data-theme before CSS; this module keeps the
// resolved theme, meta theme-color and header control in sync.

const THEME_STORAGE_KEY = STORAGE_NAMESPACE + 'theme';
const THEME_PREFS = ['light', 'dark', 'system'];
const THEME_LIGHT_QUERY = '(prefers-color-scheme: light)';

let currentThemePref = 'system';

function normalizeThemePref(value) {
  return THEME_PREFS.includes(value) ? value : 'system';
}

function readThemePref() {
  try {
    return normalizeThemePref(localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'system';
  }
}

function saveThemePref(pref) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, pref);
    return true;
  } catch {
    return false;
  }
}

function resolveTheme(pref, prefersLight) {
  if (pref === 'light' || pref === 'dark') return pref;
  return prefersLight ? 'light' : 'dark';
}

function systemPrefersLight() {
  return typeof window.matchMedia === 'function'
    && window.matchMedia(THEME_LIGHT_QUERY).matches;
}

function syncThemeUi() {
  for (const pref of THEME_PREFS) {
    const input = document.getElementById(`theme-${pref}`);
    if (input) input.checked = pref === currentThemePref;
  }
  const control = document.getElementById('theme-switch');
  if (control) control.hidden = false;
}

function applyTheme(pref, { persist = false } = {}) {
  currentThemePref = normalizeThemePref(pref);
  const resolved = resolveTheme(currentThemePref, systemPrefersLight());
  const root = document.documentElement;
  root.dataset.theme = resolved;

  if (persist) saveThemePref(currentThemePref);

  const meta = document.getElementById('meta-theme-color');
  if (meta && typeof window.getComputedStyle === 'function') {
    const bg = window.getComputedStyle(root).getPropertyValue('--bg').trim();
    if (bg) meta.setAttribute('content', bg);
  }
  syncThemeUi();
  return resolved;
}

function initTheme() {
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia(THEME_LIGHT_QUERY)
    : null;

  applyTheme(readThemePref());

  for (const pref of THEME_PREFS) {
    const input = document.getElementById(`theme-${pref}`);
    if (!input || !input.addEventListener) continue;
    input.addEventListener('change', () => {
      if (input.checked) applyTheme(pref, { persist: true });
    });
  }

  // Only 'system' follows OS changes; explicit light/dark ignore them.
  const onSystemChange = () => {
    if (currentThemePref === 'system') applyTheme('system');
  };
  if (media) {
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', onSystemChange);
    } else if (typeof media.addListener === 'function') {
      media.addListener(onSystemChange);
    }
  }

  // Another tab changed the preference: mirror it without touching the vault.
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('storage', (event) => {
      if (event.key !== THEME_STORAGE_KEY && event.key !== null) return;
      applyTheme(readThemePref());
    });
  }
}

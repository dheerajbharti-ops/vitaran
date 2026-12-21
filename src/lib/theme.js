// ============================================================================
// VITARAN ERP — THEME STORE (Light | Dark | System Preference)
// Persists user choice in localStorage (vitaran_theme_v1).
// Switching themes never resets route state or entered form inputs.
// ============================================================================
const THEME_KEY = 'vitaran_theme_v1';

export function getThemePreference() {
  try {
    const val = localStorage.getItem(THEME_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') return val;
    return 'system';
  } catch {
    return 'system';
  }
}

export function resolveEffectiveTheme(pref = getThemePreference()) {
  if (pref === 'dark' || pref === 'light') return pref;
  try {
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function getTheme() {
  return resolveEffectiveTheme(getThemePreference());
}

export function applyTheme(pref = getThemePreference()) {
  const effective = resolveEffectiveTheme(pref);
  document.documentElement.setAttribute('data-theme', effective);
  document.documentElement.setAttribute('data-theme-pref', pref);
  document.documentElement.style.colorScheme = effective;
  return effective;
}

export function setTheme(pref) {
  const cleanPref = pref === 'dark' || pref === 'light' || pref === 'system' ? pref : 'system';
  try {
    localStorage.setItem(THEME_KEY, cleanPref);
  } catch {
    // ignore storage errors
  }
  return applyTheme(cleanPref);
}

export function toggleTheme() {
  const curEffective = getTheme();
  return setTheme(curEffective === 'dark' ? 'light' : 'dark');
}

export function initTheme() {
  const mode = applyTheme(getThemePreference());
  try {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (mq && !window._vitaranThemeMqBound) {
      window._vitaranThemeMqBound = true;
      mq.addEventListener?.('change', () => {
        if (getThemePreference() === 'system') {
          applyTheme('system');
        }
      });
    }
  } catch {
    // ignore SSR / legacy matchMedia gaps
  }
  return mode;
}

/*
 * Applies the saved theme and accent before Angular starts, so the page never flashes in the wrong theme.
 * Only READS `prepround.prefs.v1`: PrefsService (through STORAGE) is the only writer and validates the same
 * way (src/app/core/prefs.service.ts). A file rather than an inline script, so a future CSP can stay at
 * `script-src 'self'` without hashes.
 */
(function () {
  var prefs = null;
  try {
    prefs = JSON.parse(localStorage.getItem('prepround.prefs.v1') || 'null');
  } catch (e) {
    /* storage blocked or broken JSON: the defaults apply */
  }
  if (typeof prefs !== 'object' || prefs === null) {
    prefs = {};
  }

  var root = document.documentElement;
  var theme = prefs.theme;
  if (
    theme !== 'auto' &&
    theme !== 'aurora' &&
    theme !== 'daylight' &&
    theme !== 'terminal' &&
    theme !== 'grid' &&
    theme !== 'dots'
  ) {
    // Missing or unknown: the default theme, in sync with DEFAULT_THEME in src/app/core/themes.ts.
    theme = 'auto';
  }
  if (theme === 'auto') {
    // Dark system -> Aurora, light -> Daylight (AUTO_DARK / AUTO_LIGHT in themes.ts)
    var dark =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches;
    theme = dark ? 'aurora' : 'daylight';
  }
  root.setAttribute('data-theme', theme);

  var accent = prefs.accent;
  // A saved null keeps the theme's own accent; missing or unknown gets the default one,
  // in sync with DEFAULT_ACCENT in src/app/core/themes.ts.
  var hue = typeof accent === 'number' && isFinite(accent) && accent >= 0 && accent <= 360;
  if (accent !== null && !hue) {
    accent = 120;
  }
  if (accent !== null) {
    root.style.setProperty('--accent-h-user', String(accent));
  }
})();

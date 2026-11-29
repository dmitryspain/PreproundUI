// The script that runs before Angular (public/theme-init.js), loaded as text and run against jsdom.
// @ts-expect-error A plain script without typings, loaded as text by the build.
import script from '../../../public/theme-init.js' with { loader: 'text' };
import { PREFS_KEY } from './prefs.service';
import { AUTO_DARK, AUTO_LIGHT, DEFAULT_ACCENT, DEFAULT_THEME, THEMES } from './themes';

describe('theme-init.js', () => {
  const root = document.documentElement;
  const originalMatchMedia = window.matchMedia;

  function run(saved: unknown, dark = false): void {
    localStorage.setItem(PREFS_KEY, JSON.stringify(saved));
    window.matchMedia = ((query: string) =>
      ({
        matches: dark && query.includes('dark'),
        media: query,
      }) as MediaQueryList) as typeof window.matchMedia;
    new Function(script as unknown as string)();
  }

  beforeEach(() => {
    localStorage.clear();
    root.removeAttribute('data-theme');
    root.style.removeProperty('--accent-h-user');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    localStorage.clear();
  });

  // A theme missing from the script's list would flash as `auto` until Angular starts (PRP-041: grid, dots).
  it.each(THEMES.map((theme) => theme.id))('applies a saved %s before Angular starts', (theme) => {
    run({ theme, accent: null });

    expect(root.getAttribute('data-theme')).toBe(theme);
    expect(root.style.getPropertyValue('--accent-h-user')).toBe('');
  });

  it('keeps the saved accent hue with a new theme', () => {
    run({ theme: 'dots', accent: 200 });

    expect(root.getAttribute('data-theme')).toBe('dots');
    expect(root.style.getPropertyValue('--accent-h-user')).toBe('200');
  });

  it.each([false, true])('treats an unknown theme as the default one (dark system: %s)', (dark) => {
    const onScreen = DEFAULT_THEME === 'auto' ? (dark ? AUTO_DARK : AUTO_LIGHT) : DEFAULT_THEME;
    run({ theme: 'brutal', accent: 'x' }, dark);

    expect(root.getAttribute('data-theme')).toBe(onScreen);
    expect(root.style.getPropertyValue('--accent-h-user')).toBe(String(DEFAULT_ACCENT));
  });
});

import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AUTH_KEY } from '../core/auth.store';
import { API_BASE_URL, GOOGLE_CLIENT_ID } from '../core/config';
import { FILE_DOWNLOAD } from '../core/download';
import { GOOGLE_SIGN_IN, GoogleButtonOptions, GoogleSignIn } from '../core/google-sign-in';
import { HISTORY_KEY } from '../core/history.store';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { MEDIA, Media } from '../core/media';
import { HistoryEntry } from '../core/models';
import { SEEN_KEY } from '../core/seen.store';
import { AppStorage, STORAGE } from '../core/storage';
import { Settings } from './settings';

class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();

  get<T>(key: string): T | null {
    return this.values.has(key) ? (structuredClone(this.values.get(key)) as T) : null;
  }

  set(key: string, value: unknown): boolean {
    this.values.set(key, structuredClone(value));
    return true;
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

class FakeMedia implements Media {
  readonly dark = signal(false);
  readonly prefersDark = this.dark.asReadonly();

  prefersReducedMotion(): boolean {
    return false;
  }
}

class FakeGoogle implements GoogleSignIn {
  readonly renders: GoogleButtonOptions[] = [];

  renderButton(_host: HTMLElement, options: GoogleButtonOptions): Promise<void> {
    this.renders.push(options);
    return Promise.resolve();
  }

  revoke(): Promise<void> {
    return Promise.resolve();
  }

  credential(value: string): void {
    this.renders.at(-1)!.onCredential(value);
  }
}

function jwt(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `h.${base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;
}

const baseUrl = 'https://api.test/api';
const T0 = Date.UTC(2026, 10, 1, 10, 0, 0);

function entry(id: number): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: { fieldId: 'it', levelIds: ['l1'], topics: [{ topicId: 'x', count: 1 }], timerEnabled: false },
    correct: 1,
    total: 1,
    percent: 100,
    elapsedMs: 1000,
    topics: [{ topicId: 'x', correct: 1, total: 1 }],
    answers: [{ questionId: `q-${id}`, selectedKeys: [0] }],
  };
}

/** The mark of «Не зараз» for `sub`, computed here on its own: SHA-256 of `prepround:` + `sub`, first 16 hex. */
async function askedKey(sub: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`prepround:${sub}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

const entries = (n: number) => Array.from({ length: n }, (_, i) => entry(T0 + i));

describe('Settings: moving the history of the device into the account (PRP-057)', () => {
  let storage: MemoryStorage;
  let google: FakeGoogle;
  let fixture: ComponentFixture<Settings>;
  let http: HttpTestingController;
  let page: HTMLElement;

  async function render(languages = ['uk']): Promise<void> {
    TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: MEDIA, useValue: new FakeMedia() },
        { provide: BROWSER_LANGUAGES, useValue: languages },
        { provide: GOOGLE_CLIENT_ID, useValue: 'x.apps.googleusercontent.com' },
        { provide: GOOGLE_SIGN_IN, useValue: google },
        { provide: FILE_DOWNLOAD, useValue: { save: () => undefined } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
    page = fixture.nativeElement as HTMLElement;
  }

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  };
  const button = (text: string) =>
    Array.from(page.querySelectorAll<HTMLButtonElement>('button')).find((b) => b.textContent?.trim() === text);
  const dialog = () => page.querySelector<HTMLElement>('[role=alertdialog]');
  const status = () => page.querySelector<HTMLElement>('[role=status].transfer-progress')?.textContent?.trim();
  const alert = () => page.querySelector<HTMLElement>('[role=alert]')?.textContent?.trim();
  /** Web Crypto settles on a macrotask of its own: wait for the page to reach the state, up to 50 turns. */
  async function until(done: () => boolean): Promise<void> {
    for (let i = 0; i < 50 && !done(); i++) {
      await settle();
    }
    expect(done()).toBe(true);
  }
  const marks = () => (storage.values.get(AUTH_KEY) as { transferAsked?: string[] } | undefined)?.transferAsked ?? [];
  const results = () => http.match({ method: 'POST', url: `${baseUrl}/me/results` });

  async function signIn(sub: string): Promise<void> {
    google.credential(jwt({ sub, name: 'Олена', email: 'o@example.com' }));
    http.expectOne(`${baseUrl}/auth/google`).flush({
      token: `tok-${sub}`,
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });
    // Signed in once the account actions or the question show.
    await until(() => dialog() !== null || button('Вийти') !== undefined);
    await settle();
  }

  async function signOut(): Promise<void> {
    button('Вийти')!.click();
    http.expectOne({ method: 'DELETE', url: `${baseUrl}/auth/session` }).flush(null, { status: 204, statusText: '' });
    await settle();
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    google = new FakeGoogle();
  });

  afterEach(() => http.verify());

  it('after sign-in asks «На цьому пристрої 3 тести…» with the focus on «Не зараз»; «Не зараз» keeps the button through sign-out and sign-in', async () => {
    storage.values.set(HISTORY_KEY, entries(3));
    await render();
    await signIn('s1');

    expect(dialog()?.textContent?.trim()).toContain('На цьому пристрої 3 тести. Перенести їх в акаунт?');
    expect(document.activeElement?.textContent?.trim()).toBe('Не зараз');
    expect(button('Вийти')).toBeUndefined();

    button('Не зараз')!.click();
    await settle();
    expect(dialog()).toBeNull();
    expect(button('Перенести з цього пристрою (3)')).toBeDefined();
    expect(document.activeElement?.textContent?.trim()).toBe('Перенести з цього пристрою (3)');
    const k1 = await askedKey('s1');
    await until(() => marks().includes(k1));

    await signOut();
    expect(button('Перенести з цього пристрою (3)')).toBeUndefined();
    await signIn('s1');
    expect(dialog()).toBeNull();
    expect(button('Перенести з цього пристрою (3)')).toBeDefined();

    await signOut();
    expect(storage.values.get(AUTH_KEY)).toEqual({ transferAsked: [k1] });
    await signIn('s2');
    expect(dialog()?.textContent).toContain('На цьому пристрої 3 тести.');
    http.expectNone(`${baseUrl}/me/results`);
    expect((storage.values.get(HISTORY_KEY) as unknown[]).length).toBe(3);
  });

  it('Escape answers «Не зараз»', async () => {
    storage.values.set(HISTORY_KEY, entries(1));
    await render();
    await signIn('s1');
    expect(dialog()?.textContent).toContain('На цьому пристрої 1 тест. Перенести його в акаунт?');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(dialog()).toBeNull();
    const k1 = await askedKey('s1');
    await until(() => marks().includes(k1));
    expect(marks()).toEqual([k1]);
  });

  it('only «already seen» on the device: the question has no number', async () => {
    storage.values.set(SEEN_KEY, { a: ['q1'] });
    await render();
    await signIn('s1');
    expect(dialog()).not.toBeNull();
    expect(page.querySelector('#transfer-question')?.textContent?.trim()).toBe(
      'На цьому пристрої є список уже бачених питань. Перенести його в акаунт?',
    );
    button('Не зараз')!.click();
    await settle();
    expect(button('Перенести з цього пристрою')).toBeDefined();
  });

  it('in English: «This device has 120 tests. Move them to the account?»', async () => {
    storage.values.set(HISTORY_KEY, entries(120));
    await render(['en']);
    await signIn('s1');
    expect(page.querySelector('#transfer-question')?.textContent?.trim()).toBe(
      'This device has 120 tests. Move them to the account?',
    );
  });

  it('empty device: no question after sign-in, no button, no request', async () => {
    await render();
    await signIn('s1');
    expect(dialog()).toBeNull();
    expect(page.textContent).not.toContain('Перенести');
    http.expectNone(`${baseUrl}/me/seen`);
    http.expectNone(`${baseUrl}/me/results`);
  });

  it('«Перенести» with a slow API: «Перенесено X з 120», no button meanwhile; 500 on the second batch → message, the button runs it again, then it is gone', async () => {
    storage.values.set(HISTORY_KEY, entries(120));
    await render();
    await signIn('s1');

    button('Перенести')!.click();
    await settle();
    expect(dialog()).toBeNull();
    expect(status()).toBe('Перенесено 0 з 120');
    expect(button('Перенести з цього пристрою (120)')).toBeUndefined();
    http.expectNone(`${baseUrl}/me/seen`);

    results()[0].flush({ saved: 50, skipped: 0 });
    await settle();
    expect(status()).toBe('Перенесено 50 з 120');
    results()[0].flush(null, { status: 500, statusText: 'Server Error' });
    await settle();

    expect(status()).toBeUndefined();
    expect(alert()).toBe(
      'Не вдалося перенести: сервер недоступний або зайнятий. Дані лишились на цьому пристрої, спробуйте ще раз.',
    );
    expect((storage.values.get(HISTORY_KEY) as unknown[]).length).toBe(120);

    button('Перенести з цього пристрою (120)')!.click();
    await settle();
    expect(alert()).toBeUndefined();
    for (const saved of [0, 50, 20]) {
      results()[0].flush({ saved, skipped: saved === 0 ? 50 : 0 });
      await settle();
    }

    expect(storage.values.has(HISTORY_KEY)).toBe(false);
    expect(page.textContent).not.toContain('Перенести з цього пристрою');
    expect(status()).toBeUndefined();
  });
});

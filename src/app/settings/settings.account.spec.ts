import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AUTH_KEY } from '../core/auth.store';
import { API_BASE_URL, GOOGLE_CLIENT_ID } from '../core/config';
import { FILE_DOWNLOAD, FileDownload } from '../core/download';
import { GOOGLE_SIGN_IN, GoogleButtonOptions, GoogleSignIn } from '../core/google-sign-in';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { MEDIA, Media } from '../core/media';
import { AppStorage, STORAGE } from '../core/storage';
import { Settings } from './settings';

class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();

  get<T>(key: string): T | null {
    return (this.values.get(key) as T | undefined) ?? null;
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
  readonly renders: { host: HTMLElement; options: GoogleButtonOptions }[] = [];
  readonly revoked: string[] = [];
  fail = false;
  revokeResult: () => Promise<void> = () => Promise.resolve();

  renderButton(host: HTMLElement, options: GoogleButtonOptions): Promise<void> {
    this.renders.push({ host, options });
    return this.fail ? Promise.reject(new Error('blocked')) : Promise.resolve();
  }

  revoke(hint: string): Promise<void> {
    this.revoked.push(hint);
    return this.revokeResult();
  }

  /** The user picked an account in the popup. */
  credential(value: string): void {
    this.renders.at(-1)!.options.onCredential(value);
  }
}

class FakeDownload implements FileDownload {
  readonly saved: { fileName: string; content: string }[] = [];

  save(fileName: string, content: string): void {
    this.saved.push({ fileName, content });
  }
}

function jwt(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `h.${base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;
}

const baseUrl = 'https://api.test/api';
const stored = {
  token: 'tok-1',
  expiresAt: '2027-01-29T10:15:00+00:00',
  sub: 's1',
  name: 'Олена Тест',
  email: 'o@example.com',
};

describe('Settings account section (PRP-053)', () => {
  let storage: MemoryStorage;
  let google: FakeGoogle;
  let download: FakeDownload;
  let fixture: ComponentFixture<Settings>;
  let http: HttpTestingController;
  let page: HTMLElement;

  async function render(clientId = 'x.apps.googleusercontent.com'): Promise<void> {
    TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: MEDIA, useValue: new FakeMedia() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_CLIENT_ID, useValue: clientId },
        { provide: GOOGLE_SIGN_IN, useValue: google },
        { provide: FILE_DOWNLOAD, useValue: download },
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
  const section = () => page.querySelector<HTMLElement>('[aria-labelledby=account-title]');
  const button = (text: string) =>
    Array.from(page.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === text,
    );
  const text = () => section()?.textContent?.replace(/\s+/g, ' ') ?? '';

  beforeEach(() => {
    storage = new MemoryStorage();
    google = new FakeGoogle();
    download = new FakeDownload();
  });

  afterEach(() => http.verify());

  it('with an empty GOOGLE_CLIENT_ID has no account section and never asks Google', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render('');

    expect(section()).toBeNull();
    expect(page.textContent).not.toContain('Акаунт');
    expect(google.renders).toHaveLength(0);
    expect(google.revoked).toHaveLength(0);
    // A stale session of an earlier build is not checked either: no request at all.
    http.expectNone(() => true);
  });

  it('signed out: renders the Google button into its container in the language on screen, with «Що ми зберігаємо» → /privacy', async () => {
    await render();

    expect(section()).not.toBeNull();
    expect(google.renders).toHaveLength(1);
    expect(google.renders[0].host.classList.contains('google-button')).toBe(true);
    expect(section()!.contains(google.renders[0].host)).toBe(true);
    expect(google.renders[0].options.locale).toBe('uk');
    const link = Array.from(section()!.querySelectorAll('a')).find(
      (a) => a.textContent?.trim() === 'Що ми зберігаємо',
    );
    expect(link?.getAttribute('href')).toBe('/privacy');
  });

  it('signs in with the credential of the fake: POST {credential} → «Ви увійшли як Олена Тест (o@example.com)» and the token stored', async () => {
    await render();
    const credential = jwt({ sub: 's1', name: 'Олена Тест', email: 'o@example.com' });

    google.credential(credential);
    const request = http.expectOne({ method: 'POST', url: `${baseUrl}/auth/google` });
    expect(request.request.body).toEqual({ credential });
    request.flush({
      token: 'tok-new',
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });
    await settle();

    expect(text()).toContain('Ви увійшли як Олена Тест (o@example.com)');
    expect((storage.values.get(AUTH_KEY) as { token: string }).token).toBe('tok-new');
    expect(button('Вийти')).toBeDefined();
    expect(button('Завантажити мої дані')).toBeDefined();
    expect(button('Видалити акаунт')).toBeDefined();
    expect(section()!.querySelector('.google-button')).toBeNull();
  });

  it('a credential Google did not confirm shows «Google не підтвердив вхід» and keeps the button', async () => {
    await render();
    google.credential(jwt({ sub: 's1' }));
    http
      .expectOne(`${baseUrl}/auth/google`)
      .flush(
        { code: 'Auth.InvalidCredential', message: 'x' },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    expect(section()!.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Google не підтвердив вхід, спробуйте ще раз.',
    );
    expect(section()!.querySelector('.google-button')).not.toBeNull();
    expect(storage.values.has(AUTH_KEY)).toBe(false);
  });

  it('a 401 on GET /api/me when the page opens erases the session and asks to sign in again', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();

    const request = http.expectOne({ method: 'GET', url: `${baseUrl}/me` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(text()).not.toContain('Ви увійшли як');
    expect(section()!.querySelector('[role=status]')?.textContent?.trim()).toBe(
      'Сесія закінчилась, увійдіть знову.',
    );
    // Back to the sign-in button.
    expect(google.renders).toHaveLength(1);
  });

  it('deletes after confirmation: focus on «Скасувати», DELETE /api/me 204 → key erased → revoke("s1")', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Видалити акаунт')!.click();
    await settle();
    expect(page.querySelector('[role=alertdialog]')).not.toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe('Скасувати');
    http.expectNone(`${baseUrl}/me`);

    button('Видалити')!.click();
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/me` });
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(google.revoked).toEqual(['s1']);
    expect(text()).not.toContain('Ви увійшли як');
    expect(section()!.querySelector('[role=alert]')).toBeNull();
  });

  it('a rejected revoke after deletion leaves the page signed out with no error', async () => {
    storage.values.set(AUTH_KEY, stored);
    google.revokeResult = () => Promise.reject(new Error('popup closed'));
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Видалити акаунт')!.click();
    await settle();
    button('Видалити')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${baseUrl}/me` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(google.revoked).toEqual(['s1']);
    expect(text()).not.toContain('Ви увійшли як');
    expect(section()!.querySelector('[role=alert]')).toBeNull();
  });

  it('«Скасувати» and Escape delete nothing and return the focus to «Видалити акаунт»', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Видалити акаунт')!.click();
    await settle();
    button('Скасувати')!.click();
    await settle();
    expect(page.querySelector('[role=alertdialog]')).toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe('Видалити акаунт');

    button('Видалити акаунт')!.click();
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(page.querySelector('[role=alertdialog]')).toBeNull();
    expect(storage.values.get(AUTH_KEY)).toEqual(stored);
  });

  it('«Завантажити мої дані» saves prepround-export-<date>.json with the body of the answer', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();
    const body = {
      createdAt: '2026-11-30T10:15:00+00:00',
      provider: 'google',
      results: [],
      seenQuestionIds: [],
    };

    button('Завантажити мої дані')!.click();
    http.expectOne({ method: 'GET', url: `${baseUrl}/me/export` }).flush(body);
    await settle();

    expect(download.saved).toHaveLength(1);
    expect(download.saved[0].fileName).toMatch(/^prepround-export-\d{4}-\d{2}-\d{2}\.json$/);
    expect(JSON.parse(download.saved[0].content)).toEqual(body);
  });

  /** PRP-054: two finished tests still waiting for the account. */
  const waiting = [1764497700000, 1764497800000].map((id) => ({
    entry: {
      id,
      finishedAt: new Date(id).toISOString(),
      setup: { fieldId: 'it', levelIds: ['l'], topics: [{ topicId: 'a', count: 1 }], timerEnabled: false },
      correct: 1,
      total: 1,
      percent: 100,
      elapsedMs: 1000,
      topics: [{ topicId: 'a', correct: 1, total: 1 }],
      answers: [{ questionId: `a-${id}`, selectedKeys: [0] }],
    },
    questions: [{ id: `a-${id}`, topicId: 'a' }],
  }));

  it('«Вийти» with 2 results in the outbox warns with the number 2 first; confirming moves both to the device, then signs out (PRP-054)', async () => {
    storage.values.set(AUTH_KEY, stored);
    storage.values.set('prepround.outbox.v1', waiting);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Вийти')!.click();
    await settle();
    const dialog = page.querySelector<HTMLElement>('[role=alertdialog]');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain(
      'Вийти? 2 результати ще не збережено в акаунті — вони лишаться на цьому пристрої.',
    );
    expect(document.activeElement?.textContent?.trim()).toBe('Скасувати');
    http.expectNone(`${baseUrl}/auth/session`);
    expect(storage.values.get(AUTH_KEY)).toEqual(stored);

    button('Вийти')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${baseUrl}/auth/session` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(storage.values.has('prepround.outbox.v1')).toBe(false);
    const history = storage.values.get('prepround.history.v1') as { id: number }[];
    expect(history.map((entry) => entry.id).sort()).toEqual([1764497700000, 1764497800000]);
    expect(storage.values.get('prepround.seen.v1')).toEqual({
      a: ['a-1764497700000', 'a-1764497800000'],
    });
  });

  it('the sign-out warning: «Скасувати» and Escape keep the session and the outbox (PRP-054)', async () => {
    storage.values.set(AUTH_KEY, stored);
    storage.values.set('prepround.outbox.v1', waiting.slice(0, 1));
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Вийти')!.click();
    await settle();
    expect(page.querySelector('[role=alertdialog]')!.textContent).toContain('Вийти? 1 результат ще не збережено');
    button('Скасувати')!.click();
    await settle();
    expect(page.querySelector('[role=alertdialog]')).toBeNull();
    expect(document.activeElement?.textContent?.trim()).toBe('Вийти');

    button('Вийти')!.click();
    await settle();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await settle();
    expect(page.querySelector('[role=alertdialog]')).toBeNull();
    http.expectNone(`${baseUrl}/auth/session`);
    expect(storage.values.get(AUTH_KEY)).toEqual(stored);
    expect(storage.values.get('prepround.outbox.v1')).toEqual(waiting.slice(0, 1));
    expect(storage.values.has('prepround.history.v1')).toBe(false);
  });

  it('deleting the account with results in the outbox keeps them on the device (PRP-054)', async () => {
    storage.values.set(AUTH_KEY, stored);
    storage.values.set('prepround.outbox.v1', waiting);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Видалити акаунт')!.click();
    await settle();
    button('Видалити')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${baseUrl}/me` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(storage.values.has('prepround.outbox.v1')).toBe(false);
    expect((storage.values.get('prepround.history.v1') as unknown[]).length).toBe(2);
  });

  it('«Вийти» sends DELETE /api/auth/session with the Bearer and shows the Google button again', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    button('Вийти')!.click();
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/auth/session` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(section()!.querySelector('.google-button')).not.toBeNull();
    expect(google.renders).toHaveLength(1);
  });

  it('a sign-out in another tab turns this page to «not signed in» without the «session ended» notice', async () => {
    storage.values.set(AUTH_KEY, stored);
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();
    expect(text()).toContain('Ви увійшли як Олена Тест (o@example.com)');

    storage.values.delete(AUTH_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: AUTH_KEY }));
    await settle();

    expect(text()).not.toContain('Ви увійшли як');
    expect(section()!.querySelector('.google-button')).not.toBeNull();
    expect(section()!.querySelector('[role=status]')).toBeNull();
  });

  it('when Google cannot load, shows the error and the rest of the page still works', async () => {
    google.fail = true;
    await render();
    await settle();

    expect(section()!.querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Не вдалося завантажити вхід через Google. Перевірте мережу чи блокувальник реклами й оновіть сторінку.',
    );
    const reset = Array.from(page.querySelectorAll<HTMLButtonElement>('.swatches button'))[1];
    reset.click();
    await fixture.whenStable();
    expect(reset.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a name with an apostrophe and an emoji as text, not markup', async () => {
    storage.values.set(AUTH_KEY, { ...stored, name: "<b>Мар'яна</b> 🚀" });
    await render();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await settle();

    expect(text()).toContain("Ви увійшли як <b>Мар'яна</b> 🚀 (o@example.com)");
    expect(section()!.querySelector('b')).toBeNull();
  });
});

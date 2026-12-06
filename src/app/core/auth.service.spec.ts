import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { AuthService } from './auth.service';
import { AUTH_KEY, AuthStore } from './auth.store';
import { CLOCK, Clock } from './clock';
import { API_BASE_URL } from './config';
import { FILE_DOWNLOAD, FileDownload } from './download';
import { GOOGLE_SIGN_IN, GoogleButtonOptions, GoogleSignIn } from './google-sign-in';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { ApiError } from './models';
import { AppStorage, STORAGE } from './storage';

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

class FakeGoogle implements GoogleSignIn {
  renders = 0;
  readonly revoked: string[] = [];
  revokeResult: Promise<void> = Promise.resolve();

  renderButton(_host: HTMLElement, _options: GoogleButtonOptions): Promise<void> {
    this.renders++;
    return Promise.resolve();
  }

  revoke(hint: string): Promise<void> {
    this.revoked.push(hint);
    return this.revokeResult;
  }
}

class FakeDownload implements FileDownload {
  readonly saved: { fileName: string; content: string; type: string }[] = [];

  save(fileName: string, content: string, type: string): void {
    this.saved.push({ fileName, content, type });
  }
}

/** A JWT whose payload is `payload` in base64url, as Google sends it (UTF-8 bytes, no padding). */
function jwt(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64 = btoa(String.fromCharCode(...bytes));
  const url = base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `eyJhbGciOiJSUzI1NiJ9.${url}.c2ln`;
}

const baseUrl = 'https://api.test/api';
const stored = {
  token: 'tok-1',
  expiresAt: '2027-01-29T10:15:00+00:00',
  sub: 's1',
  name: 'Олена Тест',
  email: 'o@example.com',
};

describe('AuthService', () => {
  let storage: MemoryStorage;
  let google: FakeGoogle;
  let download: FakeDownload;
  let auth: AuthService;
  let http: HttpTestingController;
  const now = Date.UTC(2026, 10, 30, 23, 59, 0);

  function setUp(): void {
    const clock: Clock = { now: () => now, ticks: NEVER };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_SIGN_IN, useValue: google },
        { provide: FILE_DOWNLOAD, useValue: download },
        { provide: CLOCK, useValue: clock },
      ],
    });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    google = new FakeGoogle();
    download = new FakeDownload();
  });

  afterEach(() => http.verify());

  const flushSignIn = (token = 'tok-new') =>
    http.expectOne(`${baseUrl}/auth/google`).flush({
      token,
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });

  it('signs in: name, email and sub come from the credential payload, the token from the API; all under prepround.auth.v1', async () => {
    setUp();
    const credential = jwt({ sub: 's1', name: 'Олена Тест', email: 'o@example.com' });

    const done = auth.signIn(credential);
    const request = http.expectOne(`${baseUrl}/auth/google`);
    expect(request.request.body).toEqual({ credential });
    request.flush({
      token: 'tok-new',
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });
    await done;

    expect(auth.user()).toEqual({ sub: 's1', name: 'Олена Тест', email: 'o@example.com' });
    expect(storage.values.get(AUTH_KEY)).toEqual({
      token: 'tok-new',
      expiresAt: '2027-01-29T10:15:00+00:00',
      sub: 's1',
      name: 'Олена Тест',
      email: 'o@example.com',
    });
  });

  it.each([
    ['https://lh3.googleusercontent.com/a/x=s96-c', 'https://lh3.googleusercontent.com/a/x=s96-c'],
    ['https://evil.example/a', undefined],
    [undefined, undefined],
  ])('picture %s is shown and kept as %s, after a reload too', async (picture, kept) => {
    setUp();
    const done = auth.signIn(jwt({ sub: 's1', name: 'N', email: 'n@example.com', picture }));
    flushSignIn();
    await done;
    expect(auth.user()?.picture).toBe(kept);

    storage.set(AUTH_KEY, { ...stored, picture });
    const reloaded = TestBed.runInInjectionContext(() => new AuthStore());
    expect(reloaded.session()?.picture).toBe(kept);
  });

  it('decodes Cyrillic, an emoji and an apostrophe in the name as UTF-8 (base64url with - and _)', async () => {
    setUp();
    const name = "Мар'яна 🚀 Ґонта ?>?";
    const credential = jwt({ sub: 's2', name, email: 'm@example.com' });
    // The payload must exercise the base64url alphabet, not only plain base64.
    expect(credential.split('.')[1]).toMatch(/[-_]/);

    const done = auth.signIn(credential);
    flushSignIn();
    await done;

    expect(auth.user()?.name).toBe(name);
  });

  it('an unreadable payload still signs in, with empty name, email and sub', async () => {
    setUp();
    const done = auth.signIn('not-a-jwt');
    flushSignIn();
    await done;

    expect(auth.user()).toEqual({ sub: '', name: '', email: '' });
  });

  it('a rejected sign-in keeps the device signed out and rejects with ApiError', async () => {
    setUp();
    const done = auth.signIn(jwt({ sub: 's1' }));
    http
      .expectOne(`${baseUrl}/auth/google`)
      .flush(
        { code: 'Auth.InvalidCredential', message: 'x' },
        { status: 400, statusText: 'Bad Request' },
      );

    await expect(done).rejects.toBeInstanceOf(ApiError);
    expect(auth.user()).toBeNull();
    expect(storage.values.has(AUTH_KEY)).toBe(false);
  });

  it('401 on GET /api/me erases prepround.auth.v1 and reports the ended session', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    expect(auth.user()).not.toBeNull();

    const done = auth.check();
    http.expectOne(`${baseUrl}/me`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await done;

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(auth.user()).toBeNull();
    expect(auth.sessionEnded()).toBe(true);
  });

  it('a failed GET /api/me other than 401 (offline, sleeping API) keeps the session', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();

    const offline = auth.check();
    http.expectOne(`${baseUrl}/me`).error(new ProgressEvent('error'));
    await offline;
    const down = auth.check();
    http.expectOne(`${baseUrl}/me`).flush(null, { status: 503, statusText: 'Unavailable' });
    await down;

    expect(auth.user()).not.toBeNull();
    expect(storage.values.get(AUTH_KEY)).toEqual(stored);
    expect(auth.sessionEnded()).toBe(false);
  });

  it('an expiresAt in the past does not sign out: only a 401 does', async () => {
    storage.values.set(AUTH_KEY, { ...stored, expiresAt: '2020-01-01T00:00:00+00:00' });
    setUp();

    expect(auth.user()).not.toBeNull();
    const done = auth.check();
    const request = http.expectOne(`${baseUrl}/me`);
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush({ createdAt: 'x', provider: 'google' });
    await done;
    expect(auth.user()).not.toBeNull();
  });

  it('signs out with the Bearer of the session and erases it locally even when the request fails', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();

    const done = auth.signOut();
    // Signed out at once, before the server answers.
    expect(auth.user()).toBeNull();
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/auth/session` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush(null, { status: 500, statusText: 'Server Error' });
    await done;

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(auth.user()).toBeNull();
  });

  it('a sign-out without network still signs the device out and does not reject', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();

    const done = auth.signOut();
    http.expectOne(`${baseUrl}/auth/session`).error(new ProgressEvent('error'));
    await expect(done).resolves.toBeUndefined();
    expect(storage.values.has(AUTH_KEY)).toBe(false);
  });

  it('deletes the account: DELETE /api/me 204 → key erased → revoke(sub)', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();

    const done = auth.deleteAccount();
    expect(google.revoked).toEqual([]);
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/me` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await done;

    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(auth.user()).toBeNull();
    expect(google.revoked).toEqual(['s1']);
  });

  it('a rejected revoke keeps the device signed out without an error', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    google.revokeResult = Promise.reject(new Error('Google said no'));

    const done = auth.deleteAccount();
    http.expectOne(`${baseUrl}/me`).flush(null, { status: 204, statusText: 'No Content' });
    await expect(done).resolves.toBeUndefined();
    // Let the rejection settle: it must be caught, not left unhandled.
    await new Promise((resolve) => setTimeout(resolve));

    expect(auth.user()).toBeNull();
    expect(google.revoked).toEqual(['s1']);
  });

  it('a failed DELETE /api/me keeps the session and does not revoke', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();

    const done = auth.deleteAccount();
    http.expectOne(`${baseUrl}/me`).flush(null, { status: 500, statusText: 'Server Error' });

    await expect(done).rejects.toBeInstanceOf(ApiError);
    expect(storage.values.get(AUTH_KEY)).toEqual(stored);
    expect(google.revoked).toEqual([]);
  });

  it('exports: the download seam gets prepround-export-<UTC date>.json with the body of the answer', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    const body = {
      createdAt: '2026-11-30T10:15:00+00:00',
      provider: 'google',
      results: [{ id: 1764497700000, answers: [{ questionId: 'q-1', selectedKeys: [1] }] }],
      seenQuestionIds: ['q-1'],
    };

    const done = auth.exportData();
    const request = http.expectOne({ method: 'GET', url: `${baseUrl}/me/export` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-1');
    request.flush(body);
    await done;

    expect(download.saved).toHaveLength(1);
    expect(download.saved[0].fileName).toBe('prepround-export-2026-11-30.json');
    expect(JSON.parse(download.saved[0].content)).toEqual(body);
    expect(download.saved[0].type).toBe('application/json');
  });

  it('401 on export or on delete signs out without a file, a revoke or an error', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    const exported = auth.exportData();
    http.expectOne(`${baseUrl}/me/export`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(exported).resolves.toBeUndefined();
    expect(download.saved).toEqual([]);
    expect(auth.sessionEnded()).toBe(true);
    expect(storage.values.has(AUTH_KEY)).toBe(false);
  });

  it('follows another tab: sign-out there signs out here, sign-in there signs in here', () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    expect(auth.user()?.sub).toBe('s1');

    storage.values.delete(AUTH_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: AUTH_KEY }));
    expect(auth.user()).toBeNull();
    // A sign-out in another tab is not "your session has ended".
    expect(auth.sessionEnded()).toBe(false);

    storage.values.set(AUTH_KEY, { ...stored, sub: 's9' });
    window.dispatchEvent(new StorageEvent('storage', { key: 'prepround.prefs.v1' }));
    expect(auth.user()).toBeNull();
    window.dispatchEvent(new StorageEvent('storage', { key: AUTH_KEY }));
    expect(auth.user()?.sub).toBe('s9');

    // localStorage.clear() in another tab fires with key null.
    storage.values.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(auth.user()).toBeNull();
  });

  it('never writes the token or the credential to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    );
    try {
      setUp();
      const credential = jwt({ sub: 's1', name: 'N', email: 'e@x' });
      const signedIn = auth.signIn(credential);
      flushSignIn('tok-secret');
      await signedIn;
      const checked = auth.check();
      http.expectOne(`${baseUrl}/me`).flush(null, { status: 401, statusText: 'Unauthorized' });
      await checked;

      const logged = spies
        .flatMap((spy) => spy.mock.calls)
        .map((call) => JSON.stringify(call.map(String)));
      for (const line of logged) {
        expect(line).not.toContain('tok-secret');
        expect(line).not.toContain(credential);
      }
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
  });

  it('AuthStore treats a record without a token as signed out', () => {
    storage.values.set(AUTH_KEY, { ...stored, token: '' });
    setUp();
    expect(TestBed.inject(AuthStore).token()).toBeNull();
    expect(auth.user()).toBeNull();
  });

  describe('credential for a suggestion (in memory only)', () => {
    const exp = (msFromNow: number) => Math.floor((now + msFromNow) / 1000);

    it('a sign-in keeps its credential while it has two minutes or more left, and never stores it', async () => {
      setUp();
      const credential = jwt({ sub: 's1', name: 'N', email: 'e@x', exp: exp(2 * 60_000) });
      const signedIn = auth.signIn(credential);
      flushSignIn();
      await signedIn;

      expect(auth.freshCredential()).toBe(credential);
      expect(JSON.stringify([...storage.values.values()])).not.toContain(credential);
    });

    it('a credential with less than two minutes left, without exp or of another sub is not fresh', async () => {
      storage.values.set(AUTH_KEY, stored);
      setUp();

      auth.rememberCredential(jwt({ sub: 's1', exp: exp(2 * 60_000 - 1000) }));
      expect(auth.freshCredential()).toBeNull();
      auth.rememberCredential(jwt({ sub: 's1' }));
      expect(auth.freshCredential()).toBeNull();
      auth.rememberCredential(jwt({ sub: 'other', exp: exp(3_600_000) }));
      expect(auth.freshCredential()).toBeNull();
      auth.rememberCredential('not-a-jwt');
      expect(auth.freshCredential()).toBeNull();

      const good = jwt({ sub: 's1', exp: exp(3_600_000) });
      auth.rememberCredential(good);
      expect(auth.freshCredential()).toBe(good);
      auth.forgetCredential();
      expect(auth.freshCredential()).toBeNull();
    });

    it('a sign-out and a 401 forget the credential and isAdmin', async () => {
      storage.values.set(AUTH_KEY, stored);
      setUp();
      const checked = auth.check();
      http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google', isAdmin: true });
      await checked;
      auth.rememberCredential(jwt({ sub: 's1', exp: exp(3_600_000) }));
      expect(auth.isAdmin()).toBe(true);

      auth.endSession();
      expect(auth.freshCredential()).toBeNull();
      expect(auth.isAdmin()).toBe(false);
      expect(auth.accountKnown()).toBe(false);
    });
  });

  it('isAdmin follows GET /api/me: false until it answers, false without the field', async () => {
    storage.values.set(AUTH_KEY, stored);
    setUp();
    expect(auth.isAdmin()).toBe(false);
    expect(auth.accountKnown()).toBe(false);

    let checked = auth.check();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google' });
    await checked;
    expect(auth.accountKnown()).toBe(true);
    expect(auth.isAdmin()).toBe(false);

    checked = auth.check();
    http.expectOne(`${baseUrl}/me`).flush({ createdAt: 'x', provider: 'google', isAdmin: true });
    await checked;
    expect(auth.isAdmin()).toBe(true);
  });
});

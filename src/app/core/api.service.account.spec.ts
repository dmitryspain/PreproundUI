import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { en } from './i18n/messages/en';
import { uk } from './i18n/messages/uk';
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

const baseUrl = 'https://api.test/api';
const TOKEN = 'tok-123_ABC';
const session = {
  token: TOKEN,
  expiresAt: '2027-01-29T10:15:00+00:00',
  sub: 's1',
  name: 'Олена Тест',
  email: 'o@example.com',
};

function setUp(storage: MemoryStorage, language: 'uk' | 'en' = 'uk') {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: baseUrl },
      { provide: STORAGE, useValue: storage },
      { provide: BROWSER_LANGUAGES, useValue: [language] },
    ],
  });
  return {
    api: TestBed.inject(ApiService),
    http: TestBed.inject(HttpTestingController),
  };
}

/** PRP-053: Bearer goes only to the account endpoints (spec 5), read from `prepround.auth.v1`. */
describe('ApiService Bearer', () => {
  let storage: MemoryStorage;
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    storage = new MemoryStorage();
    storage.values.set(AUTH_KEY, session);
    ({ api, http } = setUp(storage));
  });

  afterEach(() => http.verify());

  const accountCalls: [string, string, (api: ApiService) => Observable<unknown>, object | null][] =
    [
      ['GET', `${baseUrl}/me`, (a) => a.me(), { createdAt: 'x', provider: 'google' }],
      ['GET', `${baseUrl}/me/export`, (a) => a.exportAccount(), { results: [] }],
      ['DELETE', `${baseUrl}/me`, (a) => a.deleteAccount(), null],
      ['DELETE', `${baseUrl}/auth/session`, (a) => a.signOut(), null],
    ];

  for (const [method, url, call, body] of accountCalls) {
    it(`${method} ${url.replace(baseUrl, '/api')} carries Authorization: Bearer <token>`, async () => {
      const result = firstValueFrom(call(api), { defaultValue: undefined });

      const request = http.expectOne({ method, url });
      expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
      request.flush(body, method === 'DELETE' ? { status: 204, statusText: 'No Content' } : {});
      await result;
    });
  }

  it('sends no Authorization to /api/me when signed out (the API answers 401 then)', () => {
    storage.values.delete(AUTH_KEY);
    TestBed.resetTestingModule();
    ({ api, http } = setUp(storage));

    api.me().subscribe({ error: () => undefined });
    const request = http.expectOne(`${baseUrl}/me`);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
  });

  it('a broken record under prepround.auth.v1 sends no junk Bearer', () => {
    storage.values.set(AUTH_KEY, { token: 42, name: 'x' });
    TestBed.resetTestingModule();
    ({ api, http } = setUp(storage));

    api.me().subscribe({ error: () => undefined });
    const request = http.expectOne(`${baseUrl}/me`);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush(null, { status: 401, statusText: 'Unauthorized' });
  });

  // PRP-054 changes PRP-053 here on purpose: signed in, POST /api/tests carries Bearer (spec 5.2), see below.
  it('GET /api/catalog, GET /api/health and POST /api/auth/google carry no Authorization while signed in', () => {
    api.getCatalog().subscribe({ error: () => undefined });
    api.health().subscribe();
    api.signInWithGoogle('cred').subscribe({ error: () => undefined });

    const requests = [
      http.expectOne(`${baseUrl}/catalog?lang=uk`),
      http.expectOne(`${baseUrl}/health`),
      http.expectOne(`${baseUrl}/auth/google`),
    ];
    for (const request of requests) {
      expect(request.request.headers.has('Authorization')).toBe(false);
      request.flush(null, { status: 500, statusText: 'Server Error' });
    }
  });

  it('POST /api/tests carries Bearer while signed in and none when signed out (spec 5.2, PRP-054)', () => {
    const testRequest = {
      fieldId: 'it',
      levelIds: ['l'],
      topics: [{ topicId: 't', count: 10 }],
      excludeQuestionIds: [],
    };
    api.createTest(testRequest).subscribe({ error: () => undefined });
    const signedIn = http.expectOne(`${baseUrl}/tests?lang=uk`);
    expect(signedIn.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    signedIn.flush({ questions: [] });

    storage.values.delete(AUTH_KEY);
    window.dispatchEvent(new StorageEvent('storage', { key: AUTH_KEY }));
    api.createTest(testRequest).subscribe({ error: () => undefined });
    const signedOut = http.expectOne(`${baseUrl}/tests?lang=uk`);
    expect(signedOut.request.headers.has('Authorization')).toBe(false);
    signedOut.flush({ questions: [] });
  });

  it('takes the token at the moment of the request: a session saved later is used by the next call', () => {
    storage.values.delete(AUTH_KEY);
    TestBed.resetTestingModule();
    ({ api, http } = setUp(storage));
    api.me().subscribe({ error: () => undefined });
    expect(http.expectOne(`${baseUrl}/me`).request.headers.has('Authorization')).toBe(false);

    // The other tab signed in: AuthStore follows the storage event.
    storage.values.set(AUTH_KEY, session);
    window.dispatchEvent(new StorageEvent('storage', { key: AUTH_KEY }));
    api.me().subscribe({ error: () => undefined });
    expect(http.expectOne(`${baseUrl}/me`).request.headers.get('Authorization')).toBe(
      `Bearer ${TOKEN}`,
    );
  });
});

describe('ApiService.signInWithGoogle and account models', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    ({ api, http } = setUp(new MemoryStorage()));
  });

  afterEach(() => http.verify());

  it('posts exactly {credential} to /api/auth/google and maps the spec 5.4 answer', async () => {
    const result = firstValueFrom(api.signInWithGoogle('header.payload.sig'));

    const request = http.expectOne({ method: 'POST', url: `${baseUrl}/auth/google` });
    expect(request.request.body).toEqual({ credential: 'header.payload.sig' });
    expect(Object.keys(request.request.body as object)).toEqual(['credential']);
    expect(request.request.params.keys()).toEqual([]);
    request.flush({
      token: 't',
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });

    expect(await result).toEqual({
      token: 't',
      expiresAt: '2027-01-29T10:15:00+00:00',
      createdAt: '2026-11-30T10:15:00+00:00',
    });
  });

  it('maps GET /api/me (spec 5.5)', async () => {
    const result = firstValueFrom(api.me());
    http
      .expectOne(`${baseUrl}/me`)
      .flush({ createdAt: '2026-11-30T10:15:00+00:00', provider: 'google', isAdmin: false });
    expect(await result).toEqual({
      createdAt: '2026-11-30T10:15:00+00:00',
      provider: 'google',
      isAdmin: false,
    });
  });

  it('keeps GET /api/me/export as the server sent it', async () => {
    const body = {
      createdAt: '2026-11-30T10:15:00+00:00',
      provider: 'google',
      results: [{ id: 1, extra: { nested: true } }],
      seenQuestionIds: ['q-1'],
    };
    const result = firstValueFrom(api.exportAccount());
    http.expectOne(`${baseUrl}/me/export`).flush(body);
    expect(await result).toEqual(body);
  });
});

/** The mapping table of PRP-053, item 3: one test per row, both languages. */
const badRequest = { status: 400, statusText: 'Bad Request' };
const SECRET = 'Повідомлення для розробника';
type Row = [string, (r: TestRequest) => void, keyof typeof uk, boolean];
const rows: Row[] = [
  [
    '400 Auth.CredentialRequired',
    (r) => r.flush({ code: 'Auth.CredentialRequired', message: SECRET }, badRequest),
    'errors.signInRejected',
    false,
  ],
  [
    '400 Auth.InvalidCredential',
    (r) => r.flush({ code: 'Auth.InvalidCredential', message: SECRET }, badRequest),
    'errors.signInRejected',
    false,
  ],
  [
    '400 ProblemDetails (no code)',
    (r) =>
      r.flush(
        {
          type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1',
          title: 'One or more validation errors occurred.',
          status: 400,
        },
        badRequest,
      ),
    'errors.requestRejected',
    false,
  ],
  [
    '401',
    (r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }),
    'errors.sessionEnded',
    true,
  ],
  [
    '429',
    (r) => r.flush(null, { status: 429, statusText: 'Too Many Requests' }),
    'errors.tooManyRequests',
    false,
  ],
  [
    '503 Auth.SignInDisabled',
    (r) =>
      r.flush(
        { code: 'Auth.SignInDisabled', message: SECRET },
        { status: 503, statusText: 'Service Unavailable' },
      ),
    'errors.signInDisabled',
    false,
  ],
  [
    '503 without the code',
    (r) => r.flush(null, { status: 503, statusText: 'Service Unavailable' }),
    'errors.server',
    false,
  ],
  [
    '500',
    (r) => r.flush(null, { status: 500, statusText: 'Server Error' }),
    'errors.server',
    false,
  ],
  ['status 0', (r) => r.error(new ProgressEvent('error')), 'errors.network', false],
];

for (const language of ['uk', 'en'] as const) {
  describe(`ApiService account errors in ${language}`, () => {
    const texts = language === 'uk' ? uk : en;
    let api: ApiService;
    let http: HttpTestingController;

    beforeEach(() => {
      ({ api, http } = setUp(new MemoryStorage(), language));
    });

    afterEach(() => http.verify());

    async function failure(result: Promise<unknown>): Promise<ApiError> {
      try {
        await result;
      } catch (error) {
        return error as ApiError;
      }
      throw new Error('expected the request to fail');
    }

    for (const [name, fail, key, unauthorized] of rows) {
      it(`POST /api/auth/google: ${name} → ${key}`, async () => {
        const result = firstValueFrom(api.signInWithGoogle('c'));
        fail(http.expectOne(`${baseUrl}/auth/google`));

        const error = await failure(result);
        expect(error).toBeInstanceOf(ApiError);
        expect(error.message).toBe(texts[key]);
        expect(error.message).not.toContain(SECRET);
        expect(error.unauthorized).toBe(unauthorized);
      });

      it(`GET /api/me: ${name} → ${key}`, async () => {
        const result = firstValueFrom(api.me());
        fail(http.expectOne(`${baseUrl}/me`));

        const error = await failure(result);
        expect(error.message).toBe(texts[key]);
        expect(error.unauthorized).toBe(unauthorized);
      });
    }

    it('401 on DELETE /api/auth/session, DELETE /api/me and GET /api/me/export is unauthorized too', async () => {
      const calls = [api.signOut(), api.deleteAccount(), api.exportAccount()];
      const urls = [`${baseUrl}/auth/session`, `${baseUrl}/me`, `${baseUrl}/me/export`];
      for (const [index, call] of calls.entries()) {
        const result = firstValueFrom(call as Observable<unknown>);
        http.expectOne(urls[index]).flush(null, { status: 401, statusText: 'Unauthorized' });
        expect((await failure(result)).unauthorized).toBe(true);
      }
    });

    it('a ProblemDetails 400 on POST /api/tests keeps the test-settings text (errors.rejected)', async () => {
      const result = firstValueFrom(
        api.createTest({
          fieldId: 'it',
          levelIds: ['l'],
          topics: [{ topicId: 't', count: 10 }],
          excludeQuestionIds: [],
        }),
      );
      http.expectOne(`${baseUrl}/tests?lang=${language}`).flush({ title: 'x' }, badRequest);
      expect((await failure(result)).message).toBe(texts['errors.rejected']);
    });
  });
}

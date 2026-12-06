import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { en } from './i18n/messages/en';
import { uk } from './i18n/messages/uk';
import { ApiError, SuggestionRequest } from './models';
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
const url = `${baseUrl}/suggestions`;
const TOKEN = 'tok-123_ABC';
const SECRET = 'Повідомлення для розробника';

const request: SuggestionRequest = {
  credential: 'google-id-token',
  topicId: 'sql',
  levelId: 'lvl-2',
  language: 'uk',
  text: 'Що повертає COUNT(*) для порожньої таблиці?',
  code: null,
  options: [
    { text: '0', isCorrect: true },
    { text: 'NULL', isCorrect: false },
    { text: 'Помилку', isCorrect: false },
    { text: '1', isCorrect: false },
  ],
  explanation: null,
  sourceUrl: 'https://www.postgresql.org/docs/18/functions-aggregate.html',
  consent: true,
};

function setUp(language: 'uk' | 'en' = 'uk') {
  const storage = new MemoryStorage();
  storage.values.set(AUTH_KEY, {
    token: TOKEN,
    expiresAt: '2027-01-29T10:15:00+00:00',
    sub: 's1',
    name: 'Тест',
    email: 'o@example.com',
  });
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: baseUrl },
      { provide: STORAGE, useValue: storage },
      { provide: BROWSER_LANGUAGES, useValue: [language] },
    ],
  });
  return { api: TestBed.inject(ApiService), http: TestBed.inject(HttpTestingController) };
}

async function failure(result: Promise<unknown>): Promise<ApiError> {
  try {
    await result;
  } catch (error) {
    return error as ApiError;
  }
  throw new Error('expected the request to fail');
}

/** PRP-074: `POST /api/suggestions` (spec 5.8) — body, Bearer, 201 and every class of failure (rule 25). */
describe('ApiService.submitSuggestion', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => ({ api, http } = setUp()));
  afterEach(() => http.verify());

  it('posts the spec 5.8 body with Bearer and maps 201 with createdAt in UTC', async () => {
    const result = firstValueFrom(api.submitSuggestion(request));
    const req = http.expectOne(url);

    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    // No email in the body: the server takes it from the credential only.
    expect(Object.keys(req.request.body).sort()).toEqual(
      [
        'code',
        'consent',
        'credential',
        'explanation',
        'language',
        'levelId',
        'options',
        'sourceUrl',
        'text',
        'topicId',
      ].sort(),
    );
    expect(req.request.body).toEqual(request);
    req.flush(
      { id: '0193a000-0000-7000-8000-000000000001', status: 'pending', createdAt: '2026-12-06T10:15:00+00:00' },
      { status: 201, statusText: 'Created' },
    );

    expect(await result).toEqual({
      id: '0193a000-0000-7000-8000-000000000001',
      status: 'pending',
      createdAt: '2026-12-06T10:15:00.000Z',
    });
  });

  it('does not add lang to the URL (the body carries the language)', () => {
    api.submitSuggestion(request).subscribe({ error: () => undefined });
    const req = http.expectOne(url);
    expect(req.request.urlWithParams).toBe(url);
    req.flush({ id: 'x', status: 'pending', createdAt: '2026-12-06T10:15:00+00:00' }, { status: 201, statusText: 'Created' });
  });
});

type Row = [string, (r: TestRequest) => void, keyof typeof uk, number, string | null, boolean];
const rows: Row[] = [
  [
    '400 {code,message}',
    (r) => r.flush({ code: 'Suggestions.TooManyPending', message: SECRET }, { status: 400, statusText: 'Bad Request' }),
    'errors.requestRejected',
    400,
    'Suggestions.TooManyPending',
    false,
  ],
  [
    '400 ProblemDetails',
    (r) =>
      r.flush(
        { type: 'https://tools.ietf.org/html/rfc9110#section-15.5.1', title: 'One or more validation errors occurred.', status: 400 },
        { status: 400, statusText: 'Bad Request' },
      ),
    'errors.requestRejected',
    400,
    null,
    false,
  ],
  ['401', (r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }), 'errors.sessionEnded', 401, null, true],
  ['413', (r) => r.flush(null, { status: 413, statusText: 'Payload Too Large' }), 'errors.server', 413, null, false],
  ['429', (r) => r.flush(null, { status: 429, statusText: 'Too Many Requests' }), 'errors.tooManyRequests', 429, null, false],
  [
    '503 Auth.SignInDisabled',
    (r) => r.flush({ code: 'Auth.SignInDisabled', message: SECRET }, { status: 503, statusText: 'Service Unavailable' }),
    'errors.signInDisabled',
    503,
    'Auth.SignInDisabled',
    false,
  ],
  ['500', (r) => r.flush(null, { status: 500, statusText: 'Server Error' }), 'errors.server', 500, null, false],
  ['status 0', (r) => r.error(new ProgressEvent('error')), 'errors.network', 0, null, false],
];

for (const language of ['uk', 'en'] as const) {
  describe(`ApiService.submitSuggestion errors in ${language}`, () => {
    const texts = language === 'uk' ? uk : en;
    let api: ApiService;
    let http: HttpTestingController;

    beforeEach(() => ({ api, http } = setUp(language)));
    afterEach(() => http.verify());

    for (const [name, fail, key, status, code, unauthorized] of rows) {
      it(`${name} → ApiError ${key}, code ${code}`, async () => {
        const result = firstValueFrom(api.submitSuggestion(request));
        fail(http.expectOne(url));

        const error = await failure(result);
        expect(error).toBeInstanceOf(ApiError);
        expect(error.message).toBe(texts[key]);
        expect(error.message).not.toContain(SECRET);
        expect(error.status).toBe(status);
        expect(error.code).toBe(code);
        expect(error.unauthorized).toBe(unauthorized);
      });
    }

    it('a 201 whose body is not JSON fails with ApiError, not a raw error', async () => {
      const result = firstValueFrom(api.submitSuggestion(request));
      http.expectOne(url).flush(null, { status: 201, statusText: 'Created' });

      const error = await failure(result);
      expect(error).toBeInstanceOf(ApiError);
    });
  });
}

/** `isAdmin` of `GET /api/me` (spec 5.5): only a JSON true counts. */
describe('ApiService.me isAdmin', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => ({ api, http } = setUp()));
  afterEach(() => http.verify());

  for (const [sent, expected] of [
    [true, true],
    [false, false],
    [undefined, false],
    ['true', false],
  ] as const) {
    it(`isAdmin ${JSON.stringify(sent)} → ${expected}`, async () => {
      const result = firstValueFrom(api.me());
      http.expectOne(`${baseUrl}/me`).flush({ createdAt: '2026-11-30T10:15:00+00:00', provider: 'google', isAdmin: sent });
      expect((await result).isAdmin).toBe(expected);
    });
  }
});

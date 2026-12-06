import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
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

const baseUrl = 'https://api.test/api';
const admin = `${baseUrl}/admin/suggestions`;
const TOKEN = 'tok-admin_123';
const ID = '0193a000-0000-7000-8000-000000000001';

function setUp() {
  const storage = new MemoryStorage();
  storage.values.set(AUTH_KEY, {
    token: TOKEN,
    expiresAt: '2027-01-29T10:15:00+00:00',
    sub: 's1',
    name: 'Адмін',
    email: 'a@example.com',
  });
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: API_BASE_URL, useValue: baseUrl },
      { provide: STORAGE, useValue: storage },
      { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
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

const suggestionDto = {
  id: ID,
  createdAt: '2026-12-06T10:15:00+00:00',
  status: 'approved',
  topicId: 'sql',
  levelId: 'lvl-2',
  language: 'uk',
  text: 'Що повертає COUNT(*)?',
  code: null,
  options: [
    { text: '0', isCorrect: true },
    { text: 'NULL', isCorrect: false },
  ],
  explanation: null,
  sourceUrl: null,
  rejectReason: null,
  reviewNote: null,
  publishedQuestionId: null,
  reviewedAt: '2026-12-06T11:00:00+00:00',
  publishedAt: null,
  mailPending: 'approved',
};

/** PRP-075: moderation methods of `ApiService` against spec 5.9. */
describe('ApiService admin suggestions', () => {
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => ({ api, http } = setUp()));
  afterEach(() => http.verify());

  it('adminSuggestions: GET with status=pending by default and Bearer, dates mapped to UTC Z', async () => {
    const result = firstValueFrom(api.adminSuggestions());
    const req = http.expectOne((r) => r.url === admin);

    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('status')).toBe('pending');
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    req.flush({ suggestions: [suggestionDto] });

    const [item] = await result;
    expect(item.id).toBe(ID);
    expect(item.status).toBe('approved');
    expect(item.mailPending).toBe('approved');
    expect(item.createdAt).toBe('2026-12-06T10:15:00.000Z');
    expect(item.reviewedAt).toBe('2026-12-06T11:00:00.000Z');
    expect(item.publishedAt).toBeNull();
    expect(item.options).toEqual(suggestionDto.options);
    expect('email' in item).toBe(false);
  });

  it('adminSuggestions: passes the requested status', async () => {
    const result = firstValueFrom(api.adminSuggestions('published'));
    const req = http.expectOne((r) => r.url === admin);
    expect(req.request.params.get('status')).toBe('published');
    req.flush({ suggestions: [] });
    expect(await result).toEqual([]);
  });

  it('adminSuggestions: 403 of a non-admin is an ApiError with status 403, not a sign-out', async () => {
    const result = firstValueFrom(api.adminSuggestions());
    http.expectOne((r) => r.url === admin).flush(null, { status: 403, statusText: 'Forbidden' });

    const error = await failure(result);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
    expect(error.unauthorized).toBe(false);
    expect(error.code).toBeNull();
  });

  it('adminSuggestions: 400 {code} keeps the code', async () => {
    const result = firstValueFrom(api.adminSuggestions());
    http
      .expectOne((r) => r.url === admin)
      .flush({ code: 'Suggestions.InvalidStatus', message: 'x' }, { status: 400, statusText: 'Bad Request' });

    expect((await failure(result)).code).toBe('Suggestions.InvalidStatus');
  });

  it('approveSuggestion: POST {id}/approve with Bearer and maps {status, mailSent}', async () => {
    const result = firstValueFrom(api.approveSuggestion(ID));
    const req = http.expectOne(`${admin}/${ID}/approve`);

    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    req.flush({ status: 'approved', mailSent: false });

    expect(await result).toEqual({ status: 'approved', mailSent: false });
  });

  it('rejectSuggestion: body is {reason} without a note and {reason, note} with one', async () => {
    const without = firstValueFrom(api.rejectSuggestion(ID, 'off-topic'));
    const first = http.expectOne(`${admin}/${ID}/reject`);
    expect(first.request.method).toBe('POST');
    expect(first.request.body).toEqual({ reason: 'off-topic' });
    expect(first.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    first.flush({ status: 'rejected', mailSent: true });
    expect(await without).toEqual({ status: 'rejected', mailSent: true });

    const withNote = firstValueFrom(api.rejectSuggestion(ID, 'other', 'Дякуємо'));
    const second = http.expectOne(`${admin}/${ID}/reject`);
    expect(second.request.body).toEqual({ reason: 'other', note: 'Дякуємо' });
    second.flush({ status: 'rejected', mailSent: true });
    await withNote;
  });

  it('publishSuggestion: body {questionId}; 400 QuestionNotPublished keeps the code', async () => {
    const result = firstValueFrom(api.publishSuggestion(ID, 'sql-125'));
    const req = http.expectOne(`${admin}/${ID}/publish`);
    expect(req.request.body).toEqual({ questionId: 'sql-125' });
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    req.flush({ code: 'Suggestions.QuestionNotPublished', message: 'x' }, { status: 400, statusText: 'Bad Request' });

    const error = await failure(result);
    expect(error.status).toBe(400);
    expect(error.code).toBe('Suggestions.QuestionNotPublished');
  });

  it('notifySuggestion: 404 NotFound keeps status and code', async () => {
    const result = firstValueFrom(api.notifySuggestion(ID));
    const req = http.expectOne(`${admin}/${ID}/notify`);
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    req.flush({ code: 'Suggestions.NotFound', message: 'x' }, { status: 404, statusText: 'Not Found' });

    const error = await failure(result);
    expect(error.status).toBe(404);
    expect(error.code).toBe('Suggestions.NotFound');
    expect(error.unauthorized).toBe(false);
  });

  it('a 401 on a moderation action marks the error unauthorized', async () => {
    const result = firstValueFrom(api.approveSuggestion(ID));
    http.expectOne(`${admin}/${ID}/approve`).flush(null, { status: 401, statusText: 'Unauthorized' });

    const error = await failure(result);
    expect(error.unauthorized).toBe(true);
  });

  it('the id is URL-encoded into the path', async () => {
    const result = firstValueFrom(api.notifySuggestion('a/b'));
    http.expectOne(`${admin}/a%2Fb/notify`).flush({ status: 'approved', mailSent: true });
    await result;
  });
});

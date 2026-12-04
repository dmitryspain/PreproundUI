import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { ApiError, HistoryEntry, SaveOutcome } from './models';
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
const TOKEN = 'tok-54';
const session = { token: TOKEN, expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e@x' };

/** A result as the server writes it (spec 5.6): dates with `+00:00`. */
const serverResult = {
  id: 1764497700000,
  finishedAt: '2026-11-30T10:15:00+00:00',
  setup: { fieldId: 'it', levelIds: ['l1'], topics: [{ topicId: 'sql', count: 5 }], timerEnabled: true },
  correct: 3,
  total: 5,
  percent: 60,
  elapsedMs: 241000,
  topics: [{ topicId: 'sql', correct: 3, total: 5 }],
};

const localEntry: HistoryEntry = {
  id: 1764497700000,
  finishedAt: '2026-11-30T10:15:00.000Z',
  setup: { fieldId: 'it', levelIds: ['l1'], topics: [{ topicId: 'sql', count: 5 }], timerEnabled: true },
  correct: 3,
  total: 5,
  percent: 60,
  elapsedMs: 241000,
  topics: [{ topicId: 'sql', correct: 3, total: 5 }],
  answers: [
    { questionId: 'sql-004', selectedKeys: [1] },
    { questionId: 'sql-005', selectedKeys: [] },
  ],
};

/** PRP-054: client of spec 5.6. */
describe('ApiService account history (spec 5.6)', () => {
  let storage: MemoryStorage;
  let api: ApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    storage = new MemoryStorage();
    storage.values.set(AUTH_KEY, session);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['en'] },
      ],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('GET /api/me/results: Bearer, no lang, finishedAt "+00:00" becomes "…000Z"', async () => {
    const result = firstValueFrom(api.getAccountResults());

    const request = http.expectOne({ method: 'GET', url: `${baseUrl}/me/results` });
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(request.request.params.keys()).toEqual([]);
    request.flush({ results: [serverResult, { ...serverResult, id: 2, finishedAt: '2026-11-30T12:15:00+02:00' }] });

    const entries = await result;
    expect(entries[0].finishedAt).toBe('2026-11-30T10:15:00.000Z');
    expect(entries[1].finishedAt).toBe('2026-11-30T10:15:00.000Z');
    // PRP-069: an older API without setup.stackId reads as null.
    expect(entries[0]).toEqual({
      ...serverResult,
      setup: { ...serverResult.setup, stackId: null },
      finishedAt: '2026-11-30T10:15:00.000Z',
    });
    expect('answers' in entries[0]).toBe(false);
  });

  it('GET /api/me/results/{id}: Bearer, finishedAt normalized, answers kept', async () => {
    const result = firstValueFrom(api.getAccountResult(1764497700000));

    const request = http.expectOne({ method: 'GET', url: `${baseUrl}/me/results/1764497700000` });
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    request.flush({ ...serverResult, answers: localEntry.answers });

    expect(await result).toEqual({ ...localEntry, setup: { ...localEntry.setup, stackId: null } });
  });

  it('GET /api/me/results/{id}: 404 (with code or without body) → null, not an error', async () => {
    const withCode = firstValueFrom(api.getAccountResult(7));
    http
      .expectOne(`${baseUrl}/me/results/7`)
      .flush({ code: 'Results.NotFound', message: 'x' }, { status: 404, statusText: 'Not Found' });
    expect(await withCode).toBeNull();

    const bare = firstValueFrom(api.getAccountResult(8));
    http.expectOne(`${baseUrl}/me/results/8`).flush(null, { status: 404, statusText: 'Not Found' });
    expect(await bare).toBeNull();
  });

  it('GET /api/me/results/{id}: 401 and status 0 reject with ApiError', async () => {
    const unauthorized = firstValueFrom(api.getAccountResult(7));
    http.expectOne(`${baseUrl}/me/results/7`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(unauthorized).rejects.toMatchObject({ unauthorized: true });

    const offline = firstValueFrom(api.getAccountResult(7));
    http.expectOne(`${baseUrl}/me/results/7`).error(new ProgressEvent('error'));
    await expect(offline).rejects.toBeInstanceOf(ApiError);
  });

  it('POST /api/me/results: one record, Bearer, no correct/total/percent/topics in the body', async () => {
    const result = firstValueFrom(api.saveResult(localEntry));

    const request = http.expectOne({ method: 'POST', url: `${baseUrl}/me/results` });
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    const body = request.request.body as { results: Record<string, unknown>[] };
    expect(Object.keys(body)).toEqual(['results']);
    expect(body.results).toHaveLength(1);
    for (const key of ['correct', 'total', 'percent', 'topics']) {
      expect(body.results[0]).not.toHaveProperty(key);
    }
    expect(JSON.stringify(body)).not.toMatch(/"(correct|total|percent)"/);
    expect(body.results[0]).toEqual({
      id: localEntry.id,
      finishedAt: localEntry.finishedAt,
      setup: { ...localEntry.setup, stackId: null },
      elapsedMs: localEntry.elapsedMs,
      answers: localEntry.answers,
    });
    request.flush({ saved: 1, skipped: 0 });
    expect(await result).toBe('saved');
  });

  it('PRP-069: setup.stackId is read from GET (list and by id) and written into the POST body', async () => {
    const list = firstValueFrom(api.getAccountResults());
    http.expectOne(`${baseUrl}/me/results`).flush({
      results: [
        { ...serverResult, setup: { ...serverResult.setup, stackId: 'dotnet' } },
        { ...serverResult, id: 2, setup: { ...serverResult.setup, stackId: null } },
      ],
    });
    expect((await list).map((entry) => entry.setup.stackId)).toEqual(['dotnet', null]);

    const one = firstValueFrom(api.getAccountResult(1764497700000));
    http
      .expectOne(`${baseUrl}/me/results/1764497700000`)
      .flush({ ...serverResult, setup: { ...serverResult.setup, stackId: 'dotnet' }, answers: localEntry.answers });
    expect((await one)?.setup.stackId).toBe('dotnet');

    const saved = firstValueFrom(api.saveResult({ ...localEntry, setup: { ...localEntry.setup, stackId: 'dotnet' } }));
    const request = http.expectOne({ method: 'POST', url: `${baseUrl}/me/results` });
    const body = request.request.body as { results: { setup: Record<string, unknown> }[] };
    expect(body.results[0].setup).toEqual({ ...localEntry.setup, stackId: 'dotnet' });
    request.flush({ saved: 1, skipped: 0 });
    expect(await saved).toBe('saved');
  });

  it('PRP-069: an empty or non-string stackId of a stored entry goes to the server as null (no 400 for the batch)', async () => {
    for (const stackId of ['', 42 as unknown as string, undefined]) {
      const saved = firstValueFrom(api.saveResult({ ...localEntry, setup: { ...localEntry.setup, stackId } }));
      const request = http.expectOne({ method: 'POST', url: `${baseUrl}/me/results` });
      const body = request.request.body as { results: { setup: Record<string, unknown> }[] };
      expect(body.results[0].setup['stackId']).toBeNull();
      request.flush({ saved: 1, skipped: 0 });
      await saved;
    }
  });

  const outcomes: [string, (r: ReturnType<HttpTestingController['expectOne']>) => void, SaveOutcome][] = [
    ['200 saved', (r) => r.flush({ saved: 1, skipped: 0 }), 'saved'],
    ['200 skipped', (r) => r.flush({ saved: 0, skipped: 1 }), 'saved'],
    [
      '400 Results.InvalidFinishedAt',
      (r) => r.flush({ code: 'Results.InvalidFinishedAt', message: 'x' }, { status: 400, statusText: 'Bad Request' }),
      'rejected',
    ],
    ['401', (r) => r.flush(null, { status: 401, statusText: 'Unauthorized' }), 'unauthorized'],
    ['status 0', (r) => r.error(new ProgressEvent('error')), 'retry'],
    ['429', (r) => r.flush(null, { status: 429, statusText: 'Too Many Requests' }), 'retry'],
    ['500', (r) => r.flush(null, { status: 500, statusText: 'Server Error' }), 'retry'],
    ['503', (r) => r.flush(null, { status: 503, statusText: 'Service Unavailable' }), 'retry'],
  ];

  for (const [name, answer, expected] of outcomes) {
    it(`POST /api/me/results: ${name} → ${expected}, never an error`, async () => {
      const result = firstValueFrom(api.saveResult(localEntry));
      answer(http.expectOne(`${baseUrl}/me/results`));
      expect(await result).toBe(expected);
    });
  }

  it('DELETE /api/me/results carries Bearer; 401 rejects as unauthorized', async () => {
    const ok = firstValueFrom(api.clearAccountHistory(), { defaultValue: undefined });
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/me/results` });
    expect(request.request.headers.get('Authorization')).toBe(`Bearer ${TOKEN}`);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await ok;

    const unauthorized = firstValueFrom(api.clearAccountHistory(), { defaultValue: undefined });
    http.expectOne(`${baseUrl}/me/results`).flush(null, { status: 401, statusText: 'Unauthorized' });
    await expect(unauthorized).rejects.toMatchObject({ unauthorized: true });
  });
});

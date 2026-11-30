import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AccountEntryLoad, AccountHistoryService, AccountListLoad } from './account-history.service';
import { AUTH_KEY, AuthStore } from './auth.store';
import { CLOCK } from './clock';
import { API_BASE_URL, SLOW_CATALOG_HINT_MS } from './config';
import { HISTORY_KEY } from './history.store';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { Field, HistoryEntry, TestSetup } from './models';
import { OUTBOX_KEY, OutboxItem } from './outbox.store';
import { SEEN_KEY } from './seen.store';
import { AppStorage, STORAGE } from './storage';
import { TestSessionService } from './test-session.service';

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

const baseUrl = 'https://api.test/api';
const session = { token: 'tok-54', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e@x' };
const T0 = Date.UTC(2026, 10, 30, 10, 0, 0);

const FIELD: Field = { id: 'it', title: 'IT', levels: [], directions: [], topics: [] };
const SETUP: TestSetup = {
  fieldId: 'it',
  levelIds: ['l1'],
  total: 3,
  topics: [
    { topicId: 'a', max: 5, count: 2 },
    { topicId: 'b', max: 5, count: 1 },
  ],
  timerEnabled: false,
};
const option = (key: number, isCorrect: boolean) => ({ key, text: `o${key}`, isCorrect });
const QUESTIONS = [
  { id: 'q1', topicId: 'a', levelId: 'l1', type: 'single', text: 't', code: null, explanation: 'e', options: [option(0, true), option(1, false)] },
  { id: 'q2', topicId: 'b', levelId: 'l1', type: 'single', text: 't', code: null, explanation: 'e', options: [option(0, false), option(1, true)] },
  { id: 'q3', topicId: 'a', levelId: 'l1', type: 'single', text: 't', code: null, explanation: 'e', options: [option(0, true), option(1, false)] },
];

function entry(id: number, questionIds: string[] = ['x1']): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: { fieldId: 'it', levelIds: ['l1'], topics: [{ topicId: 'x', count: questionIds.length }], timerEnabled: false },
    correct: 1,
    total: questionIds.length,
    percent: 50,
    elapsedMs: 1000,
    topics: [{ topicId: 'x', correct: 1, total: questionIds.length }],
    answers: questionIds.map((questionId) => ({ questionId, selectedKeys: [0] })),
  };
}

function item(id: number, questionIds: string[]): OutboxItem {
  return { entry: entry(id, questionIds), questions: questionIds.map((qid) => ({ id: qid, topicId: 'x' })) };
}

const ok = { saved: 1, skipped: 0 };
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('AccountHistoryService and the outbox (PRP-054)', () => {
  let storage: MemoryStorage;
  let http: HttpTestingController;
  let now: number;
  let visibility: DocumentVisibilityState;

  function setUp(): AccountHistoryService {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', children: [] },
          { path: 'result', children: [] },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: CLOCK, useValue: { now: () => now, ticks: new Subject<void>() } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(AccountHistoryService);
    // The effect of the shell: "the app starts".
    TestBed.tick();
    return service;
  }

  const outbox = () => (storage.values.get(OUTBOX_KEY) as OutboxItem[] | undefined) ?? [];
  const posts = () => http.match({ method: 'POST', url: `${baseUrl}/me/results` });
  const show = () => document.dispatchEvent(new Event('visibilitychange'));

  async function startTest(): Promise<string[]> {
    const tests = TestBed.inject(TestSessionService);
    const started = tests.start(SETUP, FIELD);
    const request = http.expectOne({ method: 'POST', url: `${baseUrl}/tests?lang=uk` });
    const sent = request.request.body as { excludeQuestionIds: string[] };
    const bearer = request.request.headers.get('Authorization');
    request.flush({ questions: QUESTIONS });
    await started;
    return [bearer ?? '', ...sent.excludeQuestionIds];
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    now = T0;
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
  });

  afterEach(() => {
    http.verify();
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  it('finish in the account: status 0 keeps it in the outbox, history.v1 and seen.v1 untouched; visible → one POST → 200 → outbox empty', async () => {
    const device = [entry(T0 - 5000)];
    storage.values.set(AUTH_KEY, session);
    storage.values.set(HISTORY_KEY, device);
    storage.values.set(SEEN_KEY, { x: ['x1'] });
    setUp();
    http.expectNone(`${baseUrl}/me/results`);

    const [bearer, ...excluded] = await startTest();
    expect(bearer).toBe('Bearer tok-54');
    // The outbox is empty: the server knows the rest (ADR 007, section 5).
    expect(excluded).toEqual([]);

    now = T0 + 30_000;
    await TestBed.inject(TestSessionService).finish({ q1: [0], q2: [0] });
    const first = posts();
    expect(first).toHaveLength(1);
    first[0].error(new ProgressEvent('error'));
    await settle();

    expect(outbox().map((kept) => kept.entry.id)).toEqual([T0 + 30_000]);
    expect(outbox()[0].questions).toEqual([
      { id: 'q1', topicId: 'a' },
      { id: 'q2', topicId: 'b' },
      { id: 'q3', topicId: 'a' },
    ]);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
    expect(storage.values.get(SEEN_KEY)).toEqual({ x: ['x1'] });
    expect(TestBed.inject(TestSessionService).saveFailed()).toBe(false);

    // The next test excludes only what still waits in the outbox, and still carries Bearer.
    const [bearer2, ...excluded2] = await startTest();
    expect(bearer2).toBe('Bearer tok-54');
    expect([...excluded2].sort()).toEqual(['q1', 'q2', 'q3']);

    // Hidden: nothing is sent.
    visibility = 'hidden';
    show();
    expect(posts()).toHaveLength(0);

    // Two triggers that meet make one pass.
    visibility = 'visible';
    show();
    show();
    const retried = posts();
    expect(retried).toHaveLength(1);
    expect((retried[0].request.body as { results: { id: number }[] }).results[0].id).toBe(T0 + 30_000);
    retried[0].flush(ok);
    await settle();

    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
    show();
    expect(posts()).toHaveLength(0);
  });

  it('without sign-in: POST /api/tests has no Bearer, excludes SeenStore ids; finish writes history.v1 and seen.v1, no outbox, no POST', async () => {
    storage.values.set(SEEN_KEY, { a: ['a9'], other: ['o1'] });
    setUp();

    const [bearer, ...excluded] = await startTest();
    expect(bearer).toBe('');
    expect(excluded).toEqual(['a9']);

    await TestBed.inject(TestSessionService).finish({ q1: [0] });
    expect((storage.values.get(HISTORY_KEY) as HistoryEntry[]).map((kept) => kept.id)).toEqual([T0]);
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    show();
    http.expectNone(`${baseUrl}/me/results`);
  });

  it('the app starts with 2 waiting: oldest first, one request at a time, the next only after the answer', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 - 2000, ['x1']), item(T0 - 1000, ['x2'])]);
    setUp();

    let pending = posts();
    expect(pending).toHaveLength(1);
    expect((pending[0].request.body as { results: { id: number }[] }).results.map((r) => r.id)).toEqual([T0 - 2000]);
    expect(pending[0].request.headers.get('Authorization')).toBe('Bearer tok-54');
    show();
    expect(posts()).toHaveLength(0);
    pending[0].flush({ saved: 0, skipped: 1 });
    await settle();

    pending = posts();
    expect(pending).toHaveLength(1);
    expect((pending[0].request.body as { results: { id: number }[] }).results[0].id).toBe(T0 - 1000);
    pending[0].flush(ok);
    await settle();
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
  });

  it('a test finished while a POST is in flight waits its turn and is not lost', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 - 2000, ['x1'])]);
    setUp();
    const inFlight = posts();
    expect(inFlight).toHaveLength(1);

    await startTest();
    now = T0 + 1000;
    await TestBed.inject(TestSessionService).finish({});
    expect(posts()).toHaveLength(0);

    inFlight[0].flush(ok);
    await settle();
    const next = posts();
    expect(next).toHaveLength(1);
    expect((next[0].request.body as { results: { id: number }[] }).results[0].id).toBe(T0 + 1000);
    next[0].flush(ok);
    await settle();
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
  });

  it('400 on an entry: it goes to history.v1 and seen.v1, leaves the outbox, and is never sent again', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 - 1000, ['x1', 'x2'])]);
    setUp();

    posts()[0].flush(
      { code: 'Results.InvalidFinishedAt', message: 'x' },
      { status: 400, statusText: 'Bad Request' },
    );
    await settle();

    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect((storage.values.get(HISTORY_KEY) as HistoryEntry[]).map((kept) => kept.id)).toEqual([T0 - 1000]);
    expect(storage.values.get(SEEN_KEY)).toEqual({ x: ['x1', 'x2'] });
    expect(TestBed.inject(AuthStore).session()).not.toBeNull();
    show();
    http.expectNone(`${baseUrl}/me/results`);
  });

  it('401 while sending: signed out, every waiting entry is in history.v1 and seen.v1, the outbox is empty', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 - 2000, ['x1']), item(T0 - 1000, ['x2'])]);
    setUp();

    posts()[0].flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();
    TestBed.tick();

    expect(TestBed.inject(AuthStore).session()).toBeNull();
    expect(storage.values.has(AUTH_KEY)).toBe(false);
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect((storage.values.get(HISTORY_KEY) as HistoryEntry[]).map((kept) => kept.id).sort()).toEqual([
      T0 - 2000,
      T0 - 1000,
    ]);
    expect(storage.values.get(SEEN_KEY)).toEqual({ x: ['x1', 'x2'] });
    show();
    http.expectNone(`${baseUrl}/me/results`);
  });

  for (const [name, status] of [
    ['429', 429],
    ['500', 500],
    ['503', 503],
  ] as const) {
    it(`${name} keeps the entry for the next trigger`, async () => {
      storage.values.set(AUTH_KEY, session);
      storage.values.set(OUTBOX_KEY, [item(T0 - 1000, ['x1'])]);
      setUp();

      posts()[0].flush(null, { status, statusText: 'x' });
      await settle();
      expect(outbox()).toHaveLength(1);
      expect(storage.values.has(HISTORY_KEY)).toBe(false);

      show();
      posts()[0].flush(ok);
      await settle();
      expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    });
  }

  it('a broken outbox (not a list) does not break the start, sends nothing, and the next finish still works', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, { not: 'a list' });
    expect(() => setUp()).not.toThrow();
    http.expectNone(`${baseUrl}/me/results`);

    const [, ...excluded] = await startTest();
    expect(excluded).toEqual([]);
    await TestBed.inject(TestSessionService).finish({});
    const sent = posts();
    expect(sent).toHaveLength(1);
    sent[0].flush(ok);
    await settle();
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
  });

  it('broken items in the outbox are skipped; the whole ones are sent', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [
      null,
      42,
      { entry: { id: 'x' }, questions: [] },
      { entry: entry(T0 - 1000, ['x1']) },
      item(T0 - 500, ['x2']),
    ]);
    setUp();

    const sent = posts();
    expect(sent).toHaveLength(1);
    expect((sent[0].request.body as { results: { id: number }[] }).results[0].id).toBe(T0 - 500);
    sent[0].flush(ok);
    await settle();
  });

  it('signed out at start with a leftover outbox: it goes to the device, nothing is sent', () => {
    storage.values.set(OUTBOX_KEY, [item(T0 - 1000, ['x1'])]);
    setUp();

    http.expectNone(`${baseUrl}/me/results`);
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect((storage.values.get(HISTORY_KEY) as HistoryEntry[]).map((kept) => kept.id)).toEqual([T0 - 1000]);
  });

  it('clear(): DELETE /api/me/results, then an empty outbox; history.v1 stays', async () => {
    const device = [entry(T0 - 9000)];
    storage.values.set(AUTH_KEY, session);
    storage.values.set(HISTORY_KEY, device);
    storage.values.set(OUTBOX_KEY, [item(T0 - 1000, ['x1'])]);
    const service = setUp();
    posts()[0].error(new ProgressEvent('error'));
    await settle();

    const cleared = service.clear();
    const request = http.expectOne({ method: 'DELETE', url: `${baseUrl}/me/results` });
    expect(request.request.headers.get('Authorization')).toBe('Bearer tok-54');
    expect(outbox()).toHaveLength(1);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await cleared;

    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
  });

  it('clear() while a POST is in flight: DELETE only after its answer, the next entry is not sent, then an empty outbox (PRP-054 (б), PRP-057)', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 - 2000, ['x1']), item(T0 - 1000, ['x2'])]);
    const service = setUp();
    const inFlight = posts();
    expect(inFlight).toHaveLength(1);

    const cleared = service.clear();
    await settle();
    http.expectNone({ method: 'DELETE', url: `${baseUrl}/me/results` });
    // A trigger meanwhile starts no pass of its own.
    show();
    expect(posts()).toHaveLength(0);

    inFlight[0].flush(ok);
    await settle();
    expect(posts()).toHaveLength(0);
    http
      .expectOne({ method: 'DELETE', url: `${baseUrl}/me/results` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await cleared;

    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    show();
    expect(posts()).toHaveLength(0);
  });

  it('clear() without a pass running sends DELETE at once', async () => {
    storage.values.set(AUTH_KEY, session);
    const service = setUp();
    const cleared = service.clear();
    http
      .expectOne({ method: 'DELETE', url: `${baseUrl}/me/results` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await cleared;
  });

  it('loadList: API + outbox newest first, an entry in both shows once; 200 saved + 1 waiting', async () => {
    storage.values.set(AUTH_KEY, session);
    storage.values.set(OUTBOX_KEY, [item(T0 + 1, ['x1']), item(T0 - 100, ['x2'])]);
    const service = setUp();
    posts()[0].error(new ProgressEvent('error'));
    await settle();

    const loads: AccountListLoad[] = [];
    service.loadList().subscribe((load) => loads.push(load));
    const saved = Array.from({ length: 200 }, (_, i) => {
      const { answers: _answers, ...summary } = entry(T0 - 100 - i);
      return summary;
    });
    http.expectOne(`${baseUrl}/me/results`).flush({ results: saved });

    expect(loads).toHaveLength(1);
    const loaded = loads[0] as Extract<AccountListLoad, { kind: 'loaded' }>;
    expect(loaded.kind).toBe('loaded');
    expect(loaded.entries).toHaveLength(201);
    expect(loaded.entries[0].id).toBe(T0 + 1);
    expect(loaded.entries.map((e) => e.id)).toEqual([...loaded.entries.map((e) => e.id)].sort((a, b) => b - a));
  });
});

describe('AccountHistoryService with an API that answers in 25 s', () => {
  let storage: MemoryStorage;
  let http: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    storage = new MemoryStorage();
    storage.values.set(AUTH_KEY, session);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  it('loadList: «slow» after SLOW_CATALOG_HINT_MS, then the answer; one request only', () => {
    const service = TestBed.inject(AccountHistoryService);
    TestBed.tick();
    const loads: string[] = [];
    service.loadList().subscribe((load) => loads.push(load.kind));

    vi.advanceTimersByTime(SLOW_CATALOG_HINT_MS - 1);
    expect(loads).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(loads).toEqual(['slow']);
    vi.advanceTimersByTime(25_000 - SLOW_CATALOG_HINT_MS);
    const requests = http.match(`${baseUrl}/me/results`);
    expect(requests).toHaveLength(1);
    requests[0].flush({ results: [] });
    expect(loads).toEqual(['slow', 'loaded']);
  });

  it('loadEntry: guard (fresh) and page share one request through the hint', () => {
    const service = TestBed.inject(AccountHistoryService);
    // The shell creates the service and the first tick runs its effect before the first navigation.
    TestBed.tick();
    const guard: AccountEntryLoad[] = [];
    const page: AccountEntryLoad[] = [];
    service.loadEntry(5, true).subscribe((load) => guard.push(load));
    vi.advanceTimersByTime(SLOW_CATALOG_HINT_MS);
    service.loadEntry(5).subscribe((load) => page.push(load));
    vi.advanceTimersByTime(20_000);

    const requests = http.match(`${baseUrl}/me/results/5`);
    expect(requests).toHaveLength(1);
    const { answers: _answers, ...rest } = entry(5);
    requests[0].flush({ ...rest, answers: [] });
    expect(guard.map((load) => load.kind)).toEqual(['slow', 'found']);
    expect(page.map((load) => load.kind)).toEqual(['slow', 'found']);
  });
});

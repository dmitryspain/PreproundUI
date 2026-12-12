import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { routes } from '../app.routes';
import { AccountHistoryService } from '../core/account-history.service';
import { ApiService } from '../core/api.service';
import { AUTH_KEY } from '../core/auth.store';
import { HISTORY_KEY } from '../core/history.store';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { ApiError, Catalog, HistoryEntry, HistorySummary, ReviewQuestion, SaveOutcome } from '../core/models';
import { OUTBOX_KEY } from '../core/outbox.store';
import { SEEN_KEY } from '../core/seen.store';
import { AppStorage, STORAGE } from '../core/storage';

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

/** The account endpoints of spec 5.6, answered by hand; the outbox never reaches the server here. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  listCalls = 0;
  readonly entryCalls: number[] = [];
  clearCalls = 0;
  list: () => Observable<HistorySummary[]> = () => of([]);
  entry: (id: number) => Observable<HistoryEntry | null> = () => of(null);

  getCatalog(): Observable<Catalog> {
    return of({
      fields: [
        {
          id: 'f',
          title: 'F',
          levels: [],
          directions: [],
          topics: [{ id: 'a', title: 'Тема А', description: '', questionCounts: {}, icon: null }],
        },
      ],
    });
  }

  getAccountResults(): Observable<HistorySummary[]> {
    this.listCalls++;
    return this.list();
  }

  getAccountResult(id: number): Observable<HistoryEntry | null> {
    this.entryCalls.push(id);
    return this.entry(id);
  }

  saveResult(): Observable<SaveOutcome> {
    return of('retry');
  }

  clearAccountHistory(): Observable<void> {
    this.clearCalls++;
    return of(undefined);
  }

  /** The review of `/history/:id` (PRP-065); its own behaviour is covered in history-review.spec.ts. */
  getQuestions(): Observable<ReviewQuestion[]> {
    return of([]);
  }
}

const session = { token: 't', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e@x' };
const T1 = Date.UTC(2026, 10, 1, 9, 30);
const T2 = Date.UTC(2026, 10, 10, 18, 5);
const T3 = Date.UTC(2026, 10, 20, 23, 45);

function entry(id: number, percent: number, topicId = 'a'): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: { fieldId: 'f', levelIds: ['l'], topics: [{ topicId, count: 2 }], timerEnabled: true },
    correct: 1,
    total: 2,
    percent,
    elapsedMs: 60_000,
    topics: [{ topicId, correct: 1, total: 2 }],
    answers: [{ questionId: `${topicId}-1`, selectedKeys: [0] }],
  };
}

const summary = (full: HistoryEntry): HistorySummary => {
  const { answers: _answers, ...rest } = full;
  return rest;
};

const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('History pages in the account (PRP-054)', () => {
  let storage: MemoryStorage;
  let api: FakeApi;
  let harness: RouterTestingHarness;
  const device = [entry(T1 - 1000, 10)];

  async function open(url: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    // As the shell does at start, before the first navigation.
    TestBed.inject(AccountHistoryService);
    TestBed.tick();
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
    await settle();
    harness.detectChanges();
  }

  const page = () => harness.routeNativeElement as HTMLElement;
  const text = () => page().textContent?.replace(/\s+/g, ' ') ?? '';
  const percents = () =>
    Array.from(page().querySelectorAll('.entry-percent')).map((el) => el.textContent?.trim());
  const button = (label: string) =>
    Array.from(page().querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent?.trim() === label,
    );

  beforeEach(() => {
    storage = new MemoryStorage();
    api = new FakeApi();
    storage.values.set(AUTH_KEY, session);
    storage.values.set(HISTORY_KEY, device);
  });

  it('/history: 2 results of the account + 1 from the outbox, newest first; the device history is not shown', async () => {
    api.list = () => of([summary(entry(T3, 30)), summary(entry(T1, 10 + 1))]);
    storage.values.set(OUTBOX_KEY, [{ entry: entry(T2, 20), questions: [] }]);
    await open('/history');

    expect(api.listCalls).toBe(1);
    expect(percents()).toEqual(['30%', '20%', '11%']);
    expect(text()).toContain('Зберігається в акаунті');
    expect(text()).not.toContain('10%');
  });

  it('/history while the account does not answer: the outbox shows, then the error and «Спробувати ще» loads again', async () => {
    const answer = new Subject<HistorySummary[]>();
    api.list = () => answer;
    storage.values.set(OUTBOX_KEY, [{ entry: entry(T2, 20), questions: [] }]);
    await open('/history');
    expect(text()).toContain('Завантаження');
    expect(percents()).toEqual(['20%']);
    expect(button('Очистити історію')).toBeUndefined();

    answer.error(new ApiError('Немає зв’язку з сервером.'));
    await settle();
    harness.detectChanges();
    expect(page().querySelector('[role=alert]')?.textContent).toContain('Немає зв’язку з сервером.');

    api.list = () => of([summary(entry(T3, 30))]);
    button('Спробувати ще')!.click();
    await settle();
    harness.detectChanges();
    expect(api.listCalls).toBe(2);
    expect(percents()).toEqual(['30%', '20%']);
  });

  it('/history renders 200 results of the account', async () => {
    api.list = () => of(Array.from({ length: 200 }, (_, i) => summary(entry(T3 - i * 1000, i % 100))));
    await open('/history');
    expect(page().querySelectorAll('.entry')).toHaveLength(200);
  });

  it('«Очистити історію» in the account: DELETE, the outbox is emptied, history.v1 and seen.v1 stay', async () => {
    api.list = () => of([summary(entry(T3, 30))]);
    storage.values.set(OUTBOX_KEY, [{ entry: entry(T2, 20), questions: [{ id: 'a-1', topicId: 'a' }] }]);
    storage.values.set(SEEN_KEY, { a: ['a-9'] });
    await open('/history');

    button('Очистити історію')!.click();
    await settle();
    harness.detectChanges();
    expect(text()).toContain('Очистити історію акаунта?');
    button('Очистити')!.click();
    await settle();
    harness.detectChanges();

    expect(api.clearCalls).toBe(1);
    expect(storage.values.has(OUTBOX_KEY)).toBe(false);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['a-9'] });
    expect(text()).toContain('Історія порожня.');
  });

  it('/history with an API that answers in 25 s: the wake-up hint after SLOW_CATALOG_HINT_MS, one request (fake time)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const answer = new Subject<HistorySummary[]>();
      api.list = () => answer;
      await open('/history');
      expect(text()).not.toContain('Сервер прокидається');

      await vi.advanceTimersByTimeAsync(5000);
      harness.detectChanges();
      expect(text()).toContain('Сервер прокидається');

      await vi.advanceTimersByTimeAsync(20_000);
      answer.next([summary(entry(T3, 30))]);
      answer.complete();
      await settle();
      harness.detectChanges();
      expect(text()).not.toContain('Сервер прокидається');
      expect(percents()).toEqual(['30%']);
      expect(api.listCalls).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('/history/<id> with an API that answers in 25 s: the page opens with the hint, one request for guard and page (fake time)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const answer = new Subject<HistoryEntry | null>();
      api.entry = () => answer;
      const opened = open(`/history/${T3}`);
      await vi.advanceTimersByTimeAsync(5000);
      await opened;
      harness.detectChanges();
      expect(TestBed.inject(Router).url).toBe(`/history/${T3}`);
      expect(text()).toContain('Сервер прокидається');

      await vi.advanceTimersByTimeAsync(20_000);
      answer.next(entry(T3, 30));
      answer.complete();
      await settle();
      harness.detectChanges();
      expect(text()).toContain('30%');
      expect(api.entryCalls).toEqual([T3]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('/history/<id> the account does not have (404) → /history', async () => {
    await open(`/history/${T3}`);
    expect(api.entryCalls).toEqual([T3]);
    expect(TestBed.inject(Router).url).toBe('/history');
  });

  it('/history/<id> with status 0: the error text and «Спробувати ще», no redirect; the retry shows the result', async () => {
    api.entry = () => throwError(() => new ApiError('Немає зв’язку з сервером.'));
    await open(`/history/${T3}`);

    expect(TestBed.inject(Router).url).toBe(`/history/${T3}`);
    expect(page().querySelector('[role=alert]')?.textContent).toContain('Немає зв’язку з сервером.');
    expect(button('Спробувати ще')).toBeDefined();

    // A result with a question deactivated since: shown as the server keeps it, unknown topic as its id.
    api.entry = () => of({ ...entry(T3, 30, 'gone-topic') });
    button('Спробувати ще')!.click();
    await settle();
    harness.detectChanges();
    expect(page().querySelector('[role=alert]')).toBeNull();
    expect(text()).toContain('gone-topic');
    expect(text()).toContain('30%');
  });

  it('/history/<id> opened directly: one request for guard and page together', async () => {
    api.entry = (id) => of(entry(id, 30));
    await open(`/history/${T3}`);
    expect(api.entryCalls).toEqual([T3]);
    expect(text()).toContain('30%');
  });

  it('/history/<id> of an entry waiting in the outbox: no request', async () => {
    storage.values.set(OUTBOX_KEY, [{ entry: entry(T2, 20), questions: [] }]);
    await open(`/history/${T2}`);
    expect(api.entryCalls).toEqual([]);
    expect(text()).toContain('20%');
  });
});

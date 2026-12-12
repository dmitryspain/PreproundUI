import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { AccountHistoryService } from '../core/account-history.service';
import { API_BASE_URL } from '../core/config';
import { HISTORY_KEY } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { HistoryAnswer, HistoryEntry } from '../core/models';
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

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

const baseUrl = 'https://api.test/api';
const FINISHED = Date.UTC(2026, 10, 20, 12, 0);
const UNAVAILABLE = 'Розбір цього запису недоступний: запис пошкоджено.';

const catalogDto = {
  fields: [
    {
      id: 'f',
      title: 'F',
      levels: [{ id: 'l', title: 'Рівень Л', rank: 1 }],
      directions: [],
      topics: [{ id: 'a', title: 'Тема А', description: '', questionCounts: { l: 200 }, icon: null }],
    },
  ],
};

function serverQuestion(id: string) {
  return {
    id,
    topicId: 'a',
    levelId: 'l',
    type: 'single',
    text: `Питання ${id}`,
    code: null,
    options: [0, 1, 2, 3].map((key) => ({ key, text: `opt ${key}`, isCorrect: key === 1 })),
    explanation: 'because',
    sources: [],
    updatedAt: '2026-11-19T00:00:00+00:00',
  };
}

function entry(answers: HistoryAnswer[]): HistoryEntry {
  return {
    id: FINISHED,
    finishedAt: new Date(FINISHED).toISOString(),
    setup: { fieldId: 'f', levelIds: ['l'], topics: [{ topicId: 'a', count: answers.length }], timerEnabled: true },
    correct: 7,
    total: 10,
    percent: 70,
    elapsedMs: 90_000,
    topics: [{ topicId: 'a', correct: 7, total: 10 }],
    answers,
  };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

/** PRP-070: a damaged entry of the history (over 100 answers, a repeated id, a `400`) with the real ApiService. */
describe('Review of a damaged history entry (PRP-070)', () => {
  let storage: MemoryStorage;
  let errors: RecordingErrorHandler;
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  const warnings: unknown[][] = [];

  async function open(): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(AccountHistoryService);
    TestBed.tick();
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/history/${FINISHED}`);
    await settle();
    for (const request of http.match((r) => r.url === `${baseUrl}/catalog`)) {
      request.flush(catalogDto);
    }
    await refresh();
  }

  async function refresh(): Promise<void> {
    await settle();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  const page = () => harness.routeNativeElement as HTMLElement;
  const text = () => page().textContent?.replace(/\s+/g, ' ') ?? '';
  const retryReview = () =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Спробувати ще');
  const questionsRequests = () => http.match((r) => r.url === `${baseUrl}/questions`);

  beforeEach(() => {
    storage = new MemoryStorage();
    errors = new RecordingErrorHandler();
    warnings.length = 0;
    vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => void warnings.push(args));
    vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void warnings.push(args));
  });

  afterEach(() => {
    // `ResultView` asks for the theory list once per language (PRP-090); it is not what these tests check.
    for (const request of http.match((r) => r.url === `${baseUrl}/theory`)) {
      if (!request.cancelled) {
        request.flush({ articles: [] });
      }
    }
    http.verify();
    expect(errors.errors).toEqual([]);
    vi.restoreAllMocks();
  });

  it('101 unique questionIds: no GET /api/questions, the unavailable text without «Спробувати ще», the score shows', async () => {
    storage.values.set(HISTORY_KEY, [
      entry(Array.from({ length: 101 }, (_, i) => ({ questionId: `q${i}`, selectedKeys: [1] }))),
    ]);
    await open();

    http.expectNone((r) => r.url === `${baseUrl}/questions`);
    expect(text()).toContain(UNAVAILABLE);
    expect(retryReview()).toBeUndefined();
    expect(page().querySelector('[role=status]')).toBeNull();
    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
    expect(page().querySelector('.count')?.textContent?.trim()).toBe('7 з 10');

    // A language switch does not ask either.
    const i18n = TestBed.inject(I18n);
    i18n.setLanguage('en');
    try {
      await refresh();
      for (const request of http.match((r) => r.url === `${baseUrl}/catalog`)) {
        request.flush(catalogDto);
      }
      await refresh();
      http.expectNone((r) => r.url === `${baseUrl}/questions`);
      expect(text()).toContain("This entry can't be reviewed: it is damaged.");
    } finally {
      i18n.setLanguage('uk');
    }
  });

  it('100 unique ids with a repeat (101 answers): the request goes with 100 ids', async () => {
    const answers = Array.from({ length: 100 }, (_, i) => ({ questionId: `q${i}`, selectedKeys: [1] }));
    storage.values.set(HISTORY_KEY, [entry([...answers, { questionId: 'q0', selectedKeys: [0] }])]);
    await open();

    const [request] = questionsRequests();
    expect(request.request.params.getAll('ids')).toHaveLength(100);
    request.flush({ questions: [] });
    await refresh();
    expect(text()).not.toContain(UNAVAILABLE);
  });

  it('a repeated sql-001: ids without the repeat, the question reviewed once with the first answer, no NG0955', async () => {
    storage.values.set(HISTORY_KEY, [
      entry([
        { questionId: 'sql-001', selectedKeys: [1] },
        { questionId: 'sql-002', selectedKeys: [0] },
        { questionId: 'sql-001', selectedKeys: [0] },
      ]),
    ]);
    await open();

    const [request] = questionsRequests();
    expect(request.request.params.getAll('ids')).toEqual(['sql-001', 'sql-002']);
    request.flush({ questions: [serverQuestion('sql-001'), serverQuestion('sql-002')] });
    await refresh();

    const cards = [...page().querySelectorAll<HTMLElement>('article.review')].map((card) => ({
      meta: card.querySelector('.meta')?.textContent?.trim(),
      verdict: card.querySelector('.verdict')?.textContent?.trim(),
    }));
    expect(cards).toEqual([
      { meta: 'Питання 1 · Тема А · Рівень Л', verdict: 'Правильно' },
      { meta: 'Питання 2 · Тема А · Рівень Л', verdict: 'Неправильно' },
    ]);
    expect(page().querySelector('.missing')).toBeNull();
    expect(JSON.stringify(warnings)).not.toContain('NG0955');
  });

  for (const [name, status, body] of [
    ['400 {code:"Questions.TooMany"}', 400, { code: 'Questions.TooMany' }],
    ['400 without code (ProblemDetails)', 400, { title: 'Bad Request', status: 400 }],
  ] as const) {
    it(`${name}: the unavailable text without «Спробувати ще»`, async () => {
      storage.values.set(HISTORY_KEY, [entry([{ questionId: 'q1', selectedKeys: [1] }])]);
      await open();

      questionsRequests()[0].flush(body, { status, statusText: 'Bad Request' });
      await refresh();

      expect(text()).toContain(UNAVAILABLE);
      expect(retryReview()).toBeUndefined();
      expect(page().querySelector('[role=alert]')).toBeNull();
      expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
    });
  }

  for (const [name, fail] of [
    ['503', (r: ReturnType<typeof questionsRequests>[number]) => r.flush(null, { status: 503, statusText: 'Unavailable' })],
    ['429', (r: ReturnType<typeof questionsRequests>[number]) => r.flush(null, { status: 429, statusText: 'Too Many' })],
    ['status 0 (network)', (r: ReturnType<typeof questionsRequests>[number]) => r.error(new ProgressEvent('error'), { status: 0 })],
  ] as const) {
    it(`${name}: the error and «Спробувати ще», which loads the review`, async () => {
      storage.values.set(HISTORY_KEY, [entry([{ questionId: 'q1', selectedKeys: [1] }])]);
      await open();

      fail(questionsRequests()[0]);
      await refresh();

      expect(text()).not.toContain(UNAVAILABLE);
      expect(page().querySelector('[role=alert]')).not.toBeNull();
      retryReview()!.click();
      await refresh();
      questionsRequests()[0].flush({ questions: [serverQuestion('q1')] });
      await refresh();
      expect(page().querySelectorAll('article.review')).toHaveLength(1);
      expect(page().querySelector('[role=alert]')).toBeNull();
    });
  }
});

import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of, throwError } from 'rxjs';
import { routes } from '../app.routes';
import { AccountHistoryService } from '../core/account-history.service';
import { ApiService } from '../core/api.service';
import { AUTH_KEY } from '../core/auth.store';
import { HISTORY_KEY } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import {
  ApiError,
  Catalog,
  HistoryEntry,
  HistorySummary,
  ReviewQuestion,
  SaveOutcome,
} from '../core/models';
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

const FINISHED = Date.UTC(2026, 10, 20, 12, 0);
const BEFORE = new Date(FINISHED - 86_400_000).toISOString();
const AFTER = new Date(FINISHED + 86_400_000).toISOString();

/** A single choice question with 4 options; key 1 is the right one. */
function question(id: string, language: string, updatedAt = BEFORE): ReviewQuestion {
  const en = language === 'en';
  return {
    id,
    topicId: 'a',
    levelId: 'l',
    type: 'single',
    text: `${en ? 'Question' : 'Питання'} ${id}`,
    code: null,
    options: [0, 1, 2, 3].map((key) => ({ key, text: `opt ${key}`, isCorrect: key === 1 })),
    explanation: 'because',
    sources: [],
    updatedAt,
  };
}

/** The catalog and the questions of spec 5.7, answered by hand and recorded. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  readonly questionCalls: { ids: readonly string[]; language: string }[] = [];
  readonly entryCalls: number[] = [];
  questions: (ids: readonly string[], language: string) => Observable<ReviewQuestion[]> = (ids, language) =>
    of(ids.map((id) => question(id, language)));
  entry: (id: number) => Observable<HistoryEntry | null> = () => of(null);

  constructor(private readonly language: () => string) {}

  getCatalog(): Observable<Catalog> {
    const en = this.language() === 'en';
    return of({
      fields: [
        {
          id: 'f',
          title: 'F',
          levels: [{ id: 'l', title: en ? 'Level L' : 'Рівень Л', rank: 1 }],
          directions: [],
          topics: [
            { id: 'a', title: en ? 'Topic A' : 'Тема А', description: '', questionCounts: {}, icon: null },
          ],
        },
      ],
    });
  }

  getQuestions(ids: readonly string[]): Observable<ReviewQuestion[]> {
    const language = this.language();
    this.questionCalls.push({ ids: [...ids], language });
    return this.questions(ids, language);
  }

  getAccountResults(): Observable<HistorySummary[]> {
    return of([]);
  }

  getAccountResult(id: number): Observable<HistoryEntry | null> {
    this.entryCalls.push(id);
    return this.entry(id);
  }

  saveResult(): Observable<SaveOutcome> {
    return of('retry');
  }

  clearAccountHistory(): Observable<void> {
    return of(undefined);
  }
}

/** Right, wrong and no answer; the saved score (7 of 10) differs from what the review would give. */
function entry(): HistoryEntry {
  return {
    id: FINISHED,
    finishedAt: new Date(FINISHED).toISOString(),
    setup: { fieldId: 'f', levelIds: ['l'], topics: [{ topicId: 'a', count: 3 }], timerEnabled: true },
    correct: 7,
    total: 10,
    percent: 70,
    elapsedMs: 90_000,
    topics: [{ topicId: 'a', correct: 7, total: 10 }],
    answers: [
      { questionId: 'q1', selectedKeys: [1] },
      { questionId: 'q2', selectedKeys: [0] },
      { questionId: 'q3', selectedKeys: [] },
    ],
  };
}

const session = { token: 't', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e@x' };
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('Review of a history entry (PRP-065)', () => {
  let storage: MemoryStorage;
  let api: FakeApi;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;

  async function open(url: string): Promise<void> {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: storage },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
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
  const cards = () =>
    [...page().querySelectorAll<HTMLElement>('article.review')].map((card) => ({
      meta: card.querySelector('.meta')?.textContent?.trim(),
      verdict: card.querySelector('.verdict')?.textContent?.trim(),
      updated: card.querySelector('.updated') !== null,
    }));
  const button = (label: string) =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label);

  beforeEach(() => {
    storage = new MemoryStorage();
    errors = new RecordingErrorHandler();
    api = new FakeApi(() => TestBed.inject(I18n).language());
    storage.values.set(HISTORY_KEY, [entry()]);
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  it('a local entry with right, wrong and no answer: 3 cards with verdicts, «Лише помилки (2)», the score as saved', async () => {
    await open(`/history/${FINISHED}`);

    expect(api.questionCalls).toEqual([{ ids: ['q1', 'q2', 'q3'], language: 'uk' }]);
    expect(cards()).toEqual([
      { meta: 'Питання 1 · Тема А · Рівень Л', verdict: 'Правильно', updated: false },
      { meta: 'Питання 2 · Тема А · Рівень Л', verdict: 'Неправильно', updated: false },
      { meta: 'Питання 3 · Тема А · Рівень Л', verdict: 'Без відповіді', updated: false },
    ]);
    expect(text()).toContain('Лише помилки (2)');
    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
    expect(page().querySelector('.count')?.textContent?.trim()).toBe('7 з 10');
    expect(page().querySelector('.missing')).toBeNull();
  });

  it('the review links "Детальніше" with the hidden "(відкривається в новій вкладці)" (PRP-068)', async () => {
    api.questions = (ids, language) =>
      of(ids.map((id) => ({ ...question(id, language), sources: ['https://www.postgresql.org/docs/'] })));
    await open(`/history/${FINISHED}`);

    const links = [...page().querySelectorAll('article.review .sources a')];
    expect(links).toHaveLength(3);
    for (const link of links) {
      expect(link.getAttribute('href')).toBe('https://www.postgresql.org/docs/');
      expect(link.querySelector('.sr-only')?.textContent).toBe('(відкривається в новій вкладці)');
    }
  });

  it('2 of 3 questions come back: cards numbered 1 and 3, «1 питання … немає в каталозі»', async () => {
    api.questions = (ids, language) => of(ids.filter((id) => id !== 'q2').map((id) => question(id, language)));
    await open(`/history/${FINISHED}`);

    expect(cards().map((card) => card.meta)).toEqual([
      'Питання 1 · Тема А · Рівень Л',
      'Питання 3 · Тема А · Рівень Л',
    ]);
    expect(page().querySelector('.missing')?.textContent?.trim()).toBe(
      '1 питання цього тесту вже немає в каталозі.',
    );
    expect(text()).toContain('Лише помилки (1)');
  });

  it('the catalog has none of them: no review, only the line with 3', async () => {
    api.questions = () => of([]);
    await open(`/history/${FINISHED}`);

    expect(page().querySelector('.reviews')).toBeNull();
    expect(page().querySelector('.missing')?.textContent?.trim()).toBe(
      '3 питання цього тесту вже немає в каталозі.',
    );
    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
  });

  it('a question updated after finishedAt has the mark, and only it; one updated exactly at finishedAt does not', async () => {
    api.questions = (ids, language) =>
      of(
        ids.map((id) =>
          question(
            id,
            language,
            id === 'q2' ? AFTER : id === 'q3' ? new Date(FINISHED).toISOString() : BEFORE,
          ),
        ),
      );
    await open(`/history/${FINISHED}`);

    expect(cards().map((card) => card.updated)).toEqual([false, true, false]);
    expect(page().querySelector('.updated')?.textContent?.trim()).toBe(
      'Питання оновлено після цього тесту, позначки — за новою версією.',
    );
  });

  it('selectedKeys [7] with 4 options: «Без відповіді», nothing throws', async () => {
    const stored = entry();
    stored.answers = [{ questionId: 'q1', selectedKeys: [7] }];
    storage.values.set(HISTORY_KEY, [stored]);
    await open(`/history/${FINISHED}`);

    expect(cards().map((card) => card.verdict)).toEqual(['Без відповіді']);
    expect(page().querySelectorAll('.review .option.selected')).toHaveLength(0);
  });

  it('getQuestions fails: the score shows, the error and «Спробувати ще»; the retry shows the review', async () => {
    api.questions = () => throwError(() => new ApiError('Немає зв’язку з сервером.'));
    await open(`/history/${FINISHED}`);

    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
    expect(page().querySelector('[role=alert]')?.textContent).toContain('Немає зв’язку з сервером.');
    expect(page().querySelector('.reviews')).toBeNull();

    api.questions = (ids, language) => of(ids.map((id) => question(id, language)));
    button('Спробувати ще')!.click();
    await settle();
    harness.detectChanges();

    expect(api.questionCalls).toHaveLength(2);
    expect(page().querySelector('[role=alert]')).toBeNull();
    expect(cards()).toHaveLength(3);
  });

  it('while loading: «Завантаження…» as status, the hint after SLOW_CATALOG_HINT_MS, one request (fake time)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const answer = new Subject<ReviewQuestion[]>();
      api.questions = () => answer;
      await open(`/history/${FINISHED}`);
      expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');
      expect(page().querySelector('[role=status]')?.textContent).toContain('Завантаження');
      expect(text()).not.toContain('Сервер прокидається');

      await vi.advanceTimersByTimeAsync(5000);
      harness.detectChanges();
      expect(text()).toContain('Сервер прокидається');

      answer.next(entry().answers.map((a) => question(a.questionId, 'uk')));
      answer.complete();
      await settle();
      harness.detectChanges();
      expect(text()).not.toContain('Сервер прокидається');
      expect(page().querySelector('[role=status]')).toBeNull();
      expect(cards()).toHaveLength(3);
      expect(api.questionCalls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('switching the language sends exactly one new request and shows the texts in it', async () => {
    await open(`/history/${FINISHED}`);
    expect(text()).toContain('Питання q1');

    TestBed.inject(I18n).setLanguage('en');
    await harness.fixture.whenStable();
    await settle();
    harness.detectChanges();

    expect(api.questionCalls.map((call) => call.language)).toEqual(['uk', 'en']);
    expect(text()).toContain('Question q1');
    expect(cards()[1]).toEqual({ meta: 'Question 2 · Topic A · Level L', verdict: 'Incorrect', updated: false });
  });

  it('signed in: the entry of the account gets the same review, after it is found; a language switch asks again', async () => {
    storage.values.set(AUTH_KEY, session);
    api.entry = () => of(entry());
    await open(`/history/${FINISHED}`);

    expect(api.entryCalls).toEqual([FINISHED]);
    expect(api.questionCalls).toEqual([{ ids: ['q1', 'q2', 'q3'], language: 'uk' }]);
    expect(cards().map((card) => card.verdict)).toEqual(['Правильно', 'Неправильно', 'Без відповіді']);
    expect(text()).toContain('Лише помилки (2)');
    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('70%');

    TestBed.inject(I18n).setLanguage('en');
    await harness.fixture.whenStable();
    await settle();
    harness.detectChanges();
    expect(api.questionCalls.map((call) => call.language)).toEqual(['uk', 'en']);
    // Retrying the review does not ask for the entry again.
    expect(api.entryCalls).toEqual([FINISHED]);
  });

  it('signed in: no getQuestions before the entry of the account is found', async () => {
    storage.values.set(AUTH_KEY, session);
    const answer = new Subject<HistoryEntry | null>();
    api.entry = () => answer;
    const opened = open(`/history/${FINISHED}`);
    await settle();
    expect(api.questionCalls).toEqual([]);
    answer.next(entry());
    answer.complete();
    await opened;
    await settle();
    harness.detectChanges();
    expect(api.questionCalls).toHaveLength(1);
  });
});

import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of } from 'rxjs';
import { routes } from '../app.routes';
import { AccountHistoryService } from '../core/account-history.service';
import { ApiService } from '../core/api.service';
import { AUTH_KEY } from '../core/auth.store';
import { HISTORY_KEY } from '../core/history.store';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import {
  Catalog,
  Field,
  HistoryEntry,
  HistorySummary,
  ReviewQuestion,
  SaveOutcome,
  TestSetup,
  Topic,
} from '../core/models';
import { AppStorage, STORAGE } from '../core/storage';
import { TestSessionService } from '../core/test-session.service';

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
const LEVELS = ['junior', 'middle', 'senior'];

function topic(id: string, perLevel: Record<string, number>): Topic {
  return { id, title: `Topic ${id}`, description: '', questionCounts: perLevel, icon: null };
}

function field(topics: Topic[]): Field {
  return {
    id: 'f',
    title: 'F',
    levels: LEVELS.map((id, index) => ({ id, title: id, rank: index + 1 })),
    directions: [],
    topics,
  };
}

/** The catalog is set per test; `null` keeps it loading. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  catalog: Observable<Catalog> = of({
    fields: [field([topic('a', { junior: 2, middle: 8, senior: 2 }), topic('b', { middle: 6 })])],
  });
  entry: (id: number) => Observable<HistoryEntry | null> = () => of(null);

  getCatalog(): Observable<Catalog> {
    return this.catalog;
  }

  getQuestions(): Observable<ReviewQuestion[]> {
    return of([]);
  }

  getAccountResults(): Observable<HistorySummary[]> {
    return of([]);
  }

  getAccountResult(id: number): Observable<HistoryEntry | null> {
    return this.entry(id);
  }

  saveResult(): Observable<SaveOutcome> {
    return of('retry');
  }

  clearAccountHistory(): Observable<void> {
    return of(undefined);
  }
}

/** 2 topics × 5 on `middle`, with the timer. */
function entry(): HistoryEntry {
  return {
    id: FINISHED,
    finishedAt: new Date(FINISHED).toISOString(),
    setup: {
      fieldId: 'f',
      levelIds: ['middle'],
      topics: [
        { topicId: 'a', count: 5 },
        { topicId: 'b', count: 5 },
      ],
      timerEnabled: true,
    },
    correct: 6,
    total: 10,
    percent: 60,
    elapsedMs: 90_000,
    topics: [
      { topicId: 'a', correct: 3, total: 5 },
      { topicId: 'b', correct: 3, total: 5 },
    ],
    answers: [],
  };
}

const session = { token: 't', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e@x' };
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

describe('"Пройти ще раз" and "Нові налаштування" on /history/:id (PRP-067)', () => {
  let storage: MemoryStorage;
  let api: FakeApi;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;
  let starts: { setup: TestSetup; field: Field; stackId: string | null }[];

  async function open(): Promise<void> {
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
    vi.spyOn(TestBed.inject(TestSessionService), 'start').mockImplementation(
      async (setup, f, stackId = null) => void starts.push({ setup, field: f, stackId }),
    );
    TestBed.tick();
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(`/history/${FINISHED}`);
    await harness.fixture.whenStable();
    await settle();
    harness.detectChanges();
  }

  const root = () => harness.fixture.nativeElement as HTMLElement;
  const retryButton = () =>
    [...root().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === 'Пройти ще раз з тими самими налаштуваннями',
    );
  const newSetupLink = () =>
    [...root().querySelectorAll<HTMLAnchorElement>('a')].find(
      (a) => a.textContent?.trim() === 'Нові налаштування',
    );
  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await settle();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    errors = new RecordingErrorHandler();
    api = new FakeApi();
    starts = [];
    storage.values.set(HISTORY_KEY, [entry()]);
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  for (const signedIn of [false, true]) {
    const who = signedIn ? 'signed in' : 'signed out';

    it(`${who}: 2 topics × 5 on [middle] → start with the same topics, counts, levels, timer and no stack`, async () => {
      if (signedIn) {
        storage.values.set(AUTH_KEY, session);
        storage.values.delete(HISTORY_KEY);
        api.entry = () => of(entry());
      }
      await open();

      await click(retryButton()!);

      expect(starts).toHaveLength(1);
      const [{ setup, field: started, stackId }] = starts;
      expect(setup).toEqual({
        fieldId: 'f',
        levelIds: ['middle'],
        total: 10,
        topics: [
          { topicId: 'a', max: 8, count: 5 },
          { topicId: 'b', max: 6, count: 5 },
        ],
        timerEnabled: true,
      });
      expect(started.id).toBe('f');
      expect(stackId).toBeNull();
    });

    it(`${who}: «Нові налаштування» opens /setup without ?stack= with the levels, topics and counts of the entry`, async () => {
      if (signedIn) {
        storage.values.set(AUTH_KEY, session);
        storage.values.delete(HISTORY_KEY);
        api.entry = () => of(entry());
      }
      await open();

      const link = newSetupLink()!;
      expect(link.getAttribute('href')).toBe('/setup');
      await click(link);
      await settle();
      harness.detectChanges();

      const levels = [
        ...root().querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]'),
      ].map((box) => box.checked);
      expect(levels).toEqual([false, true, false]);
      expect(
        [...root().querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim()),
      ).toEqual(['Topic a', 'Topic b']);
      expect(
        [...root().querySelectorAll<HTMLInputElement>('.topic input')].map((input) => input.value),
      ).toEqual(['5', '5']);
      expect(root().querySelector<HTMLInputElement>('input.number')!.value).toBe('10');
      expect(root().querySelector<HTMLInputElement>('input[role="switch"]')!.checked).toBe(true);
    });
  }

  describe('PRP-069: the stack of the entry', () => {
    const stack = { id: 'st', title: 'St', topicIds: ['a'], icon: null, symbol: null };
    beforeEach(() => {
      const withStack = field([topic('a', { junior: 2, middle: 8, senior: 2 }), topic('b', { middle: 6 })]);
      withStack.directions = [{ id: 'd', title: 'D', stacks: [stack] }];
      api.catalog = of({ fields: [withStack] });
    });

    for (const signedIn of [false, true]) {
      const who = signedIn ? 'signed in' : 'signed out';
      it(`${who}: a stack still in the catalog → «Нові налаштування» is /setup?stack=st with the prefill of the entry`, async () => {
        const stored = { ...entry(), setup: { ...entry().setup, stackId: 'st' } };
        if (signedIn) {
          storage.values.set(AUTH_KEY, session);
          storage.values.delete(HISTORY_KEY);
          api.entry = () => of(stored);
        } else {
          storage.values.set(HISTORY_KEY, [stored]);
        }
        await open();

        const link = newSetupLink()!;
        expect(link.getAttribute('href')).toBe('/setup?stack=st');
        await click(link);
        await settle();
        harness.detectChanges();

        expect(
          [...root().querySelectorAll<HTMLSelectElement>('select')].map((select) => select.value),
        ).toEqual(['d', 'st']);
        expect(
          [...root().querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')].map((box) => box.checked),
        ).toEqual([false, true, false]);
        expect(
          [...root().querySelectorAll<HTMLInputElement>('.topic input')].map((input) => input.value),
        ).toEqual(['5', '5']);
      });
    }

    it('two fields, an entry of the second without a stack → /setup selects the second field with levels and topics of the entry', async () => {
      const first: Field = {
        id: 'first',
        title: 'First',
        levels: [{ id: 'x', title: 'X', rank: 1 }],
        directions: [{ id: 'fd', title: 'FD', stacks: [] }],
        topics: [topic('z', { x: 3 })],
      };
      const second = field([topic('a', { junior: 2, middle: 8, senior: 2 }), topic('b', { middle: 6 })]);
      second.directions = [{ id: 'd', title: 'D', stacks: [stack] }];
      api.catalog = of({ fields: [first, second] });
      await open();

      const link = newSetupLink()!;
      expect(link.getAttribute('href')).toBe('/setup');
      await click(link);
      await settle();
      harness.detectChanges();

      expect(root().querySelector<HTMLSelectElement>('select')!.value).toBe('f');
      expect(
        [...root().querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')].map((box) => box.checked),
      ).toEqual([false, true, false]);
      expect(
        [...root().querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim()),
      ).toEqual(['Topic a', 'Topic b']);
      expect(
        [...root().querySelectorAll<HTMLInputElement>('.topic input')].map((input) => input.value),
      ).toEqual(['5', '5']);
      expect(root().querySelector<HTMLInputElement>('input.number')!.value).toBe('10');
    });

    for (const signedIn of [false, true]) {
      const who = signedIn ? 'signed in' : 'signed out';
      for (const [stored, expected] of [
        ['st', 'st'],
        ['gone', null],
        [undefined, null],
      ] as const) {
        it(`${who}: «Пройти ще раз» for an entry with stackId ${stored} → start with stackId ${expected}`, async () => {
          const withStack: HistoryEntry = { ...entry(), setup: { ...entry().setup, stackId: stored } };
          if (signedIn) {
            storage.values.set(AUTH_KEY, session);
            storage.values.delete(HISTORY_KEY);
            api.entry = () => of(withStack);
          } else {
            storage.values.set(HISTORY_KEY, [withStack]);
          }
          await open();

          await click(retryButton()!);

          expect(starts.map((s) => s.stackId)).toEqual([expected]);
        });
      }
    }

    it('a stack gone from the catalog → «Нові налаштування» is /setup without query', async () => {
      storage.values.set(HISTORY_KEY, [{ ...entry(), setup: { ...entry().setup, stackId: 'gone' } }]);
      await open();

      expect(newSetupLink()!.getAttribute('href')).toBe('/setup');
    });

    it('an old entry without stackId → /setup without query', async () => {
      await open();

      expect(newSetupLink()!.getAttribute('href')).toBe('/setup');
    });
  });

  it('topic b is gone from the catalog: start with a alone, the total lowered to 5', async () => {
    api.catalog = of({ fields: [field([topic('a', { middle: 8 })])] });
    await open();

    await click(retryButton()!);

    expect(starts.map((s) => s.setup)).toEqual([
      {
        fieldId: 'f',
        levelIds: ['middle'],
        total: 5,
        topics: [{ topicId: 'a', max: 8, count: 5 }],
        timerEnabled: true,
      },
    ]);
  });

  it('a count above what the topic has now drops to it, and the total with it', async () => {
    api.catalog = of({ fields: [field([topic('a', { middle: 3 }), topic('b', { middle: 6 })])] });
    await open();

    await click(retryButton()!);

    expect(starts[0].setup.topics).toEqual([
      { topicId: 'a', max: 3, count: 3 },
      { topicId: 'b', max: 6, count: 5 },
    ]);
    expect(starts[0].setup.total).toBe(8);
  });

  it('no topic of the entry is left: the message instead, start is not called', async () => {
    api.catalog = of({ fields: [field([topic('z', { middle: 8 })])] });
    await open();

    await click(retryButton()!);

    expect(starts).toEqual([]);
    // PRP-070: not about the language, so not `result.retryLanguage`.
    expect(root().querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Для цих налаштувань зараз недостатньо питань. Змініть їх на сторінці налаштування.',
    );
  });

  it('the field of the entry is gone: «Каталог оновився…», start is not called', async () => {
    api.catalog = of({ fields: [{ ...field([topic('a', { middle: 8 })]), id: 'other' }] });
    await open();

    await click(retryButton()!);

    expect(starts).toEqual([]);
    expect(root().querySelector('[role=alert]')?.textContent?.trim()).toBe(
      'Каталог оновився. Оновіть сторінку й перевірте розподіл.',
    );
  });

  it('the level of the entry is gone from the scale: the message, start is not called', async () => {
    api.catalog = of({
      fields: [
        {
          ...field([topic('a', { junior: 8 }), topic('b', { junior: 6 })]),
          levels: [{ id: 'junior', title: 'junior', rank: 1 }],
        },
      ],
    });
    await open();

    await click(retryButton()!);

    expect(starts).toEqual([]);
    expect(root().querySelector('[role=alert]')).not.toBeNull();
  });

  it('no actions while the catalog loads; they show once it is here', async () => {
    const catalog = new Subject<Catalog>();
    api.catalog = catalog;
    await open();

    expect(root().querySelector('.percent')?.textContent?.trim()).toBe('60%');
    expect(retryButton()).toBeUndefined();
    expect(newSetupLink()).toBeUndefined();

    catalog.next({ fields: [field([topic('a', { middle: 8 }), topic('b', { middle: 6 })])] });
    catalog.complete();
    await settle();
    harness.detectChanges();

    expect(retryButton()).toBeDefined();
    expect(newSetupLink()).toBeDefined();
  });

  it('a double click sends a single start', async () => {
    let release!: () => void;
    await open();
    vi.mocked(TestBed.inject(TestSessionService).start).mockImplementation(
      (setup, f, stackId = null) => {
        starts.push({ setup, field: f, stackId });
        return new Promise<void>((resolve) => (release = resolve));
      },
    );

    retryButton()!.click();
    retryButton()!.click();
    await settle();
    expect(starts).toHaveLength(1);
    release();
    await settle();
  });

  it('start fails: the error under the actions, the button works again', async () => {
    await open();
    vi.mocked(TestBed.inject(TestSessionService).start).mockRejectedValue(new Error('boom'));

    await click(retryButton()!);

    expect(root().querySelector('[role=alert]')).not.toBeNull();
    expect(retryButton()!.disabled).toBe(false);
  });
});

import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
import { routes } from '../app.routes';
import { ApiService } from '../core/api.service';
import { HISTORY_KEY } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { Catalog, Field, HistoryEntry, ReviewQuestion } from '../core/models';
import { PREFS_KEY } from '../core/prefs.service';
import { SEEN_KEY } from '../core/seen.store';
import { AppStorage, STORAGE, WebJsonStorage } from '../core/storage';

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

/** The catalog in the language on screen; only topic titles matter here. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  constructor(private readonly language: () => string) {}

  getCatalog(): Observable<Catalog> {
    const en = this.language() === 'en';
    const field: Field = {
      id: 'f',
      title: 'F',
      levels: [],
      directions: [],
      topics: [
        { id: 'a', title: en ? 'Topic A' : 'Тема А', description: '', questionCounts: {}, icon: null },
        { id: 'b', title: en ? 'Topic B' : 'Тема Б', description: '', questionCounts: {}, icon: null },
      ],
    };
    return of({ fields: [field] });
  }

  /** Every asked question comes back, key 0 right: `entry()` answers it right. */
  getQuestions(ids: readonly string[]): Observable<ReviewQuestion[]> {
    return of(
      ids.map((id) => ({
        id,
        topicId: 'a',
        levelId: 'l',
        type: 'single' as const,
        text: `Text ${id}`,
        code: null,
        options: [
          { key: 0, text: 'yes', isCorrect: true },
          { key: 1, text: 'no', isCorrect: false },
        ],
        explanation: 'because',
        sources: [],
        updatedAt: '2026-01-01T00:00:00Z',
      })),
    );
  }
}

const T1 = Date.UTC(2026, 10, 1, 9, 30);
const T2 = Date.UTC(2026, 10, 10, 18, 5);
const T3 = Date.UTC(2026, 10, 20, 23, 45);

function entry(id: number, percent: number, topicIds: string[]): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: {
      fieldId: 'f',
      levelIds: ['l'],
      topics: topicIds.map((topicId) => ({ topicId, count: 5 })),
      timerEnabled: true,
    },
    correct: 3,
    total: 10,
    percent,
    elapsedMs: 125_000,
    topics: topicIds.map((topicId, i) => ({ topicId, correct: i, total: 5 })),
    answers: [{ questionId: 'q1', selectedKeys: [0] }],
  };
}

const dateIn = (language: string, ms: number) =>
  new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(ms);

describe('History pages', () => {
  let storage: AppStorage;
  let memory: MemoryStorage;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;

  async function open(url: string, backing: AppStorage = memory): Promise<void> {
    storage = backing;
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useFactory: () => new FakeApi(() => TestBed.inject(I18n).language()) },
        { provide: STORAGE, useValue: storage },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
  }

  beforeEach(() => {
    memory = new MemoryStorage();
    errors = new RecordingErrorHandler();
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  const page = () => harness.routeNativeElement as HTMLElement;
  const url = () => TestBed.inject(Router).url;
  const buttonNamed = (label: string) =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    );
  const rows = () =>
    [...page().querySelectorAll<HTMLAnchorElement>('a.entry')].map((a) => ({
      href: a.getAttribute('href'),
      date: a.querySelector('.entry-date')?.textContent?.trim(),
      topics: a.querySelector('.entry-topics')?.textContent?.trim(),
      percent: a.querySelector('.entry-percent')?.textContent?.trim(),
    }));

  it('an empty history shows «Історія порожня.» and no clear button', async () => {
    await open('/history');

    expect(page().textContent).toContain('Історія порожня.');
    expect(rows()).toEqual([]);
    expect(buttonNamed('Очистити історію')).toBeUndefined();
  });

  it('lists newest first with local date, catalog topic titles (unknown id as is) and percent', async () => {
    // Stored oldest first, as the store keeps them.
    memory.values.set(HISTORY_KEY, [
      entry(T1, 10, ['a']),
      entry(T2, 55, ['b', 'gone']),
      entry(T3, 90, ['a', 'b']),
    ]);

    await open('/history');

    expect(rows()).toEqual([
      { href: `/history/${T3}`, date: dateIn('uk', T3), topics: 'Тема А, Тема Б', percent: '90%' },
      { href: `/history/${T2}`, date: dateIn('uk', T2), topics: 'Тема Б, gone', percent: '55%' },
      { href: `/history/${T1}`, date: dateIn('uk', T1), topics: 'Тема А', percent: '10%' },
    ]);
  });

  it('the same moment and topics read in the language on screen: uk and en differ', async () => {
    memory.values.set(HISTORY_KEY, [entry(T2, 55, ['a'])]);
    await open('/history');
    const uk = rows()[0];

    TestBed.inject(I18n).setLanguage('en');
    await harness.fixture.whenStable();
    const en = rows()[0];

    expect(uk.date).toBe(dateIn('uk', T2));
    expect(en.date).toBe(dateIn('en', T2));
    expect(en.date).not.toBe(uk.date);
    expect(en.topics).toBe('Topic A');
  });

  it('a click on an entry opens /history/:id with its result and its review (spec 3.5, PRP-065)', async () => {
    memory.values.set(HISTORY_KEY, [entry(T1, 10, ['a']), entry(T2, 30, ['a', 'b'])]);
    await open('/history');

    page().querySelector<HTMLAnchorElement>(`a[href="/history/${T1}"]`)!.click();
    await harness.fixture.whenStable();

    expect(url()).toBe(`/history/${T1}`);
    expect(page().querySelector('.eyebrow')?.textContent?.trim()).toBe(dateIn('uk', T1));
    expect(page().querySelector('.percent')?.textContent?.trim()).toBe('10%');
    expect(page().querySelector('.count')?.textContent?.trim()).toBe('3 з 10');
    expect(page().querySelector('.elapsed')?.textContent?.trim()).toBe('Витрачений час: 2:05');
    expect(
      [...page().querySelectorAll('.topic-title')].map((el) => el.textContent?.trim()),
    ).toEqual(['Тема А']);
    // The score stays as saved (3 of 10), the review grades the questions as they are now.
    expect(page().querySelectorAll('.reviews article.review')).toHaveLength(1);
    expect(page().querySelector('.reviews .verdict')?.textContent?.trim()).toBe('Правильно');
    const back = [...page().querySelectorAll<HTMLAnchorElement>('a')].find(
      (a) => a.textContent?.trim() === 'До історії',
    );
    expect(back?.getAttribute('href')).toBe('/history');
  });

  it('/history/<unknown id> and /history/<not a number> redirect to /history', async () => {
    memory.values.set(HISTORY_KEY, [entry(T1, 10, ['a'])]);
    await open(`/history/${T1 + 1}`);
    expect(url()).toBe('/history');

    await harness.navigateByUrl('/history/abc');
    expect(url()).toBe('/history');

    await harness.navigateByUrl(`/history/${T1}`);
    expect(url()).toBe(`/history/${T1}`);
  });

  it('«Очистити історію» asks first; «Скасувати» and Escape change nothing', async () => {
    memory.values.set(HISTORY_KEY, [entry(T1, 10, ['a'])]);
    memory.values.set(SEEN_KEY, { a: ['q1'] });
    await open('/history');

    buttonNamed('Очистити історію')!.click();
    await harness.fixture.whenStable();
    expect(page().querySelector('[role=alertdialog]')).not.toBeNull();
    // Asking deletes nothing yet.
    expect(memory.values.has(HISTORY_KEY)).toBe(true);

    buttonNamed('Скасувати')!.click();
    await harness.fixture.whenStable();
    expect(page().querySelector('[role=alertdialog]')).toBeNull();
    expect(rows()).toHaveLength(1);

    buttonNamed('Очистити історію')!.click();
    await harness.fixture.whenStable();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await harness.fixture.whenStable();
    expect(page().querySelector('[role=alertdialog]')).toBeNull();

    expect(memory.values.get(HISTORY_KEY)).toEqual([entry(T1, 10, ['a'])]);
    expect(memory.values.get(SEEN_KEY)).toEqual({ a: ['q1'] });
    expect(rows()).toHaveLength(1);
  });

  it('«Очистити історію» moves the focus to «Скасувати», not to the panel; «Скасувати» and Escape give it back (PRP-043)', async () => {
    memory.values.set(HISTORY_KEY, [entry(T1, 10, ['a'])]);
    await open('/history');
    const panel = () => page().querySelector<HTMLElement>('.confirm[role=alertdialog]');

    buttonNamed('Очистити історію')!.focus();
    buttonNamed('Очистити історію')!.click();
    await harness.fixture.whenStable();

    expect(document.activeElement).toBe(buttonNamed('Скасувати'));
    expect(panel()!.hasAttribute('tabindex')).toBe(false);
    expect(panel()!.getAttribute('aria-labelledby')).toBe('clear-question');

    buttonNamed('Скасувати')!.click();
    await harness.fixture.whenStable();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(buttonNamed('Очистити історію'));

    buttonNamed('Очистити історію')!.click();
    await harness.fixture.whenStable();
    expect(document.activeElement).toBe(buttonNamed('Скасувати'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await harness.fixture.whenStable();
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(buttonNamed('Очистити історію'));
  });

  it('confirming removes prepround.history.v1 and prepround.seen.v1, prepround.prefs.v1 stays', async () => {
    memory.values.set(HISTORY_KEY, [entry(T1, 10, ['a'])]);
    memory.values.set(SEEN_KEY, { a: ['q1'] });
    await open('/history');
    TestBed.inject(I18n).setLanguage('uk');
    const prefs = memory.values.get(PREFS_KEY);
    expect(prefs).toBeDefined();

    buttonNamed('Очистити історію')!.click();
    await harness.fixture.whenStable();
    buttonNamed('Очистити')!.click();
    await harness.fixture.whenStable();

    expect(memory.values.has(HISTORY_KEY)).toBe(false);
    expect(memory.values.has(SEEN_KEY)).toBe(false);
    expect(memory.values.get(PREFS_KEY)).toEqual(prefs);
    expect(page().textContent).toContain('Історія порожня.');
  });

  it('broken JSON in prepround.history.v1: /history is empty and /history/:id goes back to it, nothing throws', async () => {
    const items = new Map<string, string>([[HISTORY_KEY, '[{"id": 1, "finishedAt": ']]);
    const backend = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as unknown as Storage;

    await open('/history', new WebJsonStorage(() => backend));
    expect(page().textContent).toContain('Історія порожня.');

    await harness.navigateByUrl('/history/1');
    expect(url()).toBe('/history');
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Question } from '../core/models';
import {
  ResultView,
  ResultViewModel,
  ReviewItemView,
  STRONG_FROM_PERCENT,
  TopicBand,
  WEAK_BELOW_PERCENT,
  firstArticleByTopic,
  sourceLinks,
  topicBand,
} from './result-view';
import { BROWSER_LANGUAGES, LanguageId } from '../core/i18n/languages';
import { ErrorHandler } from '@angular/core';
import { provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { THEORY_ENABLED } from '../core/config';
import { AppStorage, STORAGE } from '../core/storage';
import { I18n } from '../core/i18n/i18n.service';
import { ApiError, TheoryArticleSummary } from '../core/models';

/** No articles: the view asks for the theory list (PRP-090), these tests do not look at it. */
const noTheoryApi = { theory: () => of([]) };

const option = (key: number, isCorrect: boolean, text = `o${key}`) => ({ key, text, isCorrect });

/** The visible label of a source link: its text without the hidden "opens in a new tab" part. */
function visibleText(link: Element): string {
  const copy = link.cloneNode(true) as Element;
  copy.querySelectorAll('.sr-only').forEach((el) => el.remove());
  return copy.textContent?.trim() ?? '';
}

function question(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    topicId: 'topic-a',
    levelId: 'level-a',
    type: 'single',
    text: `Текст ${id}`,
    code: null,
    options: [option(2, false), option(0, true), option(1, false)],
    explanation: `Пояснення ${id}`,
    sources: [],
    ...overrides,
  };
}

function item(q: Question, selectedKeys: number[], correct: boolean): ReviewItemView {
  return { question: q, topicTitle: 'Тема А', levelTitle: 'Рівень А', selectedKeys, correct };
}

/** q1 right, q2 wrong, q3 without an answer, q4 right. */
function model(overrides: Partial<ResultViewModel> = {}): ResultViewModel {
  return {
    score: { correct: 2, total: 4, percent: 50 },
    elapsedMs: 125_000,
    topics: [
      { topicId: 'topic-b', title: 'Тема Б', correct: 0, total: 1 },
      { topicId: 'topic-a', title: 'Тема А', correct: 2, total: 3 },
    ],
    review: [
      item(question('q1'), [0], true),
      item(
        question('q2', {
          text: 'Питання <script>alert(1)</script> про `Task`',
          code: { lang: 'csharp', source: 'var xs = new List<int>();\n<b>bold</b>' },
          explanation: 'Бо <img src=x onerror=alert(1)> і `await`',
          options: [option(2, false), option(0, true, '<b>жирний</b>'), option(1, false)],
        }),
        [2],
        false,
      ),
      item(question('q3'), [], false),
      item(question('q4'), [0], true),
    ],
    ...overrides,
  };
}

describe('ResultView', () => {
  let fixture: ComponentFixture<ResultView>;

  beforeEach(() => {
    // The texts checked here are Ukrainian, and jsdom prefers en-US.
    TestBed.configureTestingModule({
      providers: [
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: ApiService, useValue: noTheoryApi },
      ],
    });
  });

  async function render(value: ResultViewModel): Promise<HTMLElement> {
    fixture = TestBed.createComponent(ResultView);
    fixture.componentRef.setInput('result', value);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const text = (root: HTMLElement, selector: string) =>
    root.querySelector(selector)?.textContent?.trim();
  const reviewIds = (root: HTMLElement) =>
    [...root.querySelectorAll('.review .meta')].map((el) => el.textContent?.trim());
  const verdicts = (root: HTMLElement) =>
    [...root.querySelectorAll('.review .verdict')].map((el) => el.textContent?.trim());

  async function toggleMistakes(root: HTMLElement): Promise<void> {
    const box = root.querySelector<HTMLInputElement>('input[type=checkbox][role=switch]')!;
    box.click();
    await fixture.whenStable();
  }

  it('shows the percent, "X з Y" and the elapsed time', async () => {
    const root = await render(model());

    expect(text(root, '.percent')).toBe('50%');
    expect(text(root, '.count')).toBe('2 з 4');
    expect(text(root, '.elapsed')).toBe('Витрачений час: 2:05');
  });

  it('formats the time as M:SS and from an hour on as H:MM:SS, by whole seconds', async () => {
    const cases: [number, string][] = [
      [0, '0:00'],
      [59_999, '0:59'],
      [600_000, '10:00'],
      [3_599_000, '59:59'],
      [3_600_000, '1:00:00'],
      [3_725_000, '1:02:05'],
      [6_000_000, '1:40:00'],
    ];
    for (const [elapsedMs, expected] of cases) {
      const root = await render(model({ elapsedMs }));
      expect(text(root, '.elapsed')).toBe(`Витрачений час: ${expected}`);
    }
  });

  it('lists the topics in the given order as "title: correct / total"', async () => {
    const root = await render(model());

    const rows = [...root.querySelectorAll('.topic')].map((row) => [
      row.querySelector('.topic-title')?.textContent?.trim(),
      row.querySelector('.topic-score')?.textContent?.trim(),
    ]);
    expect(rows).toEqual([
      ['Тема Б', '0 / 1'],
      ['Тема А', '2 / 3'],
    ]);
  });

  it('the review shows every question with its number, verdict, the user answer, the correct options and the explanation', async () => {
    const root = await render(model());

    expect(reviewIds(root)).toEqual([
      'Питання 1 · Тема А · Рівень А',
      'Питання 2 · Тема А · Рівень А',
      'Питання 3 · Тема А · Рівень А',
      'Питання 4 · Тема А · Рівень А',
    ]);
    expect(verdicts(root)).toEqual(['Правильно', 'Неправильно', 'Без відповіді', 'Правильно']);

    const wrong = root.querySelectorAll('.review')[1];
    expect(wrong.querySelector('.option.selected.wrong .option-text')?.textContent).toBe('o2');
    expect(wrong.querySelector('.option.selected')?.textContent).toContain('ваша відповідь');
    expect(wrong.querySelector('.option.correct .option-text')?.textContent).toBe('<b>жирний</b>');
    expect(wrong.querySelector('.option.correct')?.textContent).toContain('правильна');
    expect(wrong.querySelector('.explanation')?.textContent).toContain('Бо');

    const unanswered = root.querySelectorAll('.review')[2];
    expect(unanswered.querySelectorAll('.option.selected')).toHaveLength(0);
    expect(unanswered.textContent).not.toContain('ваша відповідь');
    expect(unanswered.querySelector('.option.correct .option-text')?.textContent).toBe('o0');
    expect(unanswered.querySelector('.explanation')?.textContent).toBe('Пояснення q3');
  });

  it('"Лише помилки" keeps only the wrong and the unanswered questions, with their test numbers; off brings all back', async () => {
    const root = await render(model());
    expect(root.querySelector('label.check')?.textContent?.trim()).toBe('Лише помилки (2)');

    await toggleMistakes(root);

    expect(reviewIds(root)).toEqual([
      'Питання 2 · Тема А · Рівень А',
      'Питання 3 · Тема А · Рівень А',
    ]);
    expect(verdicts(root)).toEqual(['Неправильно', 'Без відповіді']);

    await toggleMistakes(root);
    expect(reviewIds(root)).toHaveLength(4);
  });

  it('"Лише помилки" without mistakes says "Помилок немає."', async () => {
    const root = await render(
      model({
        score: { correct: 1, total: 1, percent: 100 },
        review: [item(question('q1'), [0], true)],
      }),
    );
    expect(root.textContent).not.toContain('Помилок немає.');

    await toggleMistakes(root);

    expect(root.querySelectorAll('.review')).toHaveLength(0);
    expect(text(root, '.muted')).toBe('Помилок немає.');
  });

  it('markup from the content shows as text in the question, options and explanation; the code block is <pre><code> text', async () => {
    const root = await render(model());
    const wrong = root.querySelectorAll('.review')[1];

    expect(root.querySelector('script, img, b')).toBeNull();
    expect(wrong.querySelector('.text')?.textContent).toBe(
      'Питання <script>alert(1)</script> про Task',
    );
    expect(wrong.querySelector('.text code')?.textContent).toBe('Task');
    expect(wrong.querySelector('.explanation')?.textContent).toBe(
      'Бо <img src=x onerror=alert(1)> і await',
    );

    const block = wrong.querySelector('pre.code > code')!;
    expect(block.textContent).toBe('var xs = new List<int>();\n<b>bold</b>');
    expect(block.children).toHaveLength(0);
    expect(root.querySelectorAll('pre')).toHaveLength(1);
  });

  it('review: null hides the review and its filter, the summary and topics stay', async () => {
    const root = await render(model({ review: null }));

    expect(text(root, '.percent')).toBe('50%');
    expect(root.querySelectorAll('.topic')).toHaveLength(2);
    expect(root.textContent).not.toContain('Розбір');
    expect(root.querySelector('input[role=switch]')).toBeNull();
    expect(root.querySelectorAll('.review')).toHaveLength(0);
  });

  it('marks topics with 1/3, 2/3 and 5/5 correct as data-band low, mid and high, with bars as wide as the share', async () => {
    const root = await render(
      model({
        topics: [
          { topicId: 'weak', title: 'Слабка', correct: 1, total: 3 },
          { topicId: 'middling', title: 'Середня', correct: 2, total: 3 },
          { topicId: 'strong', title: 'Сильна', correct: 5, total: 5 },
        ],
      }),
    );

    const rows = [...root.querySelectorAll<HTMLElement>('.topic')].map((row) => [
      row.querySelector('.topic-title')?.textContent?.trim(),
      row.dataset['band'],
      row.querySelector<HTMLElement>('.progress-fill')?.style.width,
    ]);
    expect(rows).toEqual([
      ['Слабка', 'low', '33%'],
      ['Середня', 'mid', '67%'],
      ['Сильна', 'high', '100%'],
    ]);
  });

  it('"Детальніше" under the explanation shows only https:// sources as links to a new tab, labelled by the host', async () => {
    const root = await render(
      model({
        review: [
          item(
            question('q1', {
              sources: [
                'https://learn.microsoft.com/en-us/dotnet/x',
                'http://a.com',
                'javascript:alert(1)',
              ],
            }),
            [0],
            true,
          ),
          item(question('q2', { sources: [] }), [0], true),
        ],
      }),
    );
    const [withSources, without] = [...root.querySelectorAll('.review')];

    const links = [...withSources.querySelectorAll('a')];
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://learn.microsoft.com/en-us/dotnet/x');
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')?.split(/\s+/)).toEqual(
      expect.arrayContaining(['noopener', 'noreferrer']),
    );
    expect(visibleText(links[0])).toBe('learn.microsoft.com');
    expect(links[0].querySelector('.sr-only')?.textContent).toBe('(відкривається в новій вкладці)');
    expect(withSources.querySelector('.sources-title')?.textContent?.trim()).toBe('Детальніше');
    // The block follows the explanation (inside the shared app-source-links host since PRP-068).
    expect(withSources.querySelector('.explanation + app-source-links .sources')).not.toBeNull();

    expect(without.querySelector('.sources')).toBeNull();
    expect(without.querySelector('a')).toBeNull();
    expect(without.textContent).not.toContain('Детальніше');
  });

  it('no block when every source is dropped (http, javascript:, broken https)', async () => {
    const root = await render(
      model({
        review: [
          item(
            question('q1', { sources: ['http://a.com', 'javascript:alert(1)', 'https://', ' https://x.com'] }),
            [0],
            true,
          ),
        ],
      }),
    );
    expect(root.querySelector('.review .sources')).toBeNull();
    expect(root.querySelector('.review a')).toBeNull();
  });

  it('a source with markup is text in the link, not HTML', async () => {
    const root = await render(
      model({
        review: [item(question('q1', { sources: ['https://x.com/<b>y</b>'] }), [0], true)],
      }),
    );
    const link = root.querySelector('.review .sources a')!;
    expect(link.querySelector('b')).toBeNull();
    // The only element inside is the hidden "opens in a new tab" text.
    expect([...link.children].map((el) => el.className)).toEqual(['sr-only']);
    expect(link.getAttribute('href')).toBe('https://x.com/<b>y</b>');
    expect(visibleText(link)).toBe('x.com');
  });
});

describe('ResultView in English', () => {
  it('titles the sources block "Learn more"', async () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: BROWSER_LANGUAGES, useValue: ['en'] },
        { provide: ApiService, useValue: noTheoryApi },
      ],
    });
    const fixture = TestBed.createComponent(ResultView);
    fixture.componentRef.setInput(
      'result',
      model({
        review: [item(question('q1', { sources: ['https://learn.microsoft.com/x'] }), [0], true)],
      }),
    );
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('.review .sources-title')?.textContent?.trim()).toBe('Learn more');
    const link = root.querySelector('.review .sources a')!;
    expect(visibleText(link)).toBe('learn.microsoft.com');
    expect(link.querySelector('.sr-only')?.textContent).toBe('(opens in a new tab)');
  });
});

describe('sourceLinks', () => {
  it('keeps https:// URLs with a host, strips a leading www. from the label, drops the rest', () => {
    expect(
      sourceLinks([
        'https://www.postgresql.org/docs/18/sql-select.html',
        'https://WWW.Example.com/A',
        'https://wwwexample.com/',
        'https://sub.www.example.com/',
        'HTTPS://upper.com/',
        'http://plain.com/',
        'ftp://x.com/',
        'https://',
        'https://exa mple.com/',
        '',
        42,
        null,
        undefined,
        { href: 'https://obj.com' },
      ]),
    ).toEqual([
      { href: 'https://www.postgresql.org/docs/18/sql-select.html', host: 'postgresql.org' },
      { href: 'https://WWW.Example.com/A', host: 'example.com' },
      { href: 'https://wwwexample.com/', host: 'wwwexample.com' },
      { href: 'https://sub.www.example.com/', host: 'sub.www.example.com' },
    ]);
  });

  it('shows a repeated URL once and keeps the source order', () => {
    expect(
      sourceLinks(['https://b.com/1', 'https://a.com/2', 'https://b.com/1', 'https://b.com/3']).map(
        (link) => link.href,
      ),
    ).toEqual(['https://b.com/1', 'https://a.com/2', 'https://b.com/3']);
  });

  it('returns nothing for no sources', () => {
    expect(sourceLinks([])).toEqual([]);
  });
});

describe('topicBand', () => {
  it('puts the bounds at exactly 50 % and 80 %: 1/2 is mid, 4/5 is high, 79/100 is mid, 0/1 is low', () => {
    expect(WEAK_BELOW_PERCENT).toBe(50);
    expect(STRONG_FROM_PERCENT).toBe(80);
    const cases: [number, number, TopicBand][] = [
      [0, 1, 'low'],
      [49, 100, 'low'],
      [1, 3, 'low'],
      [1, 2, 'mid'],
      [50, 100, 'mid'],
      [2, 3, 'mid'],
      [79, 100, 'mid'],
      // 79.5 % rounds to 80 %, but the band follows the exact share.
      [35, 44, 'mid'],
      [4, 5, 'high'],
      [80, 100, 'high'],
      [5, 5, 'high'],
    ];
    for (const [correct, total, band] of cases) {
      expect(topicBand(correct, total), `${correct}/${total}`).toBe(band);
    }
  });
});

function article(id: string, topicId: string, order: number): TheoryArticleSummary {
  return {
    id,
    fieldId: 'f',
    topicId,
    order,
    title: id,
    summary: '',
    levelIds: [],
    readingMinutes: 3,
    updatedAt: '2026-12-01T00:00:00Z',
  };
}

/** The theory list per language; `replies` set by a test can hold an answer back or fail it. */
class TheoryApi {
  readonly calls: LanguageId[] = [];
  lists: Partial<Record<LanguageId, TheoryArticleSummary[]>> = {};
  reply: ((language: LanguageId) => Observable<TheoryArticleSummary[]>) | null = null;

  constructor(private readonly language: () => LanguageId) {}

  theory(): Observable<TheoryArticleSummary[]> {
    const language = this.language();
    this.calls.push(language);
    return this.reply ? this.reply(language) : of(this.lists[language] ?? []);
  }
}

/** Keeps the language picked by a test out of the real localStorage. */
class MemoryStorage implements AppStorage {
  private readonly values = new Map<string, unknown>();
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

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

// PRP-090: "Почитати теорію" under a topic with mistakes leads to its first article in the language on screen.
describe('ResultView: theory links (PRP-090)', () => {
  let api: TheoryApi;
  let errors: RecordingErrorHandler;

  function setup(options: { language?: LanguageId; enabled?: boolean } = {}): void {
    errors = new RecordingErrorHandler();
    api = new TheoryApi(() => TestBed.inject(I18n).language());
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: BROWSER_LANGUAGES, useValue: [options.language ?? 'uk'] },
        { provide: ApiService, useValue: api },
        { provide: ErrorHandler, useValue: errors },
        { provide: THEORY_ENABLED, useValue: options.enabled ?? true },
        { provide: STORAGE, useValue: new MemoryStorage() },
      ],
    });
  }

  afterEach(() => expect(errors.errors).toEqual([]));

  async function render(topics: { topicId: string; correct: number; total: number }[]) {
    const fixture = TestBed.createComponent(ResultView);
    fixture.componentRef.setInput(
      'result',
      model({ topics: topics.map((t) => ({ ...t, title: `Тема ${t.topicId}` })), review: null }),
    );
    await fixture.whenStable();
    return fixture;
  }

  /** topicId → href of its link, for every topic row. */
  const links = (root: HTMLElement) =>
    Object.fromEntries(
      [...root.querySelectorAll('.topic')].map((row) => [
        row.querySelector('.topic-title')?.textContent?.replace('Тема ', '').trim(),
        row.querySelector('a.topic-theory')?.getAttribute('href') ?? null,
      ]),
    );

  it('3/5 with articles links to the first by order, labelled "Почитати теорію"; 5/5 with an article and 2/5 without have none', async () => {
    setup();
    api.lists.uk = [
      article('a-second', 'a', 2),
      article('full-first', 'full', 1),
      article('a-first', 'a', 1),
      article('other', 'zzz', 1),
    ];
    const fixture = await render([
      { topicId: 'none', correct: 2, total: 5 },
      { topicId: 'a', correct: 3, total: 5 },
      { topicId: 'full', correct: 5, total: 5 },
    ]);
    const root = fixture.nativeElement as HTMLElement;

    expect(links(root)).toEqual({ none: null, a: '/theory/a-first', full: null });
    expect(root.querySelector('a.topic-theory')?.textContent?.trim()).toBe('Почитати теорію');
  });

  it('0/3 (all wrong) also gets the link', async () => {
    setup();
    api.lists.uk = [article('a-1', 'a', 1)];
    const fixture = await render([{ topicId: 'a', correct: 0, total: 3 }]);

    expect(links(fixture.nativeElement)).toEqual({ a: '/theory/a-1' });
  });

  it('English without a translation of the article: no link; with one: "Read the theory"', async () => {
    setup({ language: 'en' });
    api.lists.uk = [article('a-1', 'a', 1)];
    api.lists.en = [article('b-1', 'b', 1)];
    const fixture = await render([
      { topicId: 'a', correct: 1, total: 5 },
      { topicId: 'b', correct: 1, total: 5 },
    ]);
    const root = fixture.nativeElement as HTMLElement;

    expect(api.calls).toEqual(['en']);
    expect(links(root)).toEqual({ a: null, b: '/theory/b-1' });
    expect(root.querySelector('a.topic-theory')?.textContent?.trim()).toBe('Read the theory');
  });

  it('a failed list: no links, no error text, the result shows as usual', async () => {
    setup();
    api.reply = () => throwError(() => new ApiError('Теорія недоступна.'));
    const fixture = await render([{ topicId: 'a', correct: 1, total: 5 }]);
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('a.topic-theory')).toBeNull();
    expect(root.querySelector('[role=alert], .error')).toBeNull();
    expect(root.textContent).not.toContain('Теорія недоступна');
    expect(root.querySelectorAll('.topic')).toHaveLength(1);
    expect(root.querySelector('.percent')?.textContent?.trim()).toBe('50%');
  });

  it('THEORY_ENABLED=false: no request and no links', async () => {
    setup({ enabled: false });
    api.lists.uk = [article('a-1', 'a', 1)];
    const fixture = await render([{ topicId: 'a', correct: 1, total: 5 }]);

    expect(api.calls).toEqual([]);
    expect((fixture.nativeElement as HTMLElement).querySelector('a.topic-theory')).toBeNull();
  });

  it('asks once per language: many topics and a second result send nothing more; a switch asks the new language once', async () => {
    setup();
    api.lists.uk = [article('a-1', 'a', 1), article('b-1', 'b', 1)];
    api.lists.en = [article('a-en', 'a', 1)];
    const first = await render([
      { topicId: 'a', correct: 1, total: 5 },
      { topicId: 'b', correct: 1, total: 5 },
      { topicId: 'c', correct: 1, total: 5 },
    ]);
    const second = await render([{ topicId: 'b', correct: 0, total: 2 }]);
    expect(api.calls).toEqual(['uk']);
    expect(links(second.nativeElement)).toEqual({ b: '/theory/b-1' });

    const i18n = TestBed.inject(I18n);
    i18n.setLanguage('en');
    await first.whenStable();
    await second.whenStable();
    expect(api.calls).toEqual(['uk', 'en']);
    expect(links(first.nativeElement)).toEqual({ a: '/theory/a-en', b: null, c: null });

    i18n.setLanguage('uk');
    await first.whenStable();
    await second.whenStable();
    expect(api.calls).toEqual(['uk', 'en']);
    expect(links(first.nativeElement)).toEqual({ a: '/theory/a-1', b: '/theory/b-1', c: null });
  });

  it('while the list of the new language is on its way, the old one gives no links', async () => {
    setup();
    api.lists.uk = [article('a-1', 'a', 1)];
    const fixture = await render([{ topicId: 'a', correct: 1, total: 5 }]);
    expect(links(fixture.nativeElement)).toEqual({ a: '/theory/a-1' });

    const pending = new Subject<TheoryArticleSummary[]>();
    api.reply = () => pending;
    TestBed.inject(I18n).setLanguage('en');
    await fixture.whenStable();
    expect(links(fixture.nativeElement)).toEqual({ a: null });

    pending.next([article('a-en', 'a', 1)]);
    pending.complete();
    await fixture.whenStable();
    expect(links(fixture.nativeElement)).toEqual({ a: '/theory/a-en' });
  });
});

describe('firstArticleByTopic', () => {
  it('picks the smallest order per topic, whatever the list order', () => {
    const map = firstArticleByTopic([
      article('a-3', 'a', 3),
      article('b-1', 'b', 1),
      article('a-1', 'a', 1),
      article('a-2', 'a', 2),
    ]);
    expect(Object.fromEntries(map)).toEqual({ a: 'a-1', b: 'b-1' });
  });

  it('is empty for no articles', () => {
    expect(firstArticleByTopic([]).size).toBe(0);
  });
});

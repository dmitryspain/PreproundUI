import { Location, ViewportScroller } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ErrorHandler } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { NEVER, Observable, Subject, of } from 'rxjs';
import { App } from '../app';
import { appConfig } from '../app.config';
import { routes } from '../app.routes';
import { ApiService } from '../core/api.service';
import { CLOCK } from '../core/clock';
import { Catalog, Field, Question, Test, TestRequest, TestSetup } from '../core/models';
import { TestSessionService } from '../core/test-session.service';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';

/** `/` renders Setup during a redirect, so the catalog never arrives instead of hitting the network. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  test: Test = { questions: [] };

  getCatalog(): Observable<Catalog> {
    return NEVER;
  }

  createTest(_request: TestRequest): Observable<Test> {
    return of(this.test);
  }
}

/** Time stands still until a test moves it and fires a tick by hand. */
class FakeClock {
  time = Date.UTC(2026, 10, 14, 12, 0, 0);
  readonly ticks = new Subject<void>();

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
    this.ticks.next();
  }
}

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

const option = (key: number, isCorrect: boolean, text = `o${key}`) => ({ key, text, isCorrect });

/** Shuffled options: in the file the correct one is the first (key 0), on screen it must not be. */
const SINGLE: Question = {
  id: 'q-single',
  topicId: 'topic-a',
  levelId: 'level-b',
  type: 'single',
  text: 'Що робить `AsNoTracking()`? <script>alert(1)</script>',
  code: { lang: 'csharp', source: 'var xs = new List<int>();\n<b>bold</b>' },
  options: [option(2, false), option(0, true), option(1, false)],
  explanation: 'Бо `ChangeTracker` <img src=x onerror=alert(1)>',
  sources: [],
};

const MULTIPLE: Question = {
  id: 'q-multiple',
  topicId: 'topic-b',
  levelId: 'level-a',
  type: 'multiple',
  text: 'Оберіть усі правильні',
  code: null,
  options: [option(1, false), option(0, true), option(2, true)],
  explanation: 'Пояснення 2',
  sources: [],
};

const THIRD: Question = {
  id: 'q-third',
  topicId: 'topic-a',
  levelId: 'level-a',
  type: 'single',
  text: 'Третє',
  code: null,
  options: [option(1, true), option(0, false)],
  explanation: 'Пояснення 3',
  sources: [],
};

const FIELD: Field = {
  id: 'f',
  title: 'F',
  levels: [
    { id: 'level-a', title: 'Рівень А', rank: 1 },
    { id: 'level-b', title: 'Рівень Б', rank: 2 },
  ],
  directions: [],
  topics: [
    { id: 'topic-a', title: 'Тема А', description: '', questionCounts: {}, icon: null },
    { id: 'topic-b', title: 'Тема Б', description: '', questionCounts: {}, icon: null },
  ],
};

function setup(timerEnabled: boolean): TestSetup {
  return {
    fieldId: 'f',
    levelIds: ['level-a', 'level-b'],
    total: 10,
    topics: [{ topicId: 'topic-a', max: 10, count: 10 }],
    timerEnabled,
  };
}

describe('Test page', () => {
  let api: FakeApi;
  let clock: FakeClock;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;
  let sessions: TestSessionService;
  let consoleError: ReturnType<typeof vi.spyOn>;
  let consoleWarn: ReturnType<typeof vi.spyOn>;

  beforeEach(async () => {
    api = new FakeApi();
    api.test = { questions: [SINGLE, MULTIPLE, THIRD] };
    clock = new FakeClock();
    errors = new RecordingErrorHandler();
    consoleError = vi.spyOn(console, 'error');
    consoleWarn = vi.spyOn(console, 'warn');
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useValue: api },
        { provide: CLOCK, useValue: clock },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    sessions = TestBed.inject(TestSessionService);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    expect(errors.errors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
    consoleError.mockRestore();
    consoleWarn.mockRestore();
  });

  async function open(timerEnabled = true): Promise<void> {
    await sessions.start(setup(timerEnabled), FIELD);
    await harness.navigateByUrl('/test');
  }

  /** Lets the awaited navigation inside `finish()` run. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  const page = () => harness.routeNativeElement as HTMLElement;
  const url = () => TestBed.inject(Router).url;
  const inputs = () => [...page().querySelectorAll<HTMLInputElement>('.options input')];
  const optionTexts = () =>
    [...page().querySelectorAll('.option-text')].map((el) => el.textContent);
  const checkedKeys = () =>
    inputs()
      .filter((input) => input.checked)
      .map((input) => Number(input.value));
  const selectedRows = () =>
    [...page().querySelectorAll('.option.selected .option-text')].map((el) => el.textContent);
  const button = (label: string) =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  const states = () =>
    [...page().querySelectorAll('.cell')].map((cell) => cell.getAttribute('data-state'));
  const timer = () => page().querySelector('.timer[role=timer]')?.textContent?.trim() ?? null;

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await harness.fixture.whenStable();
  }

  /** What a keyboard does to a box in a browser (Space, arrows): it checks the box and fires change. */
  async function pressInto(input: HTMLInputElement): Promise<void> {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    input.checked = !input.checked || input.type === 'radio';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await harness.fixture.whenStable();
  }

  it('a direct visit to /test without a test redirects to /', async () => {
    await harness.navigateByUrl('/test');

    expect(url()).toBe('/');
  });

  it('shows "1 / 3", the topic and level titles from the catalog and options in the API order 2, 0, 1 (not by key)', async () => {
    await open();

    expect(page().querySelector('.position')?.textContent?.trim()).toBe('1 / 3');
    expect(page().querySelector('.meta')?.textContent).toContain('Тема А');
    expect(page().querySelector('.meta')?.textContent).toContain('Рівень Б');
    expect(inputs().map((input) => Number(input.value))).toEqual([2, 0, 1]);
    expect(optionTexts()).toEqual(['o2', 'o0', 'o1']);
  });

  it('single uses radios without the hint, multiple uses checkboxes with "Кілька правильних відповідей"', async () => {
    await open();
    expect(inputs().every((input) => input.type === 'radio')).toBe(true);
    expect(page().textContent).not.toContain('Кілька правильних відповідей');

    await click(button('Далі'));

    expect(inputs().every((input) => input.type === 'checkbox')).toBe(true);
    expect(page().querySelector('legend')?.textContent).toContain('Кілька правильних відповідей');
  });

  it('every option is a label wrapping its input', async () => {
    await open();

    for (const input of inputs()) {
      expect(input.parentElement?.tagName).toBe('LABEL');
      expect(input.parentElement?.classList).toContain('option');
    }
  });

  it('a click on the option text (not the input) selects the option', async () => {
    await open();

    await click(page().querySelectorAll<HTMLElement>('.option-text')[2]);

    expect(checkedKeys()).toEqual([1]);
    expect(selectedRows()).toEqual(['o1']);
  });

  it('"Перевірити" is disabled until an option is selected', async () => {
    await open();
    expect(button('Перевірити').disabled).toBe(true);

    await click(inputs()[0]);

    expect(button('Перевірити').disabled).toBe(false);
  });

  it('without "Перевірити" the answer can change by click and by keyboard, also after leaving the question', async () => {
    await open();

    await click(inputs()[0]);
    await click(page().querySelectorAll<HTMLElement>('.option-text')[1]);
    expect(checkedKeys()).toEqual([0]);
    await pressInto(inputs()[2]);
    expect(checkedKeys()).toEqual([1]);

    await click(button('Далі'));
    await click(inputs()[0]);
    await click(inputs()[2]);
    await click(inputs()[0]);
    expect(checkedKeys()).toEqual([2]);
    await click(button('Назад'));
    await click(inputs()[1]);

    expect(checkedKeys()).toEqual([0]);
  });

  it('after "Перевірити" neither a click nor the keyboard changes the answer, and the inputs are disabled', async () => {
    await open();
    await click(inputs()[0]); // key 2, wrong
    await click(button('Перевірити'));

    expect(inputs().every((input) => input.disabled)).toBe(true);
    inputs()[1].focus();
    expect(document.activeElement).not.toBe(inputs()[1]);

    await click(inputs()[1]);
    await click(page().querySelectorAll<HTMLElement>('.option-text')[2]);
    await pressInto(inputs()[1]);
    await pressInto(inputs()[2]);
    expect(checkedKeys()).toEqual([2]);
    expect(selectedRows()).toEqual(['o2']);

    // Still locked after going away and back.
    await click(button('Далі'));
    await click(button('Назад'));
    await pressInto(inputs()[1]);
    expect(checkedKeys()).toEqual([2]);
    expect(button('Перевірити').disabled).toBe(true);
  });

  it('after "Перевірити" a multiple answer cannot be unchecked or extended', async () => {
    await open();
    await click(button('Далі'));
    await click(inputs()[1]); // key 0
    await click(button('Перевірити'));

    await pressInto(inputs()[1]);
    await pressInto(inputs()[2]);

    expect(checkedKeys()).toEqual([0]);
    expect(page().querySelector('.verdict')?.textContent?.trim()).toBe('Неправильно');
  });

  it('"Перевірити" shows the verdict, marks the correct options and the wrong pick, and shows the explanation', async () => {
    await open();
    expect(page().querySelector('.verdict')).toBeNull();
    expect(page().querySelector('.explanation')).toBeNull();

    await click(inputs()[0]); // key 2, wrong
    await click(button('Перевірити'));

    expect(page().querySelector('.verdict')?.textContent?.trim()).toBe('Неправильно');
    expect(
      [...page().querySelectorAll('.option.correct .option-text')].map((el) => el.textContent),
    ).toEqual(['o0']);
    expect(
      [...page().querySelectorAll('.option.wrong .option-text')].map((el) => el.textContent),
    ).toEqual(['o2']);
    expect(page().querySelector('.option.correct')?.textContent).toContain('правильна');
    expect(page().querySelector('.explanation')?.textContent).toContain('ChangeTracker');

    await click(button('Далі'));
    await click(inputs()[1]);
    await click(inputs()[2]);
    await click(button('Перевірити'));
    expect(page().querySelector('.verdict')?.textContent?.trim()).toBe('Правильно');
    expect(page().querySelectorAll('.option.wrong')).toHaveLength(0);
  });

  it('the number grid shows unanswered, answered, checked right and checked wrong, and marks the current question', async () => {
    await open();
    expect(states()).toEqual(['unanswered', 'unanswered', 'unanswered']);

    await click(inputs()[1]); // key 0, right
    expect(states()).toEqual(['answered', 'unanswered', 'unanswered']);
    await click(button('Перевірити'));
    expect(states()).toEqual(['correct', 'unanswered', 'unanswered']);

    await click(page().querySelectorAll<HTMLButtonElement>('.cell')[2]);
    expect(page().querySelector('.position')?.textContent?.trim()).toBe('3 / 3');
    expect(page().querySelectorAll('.cell')[2].getAttribute('aria-current')).toBe('step');
    expect(page().querySelectorAll('[aria-current]')).toHaveLength(1);
    await click(inputs()[1]); // key 0, wrong
    await click(button('Перевірити'));

    expect(states()).toEqual(['correct', 'unanswered', 'incorrect']);

    // Unchecking the only box of an unchecked multiple answer makes it unanswered again.
    await click(page().querySelectorAll<HTMLButtonElement>('.cell')[1]);
    await click(inputs()[0]);
    expect(states()[1]).toBe('answered');
    await click(inputs()[0]);
    expect(states()[1]).toBe('unanswered');
  });

  it('"Завершити тест" with unanswered questions asks in the page (not confirm()) with their count; "Продовжити тест" goes back', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await open();
    await click(inputs()[0]);

    await click(button('Завершити тест'));

    const dialog = page().querySelector('.confirm[role=alertdialog]');
    expect(dialog?.textContent).toContain('Питань без відповіді: 2');
    expect(confirm).not.toHaveBeenCalled();
    expect(sessions.result()).toBeNull();

    await click(button('Продовжити тест'));
    expect(page().querySelector('.confirm')).toBeNull();
    expect(url()).toBe('/test');

    await click(button('Завершити тест'));
    await click(button('Завершити'));
    await settle();

    expect(sessions.result()?.answers).toEqual({ 'q-single': [2] });
    expect(url()).toBe('/result');
    expect(confirm).not.toHaveBeenCalled();
    confirm.mockRestore();
  });

  it('"Завершити тест" with every question answered finishes at once and passes the answers to finish()', async () => {
    await open(false);
    await click(inputs()[1]);
    await click(button('Далі'));
    await click(inputs()[1]);
    await click(inputs()[2]);
    await click(button('Далі'));
    await click(inputs()[1]);

    await click(button('Завершити тест'));
    await settle();

    expect(page().querySelector('.confirm')).toBeNull();
    expect(sessions.result()?.answers).toEqual({
      'q-single': [0],
      'q-multiple': [0, 2],
      'q-third': [0],
    });
    expect(sessions.result()?.score).toEqual({ correct: 2, total: 3, percent: 67 });
    expect(url()).toBe('/result');
  });

  it('timer with a fake CLOCK: 3 questions start from 3:00, count down, and finish the test at 0', async () => {
    const t0 = clock.time;
    await open(true);
    expect(timer()).toBe('Залишилось 3:00');

    clock.advance(1000);
    await harness.fixture.whenStable();
    expect(timer()).toBe('Залишилось 2:59');

    await click(inputs()[1]);
    clock.advance(178_000);
    await harness.fixture.whenStable();
    expect(timer()).toBe('Залишилось 0:01');
    expect(sessions.result()).toBeNull();

    clock.time = t0 + 180_400;
    clock.ticks.next();
    await settle();

    expect(sessions.result()?.answers).toEqual({ 'q-single': [0] });
    expect(sessions.result()?.elapsedMs).toBe(180_000);
    expect(url()).toBe('/result');
  });

  it('the timer pill turns .neg only under 60 s left', async () => {
    await open(true);
    const pill = () => page().querySelector('.timer[role=timer]')!;
    expect(pill().classList.contains('neg')).toBe(false);

    clock.advance(120_000);
    await harness.fixture.whenStable();
    expect(timer()).toBe('Залишилось 1:00');
    expect(pill().classList.contains('neg')).toBe(false);

    clock.advance(1000);
    await harness.fixture.whenStable();
    expect(timer()).toBe('Залишилось 0:59');
    expect(pill().classList.contains('neg')).toBe(true);
  });

  it('the progress bar in the top strip fills by the share of questions with an answer, checked or not', async () => {
    await open(true);
    const fill = () => page().querySelector<HTMLElement>('.bar .progress-fill')!.style.width;
    expect(fill()).toBe('0%');

    await click(inputs()[0]);
    expect(fill()).toMatch(/^33\.33/);

    await click(button('Перевірити'));
    await click(button('Далі'));
    await click(inputs()[0]);
    expect(fill()).toMatch(/^66\.66/);

    // Unchecking the only box of a multiple answer leaves the question without an answer again.
    await click(inputs()[0]);
    expect(fill()).toMatch(/^33\.33/);
  });

  it('the timer shows H:MM:SS from an hour on (100 questions → 1:40:00)', async () => {
    api.test = {
      questions: Array.from({ length: 100 }, (_, i) => ({ ...THIRD, id: `q${i}` })),
    };
    await open(true);

    expect(timer()).toBe('Залишилось 1:40:00');
  });

  it('with the timer off there is no countdown and no finish by time, but the elapsed time is counted', async () => {
    const finish = vi.spyOn(sessions, 'finish');
    await open(false);

    expect(page().querySelector('.timer')).toBeNull();
    clock.advance(3 * 60_000);
    clock.advance(10 * 3600_000);
    await settle();
    expect(page().querySelector('.timer')).toBeNull();
    expect(finish).not.toHaveBeenCalled();
    expect(url()).toBe('/test');

    await click(button('Завершити тест'));
    await click(button('Завершити'));
    await settle();

    expect(finish).toHaveBeenCalledTimes(1);
    expect(sessions.result()?.elapsedMs).toBe(3 * 60_000 + 10 * 3600_000);
  });

  it('after the test is finished /test redirects to /', async () => {
    await open(false);
    await click(button('Завершити тест'));
    await click(button('Завершити'));
    await settle();

    await harness.navigateByUrl('/test');

    expect(url()).toBe('/');
  });

  it('content text is escaped: <script> and <img> stay text, backticks become <code>, the code block is <pre><code> text', async () => {
    await open();

    const text = page().querySelector('.text')!;
    expect(text.querySelector('script')).toBeNull();
    expect(text.textContent).toBe('Що робить AsNoTracking()? <script>alert(1)</script>');
    expect(text.querySelector('code')?.textContent).toBe('AsNoTracking()');

    const block = page().querySelector('pre.code > code')!;
    expect(block.textContent).toBe('var xs = new List<int>();\n<b>bold</b>');
    expect(block.children).toHaveLength(0);

    await click(inputs()[0]);
    await click(button('Перевірити'));
    const explanation = page().querySelector('.explanation')!;
    expect(explanation.querySelector('img')).toBeNull();
    expect(explanation.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(explanation.querySelector('code')?.textContent).toBe('ChangeTracker');
  });

  describe('"Детальніше" after "Перевірити" (PRP-068)', () => {
    const URL_MS = 'https://learn.microsoft.com/en-us/x';
    const sources = () => page().querySelector('.feedback .sources');
    const links = () => [...page().querySelectorAll<HTMLAnchorElement>('.sources a')];
    const visibleText = (link: Element) => {
      const copy = link.cloneNode(true) as Element;
      copy.querySelectorAll('.sr-only').forEach((el) => el.remove());
      return copy.textContent?.trim();
    };

    it('shows the host link under the explanation only after the check; none before', async () => {
      api.test = { questions: [{ ...SINGLE, sources: [URL_MS] }, MULTIPLE, THIRD] };
      await open();

      await click(inputs()[1]);
      expect(page().querySelector('.sources')).toBeNull();
      expect(page().querySelector('a[target=_blank]')).toBeNull();

      await click(button('Перевірити'));

      expect(page().querySelector('.feedback .explanation + app-source-links .sources')).not.toBeNull();
      expect(links()).toHaveLength(1);
      expect(links()[0].getAttribute('href')).toBe(URL_MS);
      expect(links()[0].getAttribute('target')).toBe('_blank');
      expect(links()[0].getAttribute('rel')?.split(/\s+/)).toEqual(
        expect.arrayContaining(['noopener', 'noreferrer']),
      );
      expect(visibleText(links()[0])).toBe('learn.microsoft.com');
      expect(links()[0].querySelector('.sr-only')?.textContent).toBe('(відкривається в новій вкладці)');
      expect(sources()?.querySelector('.sources-title')?.textContent?.trim()).toBe('Детальніше');
    });

    it('with sources: [] the checked question has no .sources block', async () => {
      await open();
      await click(inputs()[1]);
      await click(button('Перевірити'));

      expect(page().querySelector('.feedback')).not.toBeNull();
      expect(page().querySelector('.sources')).toBeNull();
    });

    it('http:// and javascript: sources are dropped on the test screen too', async () => {
      api.test = {
        questions: [{ ...SINGLE, sources: ['http://a.com', 'javascript:alert(1)', URL_MS] }, MULTIPLE, THIRD],
      };
      await open();
      await click(inputs()[1]);
      await click(button('Перевірити'));

      expect(links().map((link) => link.getAttribute('href'))).toEqual([URL_MS]);
    });

    it('the hidden text follows the language: "(opens in a new tab)" in English', async () => {
      api.test = { questions: [{ ...SINGLE, sources: [URL_MS] }, MULTIPLE, THIRD] };
      await open();
      const i18n = TestBed.inject(I18n);
      // The choice is saved on the device; give it back so the next tests stay Ukrainian.
      try {
        i18n.setLanguage('en');
        await harness.fixture.whenStable();
        await click(inputs()[1]);
        await click(button('Check'));

        expect(links()[0].querySelector('.sr-only')?.textContent).toBe('(opens in a new tab)');
        expect(sources()?.querySelector('.sources-title')?.textContent?.trim()).toBe('Learn more');
      } finally {
        i18n.setLanguage('uk');
      }
    });

    it('a click on the link keeps the timer running and the checked answer', async () => {
      api.test = { questions: [{ ...SINGLE, sources: [URL_MS] }, MULTIPLE, THIRD] };
      await open(true);
      await click(inputs()[1]);
      await click(button('Перевірити'));
      clock.advance(5000);
      await harness.fixture.whenStable();
      expect(timer()).toBe('Залишилось 2:55');

      // jsdom does not open tabs; stop the default after the app has seen the click.
      const stop = (event: Event) => event.preventDefault();
      document.addEventListener('click', stop);
      try {
        await click(links()[0]);
      } finally {
        document.removeEventListener('click', stop);
      }
      clock.advance(1000);
      await harness.fixture.whenStable();

      expect(url()).toBe('/test');
      expect(timer()).toBe('Залишилось 2:54');
      expect(checkedKeys()).toEqual([0]);
      expect(inputs().every((input) => input.disabled)).toBe(true);
      expect(sessions.result()).toBeNull();
    });
  });

  it('beforeunload asks while the test is in progress', async () => {
    await open();

    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
  });
});

/** Pretends the page is scrolled down, so a move to the top can be seen. */
class FakeViewport {
  position: [number, number] = [0, 500];
  readonly moves: [number, number][] = [];

  getScrollPosition(): [number, number] {
    return this.position;
  }

  scrollToPosition(position: [number, number]): void {
    this.moves.push(position);
    this.position = position;
  }

  setOffset(): void {}
  scrollToAnchor(): void {}
  setHistoryScrollRestoration(): void {}
}

describe('Test page scrolling', () => {
  let viewport: FakeViewport;
  let harness: RouterTestingHarness;
  let sessions: TestSessionService;

  beforeEach(async () => {
    const api = new FakeApi();
    api.test = { questions: [SINGLE, MULTIPLE, THIRD] };
    viewport = new FakeViewport();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useValue: api },
        { provide: CLOCK, useValue: new FakeClock() },
        { provide: ViewportScroller, useValue: viewport },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    sessions = TestBed.inject(TestSessionService);
    harness = await RouterTestingHarness.create();
    await sessions.start(setup(false), FIELD);
    await harness.navigateByUrl('/test');
  });

  const page = () => harness.routeNativeElement as HTMLElement;
  const button = (label: string) =>
    [...page().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  const position = () => page().querySelector('.position')?.textContent?.trim();

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await harness.fixture.whenStable();
  }

  it('"Далі", "Назад" and a click on a grid cell scroll a scrolled page to the top', async () => {
    expect(viewport.moves).toEqual([]);

    await click(button('Далі'));
    expect(position()).toBe('2 / 3');
    expect(viewport.moves).toEqual([[0, 0]]);

    viewport.position = [0, 800];
    await click(button('Назад'));
    expect(position()).toBe('1 / 3');
    expect(viewport.moves).toEqual([
      [0, 0],
      [0, 0],
    ]);

    viewport.position = [0, 300];
    await click(page().querySelectorAll<HTMLButtonElement>('.cell')[2]);
    expect(position()).toBe('3 / 3');
    expect(viewport.moves).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it('a page already at the top is not scrolled, and choosing an option does not scroll', async () => {
    viewport.position = [0, 0];
    await click(button('Далі'));
    expect(viewport.moves).toEqual([]);

    viewport.position = [0, 400];
    await click(page().querySelectorAll<HTMLInputElement>('.options input')[0]);
    expect(viewport.moves).toEqual([]);
  });
});

describe('Leaving a running test', () => {
  let api: FakeApi;
  let clock: FakeClock;
  let errors: RecordingErrorHandler;
  let sessions: TestSessionService;
  let router: Router;
  let location: Location;
  let fixture: ComponentFixture<App>;

  beforeEach(async () => {
    api = new FakeApi();
    api.test = { questions: [SINGLE, MULTIPLE, THIRD] };
    clock = new FakeClock();
    errors = new RecordingErrorHandler();
    const viewport = new FakeViewport();
    viewport.position = [0, 0];
    TestBed.configureTestingModule({
      providers: [
        // The real router config, `canceledNavigationResolution: 'computed'` included.
        ...appConfig.providers,
        provideLocationMocks(),
        { provide: ApiService, useValue: api },
        { provide: CLOCK, useValue: clock },
        { provide: ErrorHandler, useValue: errors },
        { provide: ViewportScroller, useValue: viewport },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    sessions = TestBed.inject(TestSessionService);
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
    fixture = TestBed.createComponent(App);
    // What bootstrap does: the router starts listening to "Back" and "Forward".
    router.initialNavigation();
    await router.navigateByUrl('/setup');
    await sessions.start(setup(true), FIELD);
    await router.navigateByUrl('/test');
    await fixture.whenStable();
  });

  afterEach(() => {
    expect(errors.errors).toEqual([]);
  });

  const root = () => fixture.nativeElement as HTMLElement;
  const panel = () => root().querySelector<HTMLElement>('.leave[role=alertdialog]');
  const logo = () => root().querySelector<HTMLAnchorElement>('header a.logo')!;
  const button = (label: string) =>
    [...root().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  const position = () => root().querySelector('.position')?.textContent?.trim();
  const timer = () => root().querySelector('.timer[role=timer]')?.textContent?.trim();

  /** `whenStable()` would wait for the navigation held by the guard, so the page is rendered by hand. */
  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await settle();
  }

  it('the logo asks in the page (not confirm()), focuses "Залишитись" (PRP-043); "Залишитись" keeps the question, the answer and the running timer', async () => {
    const confirm = vi.spyOn(window, 'confirm');
    await click(button('Далі'));
    await click(root().querySelectorAll<HTMLInputElement>('.options input')[0]);
    expect(position()).toBe('2 / 3');

    await click(logo());

    expect(panel()?.textContent).toContain('Вийти з тесту? Відповіді не збережуться.');
    // WAI-ARIA alertdialog: the safe answer takes the focus, the panel itself is not focusable (PRP-043).
    expect(document.activeElement).toBe(button('Залишитись'));
    expect(panel()!.hasAttribute('tabindex')).toBe(false);
    expect(panel()!.getAttribute('aria-labelledby')).toBe('leave-question');
    expect(confirm).not.toHaveBeenCalled();
    expect(router.url).toBe('/test');

    // The timer keeps going while the panel is open.
    clock.advance(5000);
    await settle();
    expect(timer()).toBe('Залишилось 2:55');

    await click(button('Залишитись'));

    expect(panel()).toBeNull();
    expect(router.url).toBe('/test');
    expect(location.path()).toBe('/test');
    expect(position()).toBe('2 / 3');
    expect(root().querySelectorAll<HTMLInputElement>('.options input')[0].checked).toBe(true);
    expect(sessions.inProgress()).toBe(true);
    expect(timer()).toBe('Залишилось 2:55');
    // The header is still the one of a running test.
    expect(root().querySelector('header app-language-switch')).toBeNull();
    confirm.mockRestore();
  });

  it('keyboard: the focused logo → Enter → "Залишитись" has the focus; Escape closes the panel and gives the focus back to the logo (PRP-043)', async () => {
    logo().focus();
    expect(document.activeElement).toBe(logo());

    await click(logo());
    expect(document.activeElement).toBe(button('Залишитись'));

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();

    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(logo());
  });

  it('"Залишитись" gives the focus back to where it was before the panel (PRP-043)', async () => {
    logo().focus();
    await click(logo());

    await click(button('Залишитись'));

    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(logo());
  });

  it('Escape cancels like "Залишитись"', async () => {
    await click(logo());
    expect(panel()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();

    expect(panel()).toBeNull();
    expect(router.url).toBe('/test');
    expect(sessions.inProgress()).toBe(true);
  });

  it('"Вийти" drops the test and goes home; the header gets its links and language switch back; /test and /result redirect to /', async () => {
    await click(logo());
    await click(button('Вийти'));

    expect(router.url).toBe('/');
    expect(sessions.session()).toBeNull();
    expect(sessions.result()).toBeNull();
    expect(sessions.inProgress()).toBe(false);
    expect(root().querySelector('header a[href="/settings"]')).not.toBeNull();
    expect(root().querySelector('header app-language-switch')).not.toBeNull();

    await router.navigateByUrl('/test');
    expect(router.url).toBe('/');
    await router.navigateByUrl('/result');
    expect(router.url).toBe('/');
  });

  it('browser "Back" asks too; after "Залишитись" the URL stays /test and "Back" asks again; "Вийти" lands on the previous page', async () => {
    location.back();
    await settle();

    expect(panel()).not.toBeNull();

    await click(button('Залишитись'));
    expect(location.path()).toBe('/test');
    expect(router.url).toBe('/test');
    expect(sessions.inProgress()).toBe(true);

    location.back();
    await settle();
    expect(panel()).not.toBeNull();

    await click(button('Вийти'));
    expect(location.path()).toBe('/setup');
    expect(router.url).toBe('/setup');
    expect(sessions.session()).toBeNull();
  });

  it('"Завершити тест" goes to /result without asking', async () => {
    await click(button('Завершити тест'));
    await click(button('Завершити'));

    expect(panel()).toBeNull();
    expect(router.url).toBe('/result');
    expect(sessions.result()).not.toBeNull();
  });

  it('the end of time goes to /result without asking, also while the "leave" panel is open', async () => {
    await click(logo());
    expect(panel()).not.toBeNull();

    clock.advance(180_000);
    await settle();

    expect(router.url).toBe('/result');
    expect(sessions.result()?.elapsedMs).toBe(180_000);
    expect(panel()).toBeNull();
  });
});

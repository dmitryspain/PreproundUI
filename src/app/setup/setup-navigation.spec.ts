import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of } from 'rxjs';
import { routes } from '../app.routes';
import { ApiService } from '../core/api.service';
import { CLOCK } from '../core/clock';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES, LanguageId } from '../core/i18n/languages';
import { Catalog, Field, HistoryEntry, Test, TestRequest, TestSetup } from '../core/models';
import { AppStorage, STORAGE } from '../core/storage';
import { TestSessionService } from '../core/test-session.service';
import { Setup } from './setup';

// PRP-043: "Нові налаштування" opens /setup with the settings of the test just finished, and /setup follows
// a `?stack=` that changes on the open page.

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

class FakeClock {
  time = Date.UTC(2026, 10, 14, 12, 0, 0);
  readonly ticks = new Subject<void>();
  now(): number {
    return this.time;
  }
}

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

/** The catalog in the language of the moment of the request; `hold` keeps the answer until `release()`. */
class FakeApi {
  /** No theory articles: `ResultView` asks for the list (PRP-090), and no topic gets a link here. */
  theory(): Observable<never[]> {
    return of([]);
  }

  hold = false;
  readonly requests: TestRequest[] = [];
  private readonly held: { language: LanguageId; reply: Subject<Catalog> }[] = [];

  getCatalog(): Observable<Catalog> {
    const language = TestBed.inject(I18n).language();
    if (!this.hold) {
      return of({ fields: [field(language)] });
    }
    const reply = new Subject<Catalog>();
    this.held.push({ language, reply });
    return reply;
  }

  release(): void {
    for (const { language, reply } of this.held.splice(0)) {
      reply.next({ fields: [field(language)] });
      reply.complete();
    }
  }

  createTest(request: TestRequest): Observable<Test> {
    this.requests.push(request);
    return of(TEST);
  }
}

const TEST: Test = {
  questions: [
    {
      id: 'q1',
      topicId: 'csharp',
      levelId: 'middle',
      type: 'single',
      text: 'Q1',
      code: null,
      options: [
        { key: 0, text: 'a', isCorrect: true },
        { key: 1, text: 'b', isCorrect: false },
      ],
      explanation: 'E1',
      sources: [],
    },
  ],
};

/**
 * In Ukrainian on middle + senior: csharp 10, sql 10, empty 0, docker 8 (in no stack), javascript 5.
 * In English fewer are translated: csharp 2, sql 4, docker 4, so 10 in all.
 */
function field(language: LanguageId, id = 'it'): Field {
  const en = language === 'en';
  const counts: Record<string, Record<string, number>> = en
    ? {
        csharp: { junior: 1, middle: 1, senior: 1 },
        sql: { junior: 2, middle: 2, senior: 2 },
        empty: {},
        docker: { middle: 2, senior: 2 },
        javascript: { middle: 5 },
      }
    : {
        csharp: { junior: 5, middle: 5, senior: 5 },
        sql: { junior: 5, middle: 5, senior: 5 },
        empty: {},
        docker: { middle: 4, senior: 4 },
        javascript: { middle: 5 },
      };
  return {
    id,
    title: 'IT',
    levels: [
      { id: 'junior', title: 'Junior', rank: 1 },
      { id: 'middle', title: 'Middle', rank: 2 },
      { id: 'senior', title: 'Senior', rank: 3 },
    ],
    directions: [
      {
        id: 'backend',
        title: 'Backend',
        stacks: [
          {
            id: 'dotnet',
            title: '.NET',
            topicIds: ['csharp', 'sql', 'empty'],
            icon: null,
            symbol: null,
          },
        ],
      },
      {
        id: 'frontend',
        title: 'Frontend',
        stacks: [
          { id: 'react', title: 'React', topicIds: ['javascript'], icon: null, symbol: null },
        ],
      },
    ],
    topics: Object.entries(counts).map(([topicId, questionCounts]) => ({
      id: topicId,
      title: `${en ? 'Topic' : 'Тема'} ${topicId}`,
      description: '',
      questionCounts,
      icon: null,
    })),
  };
}

describe('Setup page: "Нові налаштування" and ?stack= on the open page (PRP-043)', () => {
  let api: FakeApi;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;
  let router: Router;
  let sessions: TestSessionService;
  let storage: MemoryStorage;

  beforeEach(async () => {
    api = new FakeApi();
    errors = new RecordingErrorHandler();
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: ApiService, useValue: api },
        { provide: CLOCK, useValue: new FakeClock() },
        { provide: ErrorHandler, useValue: errors },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    sessions = TestBed.inject(TestSessionService);
    router = TestBed.inject(Router);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  const root = () => harness.routeNativeElement as HTMLElement;
  const text = () => root().textContent ?? '';
  const selectValues = () => [...root().querySelectorAll('select')].map((select) => select.value);
  const topicTitles = () =>
    [...root().querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim());
  const countInputs = () => [...root().querySelectorAll<HTMLInputElement>('.topic input')];
  const counts = () => countInputs().map((input) => input.value);
  const levels = () =>
    [...root().querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')].map(
      (box) => box.checked,
    );
  const totalInput = () => root().querySelector<HTMLInputElement>('input.number')!;
  const timerBox = () => root().querySelector<HTMLInputElement>('input[role="switch"]')!;
  const startButton = () => root().querySelector<HTMLButtonElement>('button.btn-primary')!;
  const inactiveTitles = () =>
    [...root().querySelectorAll('.topic.inactive .topic-title')].map((el) =>
      el.textContent?.trim(),
    );
  const link = (label: string) =>
    [...root().querySelectorAll<HTMLAnchorElement>('a')].find(
      (a) => a.textContent?.trim() === label,
    )!;
  const button = (label: string) =>
    [...root().querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === label,
    )!;
  const setupPage = () => harness.routeDebugElement!.componentInstance as Setup;

  async function settle(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
  }

  async function go(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await settle();
  }

  async function type(input: HTMLInputElement, value: string): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await settle();
  }

  async function click(element: HTMLElement): Promise<void> {
    element.click();
    await settle();
  }

  /**
   * The test of the first acceptance criterion, built through the form: stack dotnet, levels middle + senior,
   * docker added by hand, counts 9 / 6 / 5 of 20, timer off; started, finished, on /result.
   */
  async function finishCustomTest(): Promise<void> {
    await go('/');
    await go('/setup?stack=dotnet');
    expect(selectValues()).toEqual(['backend', 'dotnet']);

    // Off with junior: middle + senior stay.
    await click(root().querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]')[0]);
    await click(root().querySelector<HTMLButtonElement>('button.add')!);
    await click(
      [...root().querySelectorAll<HTMLButtonElement>('button.candidate')].find(
        (b) => b.textContent?.trim() === 'Тема docker',
      )!,
    );
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty', 'Тема docker']);
    await type(countInputs()[0], '9');
    await type(countInputs()[1], '6');
    await type(countInputs()[2], '5');
    timerBox().checked = false;
    timerBox().dispatchEvent(new Event('change'));
    await settle();
    expect(text()).toContain('Розподілено 20 з 20');
    expect(startButton().disabled).toBe(false);

    await click(startButton());
    expect(router.url).toBe('/test');
    expect(sessions.session()?.stackId).toBe('dotnet');

    await sessions.finish({});
    await settle();
    expect(router.url).toBe('/result');
  }

  it('result → "Нові налаштування" → /setup?stack=dotnet with the same direction, stack, levels, topics in order, counts and timer off; "Почати" active', async () => {
    await finishCustomTest();

    await click(link('Нові налаштування'));

    expect(router.url).toBe('/setup?stack=dotnet');
    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(levels()).toEqual([false, true, true]);
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty', 'Тема docker']);
    expect(inactiveTitles()).toEqual(['Тема empty']);
    expect(counts()).toEqual(['9', '6', '5']);
    expect(totalInput().value).toBe('20');
    expect(timerBox().checked).toBe(false);
    expect(text()).toContain('Розподілено 20 з 20');
    expect(startButton().disabled).toBe(false);
    // PRP-069: the history entry keeps the stack the test was started from.
    const history = storage.values.get('prepround.history.v1') as HistoryEntry[];
    expect(history.map((entry) => entry.setup.stackId)).toEqual(['dotnet']);
  });

  it('after a switch to English on /result the counts drop to the English maxima and the total to the 10 available (PRP-039)', async () => {
    await finishCustomTest();
    TestBed.inject(I18n).setLanguage('en');
    await settle();

    await click(link('Set up a new test'));

    expect(router.url).toBe('/setup?stack=dotnet');
    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(levels()).toEqual([false, true, true]);
    expect(topicTitles()).toEqual(['Topic csharp', 'Topic sql', 'Topic empty', 'Topic docker']);
    expect(countInputs().map((input) => input.max)).toEqual(['2', '4', '4']);
    expect(counts()).toEqual(['2', '4', '4']);
    expect(totalInput().value).toBe('10');
    expect(timerBox().checked).toBe(false);
    expect(text()).toContain('Distributed 10 of 10');
    expect(startButton().disabled).toBe(false);
  });

  it('the first navigation of the app (a reload) with a prefill in the state opens /setup?stack= as before', async () => {
    const prefill: TestSetup = {
      fieldId: 'it',
      levelIds: ['senior'],
      total: 3,
      topics: [{ topicId: 'docker', max: 4, count: 3 }],
      timerEnabled: false,
    };

    await router.navigateByUrl('/setup?stack=dotnet', { state: { prefill } });
    await settle();

    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(levels()).toEqual([true, true, true]);
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty']);
    expect(counts()).toEqual(['10', '10']);
    expect(totalInput().value).toBe('20');
    expect(timerBox().checked).toBe(true);
  });

  it('a prefill of another field is ignored; one without a stack fills levels and topics with empty selects', async () => {
    await go('/');
    const prefill = (fieldId: string): TestSetup => ({
      fieldId,
      levelIds: ['middle'],
      total: 7,
      topics: [
        { topicId: 'docker', max: 2, count: 2 },
        { topicId: 'no-such-topic', max: 3, count: 3 },
        { topicId: 'javascript', max: 5, count: 5 },
      ],
      timerEnabled: false,
    });

    await router.navigateByUrl('/setup', { state: { prefill: prefill('other-field') } });
    await settle();
    expect(selectValues()).toEqual(['', '']);
    expect(topicTitles()).toEqual([]);
    expect(levels()).toEqual([true, true, true]);
    expect(timerBox().checked).toBe(true);

    await go('/');
    await router.navigateByUrl('/setup', { state: { prefill: prefill('it') } });
    await settle();
    expect(selectValues()).toEqual(['', '']);
    expect(levels()).toEqual([false, true, false]);
    // The unknown topic is skipped, so the 7 are split again over docker 4 and javascript 5.
    expect(topicTitles()).toEqual(['Тема docker', 'Тема javascript']);
    expect(totalInput().value).toBe('7');
    expect(text()).toContain('Розподілено 7 з 7');
    expect(timerBox().checked).toBe(false);
    expect(startButton().disabled).toBe(false);
  });

  it('a prefill whose levels are all gone from the scale keeps the levels the form has', async () => {
    await go('/');
    await router.navigateByUrl('/setup', {
      state: {
        prefill: {
          fieldId: 'it',
          levelIds: ['architect'],
          total: 3,
          topics: [{ topicId: 'sql', max: 3, count: 3 }],
          timerEnabled: true,
        } satisfies TestSetup,
      },
    });
    await settle();

    expect(levels()).toEqual([true, true, true]);
    expect(topicTitles()).toEqual(['Тема sql']);
    expect(counts()).toEqual(['3']);
  });

  it('/setup?stack=dotnet → ?stack=react on the same page shows react and its topics; ?stack=no-such and /setup change nothing', async () => {
    await go('/setup?stack=dotnet');
    const page = setupPage();
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty']);

    await router.navigate(['/setup'], { queryParams: { stack: 'react' } });
    await settle();
    expect(setupPage()).toBe(page);
    expect(selectValues()).toEqual(['frontend', 'react']);
    expect(topicTitles()).toEqual(['Тема javascript']);
    expect(totalInput().value).toBe('5');

    await type(totalInput(), '3');
    await router.navigate(['/setup'], { queryParams: { stack: 'no-such' } });
    await settle();
    expect(setupPage()).toBe(page);
    expect(selectValues()).toEqual(['frontend', 'react']);
    expect(topicTitles()).toEqual(['Тема javascript']);
    expect(totalInput().value).toBe('3');

    await router.navigate(['/setup']);
    await settle();
    expect(setupPage()).toBe(page);
    expect(selectValues()).toEqual(['frontend', 'react']);
    expect(totalInput().value).toBe('3');

    // Back to the first stack, still the same page instance.
    await router.navigate(['/setup'], { queryParams: { stack: 'dotnet' } });
    await settle();
    expect(setupPage()).toBe(page);
    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty']);
  });

  it('the same ?stack= again (another query parameter changed) keeps a topic added by hand', async () => {
    await go('/setup?stack=dotnet');
    await click(root().querySelector<HTMLButtonElement>('button.add')!);
    await click(
      [...root().querySelectorAll<HTMLButtonElement>('button.candidate')].find(
        (b) => b.textContent?.trim() === 'Тема docker',
      )!,
    );
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty', 'Тема docker']);

    await router.navigate(['/setup'], { queryParams: { stack: 'dotnet', other: '1' } });
    await settle();

    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql', 'Тема empty', 'Тема docker']);
  });

  it('a ?stack= change before the catalog arrives waits for it, and the newer stack wins', async () => {
    api.hold = true;
    await go('/setup?stack=dotnet');
    expect(text()).toContain('Завантаження…');

    await router.navigate(['/setup'], { queryParams: { stack: 'react' } });
    await settle();
    api.release();
    await settle();

    expect(selectValues()).toEqual(['frontend', 'react']);
    expect(topicTitles()).toEqual(['Тема javascript']);
  });
});

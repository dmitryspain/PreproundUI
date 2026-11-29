import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, ErrorHandler } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { NEVER, Observable, Subject, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { API_BASE_URL } from '../core/config';
import { ApiError, Catalog, Field, Test, TestRequest, Topic } from '../core/models';
import { TestSessionService } from '../core/test-session.service';
import { Setup } from './setup';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES, LanguageId } from '../core/i18n/languages';
import { AppStorage, STORAGE } from '../core/storage';

@Component({ template: '' })
class StubTestPage {}

/** Every call gets a fresh observable: a Subject that already errored would fail the next subscription at once. */
class FakeApi {
  catalog: () => Observable<Catalog> = () => of(seedCatalog());
  readonly requests: TestRequest[] = [];
  reply: () => Observable<Test> = () => of(TEST);

  getCatalog(): Observable<Catalog> {
    return this.catalog();
  }

  createTest(request: TestRequest): Observable<Test> {
    this.requests.push(request);
    return this.reply();
  }
}

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

const TEST: Test = { questions: [] };
const FULL = { junior: 4, middle: 4, senior: 4 };

// Mirrors the seed: the .NET stack has 10 topics, and only csharp, ef-core and sql have questions.
const DOTNET = [
  'csharp',
  'dotnet-clr',
  'dotnet-async',
  'aspnet-core',
  'ef-core',
  'sql',
  'architecture',
  'messaging',
  'azure',
  'docker-k8s',
];
const REACT = [
  'javascript',
  'typescript',
  'html-css',
  'react-core',
  'react-hooks',
  'react-state',
  'nextjs',
  'react-data-routing',
  'frontend-testing',
  'web-performance',
];
const WITH_QUESTIONS = new Set(['csharp', 'ef-core', 'sql']);

function topic(id: string, questionCounts: Record<string, number> = {}): Topic {
  return { id, title: `T ${id}`, description: '', questionCounts, icon: null };
}

function seedField(): Field {
  return {
    id: 'it',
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
        stacks: [{ id: 'dotnet', title: '.NET (C#)', topicIds: DOTNET, icon: null, symbol: null }],
      },
      {
        id: 'frontend',
        title: 'Frontend',
        stacks: [{ id: 'react', title: 'React', topicIds: REACT, icon: null, symbol: null }],
      },
    ],
    topics: [...DOTNET, ...REACT].map((id) => topic(id, WITH_QUESTIONS.has(id) ? FULL : {})),
  };
}

function seedCatalog(): Catalog {
  return { fields: [seedField()] };
}

describe('Setup page', () => {
  let api: FakeApi;
  let errors: RecordingErrorHandler;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    api = new FakeApi();
    errors = new RecordingErrorHandler();
    consoleError = vi.spyOn(console, 'error');
    TestBed.configureTestingModule({
      imports: [Setup],
      providers: [
        provideRouter([
          { path: '', component: Setup },
          { path: 'test', component: StubTestPage },
        ]),
        { provide: ApiService, useValue: api },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
  });

  afterEach(() => {
    expect(errors.errors).toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
    consoleError.mockRestore();
  });

  async function render(): Promise<ComponentFixture<Setup>> {
    const fixture = TestBed.createComponent(Setup);
    await fixture.whenStable();
    return fixture;
  }

  /** Lets the awaits inside `start()` (request, then navigation) run before checking. */
  async function settle(fixture: ComponentFixture<Setup>): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve));
    await fixture.whenStable();
  }

  const root = (fixture: ComponentFixture<Setup>) => fixture.nativeElement as HTMLElement;
  const text = (fixture: ComponentFixture<Setup>) => root(fixture).textContent ?? '';
  const selects = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll('select'),
  ];
  const countInputs = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll<HTMLInputElement>('.topic input'),
  ];
  const counts = (fixture: ComponentFixture<Setup>) =>
    countInputs(fixture).map((input) => input.value);
  const inactive = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll('.topic.inactive'),
  ];
  const levelBoxes = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]'),
  ];
  const startButton = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector<HTMLButtonElement>('button.btn-primary');
  // The total comes before the topics, so it is the first number field.
  const totalInput = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector<HTMLInputElement>('input.number')!;
  const hint = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector('.hint')?.textContent ?? null;

  async function choose(
    fixture: ComponentFixture<Setup>,
    index: number,
    value: string,
  ): Promise<void> {
    const select = selects(fixture)[index];
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  async function type(
    fixture: ComponentFixture<Setup>,
    input: HTMLInputElement,
    value: string,
  ): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function pickDotnet(fixture: ComponentFixture<Setup>): Promise<void> {
    await choose(fixture, 0, 'backend');
    await choose(fixture, 1, 'dotnet');
  }

  it('fills the seed .NET stack with 7/7/6 on the 3 topics that have questions, the rest marked "0 питань"', async () => {
    const fixture = await render();

    await pickDotnet(fixture);

    expect(counts(fixture)).toEqual(['7', '7', '6']);
    const titles = [...root(fixture).querySelectorAll('.topic:not(.inactive) .topic-title')].map(
      (el) => el.textContent?.trim(),
    );
    expect(titles).toEqual(['T csharp', 'T ef-core', 'T sql']);
    expect(inactive(fixture)).toHaveLength(7);
    for (const row of inactive(fixture)) {
      expect(row.textContent).toContain('0 питань');
      expect(row.querySelector('input')).toBeNull();
    }
    expect(text(fixture)).toContain('Розподілено 20 з 20');
    expect(hint(fixture)).toBeNull();
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  it('sends exactly the spec 5.2 body: only the 3 active topics and an empty excludeQuestionIds, then opens /test', async () => {
    const fixture = await render();
    await pickDotnet(fixture);

    startButton(fixture)!.click();
    await settle(fixture);

    expect(api.requests).toStrictEqual([
      {
        fieldId: 'it',
        levelIds: ['junior', 'middle', 'senior'],
        topics: [
          { topicId: 'csharp', count: 7 },
          { topicId: 'ef-core', count: 7 },
          { topicId: 'sql', count: 6 },
        ],
        excludeQuestionIds: [],
      },
    ]);
    expect(TestBed.inject(Router).url).toBe('/test');
    expect(TestBed.inject(TestSessionService).session()?.test).toBe(TEST);
  });

  it('with one level selected lowers the values to the max 4/4/4 and the total to 12, without the hint (PRP-039)', async () => {
    const fixture = await render();
    await pickDotnet(fixture);

    levelBoxes(fixture)[0].click();
    await fixture.whenStable();
    levelBoxes(fixture)[1].click();
    await fixture.whenStable();

    expect(counts(fixture)).toEqual(['4', '4', '4']);
    expect(countInputs(fixture).map((input) => input.max)).toEqual(['4', '4', '4']);
    expect(totalInput(fixture).value).toBe('12');
    expect(text(fixture)).toContain('Розподілено 12 з 12');
    expect(text(fixture)).toContain('Таймер: 12 хв');
    expect(hint(fixture)).toBeNull();
    expect(startButton(fixture)!.disabled).toBe(false);
    // At least one level stays selected.
    expect(levelBoxes(fixture).map((box) => [box.checked, box.disabled])).toEqual([
      [false, false],
      [false, false],
      [true, true],
    ]);
  });

  it('gives 4/4/4 when the single level is chosen before the stack', async () => {
    const fixture = await render();

    levelBoxes(fixture)[1].click();
    await fixture.whenStable();
    levelBoxes(fixture)[2].click();
    await fixture.whenStable();
    await pickDotnet(fixture);

    expect(counts(fixture)).toEqual(['4', '4', '4']);
    expect(totalInput(fixture).value).toBe('12');
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  it('turns a topic left without questions after a level change inactive with 0', async () => {
    api.catalog = () =>
      of({
        fields: [
          {
            ...seedField(),
            directions: [
              {
                id: 'backend',
                title: 'Backend',
                stacks: [
                  { id: 'dotnet', title: '.NET', topicIds: ['a', 'b'], icon: null, symbol: null },
                ],
              },
            ],
            topics: [topic('a', { junior: 10, senior: 10 }), topic('b', { junior: 10 })],
          },
        ],
      });
    const fixture = await render();
    await pickDotnet(fixture);
    expect(counts(fixture)).toEqual(['10', '10']);

    levelBoxes(fixture)[0].click();
    await fixture.whenStable();

    expect(counts(fixture)).toEqual(['10']);
    expect(inactive(fixture)).toHaveLength(1);
    expect(inactive(fixture)[0].textContent).toContain('0 питань');
    // The total drops to the 10 questions left (PRP-039), so the test can start.
    expect(text(fixture)).toContain('Розподілено 10 з 10');
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  it('a single topic of 24 keeps 20, and one level lowers the total to its 8 with "Почати" active (PRP-039)', async () => {
    api.catalog = () =>
      of({
        fields: [
          {
            ...seedField(),
            directions: [
              {
                id: 'backend',
                title: 'Backend',
                stacks: [
                  { id: 'dotnet', title: '.NET', topicIds: ['a'], icon: null, symbol: null },
                ],
              },
            ],
            topics: [topic('a', { junior: 8, middle: 8, senior: 8 })],
          },
        ],
      });
    const fixture = await render();
    await pickDotnet(fixture);
    expect(totalInput(fixture).value).toBe('20');
    expect(counts(fixture)).toEqual(['20']);

    levelBoxes(fixture)[0].click();
    await fixture.whenStable();
    expect(totalInput(fixture).value).toBe('16');
    levelBoxes(fixture)[1].click();
    await fixture.whenStable();

    expect(totalInput(fixture).value).toBe('8');
    expect(counts(fixture)).toEqual(['8']);
    expect(text(fixture)).toContain('Розподілено 8 з 8');
    expect(text(fixture)).toContain('Таймер: 8 хв');
    expect(hint(fixture)).toBeNull();
    expect(startButton(fixture)!.disabled).toBe(false);

    // Never raised back: all levels again leave 8 of the 24.
    levelBoxes(fixture)[0].click();
    await fixture.whenStable();
    levelBoxes(fixture)[1].click();
    await fixture.whenStable();
    expect(totalInput(fixture).value).toBe('8');
    expect(counts(fixture)).toEqual(['8']);
  });

  it('a total of 50 typed by hand over 24 available is not cut and shows the hint; a stack of 24 keeps 20 (PRP-039)', async () => {
    api.catalog = () =>
      of({
        fields: [
          {
            ...seedField(),
            directions: [
              {
                id: 'backend',
                title: 'Backend',
                stacks: [
                  { id: 'dotnet', title: '.NET', topicIds: ['a', 'b'], icon: null, symbol: null },
                ],
              },
            ],
            topics: [topic('a', FULL), topic('b', FULL)],
          },
        ],
      });
    const fixture = await render();
    await pickDotnet(fixture);
    expect(totalInput(fixture).value).toBe('20');
    expect(counts(fixture)).toEqual(['10', '10']);
    expect(hint(fixture)).toBeNull();

    await type(fixture, totalInput(fixture), '50');

    expect(totalInput(fixture).value).toBe('50');
    expect(counts(fixture)).toEqual(['12', '12']);
    expect(text(fixture)).toContain('Розподілено 24 з 50');
    expect(hint(fixture)).toContain('Додайте тем або рівнів (доступно питань: 24)');
    expect(startButton(fixture)!.disabled).toBe(true);
  });

  it('keeps "Почати" inactive until X = Y and every active topic is within its max', async () => {
    const fixture = await render();
    await pickDotnet(fixture);

    await type(fixture, countInputs(fixture)[2], '5');
    expect(text(fixture)).toContain('Розподілено 19 з 20');
    expect(startButton(fixture)!.disabled).toBe(true);

    await type(fixture, countInputs(fixture)[2], '6');
    expect(startButton(fixture)!.disabled).toBe(false);

    // The sum matches, but 13 is above the max of 12.
    await type(fixture, countInputs(fixture)[0], '13');
    await type(fixture, countInputs(fixture)[1], '1');
    expect(text(fixture)).toContain('Розподілено 20 з 20');
    expect(startButton(fixture)!.disabled).toBe(true);

    // An emptied field counts as 0, below the minimum of 1.
    await type(fixture, countInputs(fixture)[0], '');
    await type(fixture, countInputs(fixture)[1], '14');
    expect(startButton(fixture)!.disabled).toBe(true);
  });

  it('sends a single request on a double click and keeps "Почати" inactive while it runs', async () => {
    const pending = new Subject<Test>();
    api.reply = () => pending;
    const fixture = await render();
    await pickDotnet(fixture);

    startButton(fixture)!.click();
    startButton(fixture)!.click();
    await fixture.whenStable();

    expect(api.requests).toHaveLength(1);
    expect(startButton(fixture)!.disabled).toBe(true);
    expect(TestBed.inject(Router).url).toBe('/');

    pending.next(TEST);
    pending.complete();
    await settle(fixture);

    expect(api.requests).toHaveLength(1);
    expect(TestBed.inject(Router).url).toBe('/test');
  });

  it('shows the server message above the button when the test cannot be created, and lets the user retry', async () => {
    api.reply = () => throwError(() => new ApiError('У темі «T sql» немає стільки питань.'));
    const fixture = await render();
    await pickDotnet(fixture);

    startButton(fixture)!.click();
    await settle(fixture);

    const alert = root(fixture).querySelector('[role="alert"]');
    expect(alert?.textContent?.trim()).toBe('У темі «T sql» немає стільки питань.');
    expect(alert?.nextElementSibling).toBe(startButton(fixture));
    expect(startButton(fixture)!.disabled).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/');
    expect(TestBed.inject(TestSessionService).session()).toBeNull();
  });

  it('shows "Завантаження…" while the catalog loads', async () => {
    api.catalog = () => NEVER;
    const fixture = await render();

    expect(text(fixture)).toContain('Завантаження…');
    expect(selects(fixture)).toHaveLength(0);
  });

  it('shows the network error instead of the form when the catalog cannot be loaded', async () => {
    api.catalog = () => throwError(() => new ApiError("Не вдалося зв'язатися із сервером."));
    const fixture = await render();

    expect(root(fixture).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Не вдалося зв'язатися із сервером.",
    );
    expect(selects(fixture)).toHaveLength(0);
    expect(root(fixture).querySelector('input')).toBeNull();
    expect(startButton(fixture)).toBeNull();
    expect(text(fixture)).not.toContain('Завантаження…');
  });

  describe('cold start hint (PRP-022)', () => {
    const SLOW = 'Сервер прокидається після простою — це може тривати до хвилини.';
    const muted = (fixture: ComponentFixture<Setup>) =>
      [...root(fixture).querySelectorAll('p.muted')].map((p) => p.textContent?.trim());

    // On before the component exists: RxJS `timer` reads the global setInterval when it subscribes.
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** Zoneless: the view is checked explicitly, because the scheduler's own timers are fake as well. */
    function create(): ComponentFixture<Setup> {
      const fixture = TestBed.createComponent(Setup);
      fixture.detectChanges();
      return fixture;
    }

    async function wait(fixture: ComponentFixture<Setup>, ms: number): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    }

    it('appears under "Завантаження…" at 5 s, not at 4.9 s, while the catalog does not answer', async () => {
      api.catalog = () => NEVER;
      const fixture = create();

      await wait(fixture, 4900);
      expect(muted(fixture)).toEqual(['Завантаження…']);

      await wait(fixture, 100);
      expect(muted(fixture)).toEqual(['Завантаження…', SLOW]);
    });

    it('goes away together with "Завантаження…" when the catalog arrives after 5 s', async () => {
      const catalog = new Subject<Catalog>();
      api.catalog = () => catalog;
      const fixture = create();
      await wait(fixture, 5000);
      expect(text(fixture)).toContain(SLOW);

      catalog.next(seedCatalog());
      fixture.detectChanges();

      expect(text(fixture)).not.toContain(SLOW);
      expect(text(fixture)).not.toContain('Завантаження…');
      expect(selects(fixture)).toHaveLength(2);
    });

    it('goes away together with "Завантаження…" when the catalog fails after 5 s', async () => {
      const catalog = new Subject<Catalog>();
      api.catalog = () => catalog;
      const fixture = create();
      await wait(fixture, 5000);
      expect(text(fixture)).toContain(SLOW);

      catalog.error(new ApiError("Не вдалося зв'язатися із сервером."));
      fixture.detectChanges();

      expect(root(fixture).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
        "Не вдалося зв'язатися із сервером.",
      );
      expect(text(fixture)).not.toContain(SLOW);
      expect(text(fixture)).not.toContain('Завантаження…');
    });

    it('never appears when the catalog answers within 5 s, and its timer is cancelled', async () => {
      const catalog = new Subject<Catalog>();
      api.catalog = () => catalog;
      const fixture = create();
      await wait(fixture, 1000);

      catalog.next(seedCatalog());
      await wait(fixture, 1);
      expect(vi.getTimerCount()).toBe(0);

      await wait(fixture, 10_000);
      expect(text(fixture)).not.toContain(SLOW);
    });

    it('cancels its timer when the catalog fails within 5 s', async () => {
      const catalog = new Subject<Catalog>();
      api.catalog = () => catalog;
      const fixture = create();
      await wait(fixture, 1000);

      catalog.error(new ApiError("Не вдалося зв'язатися із сервером."));
      await wait(fixture, 1);

      expect(vi.getTimerCount()).toBe(0);
    });

    // Since PRP-034 the request belongs to CatalogService: the next page waits for the same one.
    it('keeps the request and its timer when the page is left before the catalog answers', async () => {
      api.catalog = () => NEVER;
      const fixture = create();
      await wait(fixture, 1000);
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      fixture.destroy();
      await vi.advanceTimersByTimeAsync(1);

      expect(vi.getTimerCount()).toBeGreaterThan(0);
    });
  });

  it('hides the field step for a single field', async () => {
    const single = await render();
    expect(text(single)).not.toContain('Галузь');
    expect(selects(single)).toHaveLength(2);
  });

  // A test of its own: the catalog is kept for the session (PRP-034), so a second page would get the first one.
  it('shows the field step, first field selected, for several fields', async () => {
    const science: Field = {
      id: 'science',
      title: 'Наука',
      levels: [
        { id: 'phd', title: 'Кандидат наук', rank: 2 },
        { id: 'postgrad', title: 'Аспірант', rank: 1 },
      ],
      directions: [{ id: 'physics', title: 'Фізика', stacks: [] }],
      topics: [],
    };
    api.catalog = () => of({ fields: [seedField(), science] });
    const several = await render();

    expect(text(several)).toContain('Галузь');
    expect(selects(several)).toHaveLength(3);
    expect(selects(several)[0].value).toBe('it');

    await choose(several, 0, 'science');
    expect(levelBoxes(several).map((box) => box.parentElement?.textContent?.trim())).toEqual([
      'Аспірант',
      'Кандидат наук',
    ]);
    expect(levelBoxes(several).every((box) => box.checked)).toBe(true);
    expect([...selects(several)[1].options].map((option) => option.textContent?.trim())).toEqual([
      'Виберіть напрям',
      'Фізика',
    ]);
  });

  it('shows a data-only level such as Architect in rank order and counts its questions', async () => {
    api.catalog = () =>
      of({
        fields: [
          {
            id: 'it',
            title: 'IT',
            levels: [
              { id: 'senior', title: 'Senior', rank: 3 },
              { id: 'architect', title: 'Architect', rank: 4 },
              { id: 'junior', title: 'Junior', rank: 1 },
              { id: 'middle', title: 'Middle', rank: 2 },
            ],
            directions: [
              {
                id: 'backend',
                title: 'Backend',
                stacks: [
                  {
                    id: 'dotnet',
                    title: '.NET',
                    topicIds: ['arch', 'sql'],
                    icon: null,
                    symbol: null,
                  },
                ],
              },
            ],
            topics: [topic('arch', { architect: 12 }), topic('sql', { junior: 12 })],
          },
        ],
      });
    const fixture = await render();
    expect(levelBoxes(fixture).map((box) => box.parentElement?.textContent?.trim())).toEqual([
      'Junior',
      'Middle',
      'Senior',
      'Architect',
    ]);

    await pickDotnet(fixture);
    expect(counts(fixture)).toEqual(['10', '10']);
    for (const index of [0, 1, 2]) {
      levelBoxes(fixture)[index].click();
      await fixture.whenStable();
    }
    await type(fixture, totalInput(fixture), '12');

    expect(counts(fixture)).toEqual(['12']);
    expect(startButton(fixture)!.disabled).toBe(false);
    startButton(fixture)!.click();
    await settle(fixture);
    expect(api.requests[0].levelIds).toEqual(['architect']);
    expect(api.requests[0].topics).toEqual([{ topicId: 'arch', count: 12 }]);
  });

  it('survives a stack where every topic is empty: no fields, hint shown, "Почати" inactive', async () => {
    const fixture = await render();

    await choose(fixture, 0, 'frontend');
    await choose(fixture, 1, 'react');

    expect(countInputs(fixture)).toHaveLength(0);
    expect(inactive(fixture)).toHaveLength(10);
    expect(text(fixture)).toContain('Розподілено 0 з 20');
    expect(hint(fixture)).toContain('Додайте тем або рівнів');
    expect(startButton(fixture)!.disabled).toBe(true);
  });

  it('without a stack shows only "Виберіть стек або додайте тему.", not the hint, also after a direction or a level change', async () => {
    const fixture = await render();

    expect(text(fixture)).toContain('Виберіть стек або додайте тему.');
    expect(hint(fixture)).toBeNull();

    await choose(fixture, 0, 'backend');
    levelBoxes(fixture)[0].click();
    await fixture.whenStable();

    expect(text(fixture)).toContain('Виберіть стек або додайте тему.');
    expect(hint(fixture)).toBeNull();
    expect(startButton(fixture)!.disabled).toBe(true);
  });

  it('lowers the total to a single added topic of 12 questions instead of the hint, and "Почати" is active (PRP-039)', async () => {
    const fixture = await render();
    [...root(fixture).querySelectorAll('button')]
      .find((button) => button.textContent?.trim() === 'Додати тему')!
      .click();
    await fixture.whenStable();

    root(fixture).querySelector<HTMLButtonElement>('button.candidate')!.click();
    await fixture.whenStable();

    expect(text(fixture)).not.toContain('Виберіть стек або додайте тему.');
    expect(totalInput(fixture).value).toBe('12');
    expect(counts(fixture)).toEqual(['12']);
    expect(text(fixture)).toContain('Розподілено 12 з 12');
    expect(hint(fixture)).toBeNull();
    expect(startButton(fixture)!.disabled).toBe(false);

    // A total typed by hand above the 12 available is not cut: the hint shows instead.
    await type(fixture, totalInput(fixture), '50');
    expect(totalInput(fixture).value).toBe('50');
    expect(hint(fixture)).toContain('Додайте тем або рівнів (доступно питань: 12)');
    expect(startButton(fixture)!.disabled).toBe(true);
  });

  it('offers field topics in the API order, filters them by title without re-sorting and hides added ones', async () => {
    api.catalog = () =>
      of({
        fields: [
          {
            ...seedField(),
            directions: [
              {
                id: 'backend',
                title: 'Backend',
                stacks: [
                  { id: 'dotnet', title: '.NET', topicIds: ['mu'], icon: null, symbol: null },
                ],
              },
            ],
            topics: [
              {
                id: 'zeta',
                title: 'Zeta',
                description: '',
                questionCounts: { junior: 20 },
                icon: null,
              },
              {
                id: 'alpha',
                title: 'Alpha',
                description: '',
                questionCounts: { junior: 20 },
                icon: null,
              },
              {
                id: 'mu',
                title: 'Mu',
                description: '',
                questionCounts: { junior: 20 },
                icon: null,
              },
            ],
          },
        ],
      });
    const fixture = await render();
    const candidates = () => [
      ...root(fixture).querySelectorAll<HTMLButtonElement>('button.candidate'),
    ];
    const openAdd = [...root(fixture).querySelectorAll('button')].find(
      (button) => button.textContent?.trim() === 'Додати тему',
    )!;

    openAdd.click();
    await fixture.whenStable();
    expect(candidates().map((button) => button.textContent?.trim())).toEqual([
      'Zeta',
      'Alpha',
      'Mu',
    ]);

    await type(
      fixture,
      root(fixture).querySelector<HTMLInputElement>('input[type="search"]')!,
      'A',
    );
    expect(candidates().map((button) => button.textContent?.trim())).toEqual(['Zeta', 'Alpha']);

    await type(fixture, root(fixture).querySelector<HTMLInputElement>('input[type="search"]')!, '');
    await pickDotnet(fixture);
    expect(candidates().map((button) => button.textContent?.trim())).toEqual(['Zeta', 'Alpha']);

    candidates()[1].click();
    await fixture.whenStable();
    expect(candidates().map((button) => button.textContent?.trim())).toEqual(['Zeta']);
    expect(counts(fixture)).toEqual(['10', '10']);

    root(fixture)
      .querySelector<HTMLButtonElement>('button[aria-label="Прибрати тему Mu"]')!
      .click();
    await fixture.whenStable();
    expect(counts(fixture)).toEqual(['20']);
    expect(candidates().map((button) => button.textContent?.trim())).toEqual(['Zeta', 'Mu']);
  });

  it('redistributes on a new total, flags totals outside 1–100 and labels the timer in minutes', async () => {
    const fixture = await render();
    await pickDotnet(fixture);
    const timer = () =>
      root(fixture).querySelector('input[role="switch"]')!.parentElement!.textContent!.trim();
    expect(timer()).toBe('Таймер: 20 хв');

    await type(fixture, totalInput(fixture), '30');
    expect(counts(fixture)).toEqual(['10', '10', '10']);
    expect(timer()).toBe('Таймер: 30 хв');
    expect(startButton(fixture)!.disabled).toBe(false);

    for (const outside of ['0', '101']) {
      await type(fixture, totalInput(fixture), outside);
      expect(text(fixture)).toContain('Від 1 до 100 питань.');
      expect(startButton(fixture)!.disabled).toBe(true);
    }

    // Below the old minimum of 10 (PRP-039): 9 is split and starts like any other total.
    await type(fixture, totalInput(fixture), '9');
    expect(counts(fixture)).toEqual(['3', '3', '3']);
    expect(text(fixture)).not.toContain('Від 1 до 100 питань.');
    expect(timer()).toBe('Таймер: 9 хв');
    expect(startButton(fixture)!.disabled).toBe(false);

    await type(fixture, totalInput(fixture), '10');
    expect(counts(fixture)).toEqual(['4', '3', '3']);
    expect(startButton(fixture)!.disabled).toBe(false);

    root(fixture).querySelector<HTMLInputElement>('input[role="switch"]')!.click();
    await fixture.whenStable();
    expect(timer()).toBe('Таймер: вимкнено');
  });
});

describe('Setup page with the real ApiService', () => {
  it('shows "Не вдалося зв\'язатися із сервером." when the catalog request gets no answer', async () => {
    const errors = new RecordingErrorHandler();
    TestBed.configureTestingModule({
      imports: [Setup],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'https://api.test/api' },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    const fixture = TestBed.createComponent(Setup);
    const http = TestBed.inject(HttpTestingController);

    http.expectOne('https://api.test/api/catalog?lang=uk').error(new ProgressEvent('error'));
    await fixture.whenStable();

    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "Не вдалося зв'язатися із сервером.",
    );
    expect(root.querySelector('select')).toBeNull();
    expect(errors.errors).toEqual([]);
    http.verify();
  });
});

/** Keeps the language choice of these tests away from the real localStorage of the other specs. */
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

/**
 * The catalog of one language: the same ids in every language, titles of that language,
 * and counts of the questions available in it.
 */
function languageField(
  language: LanguageId,
  counts: Record<string, Record<string, number>> = {},
): Field {
  const en = language === 'en';
  const full = { junior: 4, middle: 4, senior: 4 };
  return {
    id: 'it',
    title: 'IT',
    levels: [
      { id: 'junior', title: en ? 'Junior' : 'Джуніор', rank: 1 },
      { id: 'middle', title: en ? 'Middle' : 'Мідл', rank: 2 },
      { id: 'senior', title: en ? 'Senior' : 'Сеніор', rank: 3 },
    ],
    directions: [
      {
        id: 'backend',
        title: en ? 'Backend' : 'Бекенд',
        stacks: [
          {
            id: 'dotnet',
            title: en ? '.NET en' : '.NET uk',
            topicIds: ['a', 'b', 'c'],
            icon: null,
            symbol: null,
          },
          { id: 'go', title: 'Go', topicIds: ['c'], icon: null, symbol: null },
        ],
      },
    ],
    topics: ['a', 'b', 'c'].map((id) => ({
      id,
      title: `${en ? 'Topic' : 'Тема'} ${id.toUpperCase()}`,
      description: '',
      questionCounts: counts[id] ?? full,
      icon: null,
    })),
  };
}

/** One request per call, answered by the test whenever it likes; records the language of the moment of the call. */
class LanguageApi {
  readonly calls: { language: LanguageId; reply: Subject<Catalog> }[] = [];

  constructor(private readonly i18n: () => I18n) {}

  getCatalog(): Observable<Catalog> {
    const reply = new Subject<Catalog>();
    this.calls.push({ language: this.i18n().language(), reply });
    return reply;
  }

  createTest(_request: TestRequest): Observable<Test> {
    return of(TEST);
  }

  answer(index: number, catalog: Catalog): void {
    this.calls[index].reply.next(catalog);
    this.calls[index].reply.complete();
  }
}

describe('Setup page after a language switch (PRP-028, spec 3.7)', () => {
  let api: LanguageApi;
  let errors: RecordingErrorHandler;

  beforeEach(() => {
    api = new LanguageApi(() => TestBed.inject(I18n));
    errors = new RecordingErrorHandler();
    TestBed.configureTestingModule({
      imports: [Setup],
      providers: [
        provideRouter([
          { path: '', component: Setup },
          { path: 'test', component: StubTestPage },
        ]),
        { provide: ApiService, useValue: api },
        { provide: ErrorHandler, useValue: errors },
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  const root = (fixture: ComponentFixture<Setup>) => fixture.nativeElement as HTMLElement;
  const text = (fixture: ComponentFixture<Setup>) => root(fixture).textContent ?? '';
  const selects = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll('select'),
  ];
  const countInputs = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll<HTMLInputElement>('.topic input'),
  ];
  const counts = (fixture: ComponentFixture<Setup>) =>
    countInputs(fixture).map((input) => input.value);
  const topicTitles = (fixture: ComponentFixture<Setup>) =>
    [...root(fixture).querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim());
  const inactive = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll('.topic.inactive'),
  ];
  const levelBoxes = (fixture: ComponentFixture<Setup>) => [
    ...root(fixture).querySelectorAll<HTMLInputElement>('fieldset input[type="checkbox"]'),
  ];
  const levelTitles = (fixture: ComponentFixture<Setup>) =>
    levelBoxes(fixture).map((box) => box.parentElement?.textContent?.trim());
  const startButton = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector<HTMLButtonElement>('button.btn-primary');
  const totalInput = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector<HTMLInputElement>('input.number')!;
  const timerSwitch = (fixture: ComponentFixture<Setup>) =>
    root(fixture).querySelector<HTMLInputElement>('input[role="switch"]')!;

  async function choose(
    fixture: ComponentFixture<Setup>,
    index: number,
    value: string,
  ): Promise<void> {
    const select = selects(fixture)[index];
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
  }

  async function type(
    fixture: ComponentFixture<Setup>,
    input: HTMLInputElement,
    value: string,
  ): Promise<void> {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  /** The page with the Ukrainian catalog loaded and the .NET stack picked: 7/7/6 of 20. */
  async function ready(): Promise<ComponentFixture<Setup>> {
    const fixture = TestBed.createComponent(Setup);
    await fixture.whenStable();
    expect(api.calls.map((call) => call.language)).toEqual(['uk']);
    api.answer(0, { fields: [languageField('uk')] });
    await fixture.whenStable();
    await choose(fixture, 0, 'backend');
    await choose(fixture, 1, 'dotnet');
    expect(counts(fixture)).toEqual(['7', '7', '6']);
    return fixture;
  }

  async function switchTo(fixture: ComponentFixture<Setup>, language: LanguageId): Promise<void> {
    TestBed.inject(I18n).setLanguage(language);
    await fixture.whenStable();
  }

  it('loads the catalog in the new language and keeps stack, levels, topics, counts, total and timer by id', async () => {
    const fixture = await ready();
    levelBoxes(fixture)[0].click();
    await fixture.whenStable();
    await type(fixture, totalInput(fixture), '18');
    await type(fixture, countInputs(fixture)[0], '8');
    await type(fixture, countInputs(fixture)[1], '5');
    await type(fixture, countInputs(fixture)[2], '5');
    timerSwitch(fixture).click();
    await fixture.whenStable();

    await switchTo(fixture, 'en');
    expect(api.calls.map((call) => call.language)).toEqual(['uk', 'en']);
    api.answer(1, { fields: [languageField('en')] });
    await fixture.whenStable();

    expect(selects(fixture).map((select) => select.value)).toEqual(['backend', 'dotnet']);
    expect([...selects(fixture)[1].options].map((option) => option.textContent?.trim())).toEqual([
      'Choose a stack',
      '.NET en',
      'Go',
    ]);
    expect(levelTitles(fixture)).toEqual(['Junior', 'Middle', 'Senior']);
    expect(levelBoxes(fixture).map((box) => box.checked)).toEqual([false, true, true]);
    expect(topicTitles(fixture)).toEqual(['Topic A', 'Topic B', 'Topic C']);
    expect(counts(fixture)).toEqual(['8', '5', '5']);
    expect(totalInput(fixture).value).toBe('18');
    expect(timerSwitch(fixture).checked).toBe(false);
    expect(text(fixture)).toContain('Timer: off');
    expect(text(fixture)).toContain('Distributed 18 of 18');
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  it('lowers the total to the 15 questions of the new language, splits it again and turns a topic without questions inactive with 0', async () => {
    const fixture = await ready();

    await switchTo(fixture, 'en');
    api.answer(1, { fields: [languageField('en', { b: { junior: 2, middle: 1 }, c: {} })] });
    await fixture.whenStable();

    expect(topicTitles(fixture)).toEqual(['Topic A', 'Topic B', 'Topic C']);
    // a 12 + b 3 = 15 < 20 (PRP-039): the total drops to 15 and is split again, b capped at its 3.
    expect(totalInput(fixture).value).toBe('15');
    expect(counts(fixture)).toEqual(['12', '3']);
    expect(countInputs(fixture).map((input) => input.max)).toEqual(['12', '3']);
    expect(inactive(fixture)).toHaveLength(1);
    expect(inactive(fixture)[0].querySelector('.topic-title')?.textContent?.trim()).toBe('Topic C');
    expect(inactive(fixture)[0].textContent).toContain('0 questions');
    expect(inactive(fixture)[0].querySelector('input')).toBeNull();
    expect(text(fixture)).toContain('Distributed 15 of 15');
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  it('after a language switch with enough questions keeps the total; back in the first language it is not raised again', async () => {
    const fixture = await ready();

    await switchTo(fixture, 'en');
    api.answer(1, { fields: [languageField('en', { b: { junior: 2, middle: 1 }, c: {} })] });
    await fixture.whenStable();
    expect(totalInput(fixture).value).toBe('15');

    await switchTo(fixture, 'uk');
    await fixture.whenStable();

    expect(totalInput(fixture).value).toBe('15');
  });

  it('uk → en → uk ends with the kept Ukrainian catalog at once and drops the English answer (PRP-034)', async () => {
    const fixture = await ready();

    await switchTo(fixture, 'en');
    // The previous catalog stays on screen meanwhile, but no test starts from it.
    expect(topicTitles(fixture)).toEqual(['Тема A', 'Тема B', 'Тема C']);
    expect(startButton(fixture)!.disabled).toBe(true);
    await switchTo(fixture, 'uk');
    // The Ukrainian catalog is kept for the session: no new request, and the English one is dropped.
    expect(api.calls.map((call) => call.language)).toEqual(['uk', 'en']);
    expect(api.calls[1].reply.observed).toBe(false);
    expect(startButton(fixture)!.disabled).toBe(false);

    api.answer(1, { fields: [languageField('en')] });
    await fixture.whenStable();

    expect(levelTitles(fixture)).toEqual(['Джуніор', 'Мідл', 'Сеніор']);
    expect(topicTitles(fixture)).toEqual(['Тема A', 'Тема B', 'Тема C']);
    expect(selects(fixture)[1].selectedOptions[0].textContent?.trim()).toBe('.NET uk');
    expect(counts(fixture)).toEqual(['7', '7', '6']);
    expect(text(fixture)).toContain('Налаштування тесту');
  });

  it('a failed reload shows the same error as a failed first load, and the next language restores the choice', async () => {
    const fixture = await ready();

    await switchTo(fixture, 'en');
    api.calls[1].reply.error(new ApiError('Could not reach the server.'));
    await fixture.whenStable();

    expect(root(fixture).querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Could not reach the server.',
    );
    expect(selects(fixture)).toHaveLength(0);
    expect(root(fixture).querySelector('input')).toBeNull();
    expect(startButton(fixture)).toBeNull();
    expect(text(fixture)).not.toContain('Loading…');

    // The Ukrainian catalog is kept for the session (PRP-034): it is back at once, without a request.
    await switchTo(fixture, 'uk');
    expect(api.calls).toHaveLength(2);
    expect(text(fixture)).not.toContain('Завантаження…');
    expect(root(fixture).querySelector('[role="alert"]')).toBeNull();

    expect(selects(fixture).map((select) => select.value)).toEqual(['backend', 'dotnet']);
    expect(counts(fixture)).toEqual(['7', '7', '6']);
    expect(startButton(fixture)!.disabled).toBe(false);
  });

  describe('the wait for the reloaded catalog, by "Почати" (PRP-031, PRP-022)', () => {
    const SLOW_EN = 'The server is waking up after being idle, which can take up to a minute.';

    // As in the cold start tests: fake before the component exists, and the view is checked explicitly.
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function settle(fixture: ComponentFixture<Setup>, ms = 0): Promise<void> {
      await vi.advanceTimersByTimeAsync(ms);
      fixture.detectChanges();
    }

    /** Texts of the elements after "Почати": the wait for a reload shows there. */
    const afterStart = (fixture: ComponentFixture<Setup>) => {
      const texts: (string | undefined)[] = [];
      for (let el = startButton(fixture)!.nextElementSibling; el; el = el.nextElementSibling) {
        texts.push(el.textContent?.trim());
      }
      return texts;
    };

    /** The Ukrainian catalog loaded, .NET picked, then a switch to English whose catalog has not answered yet. */
    async function reloading(): Promise<ComponentFixture<Setup>> {
      const fixture = TestBed.createComponent(Setup);
      fixture.detectChanges();
      api.answer(0, { fields: [languageField('uk')] });
      await settle(fixture);
      for (const [index, value] of [
        [0, 'backend'],
        [1, 'dotnet'],
      ] as const) {
        selects(fixture)[index].value = value;
        selects(fixture)[index].dispatchEvent(new Event('change'));
        await settle(fixture);
      }
      expect(startButton(fixture)!.disabled).toBe(false);
      expect(afterStart(fixture)).toEqual([]);

      TestBed.inject(I18n).setLanguage('en');
      await settle(fixture);
      expect(api.calls.map((call) => call.language)).toEqual(['uk', 'en']);
      return fixture;
    }

    it('shows "Loading…" under the disabled "Почати" at once and the cold start hint at 5 s, not at 4.9 s', async () => {
      const fixture = await reloading();

      expect(topicTitles(fixture)).toEqual(['Тема A', 'Тема B', 'Тема C']);
      expect(startButton(fixture)!.disabled).toBe(true);
      expect(afterStart(fixture)).toEqual(['Loading…']);

      await settle(fixture, 4900);
      expect(afterStart(fixture)).toEqual(['Loading…']);

      await settle(fixture, 100);
      expect(afterStart(fixture)).toEqual(['Loading…', SLOW_EN]);
      // Once on the page: the block of the first load is not rendered next to it.
      expect(text(fixture).split('Loading…')).toHaveLength(2);
      expect(text(fixture).split(SLOW_EN)).toHaveLength(2);

      api.answer(1, { fields: [languageField('en')] });
      await settle(fixture);

      expect(afterStart(fixture)).toEqual([]);
      expect(text(fixture)).not.toContain('Loading…');
      expect(text(fixture)).not.toContain(SLOW_EN);
      expect(topicTitles(fixture)).toEqual(['Topic A', 'Topic B', 'Topic C']);
      expect(startButton(fixture)!.disabled).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('a reload answered within 5 s drops "Loading…", never shows the hint and cancels its timer', async () => {
      const fixture = await reloading();
      await settle(fixture, 1000);
      expect(afterStart(fixture)).toEqual(['Loading…']);

      api.answer(1, { fields: [languageField('en')] });
      await settle(fixture, 1);
      expect(vi.getTimerCount()).toBe(0);

      await settle(fixture, 10_000);
      expect(afterStart(fixture)).toEqual([]);
      expect(text(fixture)).not.toContain(SLOW_EN);
    });
  });
});

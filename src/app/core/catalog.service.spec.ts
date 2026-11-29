import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, Subject, of } from 'rxjs';
import { Home } from '../home/home';
import { Setup } from '../setup/setup';
import { ApiService } from './api.service';
import { I18n } from './i18n/i18n.service';
import { BROWSER_LANGUAGES, LanguageId } from './i18n/languages';
import { ApiError, Catalog, Field, Test, TestRequest } from './models';
import { AppStorage, STORAGE } from './storage';

// PRP-034: the catalog is shared by `/` and `/setup`, requested once per language for the whole session.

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

/** Each call is a request the test answers when it likes; records the language of the moment of the call. */
class RecordingApi {
  readonly calls: { language: LanguageId; reply: Subject<Catalog> }[] = [];

  getCatalog(): Observable<Catalog> {
    const reply = new Subject<Catalog>();
    this.calls.push({ language: TestBed.inject(I18n).language(), reply });
    return reply;
  }

  createTest(_request: TestRequest): Observable<Test> {
    return of({ questions: [] });
  }

  languages(): LanguageId[] {
    return this.calls.map((call) => call.language);
  }

  answer(index: number, language: LanguageId = this.calls[index].language): void {
    this.calls[index].reply.next({ fields: [field(language)] });
    this.calls[index].reply.complete();
  }
}

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

const FULL = { junior: 4, middle: 4, senior: 4 };

function field(language: LanguageId): Field {
  const en = language === 'en';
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
        title: en ? 'Backend' : 'Бекенд',
        stacks: [
          { id: 'dotnet', title: '.NET', topicIds: ['csharp', 'sql'], icon: null, symbol: null },
        ],
      },
      {
        id: 'frontend',
        title: en ? 'Frontend' : 'Фронтенд',
        stacks: [
          { id: 'react', title: 'React', topicIds: ['react-core'], icon: null, symbol: null },
        ],
      },
    ],
    topics: ['csharp', 'sql', 'react-core'].map((id) => ({
      id,
      title: `${en ? 'Topic' : 'Тема'} ${id}`,
      description: '',
      questionCounts: FULL,
      icon: null,
    })),
  };
}

describe('Catalog across / and /setup (PRP-034)', () => {
  let api: RecordingApi;
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    api = new RecordingApi();
    errors = new RecordingErrorHandler();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Home },
          { path: 'setup', component: Setup },
        ]),
        { provide: ApiService, useValue: api },
        { provide: ErrorHandler, useValue: errors },
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  const root = () => harness.routeNativeElement as HTMLElement;
  const text = () => root().textContent ?? '';
  const selectValues = () => [...root().querySelectorAll('select')].map((select) => select.value);
  const topicTitles = () =>
    [...root().querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim());

  async function go(url: string): Promise<void> {
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
  }

  async function switchTo(language: LanguageId): Promise<void> {
    TestBed.inject(I18n).setLanguage(language);
    await harness.fixture.whenStable();
  }

  it('/ → /setup → / → /setup sends one request for the whole session', async () => {
    await go('/');
    api.answer(0);
    await harness.fixture.whenStable();
    expect(root().querySelector('app-stack-table')).not.toBeNull();

    await go('/setup');
    expect(selectValues()).toEqual(['', '']);
    await go('/');
    expect(root().querySelector('app-stack-table')).not.toBeNull();
    await go('/setup?stack=react');
    expect(selectValues()).toEqual(['frontend', 'react']);

    expect(api.calls).toHaveLength(1);
  });

  it('a request still in flight on / is not sent again by /setup, and its answer fills the form', async () => {
    await go('/');
    expect(text()).toContain('Завантаження…');

    await go('/setup?stack=dotnet');
    expect(text()).toContain('Завантаження…');
    expect(api.calls).toHaveLength(1);

    api.answer(0);
    await harness.fixture.whenStable();
    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql']);
  });

  it('a failed load shows the error on /, and opening /setup asks again', async () => {
    await go('/');
    api.calls[0].reply.error(new ApiError('Не вдалося зв’язатися із сервером.'));
    await harness.fixture.whenStable();
    expect(root().querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      'Не вдалося зв’язатися із сервером.',
    );
    expect(root().querySelector('app-stack-table')).toBeNull();

    await go('/setup');
    expect(api.calls).toHaveLength(2);
    expect(root().querySelector('[role="alert"]')).toBeNull();
    api.answer(1);
    await harness.fixture.whenStable();
    expect(root().querySelectorAll('select')).toHaveLength(2);
  });

  it('a language switch on / loads that language once; /setup and the way back to uk send nothing', async () => {
    await go('/');
    api.answer(0);
    await harness.fixture.whenStable();

    await switchTo('en');
    expect(api.languages()).toEqual(['uk', 'en']);
    api.answer(1);
    await harness.fixture.whenStable();
    expect(text()).toContain('Frontend');

    await go('/setup?stack=react');
    expect(selectValues()).toEqual(['frontend', 'react']);
    expect(topicTitles()).toEqual(['Topic react-core']);

    await switchTo('uk');
    await go('/');
    await switchTo('en');
    expect(api.languages()).toEqual(['uk', 'en']);
  });

  it('/setup with an unknown stack or without one leaves direction and stack empty and lists no topics', async () => {
    await go('/setup?stack=no-such-stack');
    api.answer(0);
    await harness.fixture.whenStable();
    expect(selectValues()).toEqual(['', '']);
    expect(topicTitles()).toEqual([]);
    expect(root().querySelectorAll('select')[1].disabled).toBe(true);

    await go('/');
    await go('/setup');
    expect(selectValues()).toEqual(['', '']);
    expect(topicTitles()).toEqual([]);
  });

  it('a direct /setup?stack= link fills its direction, the stack and the stack topics', async () => {
    await go('/setup?stack=dotnet');
    api.answer(0);
    await harness.fixture.whenStable();

    expect(selectValues()).toEqual(['backend', 'dotnet']);
    expect(topicTitles()).toEqual(['Тема csharp', 'Тема sql']);
    expect(root().querySelector('app-stack-table')).toBeNull();
  });

  it('/setup?stack= of a single topic with 12 questions sets the total to 12 and "Почати" is active (PRP-039)', async () => {
    await go('/setup?stack=react');
    api.answer(0);
    await harness.fixture.whenStable();

    expect(root().querySelector<HTMLInputElement>('input.number')!.value).toBe('12');
    expect(text()).toContain('Розподілено 12 з 12');
    expect(root().querySelector('.hint')).toBeNull();
    expect(root().querySelector<HTMLButtonElement>('button.btn-primary')!.disabled).toBe(false);
  });

  it('/setup?stack= with 24 questions keeps the default 20 (PRP-039)', async () => {
    await go('/setup?stack=dotnet');
    api.answer(0);
    await harness.fixture.whenStable();

    expect(root().querySelector<HTMLInputElement>('input.number')!.value).toBe('20');
    expect(text()).toContain('Розподілено 20 з 20');
  });

  it('"До таблиці стеків" on /setup leads to / without a new request', async () => {
    await go('/setup');
    api.answer(0);
    await harness.fixture.whenStable();

    const back = root().querySelector<HTMLAnchorElement>('a.back')!;
    expect(back.textContent).toContain('До таблиці стеків');
    back.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/');
    expect(root().querySelector('app-stack-table')).not.toBeNull();
    expect(api.calls).toHaveLength(1);
  });
});

import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of } from 'rxjs';
import { ApiService } from '../core/api.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { Catalog, Field, Test, TestRequest, Topic } from '../core/models';
import { Setup } from '../setup/setup';
import { Home } from './home';

// Moved here from setup.spec.ts with the stack table (PRP-034): the table is on `/`, the form on `/setup`.

class FakeApi {
  getCatalog(): Observable<Catalog> {
    return of({ fields: [field()] });
  }

  createTest(_request: TestRequest): Observable<Test> {
    return of({ questions: [] });
  }
}

class RecordingErrorHandler implements ErrorHandler {
  readonly errors: unknown[] = [];
  handleError(error: unknown): void {
    this.errors.push(error);
  }
}

const FULL = { junior: 4, middle: 4, senior: 4 };
const DOTNET = ['csharp', 'ef-core', 'sql'];
const REACT = ['javascript', 'typescript', 'react-core'];

function topic(id: string): Topic {
  return { id, title: `T ${id}`, description: '', questionCounts: FULL, icon: null };
}

function field(): Field {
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
    topics: [...DOTNET, ...REACT].map(topic),
  };
}

describe('Home page: the stack table (PRP-033)', () => {
  let errors: RecordingErrorHandler;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    errors = new RecordingErrorHandler();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', component: Home },
          { path: 'setup', component: Setup },
        ]),
        { provide: ApiService, useValue: new FakeApi() },
        { provide: ErrorHandler, useValue: errors },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => expect(errors.errors).toEqual([]));

  const root = () => harness.routeNativeElement as HTMLElement;
  const tableCell = (title: string) =>
    [...root().querySelectorAll<HTMLButtonElement>('app-stack-table button.cell')].find(
      (button) => button.getAttribute('aria-label') === title,
    )!;

  it('shows the hero and the table, without the form', async () => {
    await harness.navigateByUrl('/', Home);

    const order = [...root().children].map((el) => el.tagName.toLowerCase());
    expect(order.slice(0, 2)).toEqual(['header', 'app-stack-table']);
    expect(root().querySelector('select')).toBeNull();
  });

  it('"Скласти тест" opens /setup with the direction, the stack and its topics in the form', async () => {
    await harness.navigateByUrl('/', Home);

    tableCell('React').click();
    await harness.fixture.whenStable();
    root().querySelector<HTMLButtonElement>('app-stack-table button.cta')!.click();
    await harness.fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/setup?stack=react');
    const selects = [...root().querySelectorAll('select')];
    expect(selects.map((select) => select.value)).toEqual(['frontend', 'react']);
    expect(
      [...root().querySelectorAll('.topic .topic-title')].map((el) => el.textContent?.trim()),
    ).toEqual(REACT.map((id) => `T ${id}`));
  });
});

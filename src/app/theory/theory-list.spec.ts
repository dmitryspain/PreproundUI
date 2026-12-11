import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { ApiError, Catalog, TheoryArticleSummary } from '../core/models';
import { AppStorage, STORAGE } from '../core/storage';
import { TheoryList, groupTheory } from './theory-list';

// PRP-089: `/theory` groups the articles of the language on screen by topic, in the catalog's order.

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

/** Like the pilot: one field with three levels, two topics with articles (one has two), one without. */
const catalog: Catalog = {
  fields: [
    {
      id: 'it',
      title: 'IT',
      levels: [
        { id: 'l-low', title: 'Junior', rank: 1 },
        { id: 'l-mid', title: 'Middle', rank: 2 },
        { id: 'l-high', title: 'Senior', rank: 3 },
      ],
      directions: [],
      topics: [
        { id: 'csharp', title: 'C#', description: '', questionCounts: {}, icon: 'csharp' },
        { id: 'empty-topic', title: 'Без статей', description: '', questionCounts: {}, icon: null },
        { id: 'async', title: 'Async', description: '', questionCounts: {}, icon: 'dotnetcolor' },
      ],
    },
  ],
};

function summary(id: string, topicId: string, order: number, levelIds: string[]): TheoryArticleSummary {
  return {
    id,
    fieldId: 'it',
    topicId,
    order,
    title: `Title ${id}`,
    summary: `Summary ${id}`,
    levelIds,
    readingMinutes: 12,
    updatedAt: '2026-12-01T00:00:00Z',
  };
}

/** The server's order: by topic id, so `async` comes before `csharp`, unlike the catalog. */
const pilot: TheoryArticleSummary[] = [
  summary('dotnet-async', 'async', 1, ['l-low', 'l-mid', 'l-high']),
  summary('csharp-types', 'csharp', 1, ['l-low', 'l-mid']),
  summary('csharp-features', 'csharp', 2, ['l-mid', 'l-high']),
];

class FakeApi {
  articles: TheoryArticleSummary[] | Error = pilot;
  getCatalog(): Observable<Catalog> {
    return of(catalog);
  }
  theory(): Observable<TheoryArticleSummary[]> {
    const articles = this.articles;
    return articles instanceof Error ? throwError(() => articles) : of(articles);
  }
}

describe('groupTheory (PRP-089)', () => {
  it('groups by topic in the catalog order, keeps the server order inside a topic and skips topics without articles', () => {
    const groups = groupTheory(pilot, catalog.fields);

    expect(groups.map((group) => group.topic.id)).toEqual(['csharp', 'async']);
    expect(groups[0].articles.map((article) => article.id)).toEqual(['csharp-types', 'csharp-features']);
    expect(groups[0].articles[1].levels).toBe('Middle · Senior');
    expect(groups[1].articles[0].levels).toBe('Junior · Middle · Senior');
  });

  it('leaves out an article whose topic or field is not in the catalog', () => {
    const stray = { ...summary('stray', 'gone', 1, ['l-low']) };
    const other = { ...summary('other', 'csharp', 1, ['l-low']), fieldId: 'other-field' };

    expect(groupTheory([stray, other], catalog.fields)).toEqual([]);
  });
});

describe('TheoryList (PRP-089)', () => {
  let api: FakeApi;

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([{ path: 'theory', component: TheoryList }]),
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
  });

  async function open(): Promise<HTMLElement> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/theory', TheoryList);
    await harness.fixture.whenStable();
    return harness.routeNativeElement!;
  }

  it('shows the topics in the catalog order with their icon, and each article with summary, minutes and levels', async () => {
    const page = await open();

    const topics = Array.from(page.querySelectorAll('.topic-title')).map((title) => title.textContent?.trim());
    expect(topics).toEqual(['C#', 'Async']);
    expect(page.querySelectorAll('.topic-title .logo')).toHaveLength(2);

    const first = page.querySelector<HTMLAnchorElement>('a.article')!;
    expect(first.getAttribute('href')).toBe('/theory/csharp-types');
    expect(first.querySelector('.article-title')?.textContent?.trim()).toBe('Title csharp-types');
    expect(first.querySelector('.article-summary')?.textContent?.trim()).toBe('Summary csharp-types');
    expect(first.querySelector('.article-meta')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      '12 хв · Junior · Middle',
    );
    expect(page.textContent).not.toContain('Без статей');
  });

  it('says there is no theory in this language when the list is empty', async () => {
    api.articles = [];
    const page = await open();

    expect(page.querySelector('.empty')?.textContent?.trim()).toBe('Теорії цією мовою ще немає.');
    expect(page.querySelector('a.article')).toBeNull();
  });

  it('shows the error and loads again on «Спробувати ще»', async () => {
    api.articles = new ApiError('Сервер недоступний.', false, 503);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/theory', TheoryList);
    await harness.fixture.whenStable();
    const page = harness.routeNativeElement!;
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Сервер недоступний.');

    api.articles = pilot;
    page.querySelector<HTMLButtonElement>('button.retry')!.click();
    await harness.fixture.whenStable();
    expect(page.querySelectorAll('a.article')).toHaveLength(3);
  });

});

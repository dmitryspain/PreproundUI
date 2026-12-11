import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Observable, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES, LanguageId } from '../core/i18n/languages';
import { ApiError, Catalog, TheoryArticle, TheoryArticleSummary } from '../core/models';
import { AppStorage, STORAGE } from '../core/storage';
import { TheoryArticlePage } from './theory-article';

// PRP-089: `/theory/:id` shows one article; texts are escaped, code is text, the level filter hides sections.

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

@Component({ template: '' })
class Blank {}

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
        { id: 'csharp', title: 'C#', description: '', questionCounts: {}, icon: null },
        { id: 'async', title: 'Async', description: '', questionCounts: {}, icon: null },
      ],
    },
  ],
};

function summary(id: string, topicId: string, order: number): TheoryArticleSummary {
  return {
    id,
    fieldId: 'it',
    topicId,
    order,
    title: `Title ${id}`,
    summary: `Summary ${id}`,
    levelIds: ['l-low', 'l-mid', 'l-high'],
    readingMinutes: 14,
    updatedAt: '2026-12-01T10:00:00+00:00',
  };
}

const list: TheoryArticleSummary[] = [
  summary('dotnet-async', 'async', 1),
  summary('csharp-types', 'csharp', 1),
  summary('csharp-features', 'csharp', 2),
];

const LONG_CODE = 'var x = ' + 'Task.FromResult(42)'.repeat(40) + ';';

function article(id: string, language: LanguageId): TheoryArticle {
  return {
    ...summary(id, id.startsWith('csharp') ? 'csharp' : 'async', 1),
    title: `Title ${id} ${language}`,
    sections: [
      {
        id: 'basics',
        levelId: 'l-low',
        title: 'Basics',
        blocks: [
          { type: 'heading', text: 'Sub' },
          { type: 'paragraph', text: 'Never write `<script>alert(1)</script>` <b>here</b>.' },
          { type: 'list', items: ['one `a<b`', 'two'] },
          { type: 'callout', kind: 'warning', text: 'Careful' },
          { type: 'callout', kind: 'note', text: 'Note' },
          { type: 'code', lang: 'csharp', source: '<img src=x onerror=alert(1)>\n' + LONG_CODE },
        ],
        interview: ['Why `ValueTask`?'],
      },
      {
        id: 'middle-part',
        levelId: 'l-mid',
        title: 'Middle part',
        blocks: [{ type: 'paragraph', text: 'mid' }],
        interview: [],
      },
      {
        id: 'senior-one',
        levelId: 'l-high',
        title: 'Senior one',
        blocks: [{ type: 'paragraph', text: 'high 1' }],
        interview: ['Q'],
      },
      {
        id: 'senior-two',
        levelId: 'l-high',
        title: 'Senior two',
        blocks: [{ type: 'paragraph', text: 'high 2' }],
        interview: [],
      },
    ],
    sources: ['https://learn.microsoft.com/dotnet/csharp/', 'http://insecure.example.com/', 'javascript:alert(1)'],
  };
}

class FakeApi {
  readonly requests: { id: string; language: LanguageId }[] = [];
  missing = new Set<string>();
  getCatalog(): Observable<Catalog> {
    return of(catalog);
  }
  theory(): Observable<TheoryArticleSummary[]> {
    return of(list);
  }
  theoryArticle(id: string): Observable<TheoryArticle> {
    const language = TestBed.inject(I18n).language();
    this.requests.push({ id, language });
    return this.missing.has(id)
      ? throwError(() => new ApiError('Немає.', false, 404, 'Theory.NotFound'))
      : of(article(id, language));
  }
}

describe('TheoryArticlePage (PRP-089)', () => {
  let api: FakeApi;

  beforeEach(() => {
    api = new FakeApi();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'theory', component: Blank },
          { path: 'theory/:id', component: TheoryArticlePage },
        ]),
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
  });

  async function open(url: string): Promise<{ harness: RouterTestingHarness; page: HTMLElement }> {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    await harness.fixture.whenStable();
    return { harness, page: harness.routeNativeElement! };
  }

  const sectionTitles = (page: HTMLElement) =>
    Array.from(page.querySelectorAll('h2.section-title')).map((title) => title.textContent?.trim());

  it('shows title, summary, minutes, update date, contents with #anchors and each section with its level', async () => {
    const { page } = await open('/theory/csharp-types');

    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Title csharp-types uk');
    expect(page.querySelector('.summary')?.textContent?.trim()).toBe('Summary csharp-types');
    const meta = page.querySelector('.meta')?.textContent?.replace(/\s+/g, ' ').trim();
    expect(meta).toContain('14 хв');
    expect(meta).toContain('Оновлено 1 грудня 2026');

    const toc = Array.from(page.querySelectorAll<HTMLAnchorElement>('.toc a')).map((a) => a.getAttribute('href'));
    expect(toc).toEqual([
      '/theory/csharp-types#basics',
      '/theory/csharp-types#middle-part',
      '/theory/csharp-types#senior-one',
      '/theory/csharp-types#senior-two',
    ]);
    expect(page.querySelector('h2#basics')?.textContent?.trim()).toBe('Basics');
    expect(
      Array.from(page.querySelectorAll('.section .level')).map((pill) => pill.textContent?.trim()),
    ).toEqual(['Junior', 'Middle', 'Senior', 'Senior']);
    expect(page.querySelector('.hidden-count')).toBeNull();
  });

  it('«До рівня: Middle» hides the higher sections and says how many; «усі» brings them back', async () => {
    const { harness, page } = await open('/theory/csharp-types');
    const chips = Array.from(page.querySelectorAll<HTMLButtonElement>('.filter button'));
    expect(chips.map((chip) => chip.textContent?.trim())).toEqual(['усі', 'Junior', 'Middle', 'Senior']);

    chips[2].click();
    await harness.fixture.whenStable();
    expect(sectionTitles(page)).toEqual(['Basics', 'Middle part']);
    expect(page.querySelectorAll('.toc a')).toHaveLength(2);
    expect(page.querySelector('.hidden-count')?.textContent?.trim()).toBe('Приховано 2 розділи вищого рівня.');
    expect(chips[2].getAttribute('aria-pressed')).toBe('true');

    chips[1].click();
    await harness.fixture.whenStable();
    expect(sectionTitles(page)).toEqual(['Basics']);
    expect(page.querySelector('.hidden-count')?.textContent?.trim()).toBe('Приховано 3 розділи вищого рівня.');

    chips[0].click();
    await harness.fixture.whenStable();
    expect(sectionTitles(page)).toHaveLength(4);
    expect(page.querySelector('.hidden-count')).toBeNull();
  });

  it('renders markup in a paragraph as text: no <script> or <b> element, inline code as <code>', async () => {
    const { page } = await open('/theory/csharp-types');
    const paragraph = page.querySelector('.section p.content-text')!;

    expect(page.querySelector('script')).toBeNull();
    expect(page.querySelector('.section b')).toBeNull();
    expect(paragraph.querySelector('code')?.textContent).toBe('<script>alert(1)</script>');
    expect(paragraph.textContent).toContain('<b>here</b>');
    expect(page.querySelector('.block-list li code')?.textContent).toBe('a<b');
    expect(page.querySelector('.interview li code')?.textContent).toBe('ValueTask');
  });

  it('shows code as text in <pre><code>, headings as <h3>, callouts as <aside> by kind', async () => {
    const { page } = await open('/theory/csharp-types');
    const code = page.querySelector('pre > code')!;

    expect(code.children).toHaveLength(0);
    expect(code.textContent).toBe('<img src=x onerror=alert(1)>\n' + LONG_CODE);
    expect(page.querySelector('.section img')).toBeNull();
    expect(page.querySelector('.section h3.block-heading')?.textContent?.trim()).toBe('Sub');
    expect(page.querySelector('aside.callout.warn')?.textContent?.trim()).toBe('Careful');
    expect(page.querySelector('aside.callout.note')?.textContent?.trim()).toBe('Note');
    expect(page.querySelectorAll('.interview')).toHaveLength(2);
  });

  it('links only https sources by host in a new tab, then the other articles of the topic', async () => {
    const { page } = await open('/theory/csharp-types');

    const sources = Array.from(page.querySelectorAll<HTMLAnchorElement>('.sources a'));
    expect(sources).toHaveLength(1);
    expect(sources[0].getAttribute('href')).toBe('https://learn.microsoft.com/dotnet/csharp/');
    expect(sources[0].getAttribute('target')).toBe('_blank');
    expect(sources[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(sources[0].textContent).toContain('learn.microsoft.com');

    const others = Array.from(page.querySelectorAll<HTMLAnchorElement>('.others a'));
    expect(others.map((a) => a.getAttribute('href'))).toEqual(['/theory/csharp-features']);
  });

  it('has no «Інші статті теми» when the topic has one article', async () => {
    const { page } = await open('/theory/dotnet-async');

    expect(page.querySelector('.others')).toBeNull();
  });

  it('says the article is not there and links to /theory on 404', async () => {
    api.missing.add('nope');
    const { page } = await open('/theory/nope');

    expect(page.querySelector('.missing p')?.textContent?.trim()).toBe('Статті немає цією мовою.');
    expect(page.querySelector('.missing a')?.getAttribute('href')).toBe('/theory');
    expect(page.querySelector('h1')).toBeNull();
  });

  it('shows a failure with «Спробувати ще», not the 404 text, and loads again on it', async () => {
    let fail = true;
    const original = api.theoryArticle.bind(api);
    api.theoryArticle = (id: string) =>
      fail ? throwError(() => new ApiError('Сервер недоступний.', false, 503)) : original(id);
    const { harness, page } = await open('/theory/csharp-types');

    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Сервер недоступний.');
    expect(page.textContent).not.toContain('Статті немає');

    fail = false;
    page.querySelector<HTMLButtonElement>('button.retry')!.click();
    await harness.fixture.whenStable();
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Title csharp-types uk');
  });

  it('loads the article again in the new language after a switch', async () => {
    const { harness, page } = await open('/theory/csharp-types');

    TestBed.inject(I18n).setLanguage('en');
    await harness.fixture.whenStable();

    expect(api.requests.map((request) => request.language)).toEqual(['uk', 'en']);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Title csharp-types en');
  });

  it('loads the other article when the id changes on the same page', async () => {
    const { harness, page } = await open('/theory/csharp-types');

    page.querySelector<HTMLAnchorElement>('.others a')!.click();
    await harness.fixture.whenStable();

    expect(api.requests.map((request) => request.id)).toEqual(['csharp-types', 'csharp-features']);
    expect(page.querySelector('h1')?.textContent?.trim()).toBe('Title csharp-features uk');
  });
});

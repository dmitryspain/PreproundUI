import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CatalogService } from '../core/catalog.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import {
  AdminSuggestion,
  ApiError,
  Catalog,
  RejectReason,
  SuggestionStatus,
  SuggestionTransition,
} from '../core/models';
import { Admin, textParts } from './admin';

const catalog: Catalog = {
  fields: [
    {
      id: 'it',
      title: 'IT',
      levels: [{ id: 'lvl-a', title: 'Рівень А', rank: 1 }],
      directions: [],
      topics: [{ id: 'topic-a', title: 'Тема А', description: '', questionCounts: {}, icon: null }],
    },
  ],
};

function suggestion(overrides: Partial<AdminSuggestion> = {}): AdminSuggestion {
  return {
    id: 'sg-1',
    createdAt: '2026-12-06T10:00:00Z',
    status: 'pending',
    topicId: 'topic-a',
    levelId: 'lvl-a',
    language: 'uk',
    text: 'Що робить `await`?',
    code: null,
    options: [
      { text: 'Перший', isCorrect: true },
      { text: 'Другий', isCorrect: false },
      { text: 'Третій', isCorrect: false },
      { text: 'Четвертий', isCorrect: false },
    ],
    explanation: 'Пояснення.',
    sourceUrl: null,
    rejectReason: null,
    reviewNote: null,
    publishedQuestionId: null,
    reviewedAt: null,
    publishedAt: null,
    mailPending: null,
    ...overrides,
  } as AdminSuggestion;
}

/** Records every call; each action answers with `next`. */
class FakeApi {
  list: AdminSuggestion[] = [];
  listed: SuggestionStatus[] = [];
  calls: unknown[][] = [];
  next: () => Observable<SuggestionTransition> = () => of({ status: 'approved', mailSent: true });

  adminSuggestions(status: SuggestionStatus = 'pending'): Observable<AdminSuggestion[]> {
    this.listed.push(status);
    return of(this.list);
  }
  approveSuggestion(id: string) {
    this.calls.push(['approve', id]);
    return this.next();
  }
  rejectSuggestion(id: string, reason: RejectReason, note: string | null = null) {
    this.calls.push(['reject', id, reason, note]);
    return this.next();
  }
  publishSuggestion(id: string, questionId: string) {
    this.calls.push(['publish', id, questionId]);
    return this.next();
  }
  notifySuggestion(id: string) {
    this.calls.push(['notify', id]);
    return this.next();
  }
}

describe('Admin', () => {
  let api: FakeApi;
  let ended: number;

  beforeEach(() => {
    api = new FakeApi();
    ended = 0;
  });

  async function create(list: AdminSuggestion[]) {
    api.list = list;
    TestBed.configureTestingModule({
      imports: [Admin],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { endSession: () => ended++ } },
        {
          provide: CatalogService,
          useValue: { catalog: signal(catalog), error: signal(null), slow: signal(false), use: () => {} },
        },
      ],
    });
    const fixture = TestBed.createComponent(Admin);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const stable = () => fixture.whenStable();
    const press = async (selector: string, root: ParentNode = page) => {
      root.querySelector<HTMLElement>(selector)!.click();
      await stable();
    };
    const type = async (selector: string, value: string) => {
      const input = page.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
      await stable();
    };
    const choose = async (value: string) => {
      const select = page.querySelector<HTMLSelectElement>('.reject-form select')!;
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await stable();
    };
    const cards = () => page.querySelectorAll('article.suggestion');
    return { fixture, page, press, type, choose, cards, stable };
  }

  it('opens on the pending tab and shows the topic, level and correct mark from the catalog', async () => {
    const { page, cards } = await create([suggestion()]);
    expect(api.listed).toEqual(['pending']);
    expect(page.querySelector('.chip[aria-pressed="true"]')?.textContent).toContain('На розгляді');
    expect(cards()).toHaveLength(1);
    expect(page.textContent).toContain('Тема А');
    expect(page.textContent).toContain('Рівень А');
    expect(page.querySelectorAll('.answer.correct')).toHaveLength(1);
  });

  it('shows the topic id when the catalog no longer has the topic', async () => {
    const { page } = await create([suggestion({ topicId: 'gone-topic' })]);
    expect(page.querySelector('.facts')?.textContent).toContain('gone-topic');
  });

  it('switching a tab lists that status', async () => {
    const { press, page } = await create([]);
    await press('.chip:nth-of-type(4)');
    expect(api.listed).toEqual(['pending', 'published']);
    expect(page.querySelector('.chip[aria-pressed="true"]')?.textContent).toContain('Опубліковані');
  });

  it('approve calls approveSuggestion with the id, and the card leaves the tab', async () => {
    const { press, cards, page } = await create([suggestion(), suggestion({ id: 'sg-2' })]);
    await press('.approve');
    expect(api.calls).toEqual([['approve', 'sg-1']]);
    expect(cards()).toHaveLength(1);
    expect(page.querySelector('.callout.warn')).toBeNull();
  });

  it('reject needs a reason, then sends reason and the trimmed note', async () => {
    api.next = () => of({ status: 'rejected', mailSent: true });
    const { press, type, choose, cards, page } = await create([suggestion()]);
    await press('.reject');
    await press('.reject-form button[type=submit]');
    expect(api.calls).toEqual([]);
    expect(page.querySelector('.reject-form .hint')?.textContent).toContain('Виберіть причину');

    await choose('off-topic');
    await type('.reject-form textarea', '  не про цю тему  ');
    await press('.reject-form button[type=submit]');
    expect(api.calls).toEqual([['reject', 'sg-1', 'off-topic', 'не про цю тему']]);
    expect(cards()).toHaveLength(0);
  });

  it('reject sends a null note when it is blank, and refuses a note over 500 characters', async () => {
    api.next = () => of({ status: 'rejected', mailSent: true });
    const { press, type, choose } = await create([suggestion({ status: 'approved' })]);
    await press('.reject');
    await choose('duplicate');
    await type('.reject-form textarea', 'x'.repeat(501));
    await press('.reject-form button[type=submit]');
    expect(api.calls).toEqual([]);

    await type('.reject-form textarea', '   ');
    await press('.reject-form button[type=submit]');
    expect(api.calls).toEqual([['reject', 'sg-1', 'duplicate', null]]);
  });

  it('a note of exactly 500 characters is accepted', async () => {
    api.next = () => of({ status: 'rejected', mailSent: true });
    const { press, type, choose } = await create([suggestion()]);
    await press('.reject');
    await choose('other');
    await type('.reject-form textarea', 'я'.repeat(500));
    await press('.reject-form button[type=submit]');
    expect(api.calls).toEqual([['reject', 'sg-1', 'other', 'я'.repeat(500)]]);
  });

  it('only approved offers publish; pending offers approve and reject; rejected and published offer neither', async () => {
    const { page } = await create([
      suggestion({ id: 'p', status: 'pending' }),
      suggestion({ id: 'a', status: 'approved' }),
      suggestion({ id: 'r', status: 'rejected', rejectReason: 'unclear' }),
      suggestion({ id: 'u', status: 'published', publishedQuestionId: 'q-1' }),
    ]);
    const [pending, approved, rejected, published] = Array.from(page.querySelectorAll('article'));
    expect(pending.querySelector('.approve')).not.toBeNull();
    expect(pending.querySelector('.reject')).not.toBeNull();
    expect(pending.querySelector('.publish')).toBeNull();
    expect(approved.querySelector('.approve')).toBeNull();
    expect(approved.querySelector('.publish')).not.toBeNull();
    expect(approved.querySelector('.reject')).not.toBeNull();
    for (const card of [rejected, published]) {
      expect(card.querySelector('.approve, .reject, .publish')).toBeNull();
    }
    expect(rejected.textContent).toContain('Незрозуміло');
    expect(published.textContent).toContain('q-1');
  });

  it('publish sends the trimmed question id, and needs one', async () => {
    api.next = () => of({ status: 'published', mailSent: true });
    const { press, type, cards } = await create([suggestion({ status: 'approved' })]);
    await press('.publish');
    await press('.publish-form button[type=submit]');
    expect(api.calls).toEqual([]);

    await type('.publish-form input', '  csharp-async-001 ');
    await press('.publish-form button[type=submit]');
    expect(api.calls).toEqual([['publish', 'sg-1', 'csharp-async-001']]);
    expect(cards()).toHaveLength(0);
  });

  it('QuestionNotPublished: the text of the error, the card and its form stay', async () => {
    api.next = () =>
      throwError(() => new ApiError('generic', false, 400, 'Suggestions.QuestionNotPublished'));
    const { press, type, cards, page } = await create([suggestion({ status: 'approved' })]);
    await press('.publish');
    await type('.publish-form input', 'missing-id');
    await press('.publish-form button[type=submit]');
    expect(cards()).toHaveLength(1);
    expect(page.querySelector('article [role=alert]')?.textContent).toContain(
      'Активного питання з таким id у каталозі немає',
    );
    expect(page.querySelector('.publish-form')).not.toBeNull();
  });

  it.each([
    [403, null, 'більше не може модерувати'],
    [404, 'Suggestions.NotFound', 'Цієї пропозиції вже немає'],
    [400, 'Suggestions.InvalidTransition', 'Стан пропозиції вже змінився'],
  ])('an error %s %s is worded on the card, which stays', async (status, code, text) => {
    api.next = () => throwError(() => new ApiError('generic', false, status, code));
    const { press, cards, page } = await create([suggestion()]);
    await press('.approve');
    expect(cards()).toHaveLength(1);
    expect(page.querySelector('article [role=alert]')?.textContent).toContain(text);
  });

  it('429 and 5xx keep the general message of the API error; 401 ends the session', async () => {
    api.next = () => throwError(() => new ApiError('Забагато запитів', false, 429, null));
    const { press, page } = await create([suggestion()]);
    await press('.approve');
    expect(page.querySelector('article [role=alert]')?.textContent).toContain('Забагато запитів');
    expect(ended).toBe(0);

    api.next = () => throwError(() => new ApiError('Сесія', true, 401, null));
    await press('.approve');
    expect(ended).toBe(1);
  });

  it('mailSent false after a change: a warning names the tab to retry from', async () => {
    api.next = () => of({ status: 'approved', mailSent: false });
    const { press, page, cards } = await create([suggestion()]);
    await press('.approve');
    expect(cards()).toHaveLength(0);
    const warning = page.querySelector('.callout.warn')?.textContent ?? '';
    expect(warning).toContain('лист не надіслано');
    expect(warning).toContain('Схвалені');
  });

  it('mailPending: the mark and "send again"; a sent letter drops the mark, the card stays', async () => {
    api.next = () => of({ status: 'rejected', mailSent: true });
    const { press, page, cards } = await create([
      suggestion({ status: 'rejected', rejectReason: 'other', mailPending: 'rejected' } as Partial<AdminSuggestion>),
    ]);
    expect(page.textContent).toContain('Лист не надіслано');
    await press('.notify');
    expect(api.calls).toEqual([['notify', 'sg-1']]);
    expect(cards()).toHaveLength(1);
    expect(page.querySelector('.notify')).toBeNull();
  });

  it('a letter that fails again keeps the mark with an error', async () => {
    api.next = () => of({ status: 'rejected', mailSent: false });
    const { press, page } = await create([
      suggestion({ status: 'rejected', mailPending: 'rejected' } as Partial<AdminSuggestion>),
    ]);
    await press('.notify');
    expect(page.querySelector('.notify')).not.toBeNull();
    expect(page.querySelector('article [role=alert]')?.textContent).toContain('Лист знову не надіслано');
  });

  it('typed markup is shown as text: no script, no img, backticks become <code>, spaces kept', async () => {
    const long = 'a'.repeat(400);
    const { page } = await create([
      suggestion({
        text: 'Run <script>window.__x=1</script> and `<img src=x onerror=alert(1)>` then ' + long,
        options: [
          { text: '<b>bold</b>', isCorrect: true },
          { text: 'b `x` c', isCorrect: false },
          { text: 'c', isCorrect: false },
          { text: 'd', isCorrect: false },
        ],
        explanation: '<img src=x onerror="window.__y=1">',
        reviewNote: '<script>1</script>',
      }),
    ]);
    const card = page.querySelector('article')!;
    expect(card.querySelector('script, img, b')).toBeNull();
    const text = card.querySelector('.text')!;
    expect(text.textContent).toBe(
      'Run <script>window.__x=1</script> and <img src=x onerror=alert(1)> then ' + long,
    );
    expect(text.querySelector('code')?.textContent).toBe('<img src=x onerror=alert(1)>');
    expect(card.querySelectorAll('.option-text')[1].textContent).toBe('b x c');
    expect(card.textContent).toContain('<img src=x onerror="window.__y=1">');
    expect((window as unknown as Record<string, unknown>)['__x']).toBeUndefined();
    expect((window as unknown as Record<string, unknown>)['__y']).toBeUndefined();
  });

  it('a source is a link only for https://, with noopener noreferrer', async () => {
    const { page } = await create([
      suggestion({ id: '1', sourceUrl: 'https://learn.microsoft.com/x' }),
      suggestion({ id: '2', sourceUrl: 'javascript:alert(1)' }),
      suggestion({ id: '3', sourceUrl: 'http://example.com' }),
    ]);
    const links = page.querySelectorAll<HTMLAnchorElement>('a.source');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('href')).toBe('https://learn.microsoft.com/x');
    expect(links[0].rel).toBe('noopener noreferrer');
    expect(page.textContent).toContain('javascript:alert(1)');
    expect(page.textContent).toContain('http://example.com');
  });

  it('code goes into <pre>', async () => {
    const { page } = await create([suggestion({ code: 'var x = 1;\n<script></script>' })]);
    const pre = page.querySelector('pre.code')!;
    expect(pre.textContent).toBe('var x = 1;\n<script></script>');
    expect(pre.querySelector('script')).toBeNull();
  });
});

describe('textParts', () => {
  it('splits at backticks only on one line, leaving an unpaired backtick as text', () => {
    expect(textParts('a `b` c')).toEqual([
      { text: 'a ', code: false },
      { text: 'b', code: true },
      { text: ' c', code: false },
    ]);
    expect(textParts('`x`')).toEqual([{ text: 'x', code: true }]);
    expect(textParts('a ` b')).toEqual([{ text: 'a ` b', code: false }]);
    expect(textParts('a `b\nc` d')).toEqual([{ text: 'a `b\nc` d', code: false }]);
    expect(textParts('')).toEqual([]);
  });
});

import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiService, isTheoryNotFound } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { en } from './i18n/messages/en';
import { uk } from './i18n/messages/uk';
import { ApiError, TheoryArticle, TheoryArticleSummary } from './models';
import { AppStorage, STORAGE } from './storage';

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

const baseUrl = 'https://api.test/api';

/** As the server writes it (spec 5.10): `updatedAt` with `+00:00`. */
const serverSummary = {
  id: 'csharp-types',
  fieldId: 'it',
  topicId: 'csharp',
  order: 1,
  title: 'Types',
  summary: 'Sum',
  levelIds: ['l1', 'l2'],
  readingMinutes: 7,
  updatedAt: '2026-12-10T08:30:00.123456+00:00',
};

const expectedSummary: TheoryArticleSummary = {
  ...serverSummary,
  updatedAt: '2026-12-10T08:30:00.123Z',
};

const serverArticle = {
  ...serverSummary,
  sections: [
    {
      id: 's1',
      levelId: 'l1',
      title: 'S1',
      blocks: [
        { type: 'paragraph', text: 'P' },
        { type: 'heading', text: 'H' },
        { type: 'code', lang: 'csharp', source: 'var a = 1;' },
        { type: 'list', items: ['a', 'b'] },
        { type: 'callout', kind: 'warning', text: 'W' },
        { type: 'callout', kind: 'note', text: 'N' },
      ],
      interview: ['Q1?'],
    },
    { id: 's2', levelId: 'l2', title: 'S2', blocks: [], interview: [] },
  ],
  sources: ['https://example.org/b', 'https://example.org/a'],
};

/** PRP-088: client of spec 5.10. */
describe('ApiService theory', () => {
  let api: ApiService;
  let http: HttpTestingController;
  let storage: MemoryStorage;

  function setUp(language: 'uk' | 'en'): void {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: [language] },
      ],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
  }

  afterEach(() => http.verify());

  it('theory() sends GET /theory?lang= without a bearer and keeps the server order, updatedAt +00:00 → Z', async () => {
    setUp('en');
    storage.set(AUTH_KEY, { token: 'tok', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e' });

    const result = firstValueFrom(api.theory());
    const request = http.expectOne(`${baseUrl}/theory?lang=en`);
    expect(request.request.method).toBe('GET');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({
      articles: [
        { ...serverSummary, id: 'b', order: 2, updatedAt: '2026-12-01T00:00:00+00:00' },
        serverSummary,
      ],
    });

    expect(await result).toEqual([
      { ...expectedSummary, id: 'b', order: 2, updatedAt: '2026-12-01T00:00:00.000Z' },
      expectedSummary,
    ]);
  });

  it('theoryArticle() escapes the id, maps every block type with its own fields only and keeps file order', async () => {
    setUp('uk');

    const result = firstValueFrom(api.theoryArticle('a/b c'));
    http.expectOne(`${baseUrl}/theory/a%2Fb%20c?lang=uk`).flush(serverArticle);

    const expected: TheoryArticle = {
      ...expectedSummary,
      sections: [
        {
          id: 's1',
          levelId: 'l1',
          title: 'S1',
          blocks: [
            { type: 'paragraph', text: 'P' },
            { type: 'heading', text: 'H' },
            { type: 'code', lang: 'csharp', source: 'var a = 1;' },
            { type: 'list', items: ['a', 'b'] },
            { type: 'callout', kind: 'warning', text: 'W' },
            { type: 'callout', kind: 'note', text: 'N' },
          ],
          interview: ['Q1?'],
        },
        { id: 's2', levelId: 'l2', title: 'S2', blocks: [], interview: [] },
      ],
      sources: ['https://example.org/b', 'https://example.org/a'],
    };
    expect(await result).toEqual(expected);
  });

  it('an unknown block type is left out and an unknown callout kind becomes note', async () => {
    setUp('uk');

    const result = firstValueFrom(api.theoryArticle('x'));
    http.expectOne(`${baseUrl}/theory/x?lang=uk`).flush({
      ...serverArticle,
      sections: [
        {
          ...serverArticle.sections[0],
          blocks: [
            { type: 'video', url: 'u' },
            { type: 'callout', kind: 'tip', text: 'T' },
          ],
        },
      ],
    });

    expect((await result).sections[0].blocks).toEqual([{ type: 'callout', kind: 'note', text: 'T' }]);
  });

  const badRequest = { status: 400, statusText: 'Bad Request' };
  const failures: [string, (request: TestRequest) => void, keyof typeof uk, number, string | null][] = [
    [
      '404 Theory.NotFound',
      (r) => r.flush({ code: 'Theory.NotFound', message: 'm' }, { status: 404, statusText: 'Not Found' }),
      'errors.theoryNotFound',
      404,
      'Theory.NotFound',
    ],
    [
      '400 Language.Unsupported',
      (r) => r.flush({ code: 'Language.Unsupported', message: 'm' }, badRequest),
      'errors.requestRejected',
      400,
      'Language.Unsupported',
    ],
    [
      '400 ProblemDetails',
      (r) => r.flush({ type: 'about:blank', title: 'One or more validation errors occurred.', status: 400 }, badRequest),
      'errors.requestRejected',
      400,
      null,
    ],
    ['429', (r) => r.flush(null, { status: 429, statusText: 'Too Many Requests' }), 'errors.tooManyRequests', 429, null],
    ['500', (r) => r.flush({ code: 'X', message: 'm' }, { status: 500, statusText: 'Server Error' }), 'errors.server', 500, 'X'],
    ['status 0', (r) => r.error(new ProgressEvent('error')), 'errors.network', 0, null],
  ];

  const calls: [string, (api: ApiService) => Observable<unknown>, string][] = [
    ['theory()', (a) => a.theory(), 'theory'],
    ['theoryArticle()', (a) => a.theoryArticle('csharp-types'), 'theory/csharp-types'],
  ];

  for (const [method, call, path] of calls) {
    for (const language of ['uk', 'en'] as const) {
      for (const [name, fail, key, status, code] of failures) {
        it(`${method} ${language}: ${name} → ${key}`, async () => {
          setUp(language);

          const result = firstValueFrom(call(api));
          fail(http.expectOne(`${baseUrl}/${path}?lang=${language}`));

          const error = await result.then(
            () => null,
            (e: unknown) => e,
          );
          expect(error).toBeInstanceOf(ApiError);
          expect((error as ApiError).message).toBe((language === 'uk' ? uk : en)[key]);
          expect((error as ApiError).message).not.toBe('m');
          expect((error as ApiError).code).toBe(code);
          expect((error as ApiError).status).toBe(status);
          expect(isTheoryNotFound(error)).toBe(name === '404 Theory.NotFound');
        });
      }
    }

    it(`${method}: a 404 with another code is not "no article"`, async () => {
      setUp('uk');

      const result = firstValueFrom(call(api));
      http
        .expectOne(`${baseUrl}/${path}?lang=uk`)
        .flush({ code: 'Other', message: 'm' }, { status: 404, statusText: 'Not Found' });

      const error = await result.then(
        () => null,
        (e: unknown) => e,
      );
      expect(isTheoryNotFound(error)).toBe(false);
      expect((error as ApiError).message).not.toBe(uk['errors.theoryNotFound']);
    });

    it(`${method}: a 200 body that breaks the contract gives errors.server, not a TypeError`, async () => {
      setUp('uk');

      const result = firstValueFrom(call(api));
      http.expectOne(`${baseUrl}/${path}?lang=uk`).flush({ unexpected: true });

      await expect(result).rejects.toEqual(new ApiError(uk['errors.server']));
    });
  }
});

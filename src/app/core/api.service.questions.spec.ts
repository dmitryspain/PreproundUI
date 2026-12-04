import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AUTH_KEY } from './auth.store';
import { API_BASE_URL } from './config';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { en } from './i18n/messages/en';
import { uk } from './i18n/messages/uk';
import { ApiError, ReviewQuestion } from './models';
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

/** A question as the server writes it (spec 5.7): options in file order, `updatedAt` with `+00:00`. */
const serverQuestion = {
  id: 'sql-004',
  topicId: 'sql',
  levelId: 'l1',
  type: 'multiple',
  text: 'Text',
  code: { lang: 'sql', source: 'SELECT 1;' },
  options: [
    { key: 0, text: 'A', isCorrect: true },
    { key: 1, text: 'B', isCorrect: false },
    { key: 2, text: 'C', isCorrect: true },
  ],
  explanation: 'Why',
  sources: ['https://example.org/b', 'https://example.org/a'],
  updatedAt: '2026-11-18T09:00:00.123456+00:00',
};

/** PRP-064: client of spec 5.7. */
describe('ApiService.getQuestions', () => {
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

  it('sends repeated ids in the given order, then lang, with no body, no bearer and no reordering', async () => {
    setUp('uk');
    storage.set(AUTH_KEY, { token: 'tok', expiresAt: '2027-01-29T10:15:00+00:00', sub: 's', name: 'N', email: 'e' });

    const result = firstValueFrom(api.getQuestions(['b', 'a', 'b']));
    const request = http.expectOne((r) => r.url === `${baseUrl}/questions`);

    expect(request.request.method).toBe('GET');
    expect(request.request.urlWithParams).toBe(`${baseUrl}/questions?ids=b&ids=a&ids=b&lang=uk`);
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ questions: [] });
    expect(await result).toEqual([]);
  });

  it('sends ids=a&ids=b&lang=en in English', () => {
    setUp('en');

    void firstValueFrom(api.getQuestions(['a', 'b']));

    http.expectOne(`${baseUrl}/questions?ids=a&ids=b&lang=en`).flush({ questions: [] });
  });

  it('maps every field, keeps the server order of questions and options and turns updatedAt +00:00 into Z', async () => {
    setUp('uk');

    const result = firstValueFrom(api.getQuestions(['sql-004', 'sql-005']));
    http.expectOne(`${baseUrl}/questions?ids=sql-004&ids=sql-005&lang=uk`).flush({
      questions: [
        serverQuestion,
        { ...serverQuestion, id: 'sql-005', type: 'single', code: null, sources: null, updatedAt: '2026-12-01T00:00:00+00:00' },
      ],
    });

    const expected: ReviewQuestion[] = [
      {
        id: 'sql-004',
        topicId: 'sql',
        levelId: 'l1',
        type: 'multiple',
        text: 'Text',
        code: { lang: 'sql', source: 'SELECT 1;' },
        options: [
          { key: 0, text: 'A', isCorrect: true },
          { key: 1, text: 'B', isCorrect: false },
          { key: 2, text: 'C', isCorrect: true },
        ],
        explanation: 'Why',
        sources: ['https://example.org/b', 'https://example.org/a'],
        updatedAt: '2026-11-18T09:00:00.123Z',
      },
      {
        id: 'sql-005',
        topicId: 'sql',
        levelId: 'l1',
        type: 'single',
        text: 'Text',
        code: null,
        options: [
          { key: 0, text: 'A', isCorrect: true },
          { key: 1, text: 'B', isCorrect: false },
          { key: 2, text: 'C', isCorrect: true },
        ],
        explanation: 'Why',
        sources: [],
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];
    expect(await result).toEqual(expected);
  });

  const badRequest = { status: 400, statusText: 'Bad Request' };
  const failures: [string, (request: TestRequest) => void, keyof typeof uk][] = [
    ['400 Questions.TooMany', (r) => r.flush({ code: 'Questions.TooMany', message: 'm' }, badRequest), 'errors.requestRejected'],
    [
      '400 ProblemDetails',
      (r) => r.flush({ type: 'about:blank', title: 'One or more validation errors occurred.', status: 400 }, badRequest),
      'errors.requestRejected',
    ],
    ['429', (r) => r.flush(null, { status: 429, statusText: 'Too Many Requests' }), 'errors.tooManyRequests'],
    ['500', (r) => r.flush({ code: 'X', message: 'm' }, { status: 500, statusText: 'Server Error' }), 'errors.server'],
    ['503', (r) => r.flush(null, { status: 503, statusText: 'Service Unavailable' }), 'errors.server'],
    ['status 0', (r) => r.error(new ProgressEvent('error')), 'errors.network'],
  ];

  for (const language of ['uk', 'en'] as const) {
    for (const [name, fail, key] of failures) {
      it(`${language}: ${name} → ${key}`, async () => {
        setUp(language);

        const result = firstValueFrom(api.getQuestions(['a']));
        fail(http.expectOne(`${baseUrl}/questions?ids=a&lang=${language}`));

        const error = await result.then(
          () => null,
          (e: unknown) => e,
        );
        expect(error).toBeInstanceOf(ApiError);
        expect((error as ApiError).message).toBe((language === 'uk' ? uk : en)[key]);
        expect((error as ApiError).message).not.toBe('m');
      });
    }
  }

  it('a 200 body that breaks the contract gives errors.server, not a TypeError', async () => {
    setUp('uk');

    const result = firstValueFrom(api.getQuestions(['a']));
    http.expectOne(`${baseUrl}/questions?ids=a&lang=uk`).flush({ unexpected: true });

    await expect(result).rejects.toEqual(new ApiError(uk['errors.server']));
  });
});

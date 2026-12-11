import { TestBed } from '@angular/core/testing';
import { Observable, Subject } from 'rxjs';
import { ApiService } from './api.service';
import { I18n } from './i18n/i18n.service';
import { BROWSER_LANGUAGES, LanguageId } from './i18n/languages';
import { ApiError, TheoryArticleSummary } from './models';
import { AppStorage, STORAGE } from './storage';
import { TheoryService } from './theory.service';

// PRP-088: the theory list is requested once per language and kept, as the catalog is.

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
  readonly calls: { language: LanguageId; reply: Subject<TheoryArticleSummary[]> }[] = [];

  theory(): Observable<TheoryArticleSummary[]> {
    const reply = new Subject<TheoryArticleSummary[]>();
    this.calls.push({ language: TestBed.inject(I18n).language(), reply });
    return reply;
  }

  answer(index: number): void {
    const call = this.calls[index];
    call.reply.next([article(call.language)]);
    call.reply.complete();
  }
}

function article(language: LanguageId): TheoryArticleSummary {
  return {
    id: 'a',
    fieldId: 'it',
    topicId: 't',
    order: 1,
    title: `title-${language}`,
    summary: '',
    levelIds: ['l1'],
    readingMinutes: 3,
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

describe('TheoryService (PRP-088)', () => {
  let api: RecordingApi;
  let theory: TheoryService;
  let i18n: I18n;

  beforeEach(() => {
    api = new RecordingApi();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
      ],
    });
    theory = TestBed.inject(TheoryService);
    i18n = TestBed.inject(I18n);
  });

  it('loads each language once and gives the kept list back without a request', () => {
    theory.load();
    theory.load();
    expect(api.calls.map((call) => call.language)).toEqual(['uk']);
    expect(theory.loading()).toBe(true);
    api.answer(0);
    expect(theory.articles()?.[0].title).toBe('title-uk');
    expect(theory.loading()).toBe(false);

    i18n.setLanguage('en');
    theory.load();
    api.answer(1);
    expect(theory.articles()?.[0].title).toBe('title-en');

    i18n.setLanguage('uk');
    theory.load();
    expect(api.calls.length).toBe(2);
    expect(theory.articles()?.[0].title).toBe('title-uk');
  });

  it('a late answer for a language left behind does not replace the list on screen', () => {
    theory.load();
    i18n.setLanguage('en');
    theory.load();
    api.answer(1);
    api.answer(0);

    expect(theory.articles()?.[0].title).toBe('title-en');
  });

  it('a failure sets the error and clears the list; the next load asks again', () => {
    theory.load();
    api.calls[0].reply.error(new ApiError('boom'));

    expect(theory.articles()).toBeNull();
    expect(theory.error()).toBe('boom');
    expect(theory.loading()).toBe(false);

    theory.load();
    expect(theory.error()).toBeNull();
    expect(api.calls.length).toBe(2);
    api.answer(1);
    expect(theory.articles()?.[0].title).toBe('title-uk');
  });
});

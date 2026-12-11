import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, Subject, catchError, map, of, switchMap } from 'rxjs';
import { ApiService, errorText } from './api.service';
import { I18n } from './i18n/i18n.service';
import { LanguageId } from './i18n/languages';
import { TheoryArticleSummary } from './models';

/** What one list request brings. */
type TheoryEvent =
  | { kind: 'loaded'; language: LanguageId; articles: TheoryArticleSummary[] }
  | { kind: 'failed'; message: string };

/**
 * The list of theory articles (spec 5.10). Each language is requested once per session and kept, as
 * `CatalogService` keeps the catalog, so moving between the pages sends nothing. Articles themselves are not kept.
 */
@Injectable({ providedIn: 'root' })
export class TheoryService {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18n);

  private readonly loaded = new Map<LanguageId, TheoryArticleSummary[]>();
  /**
   * One per request; a new one drops the answer to the previous, so the last language chosen wins.
   * `null` only drops it: the language picked has its list already.
   */
  private readonly requests = new Subject<LanguageId | null>();
  /** Language of the request in flight, if any. */
  private pendingLanguage: LanguageId | null = null;

  private readonly current = signal<TheoryArticleSummary[] | null>(null);
  private readonly failure = signal<string | null>(null);
  private readonly waiting = signal(false);

  /**
   * The list on screen, in the server's order; `null` before the first answer and after a failed load (then
   * `error` is set). After a language switch the previous list stays here until the new one comes.
   */
  readonly articles = this.current.asReadonly();
  readonly error = this.failure.asReadonly();
  /** A request has no answer yet: `articles`, if any, are in another language. */
  readonly loading = this.waiting.asReadonly();

  constructor() {
    this.requests
      .pipe(
        switchMap((language) => (language === null ? EMPTY : this.fetch(language))),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        this.pendingLanguage = null;
        this.waiting.set(false);
        if (event.kind === 'loaded') {
          this.loaded.set(event.language, event.articles);
          this.current.set(event.articles);
        } else {
          this.current.set(null);
          this.failure.set(event.message);
        }
      });
  }

  /**
   * For the constructor of a page that shows the list: loads it at once, with the page, and again whenever the
   * language changes while the page is open. Only a change counts, so a failed load is not retried at once.
   */
  use(): void {
    this.load();
    let language = this.i18n.language();
    // Created in the page's injection context, so it ends with the page.
    effect(() => {
      const next = this.i18n.language();
      if (next !== language) {
        language = next;
        untracked(() => this.load());
      }
    });
  }

  /**
   * Brings the list in the language on screen: the one kept for it, else the request in flight for it, else a
   * new request, which also follows a failed one.
   */
  load(): void {
    const language = this.i18n.language();
    const kept = this.loaded.get(language);
    if (kept) {
      if (this.pendingLanguage !== null) {
        this.pendingLanguage = null;
        this.requests.next(null);
      }
      this.waiting.set(false);
      this.failure.set(null);
      this.current.set(kept);
      return;
    }
    if (this.pendingLanguage === language) {
      return;
    }

    // A new request clears the error of the previous one, so whatever comes next is in the language on screen.
    this.pendingLanguage = language;
    this.waiting.set(true);
    this.failure.set(null);
    this.requests.next(language);
  }

  /** A failure is an event too, so a later language switch can still load. */
  private fetch(language: LanguageId): Observable<TheoryEvent> {
    return this.api.theory().pipe(
      map((articles): TheoryEvent => ({ kind: 'loaded', language, articles })),
      catchError((error: unknown) =>
        of<TheoryEvent>({ kind: 'failed', message: errorText(error) }),
      ),
    );
  }
}

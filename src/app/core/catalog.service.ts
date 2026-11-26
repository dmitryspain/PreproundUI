import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  map,
  merge,
  of,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import { ApiService, errorText } from './api.service';
import { SLOW_CATALOG_HINT_MS } from './config';
import { I18n } from './i18n/i18n.service';
import { LanguageId } from './i18n/languages';
import { Catalog } from './models';

/** What one catalog request brings: the cold start hint while it waits, then its answer. */
type CatalogEvent =
  | { kind: 'slow' }
  | { kind: 'loaded'; language: LanguageId; catalog: Catalog }
  | { kind: 'failed'; message: string };

/**
 * The catalog for the start page and the setup page. Each language is requested once per session and kept, so
 * moving between the pages sends nothing: the free API host takes long to wake up (ADR 005). A request outlives
 * the page that sent it, and the next page shows the same wait.
 */
@Injectable({ providedIn: 'root' })
export class CatalogService {
  private readonly api = inject(ApiService);
  private readonly i18n = inject(I18n);

  private readonly loaded = new Map<LanguageId, Catalog>();
  /**
   * One per request; a new one drops the answer to the previous, so the last language chosen wins.
   * `null` only drops it: the language picked has its catalog already.
   */
  private readonly requests = new Subject<LanguageId | null>();
  /** Language of the request in flight, if any. */
  private pendingLanguage: LanguageId | null = null;

  private readonly current = signal<Catalog | null>(null);
  private readonly failure = signal<string | null>(null);
  private readonly slowAnswer = signal(false);
  private readonly waiting = signal(false);

  /**
   * The catalog on screen; `null` before the first answer and after a failed load (then `error` is set).
   * After a language switch the previous catalog stays here until the new one comes.
   */
  readonly catalog = this.current.asReadonly();
  readonly error = this.failure.asReadonly();
  /** The request takes longer than `SLOW_CATALOG_HINT_MS`; set only while it still has no answer. */
  readonly slow = this.slowAnswer.asReadonly();
  /** A request has no answer yet: `catalog`, if any, is in another language, so no test starts from it. */
  readonly loading = this.waiting.asReadonly();

  constructor() {
    this.requests
      .pipe(
        switchMap((language) => (language === null ? EMPTY : this.fetch(language))),
        takeUntilDestroyed(),
      )
      .subscribe((event) => {
        switch (event.kind) {
          case 'slow':
            this.slowAnswer.set(true);
            break;
          case 'loaded':
            this.loaded.set(event.language, event.catalog);
            this.pendingLanguage = null;
            this.waiting.set(false);
            this.current.set(event.catalog);
            break;
          case 'failed':
            // The same state as a failed first load, in the language of this request.
            this.pendingLanguage = null;
            this.waiting.set(false);
            this.current.set(null);
            this.failure.set(event.message);
            break;
        }
      });
  }

  /**
   * For the constructor of a page that shows the catalog: loads it at once, with the page, and again whenever
   * the language changes while the page is open. Only a change counts, so a failed load is not retried at once.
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
   * Brings the catalog in the language on screen (spec 3.7): the one kept for it, else the request in flight
   * for it, else a new request, which also follows a failed one. The API takes the language of the moment
   * of the request.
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
      this.slowAnswer.set(false);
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
    this.slowAnswer.set(false);
    this.failure.set(null);
    this.requests.next(language);
  }

  /**
   * The answer to one request, with the cold start hint before it if it takes long. Completes with the answer,
   * which cancels the hint's timer; a failure is an event too, so a later language switch can still load.
   */
  private fetch(language: LanguageId): Observable<CatalogEvent> {
    return merge(
      timer(SLOW_CATALOG_HINT_MS).pipe(map((): CatalogEvent => ({ kind: 'slow' }))),
      this.api.getCatalog().pipe(
        map((catalog): CatalogEvent => ({ kind: 'loaded', language, catalog })),
        catchError((error: unknown) =>
          of<CatalogEvent>({ kind: 'failed', message: errorText(error) }),
        ),
      ),
    ).pipe(takeWhile((event) => event.kind === 'slow', true));
  }
}

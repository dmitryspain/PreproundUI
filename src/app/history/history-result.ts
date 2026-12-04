import { Component, computed, effect, inject, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  Observable,
  Subject,
  catchError,
  map,
  merge,
  of,
  startWith,
  switchMap,
  takeWhile,
  timer,
} from 'rxjs';
import { AccountEntryLoad, AccountHistoryService } from '../core/account-history.service';
import { ApiService, errorText } from '../core/api.service';
import { AuthStore } from '../core/auth.store';
import { CatalogService } from '../core/catalog.service';
import { SLOW_CATALOG_HINT_MS } from '../core/config';
import { formatDateTime } from '../core/format';
import { grade } from '../core/grading';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe, TpPipe } from '../core/i18n/pipes';
import { HistoryEntry, ReviewQuestion } from '../core/models';
import { ResultView, ResultViewModel, ReviewItemView } from '../result/result-view';

/** The id of `/history/:id` as the store keeps it; anything else matches no entry. */
export function historyId(param: string | null): number {
  return param === null ? Number.NaN : Number(param);
}

/** How the questions of the review load: the cold start hint while waiting, then the questions or the error. */
type ReviewLoad =
  | { kind: 'slow' }
  | { kind: 'loaded'; questions: ReviewQuestion[] }
  | { kind: 'failed'; message: string };

/**
 * `/history/:id`: a finished test from the history (spec 3.5). The route opens only for a kept entry.
 * History keeps only ids, so the review loads the questions as they are now, in the language on screen (spec 5.7);
 * score and topics stay as saved. Signed in, the entry comes from the account (spec 5.6) or from the results
 * still waiting for it.
 */
@Component({
  imports: [ResultView, RouterLink, TPipe, TpPipe],
  selector: 'app-history-result',
  styleUrl: './history-result.scss',
  templateUrl: './history-result.html',
})
export class HistoryResult {
  private readonly history = inject(HistoryStore);
  private readonly accountHistory = inject(AccountHistoryService);
  private readonly api = inject(ApiService);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => historyId(params.get('id')))),
    { requireSync: true },
  );
  private readonly authStore = inject(AuthStore);
  protected readonly signedIn = computed(() => this.authStore.session() !== null);
  /** "Try again" after a failed request. */
  private readonly retries = new Subject<void>();

  /** The entry of the account as it loads; `null` while signed out or before the first answer. */
  private readonly accountLoad = toSignal(
    toObservable(computed(() => ({ id: this.id(), signedIn: this.signedIn() }))).pipe(
      switchMap(({ id, signedIn }) =>
        signedIn
          ? merge(of(false), this.retries.pipe(map(() => true))).pipe(
              switchMap((fresh) =>
                this.accountHistory
                  .loadEntry(id, fresh)
                  .pipe(startWith<AccountEntryLoad | null>(null)),
              ),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  private readonly entry = computed((): HistoryEntry | null => {
    if (!this.signedIn()) {
      return this.history.find(this.id());
    }
    const load = this.accountLoad();
    return load?.kind === 'found' ? load.entry : null;
  });

  /** "Try again" after the questions of the review failed to load. */
  private readonly reviewRetries = new Subject<void>();

  /**
   * One request for the whole entry, again on a language switch. The equality keeps a re-read of the same entry
   * (the store returns a new object) from sending it again.
   */
  private readonly reviewSource = computed(
    () => ({ entry: this.entry(), language: this.i18n.language() }),
    { equal: (a, b) => a.entry?.id === b.entry?.id && a.language === b.language },
  );

  /** `null` without an entry and while the request has neither answered nor reached the hint. */
  private readonly reviewLoad = toSignal(
    toObservable(this.reviewSource).pipe(
      switchMap(({ entry }) =>
        entry
          ? merge(of(undefined), this.reviewRetries).pipe(
              switchMap(() => this.loadQuestions(entry).pipe(startWith<ReviewLoad | null>(null))),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  /** The API takes longer than `SLOW_CATALOG_HINT_MS` to answer (it wakes up, ADR 005). */
  protected readonly slow = computed(() => this.accountLoad()?.kind === 'slow');
  /** Why the entry of the account could not be loaded; `null` when nothing failed. */
  protected readonly failure = computed(() => {
    const load = this.accountLoad();
    return load?.kind === 'failed' ? load.message : null;
  });

  protected readonly reviewSlow = computed(() => this.reviewLoad()?.kind === 'slow');
  protected readonly reviewFailure = computed(() => {
    const load = this.reviewLoad();
    return load?.kind === 'failed' ? load.message : null;
  });
  protected readonly reviewLoading = computed(() => {
    const kind = this.reviewLoad()?.kind;
    return kind === undefined || kind === 'slow';
  });

  /**
   * Questions of the entry that came back, in the order of the test, graded by their current version (spec 3.5).
   * Numbers stay those of the test, so a question gone from the catalog leaves a gap instead of shifting the rest.
   */
  private readonly review = computed((): { items: ReviewItemView[]; missing: number } | null => {
    const entry = this.entry();
    const load = this.reviewLoad();
    if (!entry || load?.kind !== 'loaded') {
      return null;
    }
    const field = this.catalogs
      .catalog()
      ?.fields.find((candidate) => candidate.id === entry.setup.fieldId);
    const topicTitles = new Map(field?.topics.map((topic) => [topic.id, topic.title]) ?? []);
    const levelTitles = new Map(field?.levels.map((level) => [level.id, level.title]) ?? []);
    const questions = new Map(load.questions.map((question) => [question.id, question]));
    const finishedAt = this.finishedAtMs(entry);

    const items: ReviewItemView[] = [];
    entry.answers.forEach((answer, index) => {
      const question = questions.get(answer.questionId);
      if (!question) {
        return;
      }
      // The question may have lost options since the test: a key it no longer has was not an answer to it.
      const keys = new Set(question.options.map((option) => option.key));
      const selectedKeys = answer.selectedKeys.filter((key) => keys.has(key));
      items.push({
        question,
        topicTitle: topicTitles.get(question.topicId) ?? question.topicId,
        levelTitle: levelTitles.get(question.levelId) ?? question.levelId,
        selectedKeys,
        correct: grade(question, selectedKeys),
        number: index + 1,
        updated: Date.parse(question.updatedAt) > finishedAt,
      });
    });
    return { items, missing: entry.answers.length - items.length };
  });

  /** How many questions of the test the catalog no longer has; 0 until the review loads. */
  protected readonly missing = computed(() => this.review()?.missing ?? 0);

  protected readonly date = computed(() => {
    const entry = this.entry();
    if (!entry) {
      return '';
    }
    return formatDateTime(this.finishedAtMs(entry), this.i18n.language());
  });

  /** Topic titles from the catalog in the language on screen; an unknown id shows as it is. */
  protected readonly view = computed((): ResultViewModel | null => {
    const entry = this.entry();
    if (!entry) {
      return null;
    }
    const field = this.catalogs
      .catalog()
      ?.fields.find((candidate) => candidate.id === entry.setup.fieldId);
    const titles = new Map(field?.topics.map((topic) => [topic.id, topic.title]) ?? []);
    const review = this.review();
    return {
      score: { correct: entry.correct, total: entry.total, percent: entry.percent },
      elapsedMs: entry.elapsedMs,
      topics: entry.topics.map((topic) => ({
        ...topic,
        title: titles.get(topic.topicId) ?? topic.topicId,
      })),
      // With every question gone there is nothing to review; the line about the missing ones says so.
      review: review && review.items.length > 0 ? review.items : null,
    };
  });

  constructor() {
    // Only for the topic titles: the result itself shows without the API.
    this.catalogs.use();
    // The guard lets a slow request through, so its "no such entry" may come only here.
    effect(() => {
      if (this.accountLoad()?.kind === 'missing') {
        untracked(() => void this.router.navigate(['/history'], { replaceUrl: true }));
      }
    });
  }

  protected retry(): void {
    this.retries.next();
  }

  protected retryReview(): void {
    this.reviewRetries.next();
  }

  /** `finishedAt` in milliseconds; an unreadable one falls back to the id, which is the same moment. */
  private finishedAtMs(entry: HistoryEntry): number {
    const finishedAt = Date.parse(entry.finishedAt);
    return Number.isNaN(finishedAt) ? entry.id : finishedAt;
  }

  /** `GET /api/questions` for every question of the entry, with the cold start hint (ADR 005). */
  private loadQuestions(entry: HistoryEntry): Observable<ReviewLoad> {
    return merge(
      timer(SLOW_CATALOG_HINT_MS).pipe(map((): ReviewLoad => ({ kind: 'slow' }))),
      this.api.getQuestions(entry.answers.map((answer) => answer.questionId)).pipe(
        map((questions): ReviewLoad => ({ kind: 'loaded', questions })),
        catchError((error: unknown) =>
          of<ReviewLoad>({ kind: 'failed', message: errorText(error) }),
        ),
      ),
    ).pipe(takeWhile((load) => load.kind === 'slow', true));
  }
}

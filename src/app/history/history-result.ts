import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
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
import { MAX_QUESTIONS, isActive, maxFor, refit } from '../core/distribution';
import { formatDateTime } from '../core/format';
import { grade } from '../core/grading';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe, TpPipe } from '../core/i18n/pipes';
import { type MessageKey, translate } from '../core/i18n/translate';
import {
  ApiError,
  Field,
  HistoryAnswer,
  HistoryEntry,
  HistorySetup,
  ReviewQuestion,
  TestSetup,
} from '../core/models';
import { TestSessionService } from '../core/test-session.service';
import { ResultView, ResultViewModel, ReviewItemView } from '../result/result-view';
import { SetupState } from '../setup/setup';

/** The id of `/history/:id` as the store keeps it; anything else matches no entry. */
export function historyId(param: string | null): number {
  return param === null ? Number.NaN : Number(param);
}

/**
 * The settings of the entry as the setup page has them. History keeps only the topics that had questions, so each
 * takes part with its count, which is also the least its maximum was; the total is their sum.
 */
export function historySetupAsTest(setup: HistorySetup): TestSetup {
  return {
    fieldId: setup.fieldId,
    levelIds: [...setup.levelIds],
    total: setup.topics.reduce((sum, topic) => sum + topic.count, 0),
    topics: setup.topics.map((topic) => ({ ...topic, max: topic.count })),
    timerEnabled: setup.timerEnabled,
  };
}

/**
 * The settings of `setup` against `field` as it is now (spec 3.5): levels and topics the field no longer has,
 * or a topic without questions left on the kept levels, are dropped, and counts drop to the maxima by `refit`.
 * `null` when no test can be built from what remains.
 */
export function retakeSetup(setup: TestSetup, field: Field): TestSetup | null {
  const levels = new Set(field.levels.map((level) => level.id));
  const levelIds = setup.levelIds.filter((id) => levels.has(id));
  const topics = new Map(field.topics.map((topic) => [topic.id, topic]));
  const kept = setup.topics.filter((share) => {
    const topic = topics.get(share.topicId);
    return !!topic && (!isActive(share) || maxFor(topic, levelIds) > 0);
  });
  return refit({ ...setup, levelIds, topics: kept }, field);
}

/**
 * The first answer to each question, in the order of the test. A sound entry has each question once; a damaged
 * one may repeat it, and a repeat is neither asked for again nor reviewed twice.
 */
export function firstAnswers(answers: readonly HistoryAnswer[]): HistoryAnswer[] {
  const seen = new Set<string>();
  return answers.filter((answer) => {
    if (seen.has(answer.questionId)) {
      return false;
    }
    seen.add(answer.questionId);
    return true;
  });
}

/** What "try again" starts: the settings and the catalog field, or the message to show instead. */
type Retake = { setup: TestSetup; field: Field } | MessageKey;

/**
 * How the questions of the review load: the cold start hint while waiting, then the questions or the error.
 * `unavailable`: the entry is damaged, so no request (again) can review it.
 */
type ReviewLoad =
  | { kind: 'slow' }
  | { kind: 'loaded'; questions: ReviewQuestion[] }
  | { kind: 'failed'; message: string }
  | { kind: 'unavailable' };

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
  private readonly sessions = inject(TestSessionService);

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
  protected readonly reviewUnavailable = computed(() => this.reviewLoad()?.kind === 'unavailable');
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
    // A repeat of a question is left out; the first answer keeps its number in the test.
    const answers = new Set(firstAnswers(entry.answers));
    entry.answers.forEach((answer, index) => {
      if (!answers.has(answer)) {
        return;
      }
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
    return { items, missing: answers.size - items.length };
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

  /**
   * The settings of the entry against the catalog in the language on screen; `null` until that catalog is here,
   * so the actions to repeat the test show only then.
   */
  protected readonly retake = computed((): Retake | null => {
    const entry = this.entry();
    const catalog = this.catalogs.catalog();
    if (!entry || !catalog || this.catalogs.loading()) {
      return null;
    }
    const field = catalog.fields.find((candidate) => candidate.id === entry.setup.fieldId);
    if (!field) {
      return 'errors.catalogChanged';
    }
    const setup = retakeSetup(historySetupAsTest(entry.setup), field);
    // Not about the language: the catalog lost topics or questions of the entry since the test.
    return setup ? { setup, field } : 'history.retakeUnavailable';
  });

  /** "Нові налаштування": the settings of the entry as saved; `Setup` fits them to the catalog itself. */
  protected readonly newSetupState = computed((): SetupState | undefined => {
    const entry = this.entry();
    return entry ? { prefill: historySetupAsTest(entry.setup) } : undefined;
  });

  /**
   * `?stack=` of "Нові налаштування", as `/result` gives it: only for a stack the field of the entry still has
   * in the catalog on screen; otherwise, and for an entry made before the stack was kept, none.
   */
  protected readonly newSetupQuery = computed((): { stack: string } | null => {
    const stackId = this.stackId();
    return stackId ? { stack: stackId } : null;
  });

  /**
   * The stack of the entry while the field of the entry still has it in the catalog on screen; `null` otherwise
   * and for an entry made before the stack was kept. "Нові налаштування" and "try again" both take it.
   */
  private readonly stackId = computed((): string | null => {
    const stackId = this.entry()?.setup.stackId;
    if (!stackId) {
      return null;
    }
    const field = this.catalogs
      .catalog()
      ?.fields.find((candidate) => candidate.id === this.entry()?.setup.fieldId);
    const known = field?.directions.some((direction) =>
      direction.stacks.some((stack) => stack.id === stackId),
    );
    return known ? stackId : null;
  });

  protected readonly retaking = signal(false);
  protected readonly retakeError = signal<string | null>(null);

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

  /** The same path as `/result`: `start` builds the request, then `/test` opens. */
  protected async retakeTest(): Promise<void> {
    const retake = this.retake();
    // Checked before anything is awaited, so a double click sends a single request.
    if (this.retaking() || !retake) {
      return;
    }
    this.retakeError.set(null);
    if (typeof retake === 'string') {
      this.retakeError.set(translate(retake));
      return;
    }

    this.retaking.set(true);
    try {
      // As `/result` does, so the new entry keeps the stack.
      await this.sessions.start(retake.setup, retake.field, this.stackId());
      await this.router.navigate(['/test']);
    } catch (error) {
      this.retakeError.set(errorText(error));
    } finally {
      this.retaking.set(false);
    }
  }

  /** `finishedAt` in milliseconds; an unreadable one falls back to the id, which is the same moment. */
  private finishedAtMs(entry: HistoryEntry): number {
    const finishedAt = Date.parse(entry.finishedAt);
    return Number.isNaN(finishedAt) ? entry.id : finishedAt;
  }

  /**
   * `GET /api/questions` for every question of the entry, each once, with the cold start hint (ADR 005).
   * More questions than a test has, or a `400` (the API rejects the ids), mean a damaged entry: asking again
   * would not help, unlike a server or network failure.
   */
  private loadQuestions(entry: HistoryEntry): Observable<ReviewLoad> {
    const ids = firstAnswers(entry.answers).map((answer) => answer.questionId);
    if (ids.length > MAX_QUESTIONS) {
      return of({ kind: 'unavailable' });
    }
    return merge(
      timer(SLOW_CATALOG_HINT_MS).pipe(map((): ReviewLoad => ({ kind: 'slow' }))),
      this.api.getQuestions(ids).pipe(
        map((questions): ReviewLoad => ({ kind: 'loaded', questions })),
        catchError((error: unknown) =>
          of<ReviewLoad>(
            error instanceof ApiError && error.status === 400
              ? { kind: 'unavailable' }
              : { kind: 'failed', message: errorText(error) },
          ),
        ),
      ),
    ).pipe(takeWhile((load) => load.kind === 'slow', true));
  }
}

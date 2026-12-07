import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AccountHistoryService } from './account-history.service';
import { ApiService } from './api.service';
import { AuthStore } from './auth.store';
import { CLOCK } from './clock';
import { MAX_EXCLUDED_QUESTIONS, SECONDS_PER_QUESTION } from './config';
import { isActive } from './distribution';
import { breakdownByTopic, grade, score } from './grading';
import { HistoryStore } from './history.store';
import { I18n } from './i18n/i18n.service';
import { LanguageId } from './i18n/languages';
import { Answers, Field, HistoryEntry, Test, TestRequest, TestResult, TestSetup } from './models';
import { OutboxStore } from './outbox.store';
import { SeenStore } from './seen.store';

/** The test in progress, kept only in memory: a reload loses it (spec 3.2). */
export interface TestSession {
  /** Catalog field of the test: titles of its topics and levels for `/test` and `/result`. */
  field: Field;
  setup: TestSetup;
  /** The stack picked in the form on "Почати", for "Нові налаштування"; only in memory, never in the history. */
  stackId: string | null;
  test: Test;
}

@Injectable({ providedIn: 'root' })
export class TestSessionService {
  private readonly api = inject(ApiService);
  private readonly clock = inject(CLOCK);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  private readonly history = inject(HistoryStore);
  private readonly seen = inject(SeenStore);
  private readonly auth = inject(AuthStore);
  private readonly outbox = inject(OutboxStore);
  private readonly accountHistory = inject(AccountHistoryService);
  private readonly current = signal<TestSession | null>(null);
  private readonly contentLanguage = signal<LanguageId | null>(null);
  /** `CLOCK.now()` when the current test was received. */
  private readonly startedAt = signal(0);
  private readonly outcome = signal<TestResult | null>(null);
  private readonly historyFailed = signal(false);

  /** `null` until a test has been created. */
  readonly session = this.current.asReadonly();

  /**
   * Language of the current test's questions and of its `field`: the one on screen when it was created.
   * The test keeps it for good (spec 3.7); `null` until a test has been created.
   */
  readonly language = this.contentLanguage.asReadonly();

  /** Result of the current test once it is finished; `null` while it is in progress. */
  readonly result = this.outcome.asReadonly();

  /** The current result could not be kept on this device, not even to send it to the account; `/result` still shows it. */
  readonly saveFailed = this.historyFailed.asReadonly();

  /** A test has been created and not finished yet: only then `/test` makes sense. */
  readonly inProgress = computed(() => this.current() !== null && this.outcome() === null);

  /** When the timer runs out, in `CLOCK.now()` terms; `null` without a session or with the timer off. */
  readonly deadline = computed(() => {
    const limit = timeLimitMs(this.current());
    return limit === null ? null : this.startedAt() + limit;
  });

  /**
   * The only place that builds the body of `POST /api/tests`, so "try again" and "already seen"
   * change just this method. Keeps the previous session when the request fails; rejects with an `ApiError`.
   * `stackId` only goes along to the session: the request does not need it.
   */
  async start(setup: TestSetup, field: Field, stackId: string | null = null): Promise<void> {
    // Inactive topics have no questions on the selected levels, and the API rejects a count of 0.
    const topics = setup.topics
      .filter(isActive)
      .map((topic) => ({ topicId: topic.topicId, count: topic.count }));
    const request: TestRequest = {
      fieldId: setup.fieldId,
      levelIds: [...setup.levelIds],
      topics,
      // The server prefers other questions of these topics (spec 3.5); past its limit the latest seen are kept.
      // Signed in, the server knows what the account has seen, except the results still waiting to reach it.
      excludeQuestionIds: (this.auth.session() !== null
        ? this.outbox.questionIds()
        : this.seen.forTopics(topics.map((topic) => topic.topicId))
      ).slice(-MAX_EXCLUDED_QUESTIONS),
    };

    // Read together with the request, which takes the same language for its `lang`.
    const language = this.i18n.language();
    const test = await firstValueFrom(this.api.createTest(request));
    this.current.set({ field, setup, stackId, test });
    this.contentLanguage.set(language);
    this.startedAt.set(this.clock.now());
    this.outcome.set(null);
    this.historyFailed.set(false);
  }

  /**
   * The only way a test ends, by the button or by the timer: grades the answers, keeps the result,
   * adds it to the history and its questions to "already seen" on the device, and goes to `/result`. Does nothing when no test is in progress, so the timer and the button
   * firing together finish the test once. Signed in, the result goes to the account instead (through the outbox),
   * and the device's history and "already seen" stay as they are.
   */
  async finish(answers: Answers): Promise<void> {
    const session = this.current();
    if (!session || this.outcome() !== null) {
      return;
    }

    const { test } = session;
    // Only the questions of this test, and only those with an answer: a missing id means "no answer".
    const kept: Record<string, readonly number[]> = {};
    const grades: Record<string, boolean> = {};
    for (const question of test.questions) {
      const selected = answers[question.id] ?? [];
      if (selected.length > 0) {
        kept[question.id] = [...selected];
      }
      grades[question.id] = grade(question, selected);
    }

    // The timer is checked once a second, so the clock may already be a bit past the deadline.
    const limit = timeLimitMs(session) ?? Number.POSITIVE_INFINITY;
    const finishedAt = this.clock.now();
    const elapsedMs = Math.min(Math.max(0, finishedAt - this.startedAt()), limit);

    const result: TestResult = { answers: kept, grades, score: score(test, kept), elapsedMs };
    this.outcome.set(result);
    const entry = toHistoryEntry(session, result, finishedAt);
    if (this.auth.session() !== null) {
      this.historyFailed.set(!this.accountHistory.enqueue(entry, test.questions));
    } else {
      // Every question of the test was shown, answered or not; a topic that ran out starts a new round (spec 3.5).
      this.seen.addTest(test.questions);
      this.historyFailed.set(!this.history.add(entry));
    }
    await this.router.navigate(['/result']);
  }

  /**
   * Drops the test in progress when the user leaves `/test` (spec 3.2): no session and no result,
   * so neither `/test` nor `/result` opens afterwards. Does nothing once the test is finished.
   */
  abandon(): void {
    if (!this.inProgress()) {
      return;
    }
    this.current.set(null);
    this.contentLanguage.set(null);
    this.startedAt.set(0);
  }
}

/** Only ids and numbers, so the entry reads the same in every language (spec 3.5). */
function toHistoryEntry(
  { setup, stackId, test }: TestSession,
  result: TestResult,
  finishedAt: number,
): HistoryEntry {
  const topicOrder = setup.topics.map((topic) => topic.topicId);
  return {
    id: finishedAt,
    finishedAt: new Date(finishedAt).toISOString(),
    setup: {
      fieldId: setup.fieldId,
      levelIds: [...setup.levelIds],
      topics: setup.topics
        .filter(isActive)
        .map((topic) => ({ topicId: topic.topicId, count: topic.count })),
      timerEnabled: setup.timerEnabled,
      stackId: stackId ?? null,
    },
    ...result.score,
    elapsedMs: result.elapsedMs,
    topics: breakdownByTopic(test, result.answers, topicOrder),
    answers: test.questions.map((question) => ({
      questionId: question.id,
      selectedKeys: [...(result.answers[question.id] ?? [])],
    })),
  };
}

/** The timer gives `SECONDS_PER_QUESTION` per question of the test (spec 3.1, item 6); `null` when it is off. */
function timeLimitMs(session: TestSession | null): number | null {
  return session?.setup.timerEnabled
    ? session.test.questions.length * SECONDS_PER_QUESTION * 1000
    : null;
}

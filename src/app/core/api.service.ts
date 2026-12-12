import { HttpClient, HttpErrorResponse, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of, throwError } from 'rxjs';
import { AuthStore } from './auth.store';
import { API_BASE_URL } from './config';
import { THEORY_NOT_FOUND, accountErrorKey, apiErrorKey, theoryErrorKey } from './i18n/errors';
import { I18n } from './i18n/i18n.service';
import { MessageKey, translate } from './i18n/translate';
import {
  Account,
  AccountExport,
  AdminSuggestion,
  ApiError,
  ApiStatus,
  Catalog,
  Field,
  HistoryEntry,
  HistorySetup,
  HistorySummary,
  Question,
  QuestionType,
  RejectReason,
  ReviewQuestion,
  SaveOutcome,
  SignIn,
  SubmittedSuggestion,
  SuggestionRequest,
  SuggestionStatus,
  SuggestionTransition,
  Test,
  TestRequest,
  TheoryArticle,
  TheoryArticleSummary,
  TheoryBlock,
  TheorySection,
} from './models';

// DTOs are the wire format of the API (spec, section 5). They stay private to this file,
// so components only ever see the models from models.ts.

/** `GET /api/health` (spec 5.3). */
interface HealthDto {
  status: string;
}

/** `GET /api/catalog` (spec 5.1). */
interface CatalogDto {
  fields: FieldDto[];
}

interface FieldDto {
  id: string;
  title: string;
  levels: { id: string; title: string; rank: number }[];
  directions: {
    id: string;
    title: string;
    stacks: {
      id: string;
      title: string;
      topicIds: string[];
      icon?: string | null;
      symbol?: string | null;
    }[];
  }[];
  topics: {
    id: string;
    title: string;
    description: string | null;
    questionCounts: Record<string, number> | null;
    icon?: string | null;
  }[];
}

/** Body of `POST /api/tests` (spec 5.2). */
interface CreateTestDto {
  fieldId: string;
  levelIds: string[];
  topics: { topicId: string; count: number }[];
  excludeQuestionIds: string[];
}

/** Answer of `POST /api/tests` (spec 5.2). */
interface TestDto {
  questions: QuestionDto[];
}

interface QuestionDto {
  id: string;
  topicId: string;
  levelId: string;
  type: string;
  text: string;
  code: { lang: string; source: string } | null;
  options: { key: number; text: string; isCorrect: boolean }[];
  explanation: string;
  /** Absent in an API older than ADR 008. */
  sources?: string[] | null;
}

/** Answer of `GET /api/questions` (spec 5.7). */
interface QuestionsDto {
  questions: (QuestionDto & { updatedAt: string })[];
}

/** Answer of `POST /api/auth/google` (spec 5.4). */
interface SignInDto {
  token: string;
  expiresAt: string;
  user: { createdAt: string };
}

/** Answer of `GET /api/me` (spec 5.5). */
interface AccountDto {
  createdAt: string;
  provider: string;
  /** Absent in an API older than ADR 009. */
  isAdmin?: boolean;
}

/** Body of `POST /api/suggestions` (spec 5.8). */
interface SuggestionDto {
  credential: string;
  topicId: string;
  levelId: string;
  language: string;
  text: string;
  code: string | null;
  options: { text: string; isCorrect: boolean }[];
  explanation: string | null;
  sourceUrl: string | null;
  consent: boolean;
}

/** Answer of `POST /api/suggestions` (spec 5.8). */
interface SubmittedSuggestionDto {
  id: string;
  status: string;
  createdAt: string;
}

/** A suggestion in `GET /api/admin/suggestions` (spec 5.9). */
interface AdminSuggestionDto {
  id: string;
  createdAt: string;
  status: string;
  topicId: string;
  levelId: string;
  language: string;
  text: string;
  code: string | null;
  options: { text: string; isCorrect: boolean }[];
  explanation: string | null;
  sourceUrl: string | null;
  rejectReason: string | null;
  reviewNote: string | null;
  publishedQuestionId: string | null;
  reviewedAt: string | null;
  publishedAt: string | null;
  mailPending: string | null;
}

/** Answer of `GET /api/admin/suggestions` (spec 5.9). */
interface AdminSuggestionsDto {
  suggestions: AdminSuggestionDto[];
}

/** Answer of a moderation action (spec 5.9). */
interface SuggestionTransitionDto {
  status: string;
  mailSent: boolean;
}

/** A result of the account (spec 5.6); `GET /api/me/results` sends it without `answers`. */
interface ResultDto {
  id: number;
  finishedAt: string;
  setup: HistorySetup;
  correct: number;
  total: number;
  percent: number;
  elapsedMs: number;
  topics: { topicId: string; correct: number; total: number }[];
  answers?: { questionId: string; selectedKeys: number[] }[];
}

/** Answer of `GET /api/me/results` (spec 5.6). */
interface ResultsDto {
  results: ResultDto[];
}

/** Body of `POST /api/me/results` (spec 5.6): the server grades the answers itself, so no score goes along. */
interface SaveResultsDto {
  results: {
    id: number;
    finishedAt: string;
    setup: HistorySetup;
    elapsedMs: number;
    answers: { questionId: string; selectedKeys: number[] }[];
  }[];
}

/** Body of `POST /api/me/seen` (spec 5.6). */
interface SaveSeenDto {
  questionIds: string[];
}

/** An article in `GET /api/theory` (spec 5.10). */
interface TheoryArticleSummaryDto {
  id: string;
  fieldId: string;
  topicId: string;
  order: number;
  title: string;
  summary: string;
  levelIds: string[];
  readingMinutes: number;
  /** With `+00:00` (spec 5); `toTheorySummary` turns it into `Z`. */
  updatedAt: string;
}

/** Answer of `GET /api/theory` (spec 5.10). */
interface TheoryListDto {
  articles: TheoryArticleSummaryDto[];
}

/** A block carries `type` and only the fields of its type (spec 5.10). */
interface TheoryBlockDto {
  type: string;
  text?: string;
  kind?: string;
  lang?: string;
  source?: string;
  items?: string[];
}

/** Answer of `GET /api/theory/{id}` (spec 5.10). */
interface TheoryArticleDto extends TheoryArticleSummaryDto {
  sections: {
    id: string;
    levelId: string;
    title: string;
    blocks: TheoryBlockDto[];
    interview: string[];
  }[];
  sources: string[];
}

/** The only place that talks to the API over HTTP. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = inject(API_BASE_URL);
  // Error texts and content come in the language on screen: injecting it here resolves the language
  // even before any page has rendered.
  private readonly i18n = inject(I18n);
  private readonly auth = inject(AuthStore);

  /** Never errors: an API that cannot be reached is reported as `unavailable`. */
  health(): Observable<ApiStatus> {
    return this.http.get<HealthDto>(`${this.baseUrl}/health`).pipe(
      map((dto): ApiStatus => (dto?.status === 'ok' ? 'available' : 'unavailable')),
      catchError(() => of<ApiStatus>('unavailable')),
    );
  }

  /** Errors only with {@link ApiError}. Titles and question counts are in the language on screen (spec 5.1). */
  getCatalog(): Observable<Catalog> {
    return this.http
      .get<CatalogDto>(`${this.baseUrl}/catalog`, { params: this.contentParams() })
      .pipe(
        map((dto): Catalog => ({ fields: dto.fields.map(toField) })),
        catchError((error: unknown) => throwError(() => toApiError(error))),
      );
  }

  /**
   * Errors only with {@link ApiError}; a rejected setup is worded by its `code`, never by the server's message.
   * Questions are in the language on screen, and only translated ones are picked (spec 5.2).
   */
  createTest(request: TestRequest): Observable<Test> {
    const body: CreateTestDto = {
      fieldId: request.fieldId,
      levelIds: [...request.levelIds],
      topics: request.topics.map((topic) => ({ topicId: topic.topicId, count: topic.count })),
      excludeQuestionIds: [...request.excludeQuestionIds],
    };
    // With a session the server leaves out the questions the account has seen (spec 5.2); an invalid token is ignored.
    return this.http
      .post<TestDto>(`${this.baseUrl}/tests`, body, {
        params: this.contentParams(),
        headers: this.bearer(),
      })
      .pipe(
        map((dto): Test => ({ questions: dto.questions.map(toQuestion) })),
        catchError((error: unknown) => throwError(() => toApiError(error))),
      );
  }

  /**
   * Active questions by id for the review of a saved test (spec 5.7), each once, in the order of first appearance;
   * unknown and deactivated ones are left out. Texts are in the language on screen, or in the base language for a
   * question without a translation. Errors only with {@link ApiError}.
   */
  getQuestions(ids: readonly string[]): Observable<ReviewQuestion[]> {
    // Repeated `ids`, as ASP.NET binds an array from the query string.
    const params = ids.reduce((all, id) => all.append('ids', id), new HttpParams());
    return this.http
      .get<QuestionsDto>(`${this.baseUrl}/questions`, {
        params: this.contentParams(params),
      })
      .pipe(
        map((dto): ReviewQuestion[] =>
          dto.questions.map((question) => ({
            ...toQuestion(question),
            updatedAt: isoUtc(question.updatedAt),
          })),
        ),
        // A rejected request is not about test settings, so it is worded as a request in general.
        catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
      );
  }

  /**
   * Exchanges the ID token from the Google button for a session of the app (spec 5.4). The body is the credential
   * alone: the name and email in it are the device's business. Errors only with {@link ApiError}.
   */
  signInWithGoogle(credential: string): Observable<SignIn> {
    return this.http.post<SignInDto>(`${this.baseUrl}/auth/google`, { credential }).pipe(
      map((dto): SignIn => ({
        token: dto.token,
        expiresAt: dto.expiresAt,
        createdAt: dto.user.createdAt,
      })),
      catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
    );
  }

  /** Ends the session of this device on the server (spec 5.4). Errors only with {@link ApiError}. */
  signOut(): Observable<void> {
    return this.http
      .delete<void>(`${this.baseUrl}/auth/session`, { headers: this.bearer() })
      .pipe(catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))));
  }

  /** Errors only with {@link ApiError}; `unauthorized` when the session is gone. */
  me(): Observable<Account> {
    return this.http.get<AccountDto>(`${this.baseUrl}/me`, { headers: this.bearer() }).pipe(
      map((dto): Account => ({
        createdAt: dto.createdAt,
        provider: dto.provider,
        isAdmin: dto.isAdmin === true,
      })),
      catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
    );
  }

  /** Deletes the account and everything of it at once (spec 5.5). Errors only with {@link ApiError}. */
  deleteAccount(): Observable<void> {
    return this.http
      .delete<void>(`${this.baseUrl}/me`, { headers: this.bearer() })
      .pipe(catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))));
  }

  /** Everything the server keeps about the user, as it is (spec 5.5). Errors only with {@link ApiError}. */
  exportAccount(): Observable<AccountExport> {
    return this.http
      .get<AccountExport>(`${this.baseUrl}/me/export`, { headers: this.bearer() })
      .pipe(catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))));
  }

  /** The history of the account, newest first (spec 5.6). Errors only with {@link ApiError}. */
  getAccountResults(): Observable<HistorySummary[]> {
    return this.http.get<ResultsDto>(`${this.baseUrl}/me/results`, { headers: this.bearer() }).pipe(
      map((dto) => dto.results.map(toHistorySummary)),
      catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
    );
  }

  /**
   * One result of the account with its answers (spec 5.6); `null` when the account has no such entry.
   * Errors only with {@link ApiError}.
   */
  getAccountResult(id: number): Observable<HistoryEntry | null> {
    return this.http
      .get<ResultDto>(`${this.baseUrl}/me/results/${id}`, { headers: this.bearer() })
      .pipe(
        map((dto): HistoryEntry | null => ({
          ...toHistorySummary(dto),
          answers: (dto.answers ?? []).map((answer) => ({
            questionId: answer.questionId,
            selectedKeys: [...answer.selectedKeys],
          })),
        })),
        catchError((error: unknown) =>
          error instanceof HttpErrorResponse && error.status === 404
            ? of(null)
            : throwError(() => toApiError(error, accountErrorKey)),
        ),
      );
  }

  /**
   * Saves one finished test to the account (spec 5.6). Never errors: the answer says what to do with the entry.
   * The score stays here: the server grades the answers by itself.
   */
  saveResult(entry: HistoryEntry): Observable<SaveOutcome> {
    return this.saveResults([entry]);
  }

  /**
   * Saves up to 50 finished tests to the account in one request (spec 5.6); `saved` covers the ones the account
   * kept already. Never errors, like {@link saveResult}; `rejected` means the whole batch was refused.
   */
  saveResults(entries: readonly HistoryEntry[]): Observable<SaveOutcome> {
    const body: SaveResultsDto = { results: entries.map(toSaveResult) };
    return this.http
      .post<unknown>(`${this.baseUrl}/me/results`, body, { headers: this.bearer() })
      .pipe(
        map((): SaveOutcome => 'saved'),
        catchError((error: unknown) => of(saveOutcomeOf(error))),
      );
  }

  /**
   * Adds the "already seen" of the device to the account (spec 5.6); ids it has already are skipped.
   * Never errors, like {@link saveResult}.
   */
  saveSeen(questionIds: readonly string[]): Observable<SaveOutcome> {
    const body: SaveSeenDto = { questionIds: [...questionIds] };
    return this.http
      .post<unknown>(`${this.baseUrl}/me/seen`, body, { headers: this.bearer() })
      .pipe(
        map((): SaveOutcome => 'saved'),
        catchError((error: unknown) => of(saveOutcomeOf(error))),
      );
  }

  /**
   * Sends a suggested question for moderation (spec 5.8). Errors only with {@link ApiError}; its `code` tells
   * which check failed, so the form can point at the field.
   */
  submitSuggestion(request: SuggestionRequest): Observable<SubmittedSuggestion> {
    const body: SuggestionDto = {
      credential: request.credential,
      topicId: request.topicId,
      levelId: request.levelId,
      language: request.language,
      text: request.text,
      code: request.code,
      options: request.options.map((option) => ({ text: option.text, isCorrect: option.isCorrect })),
      explanation: request.explanation,
      sourceUrl: request.sourceUrl,
      consent: request.consent,
    };
    return this.http
      .post<SubmittedSuggestionDto>(`${this.baseUrl}/suggestions`, body, { headers: this.bearer() })
      .pipe(
        map((dto): SubmittedSuggestion => ({
          id: dto.id,
          status: dto.status,
          createdAt: isoUtc(dto.createdAt),
        })),
        catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
      );
  }

  /**
   * Suggestions in one status for moderation, oldest first (spec 5.9). Errors only with {@link ApiError}:
   * `403` for a session that is not an admin's.
   */
  adminSuggestions(status: SuggestionStatus = 'pending'): Observable<AdminSuggestion[]> {
    return this.http
      .get<AdminSuggestionsDto>(`${this.baseUrl}/admin/suggestions`, {
        params: new HttpParams().set('status', status),
        headers: this.bearer(),
      })
      .pipe(
        map((dto) => dto.suggestions.map(toAdminSuggestion)),
        catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
      );
  }

  /** pending → approved (spec 5.9). Errors only with {@link ApiError}; its `code` names the refusal. */
  approveSuggestion(id: string): Observable<SuggestionTransition> {
    return this.moderate(id, 'approve', {});
  }

  /** pending | approved → rejected with a reason and an optional note of up to 500 characters (spec 5.9). */
  rejectSuggestion(id: string, reason: RejectReason, note: string | null = null): Observable<SuggestionTransition> {
    return this.moderate(id, 'reject', note === null ? { reason } : { reason, note });
  }

  /** approved → published, once the question `questionId` is active in the catalog (spec 5.9). */
  publishSuggestion(id: string, questionId: string): Observable<SuggestionTransition> {
    return this.moderate(id, 'publish', { questionId });
  }

  /** Retries the letter that is still owed (spec 5.9). Errors only with {@link ApiError}. */
  notifySuggestion(id: string): Observable<SuggestionTransition> {
    return this.moderate(id, 'notify', {});
  }

  /**
   * Theory articles that have a text in the language on screen, in the server's order (spec 5.10).
   * Errors only with {@link ApiError}.
   */
  theory(): Observable<TheoryArticleSummary[]> {
    return this.http
      .get<TheoryListDto>(`${this.baseUrl}/theory`, { params: this.contentParams() })
      .pipe(
        map((dto) => dto.articles.map(toTheorySummary)),
        catchError((error: unknown) => throwError(() => toApiError(error, theoryErrorKey))),
      );
  }

  /**
   * One article in the language on screen (spec 5.10). Errors only with {@link ApiError}; an article that is not
   * there in this language is the `404` of {@link isTheoryNotFound}, with its own text.
   */
  theoryArticle(id: string): Observable<TheoryArticle> {
    return this.http
      .get<TheoryArticleDto>(`${this.baseUrl}/theory/${encodeURIComponent(id)}`, {
        params: this.contentParams(),
      })
      .pipe(
        map(toTheoryArticle),
        catchError((error: unknown) => throwError(() => toApiError(error, theoryErrorKey))),
      );
  }

  /** Clears the results and "already seen" of the account (spec 5.6). Errors only with {@link ApiError}. */
  clearAccountHistory(): Observable<void> {
    return this.http
      .delete<void>(`${this.baseUrl}/me/results`, { headers: this.bearer() })
      .pipe(catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))));
  }

  /** One moderation action; `404` and `400` keep the API's `code` in the {@link ApiError}. */
  private moderate(id: string, action: string, body: object): Observable<SuggestionTransition> {
    return this.http
      .post<SuggestionTransitionDto>(
        `${this.baseUrl}/admin/suggestions/${encodeURIComponent(id)}/${action}`,
        body,
        { headers: this.bearer() },
      )
      .pipe(
        map((dto): SuggestionTransition => ({
          status: dto.status as SuggestionStatus,
          mailSent: dto.mailSent === true,
        })),
        catchError((error: unknown) => throwError(() => toApiError(error, accountErrorKey))),
      );
  }

  /**
   * `Authorization` of the account endpoints (spec 5), read at the moment of the request. Without a session
   * there is none, and the API answers `401`, which signs the device out.
   */
  private bearer(): HttpHeaders {
    const token = this.auth.token();
    return token === null
      ? new HttpHeaders()
      : new HttpHeaders({ Authorization: `Bearer ${token}` });
  }

  /**
   * `lang` of a content request (spec 5): the language on screen when the request is made. Added here,
   * so no caller can forget it; the body never carries it.
   */
  private contentParams(params = new HttpParams()): HttpParams {
    return params.set('lang', this.i18n.language());
  }
}

/** Text for the user from any error, so a page never shows an empty or `undefined` message. */
export function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : translate('errors.server');
}

/** The article asked for is not there in the language on screen (spec 5.10), as opposed to a failed request. */
export function isTheoryNotFound(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404 && error.code === THEORY_NOT_FOUND;
}

/** Worded in the language on screen at the moment of the error. */
function toApiError(
  error: unknown,
  keyOf: (status: number, code: string | null) => MessageKey = apiErrorKey,
): ApiError {
  if (error instanceof HttpErrorResponse) {
    const code = codeOf(error.error);
    return new ApiError(translate(keyOf(error.status, code)), error.status === 401, error.status, code);
  }
  // A body that does not match the contract.
  return new ApiError(translate('errors.server'));
}

/** `code` of the API's own `{ code, message }`; a 400 ProblemDetails from model binding has none. */
function codeOf(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'code' in body) {
    const code = body.code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/**
 * A failed save: no answer, too many requests or a server error may pass, so the entry waits for another try.
 * Any other `4xx` would only repeat itself, so the entry goes back to the device instead. A `2xx` with a body
 * that is not JSON still saved the entry.
 */
function saveOutcomeOf(error: unknown): SaveOutcome {
  if (!(error instanceof HttpErrorResponse)) {
    return 'retry';
  }
  const { status } = error;
  if (status >= 200 && status < 300) {
    return 'saved';
  }
  if (status === 401) {
    return 'unauthorized';
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return 'rejected';
  }
  return 'retry';
}

/**
 * An entry as `POST /api/me/results` takes it, without the score. An entry of the device passed only the checks
 * of the history pages, so a field of another shape goes as an empty one: the server then refuses the batch
 * instead of the request failing here.
 */
function toSaveResult(entry: HistoryEntry): SaveResultsDto['results'][number] {
  const list = <T>(value: readonly T[] | undefined): T[] =>
    Array.isArray(value) ? [...value] : [];
  return {
    id: entry.id,
    finishedAt: entry.finishedAt,
    setup: {
      fieldId: entry.setup.fieldId,
      levelIds: list(entry.setup.levelIds),
      topics: entry.setup.topics.map((topic) => ({ topicId: topic.topicId, count: topic.count })),
      timerEnabled: entry.setup.timerEnabled,
      stackId: optionalId(entry.setup.stackId),
    },
    elapsedMs: entry.elapsedMs,
    answers: entry.answers.map((answer) => ({
      questionId: (answer as Partial<typeof answer> | null)?.questionId ?? '',
      selectedKeys: list((answer as Partial<typeof answer> | null)?.selectedKeys),
    })),
  };
}

/** A stack id that is not a non-empty string (an old entry, an older API) reads as none. */
function optionalId(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/**
 * The API writes dates as `+00:00`; the history keeps them as `toISOString()` does (ending with `Z`), the same
 * as the entries made on the device. A date that does not parse stays as it came: the pages fall back to the id.
 */
function isoUtc(date: string): string {
  const ms = Date.parse(date);
  return Number.isNaN(ms) ? date : new Date(ms).toISOString();
}

function toHistorySummary(dto: ResultDto): HistorySummary {
  return {
    id: dto.id,
    finishedAt: isoUtc(dto.finishedAt),
    setup: {
      fieldId: dto.setup.fieldId,
      levelIds: [...dto.setup.levelIds],
      topics: dto.setup.topics.map((topic) => ({ topicId: topic.topicId, count: topic.count })),
      timerEnabled: dto.setup.timerEnabled,
      stackId: optionalId(dto.setup.stackId),
    },
    correct: dto.correct,
    total: dto.total,
    percent: dto.percent,
    elapsedMs: dto.elapsedMs,
    topics: dto.topics.map((topic) => ({
      topicId: topic.topicId,
      correct: topic.correct,
      total: topic.total,
    })),
  };
}

/** Dates as the rest of the app keeps them (ending with `Z`). */
function toAdminSuggestion(dto: AdminSuggestionDto): AdminSuggestion {
  const date = (value: string | null): string | null => (value === null ? null : isoUtc(value));
  return {
    id: dto.id,
    createdAt: isoUtc(dto.createdAt),
    status: dto.status as SuggestionStatus,
    topicId: dto.topicId,
    levelId: dto.levelId,
    language: dto.language,
    text: dto.text,
    code: dto.code,
    options: dto.options.map((option) => ({ text: option.text, isCorrect: option.isCorrect })),
    explanation: dto.explanation,
    sourceUrl: dto.sourceUrl,
    rejectReason: dto.rejectReason as RejectReason | null,
    reviewNote: dto.reviewNote,
    publishedQuestionId: dto.publishedQuestionId,
    reviewedAt: date(dto.reviewedAt),
    publishedAt: date(dto.publishedAt),
    mailPending: dto.mailPending as SuggestionStatus | null,
  };
}

function toField(dto: FieldDto): Field {
  return {
    id: dto.id,
    title: dto.title,
    levels: dto.levels.map((level) => ({ id: level.id, title: level.title, rank: level.rank })),
    directions: dto.directions.map((direction) => ({
      id: direction.id,
      title: direction.title,
      stacks: direction.stacks.map((stack) => ({
        id: stack.id,
        title: stack.title,
        topicIds: [...stack.topicIds],
        icon: iconSlug(stack.icon),
        symbol: stack.symbol?.trim() || null,
      })),
    })),
    topics: dto.topics.map((topic) => ({
      id: topic.id,
      title: topic.title,
      description: topic.description ?? '',
      questionCounts: { ...topic.questionCounts },
      icon: iconSlug(topic.icon),
    })),
  };
}

/**
 * The slug becomes part of a CSS `url()`, so only the shape the content validator allows (rule 13) gets through:
 * anything else, or an older API without the field, is no icon.
 */
function iconSlug(icon: string | null | undefined): string | null {
  return typeof icon === 'string' && /^[a-z0-9]+$/.test(icon) ? icon : null;
}

function toQuestion(dto: QuestionDto): Question {
  return {
    id: dto.id,
    topicId: dto.topicId,
    levelId: dto.levelId,
    type: dto.type as QuestionType,
    text: dto.text,
    code: dto.code ? { lang: dto.code.lang, source: dto.code.source } : null,
    options: dto.options.map((option) => ({
      key: option.key,
      text: option.text,
      isCorrect: option.isCorrect,
    })),
    explanation: dto.explanation,
    sources: Array.isArray(dto.sources) ? [...dto.sources] : [],
  };
}

function toTheorySummary(dto: TheoryArticleSummaryDto): TheoryArticleSummary {
  return {
    id: dto.id,
    fieldId: dto.fieldId,
    topicId: dto.topicId,
    order: dto.order,
    title: dto.title,
    summary: dto.summary,
    levelIds: [...dto.levelIds],
    readingMinutes: dto.readingMinutes,
    updatedAt: isoUtc(dto.updatedAt),
  };
}

function toTheoryArticle(dto: TheoryArticleDto): TheoryArticle {
  return {
    ...toTheorySummary(dto),
    sections: dto.sections.map((section): TheorySection => ({
      id: section.id,
      levelId: section.levelId,
      title: section.title,
      blocks: section.blocks.map(toTheoryBlock).filter((block) => block !== null),
      interview: [...section.interview],
    })),
    sources: [...dto.sources],
  };
}

/** A block of a type this client does not know (a newer API) is left out rather than shown empty. */
function toTheoryBlock(dto: TheoryBlockDto): TheoryBlock | null {
  switch (dto.type) {
    case 'paragraph':
    case 'heading':
      return { type: dto.type, text: dto.text ?? '' };
    case 'code':
      return { type: 'code', lang: dto.lang ?? '', source: dto.source ?? '' };
    case 'list':
      return { type: 'list', items: [...(dto.items ?? [])] };
    case 'callout':
      return {
        type: 'callout',
        kind: dto.kind === 'warning' ? 'warning' : 'note',
        text: dto.text ?? '',
      };
    default:
      return null;
  }
}

/** Result of the API health check: any failure (no answer, error status, unexpected body) is `unavailable`. */
export type ApiStatus = 'available' | 'unavailable';

/** A failed API call; `message` is already the text to show to the user. */
export class ApiError extends Error {
  /**
   * `unauthorized`: the API answered `401`, so the session on this device is gone (spec 5).
   * `status`: the HTTP status of the answer; 0 without one (network, a body that does not match the contract).
   */
  constructor(
    message: string,
    readonly unauthorized = false,
    readonly status = 0,
    /** `code` of the API's `{ code, message }`; null without one (ProblemDetails, no answer, another status). */
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** What `POST /api/auth/google` gives (spec 5.4). */
export interface SignIn {
  /** Opaque; goes to `Authorization: Bearer`. */
  token: string;
  /** ISO 8601 in UTC. Decides nothing: the server extends the session with use, so only a `401` ends it. */
  expiresAt: string;
  /** When the account was created, ISO 8601 in UTC. */
  createdAt: string;
}

/** `GET /api/me` (spec 5.5). */
export interface Account {
  createdAt: string;
  provider: string;
  /** Moderates suggestions (ADR 009, section 5); false from an API without the field. */
  isAdmin: boolean;
}

/** An option of a suggestion, in the order the person typed it. */
export interface SuggestionOption {
  text: string;
  isCorrect: boolean;
}

/** Body of `POST /api/suggestions` (spec 5.8). The server takes the email only from `credential`. */
export interface SuggestionRequest {
  /** A fresh Google ID token, kept in memory only (ADR 009, section 4). */
  credential: string;
  topicId: string;
  levelId: string;
  /** The language of the interface (`uk` | `en`). */
  language: string;
  text: string;
  code: string | null;
  /** Exactly four, one to three of them correct. */
  options: SuggestionOption[];
  explanation: string | null;
  sourceUrl: string | null;
  consent: boolean;
}

/** Answer of `POST /api/suggestions` (spec 5.8). */
export interface SubmittedSuggestion {
  id: string;
  status: string;
  /** ISO 8601 in UTC. */
  createdAt: string;
}

/** Moderation states of a suggestion (ADR 009, section 6). */
export type SuggestionStatus = 'pending' | 'approved' | 'rejected' | 'published';

/** Why a suggestion was rejected; the letter names the reason (spec 5.9). */
export type RejectReason = 'duplicate' | 'incorrect' | 'unclear' | 'off-topic' | 'other';

/** A suggestion in `GET /api/admin/suggestions` (spec 5.9); the email never leaves the server. */
export interface AdminSuggestion {
  id: string;
  /** ISO 8601 in UTC. */
  createdAt: string;
  status: SuggestionStatus;
  topicId: string;
  levelId: string;
  /** The language the person wrote in (`uk` | `en`). */
  language: string;
  text: string;
  code: string | null;
  options: SuggestionOption[];
  explanation: string | null;
  sourceUrl: string | null;
  rejectReason: RejectReason | null;
  reviewNote: string | null;
  publishedQuestionId: string | null;
  /** ISO 8601 in UTC. */
  reviewedAt: string | null;
  /** ISO 8601 in UTC. */
  publishedAt: string | null;
  /** The status whose letter is still owed, or `null`. */
  mailPending: SuggestionStatus | null;
}

/** Answer of a moderation action (spec 5.9); `mailSent: false` leaves the letter owed for `notify`. */
export interface SuggestionTransition {
  status: SuggestionStatus;
  mailSent: boolean;
}

/** `GET /api/me/export` (spec 5.5) exactly as the server sent it: the file must keep every field of it. */
export type AccountExport = Readonly<Record<string, unknown>>;

/** The signed-in user as this device shows them; name, email and picture come from Google and never reach the server. */
export interface AccountUser {
  /** Google account id; the hint for revoking access. */
  sub: string;
  name: string;
  email: string;
  /** Address of the photo at Google ({@link googlePicture}); absent without one. */
  picture?: string;
}

/** The session kept under `prepround.auth.v1` (ADR 007, section 2). */
export interface StoredSession extends AccountUser {
  token: string;
  expiresAt: string;
}

/** Active catalog (spec 5.1). All of it comes from content: the app knows no field, level or topic by name. */
export interface Catalog {
  fields: Field[];
}

export interface Field {
  id: string;
  title: string;
  /** The field's scale, from the lowest level to the highest. */
  levels: Level[];
  directions: Direction[];
  /** Every active topic of the field in the server's order (by title); the client does not re-sort them. */
  topics: Topic[];
}

export interface Level {
  id: string;
  title: string;
  /** 1-based position in the scale. */
  rank: number;
}

export interface Direction {
  id: string;
  title: string;
  stacks: Stack[];
}

export interface Stack {
  id: string;
  title: string;
  /** Default topics of the stack, in file order. */
  topicIds: string[];
  /** Logo slug: the file `tech/<icon>.svg`; `null` when the stack has none or the slug is malformed. */
  icon: string | null;
  /** One to three characters for the stack's cell on the start page; `null` when the content gives none. */
  symbol: string | null;
}

export interface Topic {
  id: string;
  title: string;
  description: string;
  /** Active questions by level id; a level without questions is absent. */
  questionCounts: Record<string, number>;
  /** Logo slug: the file `tech/<icon>.svg`; `null` when the topic has none or the slug is malformed. */
  icon: string | null;
}

/** Body of `POST /api/tests` (spec 5.2). */
export interface TestRequest {
  fieldId: string;
  levelIds: string[];
  topics: TestTopicRequest[];
  excludeQuestionIds: string[];
}

export interface TestTopicRequest {
  topicId: string;
  count: number;
}

/** A generated test with correct answers and explanations: the client grades it itself (ADR 001). */
export interface Test {
  /** Already shuffled across topics. */
  questions: Question[];
}

export type QuestionType = 'single' | 'multiple';

export interface Question {
  id: string;
  topicId: string;
  levelId: string;
  type: QuestionType;
  text: string;
  code: QuestionCode | null;
  /** Shuffled by the server and shown in this order. */
  options: QuestionOption[];
  explanation: string;
  /** Links to the official documentation in file order; empty when the question has none (ADR 008). */
  sources: string[];
}

/** A question of `GET /api/questions` (spec 5.7) for the review of a saved test. */
export interface ReviewQuestion extends Question {
  /**
   * UTC time of the last change of what the question asks and answers, ending with `Z`; later than the test's
   * `finishedAt` means the question changed after the test (ADR 008). Options come in file order, not shuffled.
   */
  updatedAt: string;
}

export interface QuestionCode {
  lang: string;
  source: string;
}

export interface QuestionOption {
  /** 0-based index of the option in the content file; it survives the shuffle. */
  key: number;
  text: string;
  isCorrect: boolean;
}

/** Share of one topic in the distribution; `max` is 0 for a topic without questions on the selected levels. */
export interface TopicShare {
  max: number;
  count: number;
}

export interface SetupTopic extends TopicShare {
  topicId: string;
}

/** What the user chose on the setup page (spec 3.1). */
export interface TestSetup {
  fieldId: string;
  /** In scale order. */
  levelIds: string[];
  /** Total number of questions in the test. */
  total: number;
  /** In the order shown on the page, inactive topics included. */
  topics: SetupTopic[];
  timerEnabled: boolean;
}

/**
 * Selected option keys by question id. A question that is missing or has no keys has no answer;
 * the keys are compared as a set, so their order does not matter.
 */
export type Answers = Readonly<Record<string, readonly number[]>>;

/** Overall result of a test (spec 3.3). */
export interface Score {
  correct: number;
  total: number;
  /** `correct / total` in percent, rounded to an integer; 0 for an empty test. */
  percent: number;
}

/** Result of one topic of a test (spec 3.4). */
export interface TopicScore {
  topicId: string;
  correct: number;
  total: number;
}

/** A finished test: what `/result` shows. */
export interface TestResult {
  answers: Answers;
  /** Whether each question of the test was answered correctly, by question id. */
  grades: Readonly<Record<string, boolean>>;
  score: Score;
  /** From the start of the test to its end; never more than the timer allows. */
  elapsedMs: number;
}

/** One answer of a history entry; `selectedKeys` is empty for a question left without an answer. */
export interface HistoryAnswer {
  questionId: string;
  selectedKeys: number[];
}

/** The settings of a finished test as history keeps them: only ids and numbers, so no language (spec 3.5). */
export interface HistorySetup {
  fieldId: string;
  /** In scale order. */
  levelIds: string[];
  /** Topics that had questions in the test, in the order of the setup. */
  topics: TestTopicRequest[];
  timerEnabled: boolean;
  /** The stack the test was started from; `null` or missing (entries made before it was kept) for none. */
  stackId?: string | null;
}

/** A finished test kept on the device under `prepround.history.v1` (spec 3.5). */
export interface HistoryEntry {
  /** `CLOCK.now()` when the test was finished, in milliseconds; the id of `/history/:id`. */
  id: number;
  /** The same moment as an ISO string in UTC (ends with `Z`, from the API too). */
  finishedAt: string;
  setup: HistorySetup;
  correct: number;
  total: number;
  percent: number;
  elapsedMs: number;
  /** Weakest topic first, as `breakdownByTopic` orders them. */
  topics: TopicScore[];
  /** Every question of the test, in the order of the test. */
  answers: HistoryAnswer[];
}

/** A row of `GET /api/me/results` (spec 5.6): an entry of the history without its answers. */
export type HistorySummary = Omit<HistoryEntry, 'answers'>;

/**
 * What became of `POST /api/me/results` for one entry (spec 5.6): `saved` (or skipped as kept already),
 * `rejected` for good by the server, `unauthorized` (the session is gone), or `retry` later.
 */
export type SaveOutcome = 'saved' | 'rejected' | 'unauthorized' | 'retry';

/** An article of the theory list (spec 5.10): what the list shows, without the sections. */
export interface TheoryArticleSummary {
  id: string;
  fieldId: string;
  topicId: string;
  /** Position among the topic's articles; the list is already in the server's order. */
  order: number;
  title: string;
  summary: string;
  /** Levels of the sections in scale order, each once. */
  levelIds: string[];
  /** For the language on screen. */
  readingMinutes: number;
  /** ISO 8601 in UTC ending with `Z`: the API sends `+00:00` (spec 5), `ApiService` rewrites it like other dates. */
  updatedAt: string;
}

/** One theory article (spec 5.10), in the language on screen. */
export interface TheoryArticle extends TheoryArticleSummary {
  /** In file order. */
  sections: TheorySection[];
  /** Links to the official documentation in file order; the same in every language. */
  sources: string[];
}

export interface TheorySection {
  id: string;
  levelId: string;
  title: string;
  blocks: TheoryBlock[];
  /** What is asked about the section at an interview. */
  interview: string[];
}

/** A block of a section, told apart by `type`; texts may hold inline code in backticks, as questions do. */
export type TheoryBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'code'; lang: string; source: string }
  | { type: 'list'; items: string[] }
  | { type: 'callout'; kind: TheoryCalloutKind; text: string };

export type TheoryCalloutKind = 'note' | 'warning';

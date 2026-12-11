import type { MessageKey } from './messages/uk';

/**
 * Codes of `POST /api/tests` that the setup itself cannot cause: the page only offers what the catalog has,
 * so the catalog must have changed between loading it and starting the test.
 */
const CATALOG_CHANGED: ReadonlySet<string> = new Set([
  'Test.FieldNotFound',
  'Test.UnknownLevel',
  'Test.UnknownTopic',
  'Test.NotEnoughQuestions',
]);

/** `400` of `POST /api/auth/google`: Google's answer did not hold up, and signing in again may help. */
const CREDENTIAL_REJECTED: ReadonlySet<string> = new Set([
  'Auth.CredentialRequired',
  'Auth.InvalidCredential',
]);

/**
 * Which text explains a failed API call. Worded by status and `code` only: the server's `message` is meant
 * for developers and is in one language, so the interface never shows it (ADR 006).
 * `status` 0 means no answer at all: the API is down, CORS failed or the certificate is not trusted.
 */
export function apiErrorKey(status: number, code: string | null): MessageKey {
  if (status === 0) {
    return 'errors.network';
  }
  if (status === 401) {
    return 'errors.sessionEnded';
  }
  if (status === 429) {
    return 'errors.tooManyRequests';
  }
  if (status === 400) {
    if (code !== null && CATALOG_CHANGED.has(code)) {
      return 'errors.catalogChanged';
    }
    return code !== null && CREDENTIAL_REJECTED.has(code)
      ? 'errors.signInRejected'
      : 'errors.rejected';
  }
  if (status === 503 && code === 'Auth.SignInDisabled') {
    return 'errors.signInDisabled';
  }
  return 'errors.server';
}

/**
 * The same for sign-in and the account (spec 5.4, 5.5), where a `400` the user cannot fix
 * is a rejected request in general, not rejected test settings.
 */
export function accountErrorKey(status: number, code: string | null): MessageKey {
  const key = apiErrorKey(status, code);
  return key === 'errors.rejected' ? 'errors.requestRejected' : key;
}

/** The code of the theory article request for an article that is not there in the language on screen (spec 5.10). */
export const THEORY_NOT_FOUND = 'Theory.NotFound';

/**
 * The same for theory (spec 5.10): `404 Theory.NotFound` has a text of its own, so the page can say "no such
 * article" instead of a server failure.
 */
export function theoryErrorKey(status: number, code: string | null): MessageKey {
  return status === 404 && code === THEORY_NOT_FOUND
    ? 'errors.theoryNotFound'
    : accountErrorKey(status, code);
}

/** `400` of `POST /api/suggestions` (spec 5.8), each with its own text. */
const SUGGESTION_ERRORS: Readonly<Record<string, MessageKey>> = {
  'Suggestions.CredentialRequired': 'suggest.error.credential',
  'Suggestions.InvalidCredential': 'suggest.error.credential',
  'Suggestions.IdentityMismatch': 'suggest.error.identityMismatch',
  'Suggestions.EmailUnverified': 'suggest.error.emailUnverified',
  'Suggestions.ConsentRequired': 'suggest.error.consent',
  'Suggestions.InvalidLanguage': 'suggest.error.language',
  'Suggestions.TopicNotFound': 'suggest.error.topic',
  'Suggestions.LevelNotFound': 'suggest.error.level',
  'Suggestions.InvalidText': 'suggest.error.text',
  'Suggestions.InvalidCode': 'suggest.error.code',
  'Suggestions.InvalidOptions': 'suggest.error.options',
  'Suggestions.InvalidCorrectCount': 'suggest.error.correctCount',
  'Suggestions.InvalidExplanation': 'suggest.error.explanation',
  'Suggestions.InvalidSourceUrl': 'suggest.error.sourceUrl',
  'Suggestions.TooManyPending': 'suggest.error.tooManyPending',
  'Suggestions.QueueFull': 'suggest.error.queueFull',
};

/**
 * The text of a refused suggested question (spec 5.8): each refusal names what to fix. `null` for any other
 * failure, which keeps the wording of {@link accountErrorKey}.
 */
export function suggestionRefusalKey(status: number, code: string | null): MessageKey | null {
  if (status === 400 && code !== null && Object.hasOwn(SUGGESTION_ERRORS, code)) {
    return SUGGESTION_ERRORS[code];
  }
  return status === 413 ? 'suggest.error.tooLarge' : null;
}

/** `400` of the moderation actions (spec 5.9) that the page itself cannot prevent. */
const MODERATION_ERRORS: Readonly<Record<string, MessageKey>> = {
  'Suggestions.InvalidTransition': 'admin.error.invalidTransition',
  'Suggestions.QuestionNotPublished': 'admin.error.questionNotPublished',
  'Suggestions.NothingToNotify': 'admin.error.nothingToNotify',
};

/**
 * The text of a failed moderation request (spec 5.9): `403` (no longer an admin), `404` (with or without
 * `Suggestions.NotFound`) and the refusals above. `null` for any other failure, which keeps the wording of
 * {@link accountErrorKey} (`429`, `5xx`, no answer).
 */
export function moderationErrorKey(status: number, code: string | null): MessageKey | null {
  if (status === 403) {
    return 'admin.error.forbidden';
  }
  if (status === 404) {
    return 'admin.error.notFound';
  }
  if (status === 400 && code !== null && Object.hasOwn(MODERATION_ERRORS, code)) {
    return MODERATION_ERRORS[code];
  }
  return null;
}

import { InjectionToken } from '@angular/core';
import { environment } from '../../environments/environment';

/** Base address of the API, without a trailing slash. Code reads it only through this token. */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => environment.apiBaseUrl,
});

/**
 * OAuth client id of Google sign-in (ADR 007). An empty string means sign-in is off: no sign-in in the interface
 * and no account section on `/privacy`. Code reads it only through this token.
 */
export const GOOGLE_CLIENT_ID = new InjectionToken<string>('GOOGLE_CLIENT_ID', {
  providedIn: 'root',
  factory: () => environment.googleClientId,
});

/**
 * Whether the suggestion form is open to everyone signed in (ADR 009, spec 3.9). Off, only an admin sees it.
 * Without sign-in (an empty {@link GOOGLE_CLIENT_ID}) there is no form either way. Code reads it only through this token.
 */
export const SUGGESTIONS_ENABLED = new InjectionToken<boolean>('SUGGESTIONS_ENABLED', {
  providedIn: 'root',
  factory: () => environment.suggestionsEnabled,
});

/**
 * Whether the theory pages exist (ADR 010, spec 3.11). Off, `/theory*` leads home and the header has no link,
 * so production can wait for its articles. Code reads it only through this token.
 */
export const THEORY_ENABLED = new InjectionToken<boolean>('THEORY_ENABLED', {
  providedIn: 'root',
  factory: () => environment.theoryEnabled,
});

/** Where to write about the data (`/privacy`). The single place to change once there is a mailbox on the domain. */
export const CONTACT_EMAIL = 'prepround.app@gmail.com';

/** Time the timer gives for one question (spec 3.1, item 6): 20 questions get 20 minutes. */
export const SECONDS_PER_QUESTION = 60;

/**
 * How long the catalog may load before Setup explains the wait: the free API host sleeps when idle
 * and takes about a minute to wake up (ADR 005), which otherwise looks like a broken site.
 */
export const SLOW_CATALOG_HINT_MS = 5000;

/** At most this many ids go to `excludeQuestionIds` (spec 5.2); the API rejects a longer list. */
export const MAX_EXCLUDED_QUESTIONS = 10_000;

/**
 * How often an open, visible tab pings the API. The free host sleeps after 15 idle minutes (ADR 005), and answers
 * are checked on the device, so a long test alone sends nothing and the next start would wait for it to wake up.
 */
export const KEEP_ALIVE_INTERVAL_MS = 10 * 60_000;

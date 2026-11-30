import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, effect, inject, untracked } from '@angular/core';
import {
  Observable,
  catchError,
  firstValueFrom,
  map,
  merge,
  of,
  shareReplay,
  takeWhile,
  timer,
} from 'rxjs';
import { ApiService, errorText } from './api.service';
import { AuthService } from './auth.service';
import { AuthStore } from './auth.store';
import { SLOW_CATALOG_HINT_MS } from './config';
import { HistoryStore } from './history.store';
import { ApiError, HistoryEntry, HistorySummary, Question } from './models';
import { OutboxStore } from './outbox.store';

/** What loading the history of the account brings: the cold start hint while it waits, then its answer. */
export type AccountListLoad =
  | { kind: 'slow' }
  | { kind: 'loaded'; entries: HistorySummary[] }
  | { kind: 'failed'; message: string };

/** The same for one entry of it; `missing` when neither the account nor the device has it. */
export type AccountEntryLoad =
  | { kind: 'slow' }
  | { kind: 'found'; entry: HistoryEntry }
  | { kind: 'missing' }
  | { kind: 'failed'; message: string };

/**
 * The history of the signed-in user (spec 3.5, 5.6; ADR 007, section 5): the server keeps it, and a finished test
 * waits in {@link OutboxStore} until `POST /api/me/results` takes it. The outbox is sent when the app starts,
 * after signing in and whenever the tab is shown again; one entry per request, one pass at a time.
 */
@Injectable({ providedIn: 'root' })
export class AccountHistoryService {
  private readonly api = inject(ApiService);
  private readonly store = inject(AuthStore);
  private readonly auth = inject(AuthService);
  private readonly outbox = inject(OutboxStore);
  private readonly history = inject(HistoryStore);

  /** A pass over the outbox is running: another trigger then has nothing to add. */
  private sending = false;
  /** The running pass, so "clear the history" can wait for the request in flight. */
  private pass: Promise<void> = Promise.resolve();
  /** "Clear the history" is running: no entry may reach the server after its `DELETE`. */
  private clearing = false;
  /** The last entry asked for, so the page after the route guard reuses its request instead of sending another. */
  private lastEntry: { id: number; load: Observable<AccountEntryLoad> } | null = null;

  constructor() {
    // At start and after signing in. Signed out, whatever still waits (a session lost with the site data,
    // a sign-out in another tab) goes to the device: it must not wait for the next account.
    effect(() => {
      const signedIn = this.store.session() !== null;
      untracked(() => {
        this.lastEntry = null;
        if (signedIn) {
          void this.flush();
        } else {
          this.outbox.moveToDevice();
        }
      });
    });

    const document = inject(DOCUMENT);
    const listener = () => {
      if (document.visibilityState === 'visible') {
        void this.flush();
      }
    };
    document.addEventListener('visibilitychange', listener);
    inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', listener));
  }

  /**
   * For `finish` of a signed-in test: the entry waits in the outbox and goes to the server at once.
   * `false` when storage did not take it.
   */
  enqueue(entry: HistoryEntry, questions: readonly Pick<Question, 'id' | 'topicId'>[]): boolean {
    const kept = this.outbox.add({
      entry,
      questions: questions.map((question) => ({ id: question.id, topicId: question.topicId })),
    });
    void this.flush();
    return kept;
  }

  /**
   * Sends the outbox oldest first, one entry per request. A saved (or already kept) entry leaves it; a rejected one
   * goes to the device; a `401` signs out, which moves the rest there too; anything else ends the pass, and the
   * entries wait for the next trigger. Triggers that meet make one pass; none starts while the history is cleared.
   */
  flush(): Promise<void> {
    if (this.sending || this.clearing) {
      return Promise.resolve();
    }
    this.pass = this.send();
    return this.pass;
  }

  /** One pass of {@link flush}. */
  private async send(): Promise<void> {
    this.sending = true;
    try {
      while (this.store.session() !== null && !this.clearing) {
        const item = this.outbox.list()[0];
        if (!item) {
          return;
        }
        const outcome = await firstValueFrom(this.api.saveResult(item.entry));
        if (outcome === 'unauthorized') {
          this.auth.endSession();
          return;
        }
        if (outcome === 'retry') {
          return;
        }
        // Storage that does not take the change would send the same entry forever.
        const gone =
          outcome === 'saved'
            ? this.outbox.remove(item.entry.id)
            : this.outbox.moveToDevice(item.entry.id);
        if (!gone) {
          return;
        }
      }
    } finally {
      this.sending = false;
    }
  }

  /** Entries still waiting for the account, newest first: the history shows them before the server has them. */
  pending(): HistoryEntry[] {
    return this.outbox
      .list()
      .map((item) => item.entry)
      .sort((a, b) => b.id - a.id);
  }

  /**
   * `GET /api/me/results` together with the outbox, newest first. A `401` signs out; it fails then too,
   * and the page shows the device's history.
   */
  loadList(): Observable<AccountListLoad> {
    return merge(
      timer(SLOW_CATALOG_HINT_MS).pipe(map((): AccountListLoad => ({ kind: 'slow' }))),
      this.api.getAccountResults().pipe(
        map((saved): AccountListLoad => ({ kind: 'loaded', entries: this.withPending(saved) })),
        catchError((error: unknown) =>
          of<AccountListLoad>({ kind: 'failed', message: this.failure(error) }),
        ),
      ),
    ).pipe(takeWhile((load) => load.kind === 'slow', true));
  }

  /**
   * One entry: from the outbox, else `GET /api/me/results/{id}`. Without `fresh` the request of the last call
   * for the same id is reused, finished or not, so the page shares the request of its route guard.
   * After a `401` the device's history answers.
   */
  loadEntry(id: number, fresh = false): Observable<AccountEntryLoad> {
    const waiting = this.outbox.list().find((item) => item.entry.id === id);
    if (waiting) {
      return of({ kind: 'found', entry: waiting.entry });
    }
    // The API takes positive integers only; anything else is no entry.
    if (!Number.isSafeInteger(id) || id <= 0) {
      return of({ kind: 'missing' });
    }
    if (!fresh && this.lastEntry?.id === id) {
      return this.lastEntry.load;
    }

    const load = merge(
      timer(SLOW_CATALOG_HINT_MS).pipe(map((): AccountEntryLoad => ({ kind: 'slow' }))),
      this.api.getAccountResult(id).pipe(
        map((entry): AccountEntryLoad => (entry ? { kind: 'found', entry } : { kind: 'missing' })),
        catchError((error: unknown) => of(this.entryFailure(error, id))),
      ),
    ).pipe(
      takeWhile((event) => event.kind === 'slow', true),
      // Not ref-counted: the guard stops listening at the hint, and the request must go on for the page.
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.lastEntry = { id, load };
    return load;
  }

  /**
   * "Clear the history" of the account: its results and "already seen" on the server, then the outbox.
   * The history of the device stays. A request of the outbox in flight is waited for first, or its entry would
   * land after the `DELETE`; no new one starts meanwhile. After a `401` the device is signed out and nothing
   * is cleared. Rejects with {@link ApiError} otherwise.
   */
  async clear(): Promise<void> {
    this.clearing = true;
    try {
      if (this.sending) {
        await this.pass;
      }
      await firstValueFrom(this.api.clearAccountHistory());
    } catch (error) {
      if (error instanceof ApiError && error.unauthorized) {
        this.auth.endSession();
        return;
      }
      throw error;
    } finally {
      this.clearing = false;
    }
    this.outbox.clear();
    this.lastEntry = null;
  }

  /** An entry already saved but still in the outbox shows once. */
  private withPending(saved: HistorySummary[]): HistorySummary[] {
    const waiting = this.pending();
    const ids = new Set(waiting.map((entry) => entry.id));
    return [...waiting, ...saved.filter((entry) => !ids.has(entry.id))].sort((a, b) => b.id - a.id);
  }

  private entryFailure(error: unknown, id: number): AccountEntryLoad {
    if (error instanceof ApiError && error.unauthorized) {
      this.auth.endSession();
      const entry = this.history.find(id);
      return entry ? { kind: 'found', entry } : { kind: 'missing' };
    }
    return { kind: 'failed', message: errorText(error) };
  }

  private failure(error: unknown): string {
    if (error instanceof ApiError && error.unauthorized) {
      this.auth.endSession();
    }
    return errorText(error);
  }
}

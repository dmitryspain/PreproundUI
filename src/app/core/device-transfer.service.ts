import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AuthService, SignedIn } from './auth.service';
import { AuthStore } from './auth.store';
import { MessageKey } from './i18n/translate';
import { HistoryStore } from './history.store';
import { HistoryEntry, SaveOutcome } from './models';
import { SeenStore } from './seen.store';

/** Entries per `POST /api/me/results`: the most the API takes at once (spec 5.6). */
export const TRANSFER_BATCH = 50;

/** What the device keeps outside the account: finished tests, and whether any "already seen" ids are there. */
export interface DeviceData {
  tests: number;
  seen: boolean;
}

/** How far a running transfer has got, in tests. */
export interface TransferProgress {
  done: number;
  total: number;
}

/**
 * Moves the history and "already seen" of the device into the account (spec 3.5; ADR 007, section 5), only when
 * the user agrees: on a shared computer someone else's history must not reach the account. Asked once per account
 * after signing in; "not now" is kept for that `sub`, and `/settings` keeps a button while the device has data.
 * The server skips results it has by id, so a transfer cut short can simply run again.
 */
@Injectable({ providedIn: 'root' })
export class DeviceTransferService {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly store = inject(AuthStore);
  private readonly history = inject(HistoryStore);
  private readonly seen = inject(SeenStore);

  private readonly local = signal<DeviceData>(this.read());
  private readonly asking = signal(false);
  private readonly progressOf = signal<TransferProgress | null>(null);
  private readonly failureKey = signal<MessageKey | null>(null);

  /** What the device has; read again by {@link refresh}, since storage gives no signal of its own. */
  readonly device = this.local.asReadonly();
  /** The "move them to the account?" question is open. */
  readonly offered = this.asking.asReadonly();
  /** `null` unless a transfer is running. */
  readonly progress = this.progressOf.asReadonly();
  /** Why the last transfer did not finish; `null` when it did or none ran. */
  readonly failure = this.failureKey.asReadonly();

  constructor() {
    this.auth.signedIn.pipe(takeUntilDestroyed()).subscribe((signIn) => this.offer(signIn));

    // Signed out (here, in another tab or by a `401`): the question belongs to the session that is gone.
    effect(() => {
      if (this.store.session() === null) {
        untracked(() => {
          this.asking.set(false);
          this.failureKey.set(null);
        });
      }
    });
  }

  /** Reads what the device has again. */
  refresh(): void {
    this.local.set(this.read());
  }

  /**
   * "Not now": the data stays on the device, and this account is not asked again after the next sign-in.
   * The button on `/settings` stays.
   */
  later(): void {
    const session = this.store.session();
    if (session !== null) {
      void this.store.markTransferAsked(session.sub);
    }
    this.asking.set(false);
  }

  /**
   * "Move": the "already seen" ids in one request, then the tests oldest first, {@link TRANSFER_BATCH} per request,
   * one request at a time. Only when the whole pass is through does anything leave the device, and only what
   * the account took.
   * - No answer, `408`, `429` or `5xx` stops it, nothing leaves, and the button runs it again.
   * - A batch the server refuses (`400`) is split in halves down to single tests, so one broken test keeps
   *   only itself on the device.
   * - Refused "already seen" (over the limit of the account) stay on the device and stop nothing.
   * - A `401` signs out; signing out or into another account meanwhile stops it, and nothing is removed.
   */
  async transfer(): Promise<void> {
    const sub = this.store.session()?.sub;
    if (sub === undefined || this.progressOf() !== null) {
      return;
    }
    this.asking.set(false);
    this.failureKey.set(null);

    // Taken now: whatever reaches the device meanwhile (a result the account refused) is not removed unsent.
    const entries = this.history.list().reverse();
    const seenIds = this.seen.all();
    // An id the API would refuse (spec 5.6) cannot be any question, so it is dropped rather than sent.
    const sendable = seenIds.filter((id) => id !== '' && id.length <= 100);
    this.progressOf.set({ done: 0, total: entries.length });
    try {
      let seenTaken = true;
      if (sendable.length > 0) {
        const outcome = await this.send(sub, () => this.api.saveSeen(sendable));
        if (outcome !== 'saved' && outcome !== 'rejected') {
          return;
        }
        seenTaken = outcome === 'saved';
      }

      const taken: HistoryEntry[] = [];
      let done = 0;
      const onSaved = (count: number) => {
        done += count;
        this.progressOf.set({ done, total: entries.length });
      };
      for (let start = 0; start < entries.length; start += TRANSFER_BATCH) {
        const saved = await this.saveBatch(
          sub,
          entries.slice(start, start + TRANSFER_BATCH),
          onSaved,
        );
        if (saved === null) {
          return;
        }
        taken.push(...saved);
      }

      if (!this.signedInAs(sub)) {
        return;
      }
      this.history.remove(taken.map((entry) => entry.id));
      if (seenTaken) {
        this.seen.remove(seenIds);
      }
      if (taken.length < entries.length) {
        this.failureKey.set('settings.transfer.partial');
      } else if (!seenTaken) {
        this.failureKey.set('settings.transfer.seenRefused');
      }
    } finally {
      this.progressOf.set(null);
      this.refresh();
    }
  }

  /** Opens the question after a sign-in, unless the device has nothing or this account has answered "not now". */
  private offer(signIn: SignedIn): void {
    this.refresh();
    this.failureKey.set(null);
    const { tests, seen } = this.local();
    this.asking.set((tests > 0 || seen) && !signIn.transferAsked && this.signedInAs(signIn.sub));
  }

  /**
   * One batch of tests, split in halves after a `400` until the broken ones stand alone. Returns the tests
   * the account took (a refused single test is left out), or `null` when the transfer must stop.
   */
  private async saveBatch(
    sub: string,
    batch: HistoryEntry[],
    onSaved: (count: number) => void,
  ): Promise<HistoryEntry[] | null> {
    const outcome = await this.send(sub, () => this.api.saveResults(batch));
    if (outcome === 'saved') {
      onSaved(batch.length);
      return batch;
    }
    if (outcome !== 'rejected') {
      return null;
    }
    if (batch.length === 1) {
      return [];
    }
    const half = Math.ceil(batch.length / 2);
    const first = await this.saveBatch(sub, batch.slice(0, half), onSaved);
    if (first === null) {
      return null;
    }
    const second = await this.saveBatch(sub, batch.slice(half), onSaved);
    return second === null ? null : [...first, ...second];
  }

  /**
   * One request of the transfer, while the same account is still signed in. A `401` signs out, and an outcome
   * to try again later shows why the transfer stopped. `null` when another account (or none) is signed in
   * before or after the request: the transfer then stops.
   */
  private async send(
    sub: string,
    request: () => Observable<SaveOutcome>,
  ): Promise<SaveOutcome | null> {
    if (!this.signedInAs(sub)) {
      return null;
    }
    const outcome = await firstValueFrom(request());
    if (outcome === 'unauthorized') {
      this.auth.endSession();
    } else if (outcome === 'retry') {
      this.failureKey.set('settings.transfer.failed');
    }
    return this.signedInAs(sub) ? outcome : null;
  }

  private signedInAs(sub: string): boolean {
    return this.store.session()?.sub === sub;
  }

  private read(): DeviceData {
    return { tests: this.history.list().length, seen: this.seen.all().length > 0 };
  }
}

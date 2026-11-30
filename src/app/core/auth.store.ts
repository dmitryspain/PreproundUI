import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { StoredSession } from './models';
import { STORAGE } from './storage';

/** Where the session of the signed-in user lives (ADR 007, section 2). */
export const AUTH_KEY = 'prepround.auth.v1';

/**
 * The session on this device: the single place the token is read from. `ApiService` reads it for the Bearer
 * and `AuthService` writes it, so neither of them depends on the other for the token. The same record keeps
 * the accounts already asked to take the history of the device (ADR 007, section 5): that answer outlives
 * the session, so signing in again does not ask again.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly storage = inject(STORAGE);
  private readonly current = signal<StoredSession | null>(this.read());

  /** `null` when signed out. */
  readonly session = this.current.asReadonly();

  constructor() {
    // Another tab signed in or out: follow it. The event never fires in the tab that wrote the key.
    const view = inject(DOCUMENT).defaultView;
    const listener = (event: StorageEvent) => {
      // `key` is null when the whole storage was cleared.
      if (event.key === AUTH_KEY || event.key === null) {
        this.current.set(this.read());
      }
    };
    view?.addEventListener('storage', listener);
    inject(DestroyRef).onDestroy(() => view?.removeEventListener('storage', listener));
  }

  token(): string | null {
    return this.current()?.token ?? null;
  }

  /** The session holds even when storage does not take it: then it lasts until a reload. */
  save(session: StoredSession): void {
    this.write(session, this.asked());
    this.current.set(session);
  }

  /** Ends the session here; the accounts already asked about the transfer stay asked. */
  clear(): void {
    this.write(null, this.asked());
    this.current.set(null);
  }

  /** The account `sub` has answered "not now" to taking the history of this device. */
  transferAsked(sub: string): boolean {
    return this.asked().includes(sub);
  }

  markTransferAsked(sub: string): void {
    const asked = this.asked();
    if (!asked.includes(sub)) {
      this.write(this.current(), [...asked, sub]);
    }
  }

  /** A deleted account leaves nothing of it on the device, its `sub` included. */
  forgetTransferAsked(sub: string): void {
    const asked = this.asked();
    if (asked.includes(sub)) {
      this.write(
        this.current(),
        asked.filter((kept) => kept !== sub),
      );
    }
  }

  /** Without a session and without asked accounts there is no record at all. */
  private write(session: StoredSession | null, asked: string[]): void {
    if (session === null && asked.length === 0) {
      this.storage.remove(AUTH_KEY);
      return;
    }
    this.storage.set(AUTH_KEY, {
      ...session,
      ...(asked.length > 0 ? { transferAsked: asked } : {}),
    });
  }

  /** Read every time: another tab may have answered meanwhile. */
  private asked(): string[] {
    const raw = this.storage.get<unknown>(AUTH_KEY);
    const asked =
      typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>)['transferAsked']
        : undefined;
    return Array.isArray(asked)
      ? asked.filter((sub): sub is string => typeof sub === 'string')
      : [];
  }

  /** A broken or foreign record counts as signed out: it must not send a junk Bearer. */
  private read(): StoredSession | null {
    const raw = this.storage.get<unknown>(AUTH_KEY);
    if (typeof raw !== 'object' || raw === null) {
      return null;
    }
    const record = raw as Partial<Record<keyof StoredSession, unknown>>;
    const text = (value: unknown): value is string => typeof value === 'string';
    if (!text(record.token) || record.token === '') {
      return null;
    }
    return {
      token: record.token,
      expiresAt: text(record.expiresAt) ? record.expiresAt : '',
      sub: text(record.sub) ? record.sub : '',
      name: text(record.name) ? record.name : '',
      email: text(record.email) ? record.email : '',
    };
  }
}

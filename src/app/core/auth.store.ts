import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { StoredSession } from './models';
import { STORAGE } from './storage';

/** Where the session of the signed-in user lives (ADR 007, section 2). */
export const AUTH_KEY = 'prepround.auth.v1';

/**
 * The session on this device: the single place the token is read from. `ApiService` reads it for the Bearer
 * and `AuthService` writes it, so neither of them depends on the other for the token.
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
    this.storage.set(AUTH_KEY, session);
    this.current.set(session);
  }

  clear(): void {
    this.storage.remove(AUTH_KEY);
    this.current.set(null);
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

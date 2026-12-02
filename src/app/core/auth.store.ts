import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';
import { googlePicture } from './google-picture';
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
  async transferAsked(sub: string): Promise<boolean> {
    const key = await askedKey(sub);
    return key !== null && this.asked().includes(key);
  }

  async markTransferAsked(sub: string): Promise<void> {
    const key = await askedKey(sub);
    const asked = this.asked();
    if (key !== null && !asked.includes(key)) {
      this.write(this.current(), [...asked, key]);
    }
  }

  /** A deleted account leaves nothing of it on the device, its mark included. */
  async forgetTransferAsked(sub: string): Promise<void> {
    const key = await askedKey(sub);
    const asked = this.asked();
    if (key !== null && asked.includes(key)) {
      this.write(
        this.current(),
        asked.filter((kept) => kept !== key),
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

  /**
   * Read every time: another tab may have answered meanwhile. Anything but a key of {@link askedKey}
   * (a raw `sub` of an earlier build included) is dropped, so it goes with the next write.
   */
  private asked(): string[] {
    const raw = this.storage.get<unknown>(AUTH_KEY);
    const asked =
      typeof raw === 'object' && raw !== null
        ? (raw as Record<string, unknown>)['transferAsked']
        : undefined;
    return Array.isArray(asked)
      ? asked.filter((key): key is string => typeof key === 'string' && ASKED_KEY.test(key))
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
    const picture = googlePicture(record.picture);
    return {
      token: record.token,
      expiresAt: text(record.expiresAt) ? record.expiresAt : '',
      sub: text(record.sub) ? record.sub : '',
      name: text(record.name) ? record.name : '',
      email: text(record.email) ? record.email : '',
      ...(picture ? { picture } : {}),
    };
  }
}

/** The shape of a key of {@link askedKey}. */
const ASKED_KEY = /^[0-9a-f]{16}$/;

/**
 * What marks an account as asked: the first 16 hex digits of SHA-256 over `prepround:` + `sub`. The mark outlives
 * the session, so the Google id itself must not stay on a shared device after signing out; the hash only tells
 * the same account again. `null` where Web Crypto is missing (a page not served over HTTPS): nothing is marked then.
 */
async function askedKey(sub: string): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(`prepround:${sub}`),
    );
    return [...new Uint8Array(digest).slice(0, 8)]
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

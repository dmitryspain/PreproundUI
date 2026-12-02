import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, Subject, firstValueFrom } from 'rxjs';
import { ApiService } from './api.service';
import { AuthStore } from './auth.store';
import { CLOCK } from './clock';
import { FILE_DOWNLOAD } from './download';
import { googlePicture } from './google-picture';
import { GOOGLE_SIGN_IN } from './google-sign-in';
import { AccountUser, ApiError } from './models';
import { OutboxStore } from './outbox.store';

/** A sign-in made on this page: whose, and whether this account has answered "not now" to the transfer. */
export interface SignedIn {
  sub: string;
  transferAsked: boolean;
}

/** What {@link AuthService} gets instead of an answer when the API said `401`. */
const SESSION_ENDED = Symbol('session ended');

/**
 * Signing in with Google and the account on the server (spec 3.8, 5.4, 5.5). The session itself lives in
 * {@link AuthStore}; this service decides when it starts and ends. Only a `401` ends it on its own:
 * the server extends a session with use, so the local `expiresAt` decides nothing.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly store = inject(AuthStore);
  private readonly google = inject(GOOGLE_SIGN_IN);
  private readonly download = inject(FILE_DOWNLOAD);
  private readonly clock = inject(CLOCK);
  private readonly outbox = inject(OutboxStore);
  private readonly ended = signal(false);
  private readonly signIns = new Subject<SignedIn>();

  /** `null` when signed out; follows sign-in and sign-out in other tabs too. */
  readonly user = computed((): AccountUser | null => {
    const session = this.store.session();
    if (!session) {
      return null;
    }
    const { sub, name, email, picture } = session;
    return { sub, name, email, ...(picture ? { picture } : {}) };
  });

  /** The server dropped the session (`401`) since the page opened: "sign in again" is due. */
  readonly sessionEnded = computed(() => this.ended() && this.user() === null);

  /**
   * Each sign-in made on this page, once its session is saved. Not the start of the app with a session
   * kept from before: what follows a sign-in (the offer to take the device's history) must not repeat on every visit.
   */
  readonly signedIn: Observable<SignedIn> = this.signIns.asObservable();

  /**
   * Exchanges the credential of the Google button for a session. Name, email, picture and `sub` are read from
   * the credential here and stay on the device. Rejects with {@link ApiError}.
   */
  async signIn(credential: string): Promise<void> {
    const user = userOf(credential);
    const signIn = await firstValueFrom(this.api.signInWithGoogle(credential));
    this.store.save({ token: signIn.token, expiresAt: signIn.expiresAt, ...user });
    this.ended.set(false);
    // Looked up before the event (the mark is a hash, which takes a promise), so the question is settled
    // by the time signing in resolves.
    const transferAsked = await this.store.transferAsked(user.sub);
    this.signIns.next({ sub: user.sub, transferAsked });
  }

  /** Asks the server whether the session still holds; only a `401` signs out, a failure to ask does not. */
  async check(): Promise<void> {
    try {
      await this.call(this.api.me());
    } catch {
      // Offline or a sleeping API: the session may well be alive.
    }
  }

  /** The device signs out even when the server cannot be told: the user asked to leave. */
  async signOut(): Promise<void> {
    const request = this.api.signOut();
    this.leave();
    try {
      await firstValueFrom(request);
    } catch {
      // The session then ends on the server by itself after 60 idle days.
    }
  }

  /**
   * Deletes the account on the server, then the session here, then asks Google to revoke the app's access.
   * A failed revocation keeps the user signed out without an error: the account is gone either way.
   * Rejects with {@link ApiError} when the server did not delete it.
   */
  async deleteAccount(): Promise<void> {
    const sub = this.store.session()?.sub ?? '';
    if ((await this.call(this.api.deleteAccount())) === SESSION_ENDED) {
      return;
    }
    this.leave();
    void this.store.forgetTransferAsked(sub);
    if (sub !== '') {
      // Not awaited: Google may never call back, and the page must not wait for it.
      this.google.revoke(sub).catch(() => undefined);
    }
  }

  /** Saves everything the server keeps about the user as a JSON file. Rejects with {@link ApiError}. */
  async exportData(): Promise<void> {
    const data = await this.call(this.api.exportAccount());
    if (data === SESSION_ENDED) {
      return;
    }
    // The UTC date, like every date the app keeps.
    const date = new Date(this.clock.now()).toISOString().slice(0, 10);
    this.download.save(
      `prepround-export-${date}.json`,
      JSON.stringify(data, null, 2),
      'application/json',
    );
  }

  /** The API answered `401` to a request of the account: the device signs out, and "sign in again" is due. */
  endSession(): void {
    this.leave();
    this.ended.set(true);
  }

  /** A `401` signs the device out and resolves; any other error rejects. */
  private async call<T>(request: Observable<T>): Promise<T | typeof SESSION_ENDED> {
    try {
      return await firstValueFrom(request);
    } catch (error) {
      if (error instanceof ApiError && error.unauthorized) {
        this.endSession();
        return SESSION_ENDED;
      }
      throw error;
    }
  }

  /**
   * Every way out of the account: results still waiting for it stay in the history of the device,
   * so they never go to the next account signed in here (ADR 007, section 5).
   */
  private leave(): void {
    this.outbox.moveToDevice();
    this.store.clear();
  }
}

/**
 * Name, email, picture and `sub` from the payload of the ID token. Decoded as UTF-8 bytes: `atob` alone yields
 * Latin-1, which garbles Cyrillic names. The server has already checked the token, so a payload
 * that cannot be read only leaves the fields empty.
 */
function userOf(credential: string): AccountUser {
  try {
    const part = credential.split('.')[1] ?? '';
    const base64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder('utf-8').decode(bytes));
    const field = (name: string): string => {
      const value =
        typeof payload === 'object' && payload !== null
          ? (payload as Record<string, unknown>)[name]
          : undefined;
      return typeof value === 'string' ? value : '';
    };
    const picture = googlePicture(field('picture'));
    return {
      sub: field('sub'),
      name: field('name'),
      email: field('email'),
      ...(picture ? { picture } : {}),
    };
  } catch {
    return { sub: '', name: '', email: '' };
  }
}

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

/** A credential this close to its `exp` counts as stale: the request may reach the server after it expires. */
const CREDENTIAL_MARGIN_MS = 2 * 60_000;

/** The last Google credential of this page: whose, and its `exp` in milliseconds. */
interface RememberedCredential {
  value: string;
  sub: string;
  expiresAt: number;
}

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
  /**
   * The last credential from Google, in memory only (ADR 009, section 4): it confirms the email of a suggestion.
   * Never goes to storage, so a reload asks Google again.
   */
  private readonly credential = signal<RememberedCredential | null>(null);
  /** What `GET /api/me` said, and for whom; asked again after a reload. */
  private readonly account = signal<{ sub: string; isAdmin: boolean } | null>(null);

  /** `null` when signed out; follows sign-in and sign-out in other tabs too. */
  readonly user = computed((): AccountUser | null => {
    const session = this.store.session();
    if (!session) {
      return null;
    }
    const { sub, name, email, picture } = session;
    return { sub, name, email, ...(picture ? { picture } : {}) };
  });

  /** The signed-in user moderates suggestions (spec 5.5); false until `GET /api/me` says so. */
  readonly isAdmin = computed(() => {
    const user = this.user();
    const account = this.account();
    return user !== null && account !== null && account.sub === user.sub && account.isAdmin;
  });

  /** `GET /api/me` has answered for the user signed in now. */
  readonly accountKnown = computed(() => {
    const user = this.user();
    const account = this.account();
    return user !== null && account !== null && account.sub === user.sub;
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
    this.rememberCredential(credential);
    // Looked up before the event (the mark is a hash, which takes a promise), so the question is settled
    // by the time signing in resolves.
    const transferAsked = await this.store.transferAsked(user.sub);
    this.signIns.next({ sub: user.sub, transferAsked });
  }

  /**
   * Asks the server whether the session still holds, and whether the user is an admin; only a `401` signs out,
   * a failure to ask does not.
   */
  async check(): Promise<void> {
    const sub = this.store.session()?.sub ?? '';
    try {
      const account = await this.call(this.api.me());
      if (account !== SESSION_ENDED) {
        this.account.set({ sub, isAdmin: account.isAdmin });
      }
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

  /** Keeps a credential from the Google button in memory, for {@link freshCredential}. */
  rememberCredential(credential: string): void {
    const payload = payloadOf(credential);
    const sub = payload?.['sub'];
    const exp = payload?.['exp'];
    this.credential.set({
      value: credential,
      sub: typeof sub === 'string' ? sub : '',
      expiresAt: typeof exp === 'number' ? exp * 1000 : 0,
    });
  }

  /** The server refused the credential: the next suggestion asks Google again. */
  forgetCredential(): void {
    this.credential.set(null);
  }

  /**
   * The credential kept in memory while it has at least two minutes left and belongs to the user signed in now
   * (another tab may have switched the account); `null` otherwise, and then
   * the suggestion form asks Google to confirm the email again (spec 3.9). Reads the clock, so a signal that
   * depends on it also needs a tick.
   */
  freshCredential(): string | null {
    const credential = this.credential();
    return credential !== null &&
      credential.sub === this.user()?.sub &&
      credential.expiresAt - this.clock.now() >= CREDENTIAL_MARGIN_MS
      ? credential.value
      : null;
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
    this.credential.set(null);
    this.account.set(null);
  }
}

/**
 * Name, email, picture and `sub` from the payload of the ID token. Decoded as UTF-8 bytes: `atob` alone yields
 * Latin-1, which garbles Cyrillic names. The server has already checked the token, so a payload
 * that cannot be read only leaves the fields empty.
 */
function userOf(credential: string): AccountUser {
  const payload = payloadOf(credential);
  const field = (name: string): string => {
    const value = payload?.[name];
    return typeof value === 'string' ? value : '';
  };
  const picture = googlePicture(field('picture'));
  return {
    sub: field('sub'),
    name: field('name'),
    email: field('email'),
    ...(picture ? { picture } : {}),
  };
}

/** The payload of an ID token, `null` when it cannot be read. */
function payloadOf(credential: string): Record<string, unknown> | null {
  try {
    const part = credential.split('.')[1] ?? '';
    const base64 = part
      .replace(/-/g, '+')
      .replace(/_/g, '/')
      .padEnd(Math.ceil(part.length / 4) * 4, '=');
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    const payload: unknown = JSON.parse(new TextDecoder('utf-8').decode(bytes));
    return typeof payload === 'object' && payload !== null
      ? (payload as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

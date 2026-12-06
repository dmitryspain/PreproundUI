import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { AuthService } from './auth.service';
import { GOOGLE_CLIENT_ID, SUGGESTIONS_ENABLED } from './config';

/**
 * Who sees the suggestion form and its links (spec 3.9): a build with sign-in, and either the form is open to
 * everyone or the signed-in user is an admin, so the owner can try it in production before it opens.
 * Also who sees moderation (spec 3.10): an admin only, whether the form is open or not.
 */
@Injectable({ providedIn: 'root' })
export class SuggestAccess {
  private readonly auth = inject(AuthService);
  private readonly signInOn = inject(GOOGLE_CLIENT_ID) !== '';
  private readonly enabled = inject(SUGGESTIONS_ENABLED);
  /** The `GET /api/me` in flight for one user, shared by the links and the route guard. */
  private asking: { sub: string; done: Promise<void> } | null = null;

  readonly available = computed(() => this.signInOn && (this.enabled || this.auth.isAdmin()));

  /** The signed-in user moderates suggestions: the "Moderation" link and `/admin` (spec 3.10). */
  readonly admin = computed(() => this.signInOn && this.auth.isAdmin());

  constructor() {
    // Who the user is decides the moderation link, and while the form is closed to people the form too;
    // the server is asked once per account, after a reload too.
    if (this.signInOn) {
      effect(() => {
        const sub = this.auth.user()?.sub;
        if (sub !== undefined) {
          untracked(() => void this.ask(sub));
        }
      });
    }
  }

  /** For the route guard: waits for the server when the answer depends on it. */
  async allowed(): Promise<boolean> {
    if (!this.signInOn) {
      return false;
    }
    if (this.enabled) {
      return true;
    }
    const sub = this.auth.user()?.sub;
    if (sub !== undefined) {
      await this.ask(sub);
    }
    return this.available();
  }

  /** For the route guard of `/admin`: waits for the server, which alone knows the admin. */
  async adminAllowed(): Promise<boolean> {
    if (!this.signInOn) {
      return false;
    }
    const sub = this.auth.user()?.sub;
    if (sub === undefined) {
      return false;
    }
    await this.ask(sub);
    return this.admin();
  }

  private ask(sub: string): Promise<void> {
    if (this.auth.accountKnown()) {
      return Promise.resolve();
    }
    if (this.asking?.sub !== sub) {
      // Dropped once settled: a failed request (offline, a sleeping API) or a new sign-in asks again.
      const asking = {
        sub,
        done: this.auth.check().finally(() => {
          if (this.asking === asking) {
            this.asking = null;
          }
        }),
      };
      this.asking = asking;
    }
    return this.asking.done;
  }
}

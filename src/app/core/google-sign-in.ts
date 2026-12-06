import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';
import { GOOGLE_CLIENT_ID } from './config';

/**
 * Google sign-in in the browser (Google Identity Services, ADR 007, section 2). The only way the app reaches
 * Google, so tests replace it with a fake and nothing loads a script from Google in them.
 */
export interface GoogleSignIn {
  /**
   * Shows the "Sign in with Google" button inside `host`, replacing what was there. `onCredential` gets
   * the ID token (a JWT) each time the user signs in with it. Rejects when the script of Google cannot load
   * (an ad blocker, no network).
   */
  renderButton(host: HTMLElement, options: GoogleButtonOptions): Promise<void>;

  /** Revokes the app's access to the Google account named by `hint` (its `sub` or email). */
  revoke(hint: string): Promise<void>;
}

export interface GoogleButtonOptions {
  /** Language of the button's text, the language on screen. */
  locale: string;
  /** The wording Google puts on the button; "Sign in with Google" when not given. */
  text?: 'signin_with' | 'continue_with';
  onCredential: (credential: string) => void;
}

/** Loaded only on demand, so a visitor who never opens sign-in never contacts Google (spec 3.8). */
export const GOOGLE_SIGN_IN = new InjectionToken<GoogleSignIn>('GOOGLE_SIGN_IN', {
  providedIn: 'root',
  factory: () => new GisSignIn(inject(DOCUMENT), inject(GOOGLE_CLIENT_ID)),
});

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';

// The part of `google.accounts.id` the app uses, declared here instead of pulling in `@types/*`.
// https://developers.google.com/identity/gsi/web/reference/js-reference

interface GisCredentialResponse {
  credential: string;
}

interface GisRevocationResponse {
  successful: boolean;
  error?: string;
}

interface GisAccountsId {
  initialize(config: {
    client_id: string;
    callback: (response: GisCredentialResponse) => void;
    ux_mode: 'popup' | 'redirect';
    use_fedcm_for_button: boolean;
  }): void;
  renderButton(
    parent: HTMLElement,
    options: {
      type: 'standard' | 'icon';
      theme: 'outline' | 'filled_blue' | 'filled_black';
      size: 'large' | 'medium' | 'small';
      text: 'signin_with' | 'signup_with' | 'continue_with' | 'signin';
      shape: 'rectangular' | 'pill' | 'circle' | 'square';
      locale: string;
    },
  ): void;
  revoke(hint: string, callback: (response: GisRevocationResponse) => void): void;
}

interface GisWindow {
  google?: { accounts?: { id?: GisAccountsId } };
}

/** {@link GoogleSignIn} over the script of Google Identity Services, loaded once on the first use. */
class GisSignIn implements GoogleSignIn {
  /** Shared by concurrent calls, so the script is inserted and `initialize` runs only once. */
  private ready: Promise<GisAccountsId> | null = null;
  /**
   * The callback of the button on screen. `initialize` is meant to run once per page, so the one callback
   * it gets forwards to whichever button was rendered last.
   */
  private onCredential: ((credential: string) => void) | null = null;

  constructor(
    private readonly doc: Document,
    private readonly clientId: string,
  ) {}

  async renderButton(host: HTMLElement, options: GoogleButtonOptions): Promise<void> {
    const gis = await this.load();
    this.onCredential = options.onCredential;
    host.replaceChildren();
    gis.renderButton(host, {
      type: 'standard',
      theme: 'outline',
      size: 'large',
      text: options.text ?? 'signin_with',
      shape: 'pill',
      locale: options.locale,
    });
  }

  async revoke(hint: string): Promise<void> {
    const gis = await this.load();
    await new Promise<void>((resolve, reject) =>
      gis.revoke(hint, (response) =>
        response.successful ? resolve() : reject(new Error(response.error ?? 'revoke failed')),
      ),
    );
  }

  private load(): Promise<GisAccountsId> {
    this.ready ??= this.insertScript().then(
      (gis) => {
        gis.initialize({
          client_id: this.clientId,
          callback: (response) => this.onCredential?.(response.credential),
          ux_mode: 'popup',
          use_fedcm_for_button: true,
        });
        return gis;
      },
      (error: unknown) => {
        // The next attempt (a revisit of the page) tries again instead of failing forever.
        this.ready = null;
        throw error;
      },
    );
    return this.ready;
  }

  private insertScript(): Promise<GisAccountsId> {
    return new Promise((resolve, reject) => {
      const script = this.doc.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.onload = () => {
        const gis = (this.doc.defaultView as GisWindow | null)?.google?.accounts?.id;
        if (gis) {
          resolve(gis);
        } else {
          script.remove();
          reject(new Error('Google Identity Services did not start'));
        }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Google Identity Services could not load'));
      };
      this.doc.head.appendChild(script);
    });
  }
}

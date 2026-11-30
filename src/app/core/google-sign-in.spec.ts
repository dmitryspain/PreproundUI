import { TestBed } from '@angular/core/testing';
import { GOOGLE_CLIENT_ID } from './config';
import { GOOGLE_SIGN_IN, GoogleSignIn } from './google-sign-in';

/** `google.accounts.id` as GIS defines it on window once its script runs; records what the app calls. */
class FakeGis {
  readonly initialized: Record<string, unknown>[] = [];
  readonly rendered: { parent: HTMLElement; options: Record<string, unknown> }[] = [];
  readonly revoked: string[] = [];
  revokeAnswer = { successful: true, error: undefined as string | undefined };

  initialize(config: Record<string, unknown>): void {
    this.initialized.push(config);
  }

  renderButton(parent: HTMLElement, options: Record<string, unknown>): void {
    this.rendered.push({ parent, options });
    parent.appendChild(document.createElement('iframe'));
  }

  revoke(
    hint: string,
    callback: (response: { successful: boolean; error?: string }) => void,
  ): void {
    this.revoked.push(hint);
    callback(this.revokeAnswer);
  }

  /** The callback GIS calls with the credential after the popup. */
  signIn(credential: string): void {
    (this.initialized.at(-1)!['callback'] as (r: { credential: string }) => void)({ credential });
  }
}

const SCRIPT = 'script[src="https://accounts.google.com/gsi/client"]';
type GisWindow = { google?: unknown };

describe('GOOGLE_SIGN_IN (Google Identity Services script)', () => {
  let signIn: GoogleSignIn;
  let gis: FakeGis;
  const scripts = () => Array.from(document.head.querySelectorAll<HTMLScriptElement>(SCRIPT));
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  function loaded(): void {
    (window as unknown as GisWindow).google = { accounts: { id: gis } };
    scripts().at(-1)!.onload!(new Event('load'));
  }

  beforeEach(() => {
    gis = new FakeGis();
    delete (window as unknown as GisWindow).google;
    scripts().forEach((script) => script.remove());
    TestBed.configureTestingModule({
      providers: [{ provide: GOOGLE_CLIENT_ID, useValue: 'client-1.apps.googleusercontent.com' }],
    });
    signIn = TestBed.inject(GOOGLE_SIGN_IN);
  });

  afterEach(() => {
    delete (window as unknown as GisWindow).google;
    scripts().forEach((script) => script.remove());
  });

  it('inserts nothing until a button is asked for', () => {
    expect(scripts()).toEqual([]);
  });

  it('inserts the async script once for parallel calls and initializes once, popup + FedCM, with the client id', async () => {
    const first = document.createElement('div');
    const second = document.createElement('div');
    const a = signIn.renderButton(first, { locale: 'uk', onCredential: () => undefined });
    const b = signIn.renderButton(second, { locale: 'en', onCredential: () => undefined });

    expect(scripts()).toHaveLength(1);
    expect(scripts()[0].async).toBe(true);
    loaded();
    await Promise.all([a, b]);
    await signIn.renderButton(first, { locale: 'uk', onCredential: () => undefined });

    expect(scripts()).toHaveLength(1);
    expect(gis.initialized).toHaveLength(1);
    expect(gis.initialized[0]).toMatchObject({
      client_id: 'client-1.apps.googleusercontent.com',
      ux_mode: 'popup',
      use_fedcm_for_button: true,
    });
    expect(gis.rendered.map((r) => [r.parent, r.options['locale']])).toEqual([
      [first, 'uk'],
      [second, 'en'],
      [first, 'uk'],
    ]);
  });

  it('hands the credential to the button rendered last', async () => {
    const got: string[] = [];
    const rendering = signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: (c) => got.push(`old:${c}`),
    });
    loaded();
    await rendering;
    await signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: (c) => got.push(`new:${c}`),
    });

    gis.signIn('jwt-1');
    expect(got).toEqual(['new:jwt-1']);
  });

  it('rejects every waiting call when the script cannot load, removes it, and tries again next time', async () => {
    const a = signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: () => undefined,
    });
    const b = signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: () => undefined,
    });
    scripts()[0].onerror!(new Event('error'));

    await expect(a).rejects.toBeInstanceOf(Error);
    await expect(b).rejects.toBeInstanceOf(Error);
    expect(scripts()).toEqual([]);

    const again = signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: () => undefined,
    });
    expect(scripts()).toHaveLength(1);
    loaded();
    await expect(again).resolves.toBeUndefined();
  });

  it('rejects when the script loads but google.accounts.id is missing (a blocker stub)', async () => {
    const rendering = signIn.renderButton(document.createElement('div'), {
      locale: 'uk',
      onCredential: () => undefined,
    });
    scripts()[0].onload!(new Event('load'));
    await expect(rendering).rejects.toBeInstanceOf(Error);
    expect(scripts()).toEqual([]);
  });

  it('revoke passes the hint and follows the answer of Google', async () => {
    const ok = signIn.revoke('s1');
    loaded();
    await expect(ok).resolves.toBeUndefined();
    gis.revokeAnswer = { successful: false, error: 'invalid_grant' };
    await expect(signIn.revoke('s2')).rejects.toThrow('invalid_grant');
    expect(gis.revoked).toEqual(['s1', 's2']);
    await settle();
  });
});

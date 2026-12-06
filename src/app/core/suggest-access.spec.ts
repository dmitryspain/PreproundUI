import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { routes } from '../app.routes';
import { AuthService } from './auth.service';
import { GOOGLE_CLIENT_ID, SUGGESTIONS_ENABLED } from './config';
import { AccountUser } from './models';
import { SuggestAccess } from './suggest-access';

/** The part of AuthService SuggestAccess reads; `check()` answers with `admin`, or learns nothing while `offline`. */
class FakeAuth {
  readonly user = signal<AccountUser | null>(null);
  private readonly account = signal<{ sub: string; isAdmin: boolean } | null>(null);
  admin = false;
  offline = false;
  checks = 0;

  readonly isAdmin = computed(
    () => this.account() !== null && this.account()!.sub === this.user()?.sub && this.account()!.isAdmin,
  );
  readonly accountKnown = computed(
    () => this.account() !== null && this.account()!.sub === this.user()?.sub,
  );

  async check(): Promise<void> {
    this.checks++;
    await Promise.resolve();
    // As the real check(): a failure to ask is swallowed, the account stays unknown.
    if (!this.offline) {
      this.account.set({ sub: this.user()!.sub, isAdmin: this.admin });
    }
  }
}

describe('SuggestAccess and the /suggest route', () => {
  let auth: FakeAuth;

  beforeEach(() => {
    auth = new FakeAuth();
  });

  function setUp(enabled: boolean, clientId = 'x.apps.googleusercontent.com') {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: AuthService, useValue: auth },
        { provide: GOOGLE_CLIENT_ID, useValue: clientId },
        { provide: SUGGESTIONS_ENABLED, useValue: enabled },
      ],
    });
    return { access: TestBed.inject(SuggestAccess), router: TestBed.inject(Router) };
  }

  const signIn = () => auth.user.set({ sub: 's1', name: 'N', email: 'e@x' });

  it('enabled with sign-in: available to anyone, /suggest opens without asking the server', async () => {
    const { access, router } = setUp(true);
    expect(access.available()).toBe(true);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/suggest');
    expect(auth.checks).toBe(0);
  });

  it('no sign-in in the build: never available, even enabled; /suggest leads home', async () => {
    const { access, router } = setUp(true, '');
    expect(access.available()).toBe(false);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/');
  });

  it('disabled and signed out: not available, /suggest leads home', async () => {
    const { access, router } = setUp(false);
    expect(access.available()).toBe(false);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/');
  });

  it('disabled and not an admin: /suggest leads home after the server answered', async () => {
    signIn();
    const { access, router } = setUp(false);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/');
    expect(access.available()).toBe(false);
    expect(auth.checks).toBe(1);
  });

  it('disabled and an admin: a direct /suggest after a reload waits for GET /api/me and opens', async () => {
    auth.admin = true;
    signIn();
    const { access, router } = setUp(false);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/suggest');
    expect(access.available()).toBe(true);
    // The link effect and the guard share one request.
    TestBed.tick();
    expect(auth.checks).toBe(1);
  });

  it('disabled and the server cannot be asked: leads home, the next try asks again', async () => {
    auth.admin = true;
    auth.offline = true;
    signIn();
    const { router } = setUp(false);

    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/');

    auth.offline = false;
    await router.navigateByUrl('/suggest');
    expect(router.url).toBe('/suggest');
  });

  describe('/admin', () => {
    it('no sign-in in the build: /admin leads home', async () => {
      auth.admin = true;
      signIn();
      const { access, router } = setUp(true, '');
      expect(access.admin()).toBe(false);
      await router.navigateByUrl('/admin');
      expect(router.url).toBe('/');
    });

    it('signed out: /admin leads home without asking the server', async () => {
      const { router } = setUp(true);
      await router.navigateByUrl('/admin');
      expect(router.url).toBe('/');
      expect(auth.checks).toBe(0);
    });

    it.each([true, false])('not an admin (form enabled: %s): /admin leads home', async (enabled) => {
      signIn();
      const { access, router } = setUp(enabled);
      await router.navigateByUrl('/admin');
      expect(router.url).toBe('/');
      expect(access.admin()).toBe(false);
    });

    it.each([true, false])(
      'an admin (form enabled: %s): a direct /admin waits for GET /api/me once and opens',
      async (enabled) => {
        auth.admin = true;
        signIn();
        const { access, router } = setUp(enabled);
        await router.navigateByUrl('/admin');
        expect(router.url).toBe('/admin');
        expect(access.admin()).toBe(true);
        TestBed.tick();
        expect(auth.checks).toBe(1);
      },
    );

    it('the server cannot be asked: leads home, the next try asks again', async () => {
      auth.admin = true;
      auth.offline = true;
      signIn();
      const { router } = setUp(true);
      await router.navigateByUrl('/admin');
      expect(router.url).toBe('/');
      auth.offline = false;
      await router.navigateByUrl('/admin');
      expect(router.url).toBe('/admin');
    });

    it('signing out drops the admin', async () => {
      auth.admin = true;
      signIn();
      const { access, router } = setUp(true);
      await router.navigateByUrl('/admin');
      expect(access.admin()).toBe(true);
      auth.user.set(null);
      expect(access.admin()).toBe(false);
    });
  });
});

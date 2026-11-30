import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { AUTH_KEY } from './core/auth.store';
import { API_BASE_URL, GOOGLE_CLIENT_ID } from './core/config';
import { GOOGLE_SIGN_IN, GoogleSignIn } from './core/google-sign-in';
import { BROWSER_LANGUAGES } from './core/i18n/languages';
import { MEDIA, Media } from './core/media';
import { AppStorage, STORAGE } from './core/storage';

class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();

  get<T>(key: string): T | null {
    return (this.values.get(key) as T | undefined) ?? null;
  }

  set(key: string, value: unknown): boolean {
    this.values.set(key, structuredClone(value));
    return true;
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

class FakeMedia implements Media {
  readonly dark = signal(false);
  readonly prefersDark = this.dark.asReadonly();

  prefersReducedMotion(): boolean {
    return false;
  }
}

/** Counts every touch of Google: spec 3.8 says a visitor who does not sign in never contacts it. */
class CountingGoogle implements GoogleSignIn {
  calls = 0;

  renderButton(): Promise<void> {
    this.calls++;
    return Promise.resolve();
  }

  revoke(): Promise<void> {
    this.calls++;
    return Promise.resolve();
  }
}

describe('App and Google sign-in (PRP-053)', () => {
  let google: CountingGoogle;

  function setUp(clientId: string, storage = new MemoryStorage()): void {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'https://api.test/api' },
        { provide: STORAGE, useValue: storage },
        { provide: MEDIA, useValue: new FakeMedia() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_CLIENT_ID, useValue: clientId },
        { provide: GOOGLE_SIGN_IN, useValue: google },
      ],
    });
  }

  let fixture: ComponentFixture<App> | null = null;

  /** One App for all visits, like one tab: navigation goes through its single outlet. */
  async function visit(url: string): Promise<HTMLElement> {
    fixture ??= TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl(url);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  beforeEach(() => {
    fixture = null;
    google = new CountingGoogle();
  });

  it('with an empty GOOGLE_CLIENT_ID never touches Google on /, /setup, /history and /settings, even with a stored session', async () => {
    const storage = new MemoryStorage();
    storage.values.set(AUTH_KEY, { token: 't', expiresAt: '', sub: 's1', name: 'N', email: 'e' });
    setUp('', storage);

    for (const url of ['/', '/setup', '/history', '/settings']) {
      const page = await visit(url);
      expect(page.querySelector('[aria-labelledby=account-title]')).toBeNull();
    }
    // The last visit really rendered Settings, so the check above is not vacuous.
    expect(fixture!.nativeElement.querySelector('app-settings')).not.toBeNull();
    expect(google.calls).toBe(0);
  });

  it('with a client id asks Google only on /settings, not on /, /setup or /history', async () => {
    setUp('x.apps.googleusercontent.com');

    for (const url of ['/', '/setup', '/history']) {
      await visit(url);
    }
    expect(google.calls).toBe(0);

    const page = await visit('/settings');
    expect(page.querySelector('[aria-labelledby=account-title]')).not.toBeNull();
    expect(google.calls).toBe(1);
  });
});

import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { TestSessionService } from './core/test-session.service';
import { BROWSER_LANGUAGES } from './core/i18n/languages';
import { GOOGLE_CLIENT_ID, SUGGESTIONS_ENABLED, THEORY_ENABLED } from './core/config';
import { routes } from './app.routes';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([]), { provide: BROWSER_LANGUAGES, useValue: ['uk'] }],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('header')?.textContent).toContain('Prepround');
  });
});

@Component({ template: '' })
class Blank {}

describe('App header', () => {
  const inProgress = signal(false);

  beforeEach(() => {
    inProgress.set(false);
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: '', component: Blank },
          { path: 'settings', component: Blank },
          { path: 'history', component: Blank },
          { path: 'theory', component: Blank },
        ]),
        { provide: TestSessionService, useValue: { inProgress } },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: THEORY_ENABLED, useValue: true },
      ],
    });
  });

  const links = (page: HTMLElement) =>
    Array.from(page.querySelectorAll<HTMLAnchorElement>('header a')).map((link) => ({
      href: link.getAttribute('href'),
      // The settings link is a gear icon: its name is the aria-label.
      text: link.getAttribute('aria-label') ?? link.textContent?.trim(),
    }));

  it('links the logo home, «Історія» to /history and «Налаштування» to /settings', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    expect(links(fixture.nativeElement)).toEqual([
      { href: '/', text: 'Prepround' },
      { href: '/theory', text: 'Теорія' },
      { href: '/history', text: 'Історія' },
      { href: '/settings', text: 'Налаштування' },
    ]);
  });

  it('marks «Теорія» as the current page on /theory (PRP-089)', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/theory');
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a[href="/theory"]');
    expect(link?.getAttribute('aria-current')).toBe('page');
  });

  it('has no «Теорія» link when theory is off (PRP-089)', async () => {
    TestBed.overrideProvider(THEORY_ENABLED, { useValue: false });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    expect(links(fixture.nativeElement)).toEqual([
      { href: '/', text: 'Prepround' },
      { href: '/history', text: 'Історія' },
      { href: '/settings', text: 'Налаштування' },
    ]);
  });

  it('marks «Історія» as the current page on /history', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/history');
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a[href="/history"]');
    expect(link?.getAttribute('aria-current')).toBe('page');
  });

  it('marks «Налаштування» as the current page on /settings', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/settings');
    await fixture.whenStable();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a[href="/settings"]');
    expect(link?.getAttribute('aria-current')).toBe('page');
  });

  it('keeps only the logo link home while a test is in progress: no theory, no history, no settings, no language switch; all come back after it', async () => {
    inProgress.set(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(links(page)).toEqual([{ href: '/', text: 'Prepround' }]);
    expect(page.querySelector('header app-language-switch')).toBeNull();
    expect(page.querySelector('header')?.textContent?.trim()).toBe('Prepround');

    inProgress.set(false);
    await fixture.whenStable();
    expect(links(page)).toEqual([
      { href: '/', text: 'Prepround' },
      { href: '/theory', text: 'Теорія' },
      { href: '/history', text: 'Історія' },
      { href: '/settings', text: 'Налаштування' },
    ]);
    expect(page.querySelector('header app-language-switch')).not.toBeNull();
  });
});

describe('App footer', () => {
  const inProgress = signal(false);

  function configure(suggestionsEnabled: boolean): void {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([
          { path: '', component: Blank },
          { path: 'privacy', component: Blank },
          { path: 'suggest', component: Blank },
        ]),
        { provide: TestSessionService, useValue: { inProgress } },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_CLIENT_ID, useValue: 'x.apps.googleusercontent.com' },
        { provide: SUGGESTIONS_ENABLED, useValue: suggestionsEnabled },
      ],
    });
  }

  beforeEach(() => {
    inProgress.set(false);
    configure(true);
  });

  const both = [
    { href: '/suggest', text: 'Запропонувати питання' },
    { href: '/privacy', text: 'Конфіденційність' },
  ];

  const footerLinks = (page: HTMLElement) =>
    Array.from(page.querySelectorAll<HTMLAnchorElement>('footer a')).map((link) => ({
      href: link.getAttribute('href'),
      text: link.textContent?.trim(),
    }));

  it('links «Запропонувати питання» to /suggest and «Конфіденційність» to /privacy under the page, after <main>', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(footerLinks(page)).toEqual(both);
    const footer = page.querySelector('footer')!;
    expect(footer.closest('main')).toBeNull();
    expect(page.querySelector('main')!.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('hides the footer while a test is in progress and brings it back after', async () => {
    inProgress.set(true);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('footer')).toBeNull();
    expect(page.querySelector('a[href="/privacy"]')).toBeNull();
    expect(page.querySelector('a[href="/suggest"]')).toBeNull();

    inProgress.set(false);
    await fixture.whenStable();
    expect(footerLinks(page)).toEqual(both);
  });

  it('has no suggestion link when suggestions are off and nobody is signed in as an admin', async () => {
    TestBed.resetTestingModule();
    configure(false);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();

    expect(footerLinks(fixture.nativeElement)).toEqual([{ href: '/privacy', text: 'Конфіденційність' }]);
  });
});

// PRP-089: the real routes; with theory off its addresses lead home, with it on they open the lazy pages.
describe('Theory routes', () => {
  function configure(enabled: boolean): void {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: THEORY_ENABLED, useValue: enabled },
      ],
    });
  }

  it('sends /theory and /theory/:id home when theory is off', async () => {
    configure(false);
    const router = TestBed.inject(Router);

    await router.navigateByUrl('/theory');
    expect(router.url).toBe('/');
    await router.navigateByUrl('/theory/dotnet-async#cancellation');
    expect(router.url).toBe('/');
  });

  it('opens /theory and /theory/:id when theory is on', async () => {
    configure(true);
    const router = TestBed.inject(Router);

    expect(await router.navigateByUrl('/theory')).toBe(true);
    expect(router.url).toBe('/theory');
    expect(await router.navigateByUrl('/theory/dotnet-async')).toBe(true);
    expect(router.url).toBe('/theory/dotnet-async');
  });
});

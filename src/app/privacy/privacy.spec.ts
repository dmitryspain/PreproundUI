import { TestBed } from '@angular/core/testing';
import { GOOGLE_CLIENT_ID, SUGGESTIONS_ENABLED } from '../core/config';
import { BROWSER_LANGUAGES, LanguageId } from '../core/i18n/languages';
import { en } from '../core/i18n/messages/en';
import { MessageKey, uk } from '../core/i18n/messages/uk';
import { AppStorage, STORAGE } from '../core/storage';
import { Privacy } from './privacy';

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

/** The sections shown in every build, in the order of the page (ADR 007, section 7). */
const ALWAYS = ['owner', 'local', 'analytics', 'hosting', 'age'] as const;

describe('Privacy', () => {
  async function render(language: LanguageId, clientId: string, suggestions = true): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [Privacy],
      providers: [
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: [language] },
        { provide: GOOGLE_CLIENT_ID, useValue: clientId },
        { provide: SUGGESTIONS_ENABLED, useValue: suggestions },
      ],
    });
    const fixture = TestBed.createComponent(Privacy);
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  const sectionTitles = (page: HTMLElement) =>
    Array.from(page.querySelectorAll('section > h2')).map((title) => title.textContent?.trim());

  for (const language of ['uk', 'en'] as const) {
    describe(`in ${language}`, () => {
      const t = (key: MessageKey) => String({ uk, en }[language][key]);

      it('renders the title and every always-on section, and no account section without a client id', async () => {
        const page = await render(language, '');

        expect(page.querySelector('h1')?.textContent?.trim()).toBe(t('privacy.title'));
        expect(sectionTitles(page)).toEqual(ALWAYS.map((id) => t(`privacy.${id}.title`)));
        for (const id of ALWAYS) {
          expect(page.textContent).toContain(t(`privacy.${id}.title`));
        }
        expect(page.textContent).not.toContain(t('privacy.account.title'));
        expect(page.textContent).not.toContain(t('privacy.account.stored.text'));
        expect(page.querySelector('a[href*="myaccount.google.com"]')).toBeNull();
      });

      it('shows the account section with what is kept, why, how long and the rights when sign-in is on', async () => {
        const page = await render(language, 'test-client.apps.googleusercontent.com');

        expect(sectionTitles(page)).toEqual([
          t('privacy.owner.title'),
          t('privacy.local.title'),
          t('privacy.account.title'),
          t('privacy.analytics.title'),
          t('privacy.hosting.title'),
          t('privacy.age.title'),
        ]);
        const account = page.querySelector<HTMLElement>('section.account')!;
        for (const key of [
          'privacy.account.stored.text',
          'privacy.account.purpose.text',
          'privacy.account.retention.text',
          'privacy.account.rights.text',
        ] as const) {
          expect(account.textContent).toContain(t(key));
        }
        const revoke = account.querySelector<HTMLAnchorElement>(
          'a[href="https://myaccount.google.com/permissions"]',
        );
        expect(revoke).not.toBeNull();
        // Opens in a new tab and gives that tab no handle back to this page.
        expect(revoke?.getAttribute('target')).toBe('_blank');
        expect(revoke?.getAttribute('rel')).toContain('noopener');
      });

      it('describes suggested questions in the account section where the form is available', async () => {
        const page = await render(language, 'test-client.apps.googleusercontent.com');
        const account = page.querySelector<HTMLElement>('section.account')!;

        expect(Array.from(account.querySelectorAll('h3')).map((h) => h.textContent?.trim())).toContain(
          t('privacy.suggestions.title'),
        );
        for (const key of [
          'privacy.suggestions.stored',
          'privacy.suggestions.purpose',
          'privacy.suggestions.retention',
          'privacy.suggestions.rights',
          'privacy.suggestions.mail',
        ] as const) {
          expect(account.textContent).toContain(t(key));
        }
        expect(t('privacy.suggestions.mail')).toContain('Resend');
      });

      it('says nothing of suggested questions where the form is closed', async () => {
        const page = await render(language, 'test-client.apps.googleusercontent.com', false);

        expect(page.textContent).toContain(t('privacy.account.title'));
        expect(page.textContent).not.toContain(t('privacy.suggestions.title'));
        expect(page.textContent).not.toContain('Resend');
      });

      it('links the contact as mailto', async () => {
        const page = await render(language, '');

        const contact = page.querySelector<HTMLAnchorElement>('a[href^="mailto:"]');
        expect(contact?.getAttribute('href')).toBe('mailto:prepround.app@gmail.com');
        expect(contact?.textContent?.trim()).toBe('prepround.app@gmail.com');
      });

      it('names no address of the site, so moving to a domain does not change the page', async () => {
        const page = await render(language, 'test-client.apps.googleusercontent.com');

        expect(page.textContent).not.toMatch(/pages\.dev|prepround\.net|onrender\.com/);
      });
    });
  }

  // The date is a calendar day (6 December 2026). Formatted in the local zone, midnight UTC is 5 December west of
  // Greenwich; run `TZ=America/Los_Angeles npx ng test` to check that zone too.
  it('shows the update date as 6 December 2026 in both languages, whatever the local time zone', async () => {
    const uk = await render('uk', '');
    expect(uk.querySelector('.updated')?.textContent?.trim()).toBe('Оновлено 6 грудня 2026 р.');

    TestBed.resetTestingModule();
    const en = await render('en', '');
    expect(en.querySelector('.updated')?.textContent?.trim()).toBe('Last updated December 6, 2026');
  });
});

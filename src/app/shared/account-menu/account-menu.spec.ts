import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { GOOGLE_CLIENT_ID } from '../../core/config';
import { DeviceTransferService } from '../../core/device-transfer.service';
import { GOOGLE_SIGN_IN, GoogleButtonOptions } from '../../core/google-sign-in';
import { BROWSER_LANGUAGES } from '../../core/i18n/languages';
import { AccountUser } from '../../core/models';
import { OutboxStore } from '../../core/outbox.store';
import { SuggestAccess } from '../../core/suggest-access';
import { AccountMenu } from './account-menu';

describe('AccountMenu', () => {
  const user = signal<AccountUser | null>(null);
  const offered = signal(false);
  const suggestAvailable = signal(true);
  const suggestAdmin = signal(false);
  let rendered: GoogleButtonOptions[];
  let pending: unknown[];
  let signIns: string[];
  let signOuts: number;
  let googleFails: boolean;
  let failSignIn: boolean;

  beforeEach(() => {
    user.set(null);
    offered.set(false);
    suggestAvailable.set(true);
    suggestAdmin.set(false);
    rendered = [];
    pending = [];
    signIns = [];
    signOuts = 0;
    googleFails = false;
    failSignIn = false;
  });

  async function create(clientId = 'x.apps.googleusercontent.com') {
    TestBed.configureTestingModule({
      imports: [AccountMenu],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_CLIENT_ID, useValue: clientId },
        { provide: OutboxStore, useValue: { list: () => pending } },
        { provide: DeviceTransferService, useValue: { offered } },
        { provide: SuggestAccess, useValue: { available: suggestAvailable, admin: suggestAdmin } },
        {
          provide: AuthService,
          useValue: {
            user,
            sessionEnded: signal(false),
            signIn: async (credential: string) => {
              if (failSignIn) {
                throw new Error('down');
              }
              signIns.push(credential);
              user.set({ sub: 's', name: 'Олена', email: 'o@example.com' });
            },
            signOut: async () => {
              signOuts++;
              user.set(null);
            },
          },
        },
        {
          provide: GOOGLE_SIGN_IN,
          useValue: {
            renderButton: (_: HTMLElement, options: GoogleButtonOptions) => {
              rendered.push(options);
              return googleFails ? Promise.reject(new Error('blocked')) : Promise.resolve();
            },
            revoke: () => Promise.resolve(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(AccountMenu);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const press = async (selector: string) => {
      page.querySelector<HTMLElement>(selector)!.click();
      await fixture.whenStable();
    };
    const panel = () => page.querySelector('.panel');
    return { fixture, page, press, panel };
  }

  it('shows nothing when sign-in is off', async () => {
    const { page } = await create('');
    expect(page.querySelector('button')).toBeNull();
  });

  it('asks Google for its button only once the panel is open', async () => {
    const { page, press, panel } = await create();
    expect(page.querySelector('.toggle')?.textContent).toContain('Увійти');
    expect(rendered).toHaveLength(0);

    await press('.toggle');
    expect(panel()).not.toBeNull();
    expect(rendered).toHaveLength(1);
  });

  it('signs in, closes the panel and shows the initial; stays on the page with nothing to transfer', async () => {
    const { fixture, page, press, panel } = await create();
    await press('.toggle');
    rendered[0].onCredential('cred');
    await fixture.whenStable();

    expect(signIns).toEqual(['cred']);
    expect(panel()).toBeNull();
    expect(page.querySelector('.avatar')?.textContent?.trim()).toBe('О');
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('goes to /settings when the transfer question is due', async () => {
    const { fixture, press } = await create();
    await press('.toggle');
    offered.set(true);
    rendered[0].onCredential('cred');
    await fixture.whenStable();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/settings'));
  });

  it('keeps the panel open with an error when signing in fails or Google is blocked', async () => {
    failSignIn = true;
    googleFails = true;
    const { fixture, page, press } = await create();
    await press('.toggle');
    expect(page.querySelectorAll('[role=alert]')).toHaveLength(1);
    rendered[0].onCredential('cred');
    await fixture.whenStable();
    expect(page.querySelectorAll('[role=alert]')).toHaveLength(2);
  });

  it('shows the photo, and the letter once the photo fails', async () => {
    const picture = 'https://lh3.googleusercontent.com/a/x';
    user.set({ sub: 's', name: 'Олена', email: 'o@example.com', picture });
    const { fixture, page } = await create();
    const image = page.querySelector<HTMLImageElement>('.avatar img')!;
    expect(image.src).toBe(picture);
    expect(image.getAttribute('referrerpolicy')).toBe('no-referrer');

    image.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(page.querySelector('.avatar img')).toBeNull();
    expect(page.querySelector('.avatar')?.textContent?.trim()).toBe('О');
  });

  it('signs out at once without unsaved results', async () => {
    user.set({ sub: 's', name: 'Олена', email: 'o@example.com' });
    const { page, press } = await create();
    await press('.toggle');
    expect(page.querySelector('.panel')?.textContent).toContain('o@example.com');
    await press('.panel button');
    expect(signOuts).toBe(1);
    expect(page.querySelector('.sign-in')).not.toBeNull();
  });

  it('asks before signing out with unsaved results', async () => {
    user.set({ sub: 's', name: 'Олена', email: 'o@example.com' });
    pending = [{}];
    const { press } = await create();
    await press('.toggle');
    await press('.panel button');
    expect(signOuts).toBe(0);
    await press('.panel .btn-primary');
    expect(signOuts).toBe(1);
  });

  it('closes on Escape and on a click outside, not on a click inside', async () => {
    const { fixture, press, panel } = await create();
    await press('.toggle');
    await press('.panel p');
    expect(panel()).not.toBeNull();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await fixture.whenStable();
    expect(panel()).toBeNull();

    await press('.toggle');
    document.body.click();
    await fixture.whenStable();
    expect(panel()).toBeNull();
  });

  it('links «Запропонувати питання» in the panel of a signed-in user only while the form is available, and closes on it', async () => {
    user.set({ sub: 's', name: 'Олена', email: 'o@example.com' });
    const { fixture, page, press, panel } = await create();
    await press('.toggle');
    const link = page.querySelector<HTMLAnchorElement>('.panel a[href="/suggest"]');
    expect(link?.textContent?.trim()).toBe('Запропонувати питання');

    suggestAvailable.set(false);
    await fixture.whenStable();
    expect(page.querySelector('.panel a[href="/suggest"]')).toBeNull();

    suggestAvailable.set(true);
    await fixture.whenStable();
    await press('.panel a[href="/suggest"]');
    expect(panel()).toBeNull();
  });

  it('links «Модерація» only for an admin, whether the form is available or not, and closes on it', async () => {
    user.set({ sub: 's', name: 'Олена', email: 'o@example.com' });
    suggestAvailable.set(false);
    const { fixture, press, panel, page } = await create();
    await press('.toggle');
    expect(page.querySelector('.panel a[href="/admin"]')).toBeNull();

    suggestAdmin.set(true);
    await fixture.whenStable();
    const link = page.querySelector<HTMLAnchorElement>('.panel a[href="/admin"]');
    expect(link?.textContent?.trim()).toBe('Модерація');
    await press('.panel a[href="/admin"]');
    expect(panel()).toBeNull();
  });
});

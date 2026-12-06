import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CatalogService } from '../core/catalog.service';
import { CLOCK } from '../core/clock';
import { GOOGLE_CLIENT_ID } from '../core/config';
import { GOOGLE_SIGN_IN, GoogleButtonOptions } from '../core/google-sign-in';
import { I18n } from '../core/i18n/i18n.service';
import { BROWSER_LANGUAGES } from '../core/i18n/languages';
import { en } from '../core/i18n/messages/en';
import { uk } from '../core/i18n/messages/uk';
import {
  AccountUser,
  ApiError,
  Catalog,
  SubmittedSuggestion,
  SuggestionRequest,
} from '../core/models';
import { AppStorage, STORAGE } from '../core/storage';
import { Suggest } from './suggest';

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

const LONG_TITLE = 'Дуже довга назва теми '.repeat(12).trim();

/** Like the seed: one field, a scale of three levels, several topics, stacks of one and of several topics. */
const catalog: Catalog = {
  fields: [
    {
      id: 'it',
      title: 'IT',
      levels: [
        { id: 'junior', title: 'Junior', rank: 1 },
        { id: 'middle', title: 'Middle', rank: 2 },
        { id: 'senior', title: 'Senior', rank: 3 },
      ],
      directions: [
        {
          id: 'backend',
          title: 'Backend',
          stacks: [
            { id: 'dotnet', title: '.NET', topicIds: ['csharp', 'sql', 'long'], icon: null, symbol: null },
            { id: 'sql', title: 'SQL', topicIds: ['sql'], icon: null, symbol: null },
          ],
        },
        {
          id: 'frontend',
          title: 'Frontend',
          stacks: [{ id: 'angular', title: 'Angular', topicIds: ['angular'], icon: null, symbol: null }],
        },
      ],
      topics: [
        { id: 'angular', title: 'Angular', description: '', questionCounts: {}, icon: null },
        { id: 'csharp', title: 'C#', description: '', questionCounts: {}, icon: null },
        { id: 'long', title: LONG_TITLE, description: '', questionCounts: {}, icon: null },
        { id: 'sql', title: 'SQL', description: '', questionCounts: {}, icon: null },
      ],
    },
  ],
};

const user: AccountUser = { sub: 's1', name: 'Олена', email: 'o@example.com' };

describe('Suggest', () => {
  let current: ReturnType<typeof signal<AccountUser | null>>;
  let ended: ReturnType<typeof signal<boolean>>;
  /** What freshCredential() returns: the credential in memory and fresh, or null. */
  let fresh: ReturnType<typeof signal<string | null>>;
  let remembered: string[];
  let forgotten: number;
  let signIns: string[];
  let requests: SuggestionRequest[];
  let answer: () => Observable<SubmittedSuggestion>;
  let rendered: GoogleButtonOptions[];

  beforeEach(() => {
    current = signal<AccountUser | null>(user);
    ended = signal(false);
    fresh = signal<string | null>('cred-fresh');
    remembered = [];
    forgotten = 0;
    signIns = [];
    requests = [];
    answer = () => of({ id: 'id-1', status: 'pending', createdAt: '2026-12-06T10:00:00Z' } as SubmittedSuggestion);
    rendered = [];
  });

  async function create() {
    TestBed.configureTestingModule({
      imports: [Suggest],
      providers: [
        provideRouter([{ path: '**', children: [] }]),
        { provide: STORAGE, useValue: new MemoryStorage() },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: GOOGLE_CLIENT_ID, useValue: 'x.apps.googleusercontent.com' },
        { provide: CLOCK, useValue: { now: () => Date.UTC(2026, 11, 6), ticks: NEVER } },
        {
          provide: CatalogService,
          useValue: { catalog: signal(catalog), error: signal(null), slow: signal(false), use: () => {} },
        },
        {
          provide: ApiService,
          useValue: {
            submitSuggestion: (request: SuggestionRequest) => {
              requests.push(request);
              return answer();
            },
          },
        },
        {
          provide: AuthService,
          useValue: {
            user: current,
            sessionEnded: ended,
            freshCredential: () => fresh(),
            rememberCredential: (credential: string) => {
              remembered.push(credential);
              fresh.set(credential);
            },
            forgetCredential: () => {
              forgotten++;
              fresh.set(null);
            },
            endSession: () => {
              current.set(null);
              ended.set(true);
            },
            signIn: async (credential: string) => {
              signIns.push(credential);
              current.set(user);
            },
          },
        },
        {
          provide: GOOGLE_SIGN_IN,
          useValue: {
            renderButton: (_: HTMLElement, options: GoogleButtonOptions) => {
              rendered.push(options);
              return Promise.resolve();
            },
            revoke: () => Promise.resolve(),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(Suggest);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const stable = () => fixture.whenStable();

    const selects = () => Array.from(page.querySelectorAll<HTMLSelectElement>('select'));
    const choose = async (index: number, value: string) => {
      const select = selects()[index];
      select.value = value;
      select.dispatchEvent(new Event('change'));
      await stable();
    };
    const type = async (element: HTMLInputElement | HTMLTextAreaElement, value: string) => {
      element.value = value;
      element.dispatchEvent(new Event('input'));
      await stable();
    };
    const tick = async (element: HTMLInputElement, checked: boolean) => {
      element.checked = checked;
      element.dispatchEvent(new Event('change'));
      await stable();
    };
    const textareas = () => Array.from(page.querySelectorAll<HTMLTextAreaElement>('textarea'));
    const optionInputs = () => Array.from(page.querySelectorAll<HTMLInputElement>('.option input[type=text]'));
    const correctBoxes = () =>
      Array.from(page.querySelectorAll<HTMLInputElement>('.option input[type=checkbox]'));
    const sourceInput = () => page.querySelector<HTMLInputElement>('input[type=url]')!;
    const consentBox = () => page.querySelector<HTMLInputElement>('.consent input')!;
    const sendButton = () => page.querySelector<HTMLButtonElement>('button[type=submit]');

    /** Direction → stack → topic, level, text, four options with the first correct, consent. */
    const fill = async () => {
      await choose(0, 'backend');
      await choose(1, 'dotnet');
      await choose(2, 'sql');
      await choose(3, 'middle');
      await type(textareas()[0], '  Що поверне COUNT(*) для порожньої таблиці?  ');
      for (const [index, text] of ['0', 'NULL', 'Помилку', '1'].entries()) {
        await type(optionInputs()[index], text);
      }
      await tick(correctBoxes()[0], true);
      await tick(consentBox(), true);
    };
    const send = async () => {
      sendButton()!.click();
      await stable();
    };
    return {
      fixture,
      page,
      stable,
      choose,
      type,
      tick,
      textareas,
      optionInputs,
      correctBoxes,
      sourceInput,
      consentBox,
      sendButton,
      fill,
      send,
    };
  }

  it('sends a filled form: topic, level, four trimmed options, language, consent and the credential', async () => {
    const form = await create();
    await form.fill();
    expect(form.sendButton()!.disabled).toBe(false);

    await form.send();

    expect(requests).toEqual([
      {
        credential: 'cred-fresh',
        topicId: 'sql',
        levelId: 'middle',
        language: 'uk',
        text: 'Що поверне COUNT(*) для порожньої таблиці?',
        code: null,
        options: [
          { text: '0', isCorrect: true },
          { text: 'NULL', isCorrect: false },
          { text: 'Помилку', isCorrect: false },
          { text: '1', isCorrect: false },
        ],
        explanation: null,
        sourceUrl: null,
        consent: true,
      },
    ]);
    expect(form.page.querySelector('.sent')?.textContent).toContain(
      'Ваше питання на модерації. Після розгляду ми напишемо на o@example.com',
    );
  });

  it('offers the topics of the chosen stack only, and a stack of one topic picks it itself', async () => {
    const form = await create();
    await form.choose(0, 'backend');
    await form.choose(1, 'dotnet');
    const topicOptions = () =>
      Array.from(form.page.querySelectorAll<HTMLSelectElement>('select')[2].options).map((option) => option.value);
    expect(topicOptions()).toEqual(['', 'csharp', 'sql', 'long']);

    await form.choose(1, 'sql');
    expect(form.page.querySelectorAll<HTMLSelectElement>('select')[2].value).toBe('sql');
    const levels = Array.from(form.page.querySelectorAll<HTMLSelectElement>('select')[3].options).map(
      (option) => option.value,
    );
    expect(levels).toEqual(['', 'junior', 'middle', 'senior']);
  });

  const invalid: [string, (form: Awaited<ReturnType<typeof create>>) => Promise<void>][] = [
    ['no correct option', async (form) => form.tick(form.correctBoxes()[0], false)],
    [
      'all four options correct',
      async (form) => {
        for (const box of form.correctBoxes()) {
          await form.tick(box, true);
        }
      },
    ],
    ['three options (one empty)', async (form) => form.type(form.optionInputs()[3], '   ')],
    ['two options differing only by case', async (form) => form.type(form.optionInputs()[1], 'null').then(() => form.type(form.optionInputs()[3], 'NULL'))],
    ['an empty text', async (form) => form.type(form.textareas()[0], '   ')],
    ['a text of 9 characters', async (form) => form.type(form.textareas()[0], '123456789')],
    ['a text of 601 characters', async (form) => form.type(form.textareas()[0], 'я'.repeat(601))],
    ['an http:// source', async (form) => form.type(form.sourceInput(), 'http://learn.microsoft.com/')],
    ['a source of 501 characters', async (form) => form.type(form.sourceInput(), `https://e.com/${'a'.repeat(487)}`)],
    ['a code of 2001 characters', async (form) => form.type(form.textareas()[1], 'x'.repeat(2001))],
    ['an option of 301 characters', async (form) => form.type(form.optionInputs()[2], 'o'.repeat(301))],
    ['an explanation of 1501 characters', async (form) => form.type(form.textareas()[2], 'e'.repeat(1501))],
    ['no consent', async (form) => form.tick(form.consentBox(), false)],
    ['no level', async (form) => form.choose(3, '')],
  ];

  for (const [name, spoil] of invalid) {
    it(`disables "Send" and sends nothing with ${name}`, async () => {
      const form = await create();
      await form.fill();
      await spoil(form);

      expect(form.sendButton()!.disabled).toBe(true);
      // A submit event (Enter in a field) is refused too.
      form.page.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
      await form.stable();
      expect(requests).toEqual([]);
    });
  }

  it('accepts the limits themselves: text of 10 and 600, an option of 300, an https:// source of 500', async () => {
    const form = await create();
    await form.fill();
    await form.type(form.textareas()[0], 'я'.repeat(10));
    expect(form.sendButton()!.disabled).toBe(false);
    await form.type(form.textareas()[0], 'я'.repeat(600));
    await form.type(form.optionInputs()[2], 'o'.repeat(300));
    const source = `https://e.com/${'a'.repeat(486)}`;
    expect(source).toHaveLength(500);
    await form.type(form.sourceInput(), source);
    expect(form.sendButton()!.disabled).toBe(false);

    await form.send();
    expect(requests[0].sourceUrl).toBe(source);
  });

  it('without a fresh credential shows the Google button instead of "Send"; its credential is sent and remembered', async () => {
    fresh.set(null);
    const form = await create();
    await form.fill();

    expect(form.sendButton()).toBeNull();
    expect(form.page.querySelector('.send .google-button')).not.toBeNull();
    expect(form.page.textContent).toContain(uk['suggest.confirm']);
    const button = rendered.at(-1)!;
    expect(button.text).toBe('continue_with');

    button.onCredential('cred-new');
    await form.stable();
    await vi.waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].credential).toBe('cred-new');
    expect(remembered).toEqual(['cred-new']);
  });

  it('the Google button of an unfinished form sends nothing', async () => {
    fresh.set(null);
    const form = await create();
    await form.choose(0, 'backend');

    const host = form.page.querySelector<HTMLElement>('.send .google-button')!;
    expect(host.hasAttribute('inert')).toBe(true);
    rendered.at(-1)!.onCredential('cred-new');
    await form.stable();
    expect(requests).toEqual([]);
  });

  it('sends the language on screen at the moment of sending, not at opening', async () => {
    const form = await create();
    await form.fill();
    TestBed.inject(I18n).setLanguage('en');
    await form.stable();

    await form.send();
    expect(requests[0].language).toBe('en');
    expect(requests[0].topicId).toBe('sql');
  });

  it('a 401 signs out, asks to sign in again and keeps the form filled for after', async () => {
    answer = () => throwError(() => new ApiError('x', true, 401, null));
    const form = await create();
    await form.fill();
    await form.send();

    expect(form.page.textContent).toContain(uk['suggest.signIn.title']);
    expect(form.page.textContent).toContain(uk['errors.sessionEnded']);
    expect(rendered.at(-1)!.text).toBe('signin_with');

    rendered.at(-1)!.onCredential('cred-again');
    await form.stable();
    expect(signIns).toEqual(['cred-again']);
    await form.stable();
    expect(form.textareas()[0].value).toContain('COUNT(*)');
    expect(form.consentBox().checked).toBe(true);
  });

  it('signing out in another tab mid-form shows the sign-in instead of the form', async () => {
    const form = await create();
    await form.fill();
    current.set(null);
    await form.stable();

    expect(form.page.querySelector('form')).toBeNull();
    expect(form.page.textContent).toContain(uk['suggest.signIn.title']);
  });

  const refusals = [
    ['Suggestions.CredentialRequired', 'suggest.error.credential', true],
    ['Suggestions.InvalidCredential', 'suggest.error.credential', true],
    ['Suggestions.IdentityMismatch', 'suggest.error.identityMismatch', true],
    ['Suggestions.EmailUnverified', 'suggest.error.emailUnverified', true],
    ['Suggestions.ConsentRequired', 'suggest.error.consent', false],
    ['Suggestions.InvalidLanguage', 'suggest.error.language', false],
    ['Suggestions.TopicNotFound', 'suggest.error.topic', false],
    ['Suggestions.LevelNotFound', 'suggest.error.level', false],
    ['Suggestions.InvalidText', 'suggest.error.text', false],
    ['Suggestions.InvalidCode', 'suggest.error.code', false],
    ['Suggestions.InvalidOptions', 'suggest.error.options', false],
    ['Suggestions.InvalidCorrectCount', 'suggest.error.correctCount', false],
    ['Suggestions.InvalidExplanation', 'suggest.error.explanation', false],
    ['Suggestions.InvalidSourceUrl', 'suggest.error.sourceUrl', false],
    ['Suggestions.TooManyPending', 'suggest.error.tooManyPending', false],
    ['Suggestions.QueueFull', 'suggest.error.queueFull', false],
  ] as const;

  for (const [code, key, credentialRefused] of refusals) {
    it(`words ${code} by what to fix${credentialRefused ? ' and asks Google again' : ''}`, async () => {
      answer = () => throwError(() => new ApiError('general', false, 400, code));
      const form = await create();
      await form.fill();
      await form.send();

      expect(form.page.querySelector('[role=alert]')?.textContent?.trim()).toBe(uk[key]);
      expect(forgotten).toBe(credentialRefused ? 1 : 0);
      expect(form.sendButton() === null).toBe(credentialRefused);
      expect(form.page.querySelector('.sent')).toBeNull();
    });
  }

  it('words 413 by its own text and keeps the general text of 429, 5xx and the network', async () => {
    answer = () => throwError(() => new ApiError('general', false, 413, null));
    const form = await create();
    await form.fill();
    await form.send();
    expect(form.page.querySelector('[role=alert]')?.textContent?.trim()).toBe(uk['suggest.error.tooLarge']);

    for (const status of [429, 500, 0]) {
      answer = () => throwError(() => new ApiError(`general ${status}`, false, status, null));
      await form.send();
      expect(form.page.querySelector('[role=alert]')?.textContent?.trim()).toBe(`general ${status}`);
    }
    expect(requests).toHaveLength(4);
  });

  it('has a text for every refusal in English too, different from Ukrainian', () => {
    for (const [, key] of refusals) {
      expect(en[key]).toBeTruthy();
      expect(en[key]).not.toBe(uk[key]);
    }
  });

  it('"Suggest another one" clears the question and keeps the topic and level', async () => {
    const form = await create();
    await form.fill();
    await form.send();
    (form.page.querySelector('.sent button') as HTMLButtonElement).click();
    await form.stable();

    expect(form.textareas()[0].value).toBe('');
    expect(form.optionInputs().map((input) => input.value)).toEqual(['', '', '', '']);
    expect(form.consentBox().checked).toBe(false);
    expect(form.sendButton()!.disabled).toBe(true);
    expect(form.page.querySelectorAll<HTMLSelectElement>('select')[2].value).toBe('sql');
    expect(form.page.querySelectorAll<HTMLSelectElement>('select')[3].value).toBe('middle');
  });

  it('shows a very long topic title in full as the chosen option', async () => {
    const form = await create();
    await form.choose(0, 'backend');
    await form.choose(1, 'dotnet');
    await form.choose(2, 'long');
    const select = form.page.querySelectorAll<HTMLSelectElement>('select')[2];
    expect(select.selectedOptions[0].textContent?.trim()).toBe(LONG_TITLE);
  });
});

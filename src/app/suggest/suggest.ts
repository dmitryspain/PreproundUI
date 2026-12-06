import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService, errorText } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { CatalogService } from '../core/catalog.service';
import { CLOCK } from '../core/clock';
import { GOOGLE_SIGN_IN } from '../core/google-sign-in';
import { suggestionRefusalKey } from '../core/i18n/errors';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { MessageKey, translate } from '../core/i18n/translate';
import { ApiError, SuggestionOption } from '../core/models';

/** The limits of `POST /api/suggestions` (spec 5.8); the form checks the same ones before sending. */
export const SUGGESTION_LIMITS = {
  textMin: 10,
  textMax: 600,
  codeMax: 2000,
  options: 4,
  optionMax: 300,
  correctMin: 1,
  correctMax: 3,
  explanationMax: 1500,
  sourceUrlMax: 500,
} as const;

/** Refusals that mean the credential did not hold up: the next try asks Google again. */
const CREDENTIAL_REFUSED: ReadonlySet<string> = new Set([
  'Suggestions.CredentialRequired',
  'Suggestions.InvalidCredential',
  'Suggestions.IdentityMismatch',
  'Suggestions.EmailUnverified',
]);

/** What the user typed into one option. */
interface OptionDraft {
  text: string;
  isCorrect: boolean;
}

const emptyOptions = (): OptionDraft[] =>
  Array.from({ length: SUGGESTION_LIMITS.options }, () => ({ text: '', isCorrect: false }));

/**
 * `/suggest` (spec 3.9, ADR 009): a question from an interview, sent for moderation. Needs a session and a fresh
 * Google credential, which confirms the email the answer goes to; the credential stays in memory only.
 * The route is open only when {@link SuggestAccess} allows it.
 */
@Component({
  imports: [RouterLink, TPipe],
  selector: 'app-suggest',
  styleUrl: './suggest.scss',
  templateUrl: './suggest.html',
})
export class Suggest {
  protected readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);
  private readonly catalogs = inject(CatalogService);
  private readonly google = inject(GOOGLE_SIGN_IN);
  private readonly i18n = inject(I18n);
  private readonly clock = inject(CLOCK);

  protected readonly limits = SUGGESTION_LIMITS;

  /** `null` while loading and after a failed load (then `loadError` is set). */
  protected readonly catalog = this.catalogs.catalog;
  protected readonly loadError = this.catalogs.error;
  protected readonly slowCatalog = this.catalogs.slow;

  protected readonly fieldId = signal('');
  protected readonly directionId = signal('');
  protected readonly stackId = signal('');
  protected readonly topicId = signal('');
  protected readonly levelId = signal('');
  protected readonly text = signal('');
  protected readonly code = signal('');
  protected readonly options = signal<OptionDraft[]>(emptyOptions());
  protected readonly explanation = signal('');
  protected readonly sourceUrl = signal('');
  protected readonly consent = signal(false);
  /** Fields left at least once: an empty required field gets its hint only after that. */
  protected readonly touched = signal<ReadonlySet<string>>(new Set());

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly googleUnavailable = signal(false);
  /** The address the answer goes to, once the suggestion is sent; `null` while the form is on screen. */
  protected readonly sentTo = signal<string | null>(null);

  protected readonly field = computed(() => {
    const fields = this.catalog()?.fields ?? [];
    return fields.find((field) => field.id === this.fieldId()) ?? fields[0] ?? null;
  });
  protected readonly direction = computed(
    () => this.field()?.directions.find((direction) => direction.id === this.directionId()) ?? null,
  );
  protected readonly stack = computed(
    () => this.direction()?.stacks.find((stack) => stack.id === this.stackId()) ?? null,
  );
  /** The topics of the stack, in its order; a topic the field no longer has is left out. */
  protected readonly topics = computed(() => {
    const field = this.field();
    const stack = this.stack();
    if (!field || !stack) {
      return [];
    }
    return stack.topicIds.flatMap((id) => field.topics.filter((topic) => topic.id === id));
  });
  protected readonly topic = computed(
    () => this.topics().find((topic) => topic.id === this.topicId()) ?? null,
  );
  protected readonly level = computed(
    () => this.field()?.levels.find((level) => level.id === this.levelId()) ?? null,
  );

  protected readonly textLength = computed(() => this.text().trim().length);
  /** Something is typed into an option: the hints of the options are due then. */
  protected readonly optionsTyped = computed(() =>
    this.options().some((option) => option.text !== ''),
  );

  /** What is wrong with each field, by its name; `null` when it is fine. Trimmed, as the server trims. */
  protected readonly problems = computed((): Record<string, MessageKey | null> => {
    const { textMin, textMax, codeMax, optionMax, correctMin, correctMax } = SUGGESTION_LIMITS;
    const textLength = this.textLength();
    const texts = this.options().map((option) => option.text.trim());
    const lower = texts.map((text) => text.toLowerCase());
    const correct = this.options().filter((option) => option.isCorrect).length;
    return {
      topic: this.topic() ? null : 'suggest.hint.topic',
      level: this.level() ? null : 'suggest.hint.level',
      text: textLength >= textMin && textLength <= textMax ? null : 'suggest.hint.text',
      code: this.code().trim().length <= codeMax ? null : 'suggest.hint.code',
      options: texts.some((text) => text.length === 0 || text.length > optionMax)
        ? 'suggest.hint.options'
        : lower.some((text, index) => lower.indexOf(text) !== index)
          ? 'suggest.hint.optionsDistinct'
          : null,
      correct: correct >= correctMin && correct <= correctMax ? null : 'suggest.hint.correct',
      explanation:
        this.explanation().trim().length <= SUGGESTION_LIMITS.explanationMax
          ? null
          : 'suggest.hint.explanation',
      sourceUrl: validSourceUrl(this.sourceUrl().trim()) ? null : 'suggest.hint.sourceUrl',
      consent: this.consent() ? null : 'suggest.hint.consent',
    };
  });

  protected readonly valid = computed(() =>
    Object.values(this.problems()).every((problem) => problem === null),
  );

  /** A clock tick, so the freshness of the credential is read again while the page is open. */
  private readonly tick = toSignal(this.clock.ticks);
  /** No credential in memory, or it is about to expire: the Google button takes the place of "Send". */
  protected readonly needsConfirm = computed(() => {
    this.tick();
    return this.auth.freshCredential() === null;
  });

  private readonly googleButton = viewChild<ElementRef<HTMLElement>>('googleButton');

  constructor() {
    // The catalog in the language on screen (spec 3.7): names follow a language switch, the chosen ids stay.
    this.catalogs.use();
    effect(() => {
      const host = this.googleButton()?.nativeElement;
      const locale = this.i18n.language();
      if (host) {
        untracked(() => this.renderGoogleButton(host, locale));
      }
    });
  }

  protected selectDirection(id: string): void {
    this.directionId.set(id);
    this.stackId.set('');
    this.topicId.set('');
  }

  protected selectStack(id: string): void {
    this.stackId.set(id);
    // A stack of one topic needs no third choice.
    const topics = this.topics();
    this.topicId.set(topics.length === 1 ? topics[0].id : '');
  }

  protected setOptionText(index: number, text: string): void {
    this.options.update((options) =>
      options.map((option, at) => (at === index ? { ...option, text } : option)),
    );
  }

  protected setOptionCorrect(index: number, isCorrect: boolean): void {
    this.options.update((options) =>
      options.map((option, at) => (at === index ? { ...option, isCorrect } : option)),
    );
  }

  protected touch(name: string): void {
    if (!this.touched().has(name)) {
      this.touched.update((touched) => new Set([...touched, name]));
    }
  }

  /** The hint next to a field: once it was left or has something typed, never on a fresh form. */
  protected hint(name: string, typed = false): MessageKey | null {
    return this.touched().has(name) || typed ? (this.problems()[name] ?? null) : null;
  }

  /** "Send" with the credential kept in memory; without a fresh one the Google button is shown instead. */
  protected async send(): Promise<void> {
    const credential = this.auth.freshCredential();
    if (credential !== null) {
      await this.submit(credential);
    }
  }

  /** Clears the question, keeps the topic and level: the next one is often on the same topic. */
  protected another(): void {
    this.text.set('');
    this.code.set('');
    this.options.set(emptyOptions());
    this.explanation.set('');
    this.sourceUrl.set('');
    this.consent.set(false);
    this.touched.set(new Set());
    this.error.set(null);
    this.sentTo.set(null);
  }

  /** Signed out, the button signs in; signed in, it confirms the email and sends at once. */
  private async onCredential(credential: string): Promise<void> {
    if (this.auth.user() === null) {
      await this.run(() => this.auth.signIn(credential));
      return;
    }
    this.auth.rememberCredential(credential);
    await this.submit(credential);
  }

  private async submit(credential: string): Promise<void> {
    if (!this.valid() || this.busy()) {
      return;
    }
    const topic = this.topic();
    const level = this.level();
    if (!topic || !level) {
      return;
    }
    const email = this.auth.user()?.email ?? '';
    const optional = (value: string): string | null => value.trim() || null;
    await this.run(async () => {
      try {
        await firstValueFrom(
          this.api.submitSuggestion({
            credential,
            topicId: topic.id,
            levelId: level.id,
            // The language on screen at the moment of sending (spec 3.9).
            language: this.i18n.language(),
            text: this.text().trim(),
            code: optional(this.code()),
            options: this.options().map((option): SuggestionOption => ({
              text: option.text.trim(),
              isCorrect: option.isCorrect,
            })),
            explanation: optional(this.explanation()),
            sourceUrl: optional(this.sourceUrl()),
            consent: this.consent(),
          }),
        );
        this.sentTo.set(email);
      } catch (error) {
        if (!(error instanceof ApiError)) {
          throw error;
        }
        if (error.unauthorized) {
          // As everywhere: the device signs out, and the page asks to sign in again; the form stays filled.
          this.auth.endSession();
          return;
        }
        if (error.code !== null && CREDENTIAL_REFUSED.has(error.code)) {
          this.auth.forgetCredential();
        }
        // A refusal is worded by what to fix, not by the general "the server refused the request".
        const refusal = suggestionRefusalKey(error.status, error.code);
        throw refusal === null
          ? error
          : new ApiError(translate(refusal), false, error.status, error.code);
      }
    });
  }

  private renderGoogleButton(host: HTMLElement, locale: string): void {
    this.google
      .renderButton(host, {
        locale,
        // Signed in, the button confirms the email of the suggestion rather than signs in.
        text: this.auth.user() === null ? 'signin_with' : 'continue_with',
        onCredential: (credential) => void this.onCredential(credential),
      })
      .then(
        () => this.googleUnavailable.set(false),
        () => this.googleUnavailable.set(true),
      );
  }

  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (error) {
      this.error.set(errorText(error));
    } finally {
      this.busy.set(false);
    }
  }
}

/** Empty, or an absolute `https://` address of at most 500 characters (spec 5.8). */
function validSourceUrl(value: string): boolean {
  if (value === '') {
    return true;
  }
  if (value.length > SUGGESTION_LIMITS.sourceUrlMax || !/^https:\/\//i.test(value)) {
    return false;
  }
  try {
    return new URL(value).hostname !== '';
  } catch {
    return false;
  }
}

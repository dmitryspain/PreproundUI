import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { errorText } from '../core/api.service';
import { AuthService } from '../core/auth.service';
import { GOOGLE_CLIENT_ID } from '../core/config';
import { DeviceTransferService } from '../core/device-transfer.service';
import { GOOGLE_SIGN_IN } from '../core/google-sign-in';
import { I18n } from '../core/i18n/i18n.service';
import { languageNameKey } from '../core/i18n/languages';
import { TPipe, TpPipe } from '../core/i18n/pipes';
import { translate } from '../core/i18n/translate';
import { OutboxStore } from '../core/outbox.store';
import { PrefsService } from '../core/prefs.service';
import {
  ACCENT_PRESETS,
  AUTO_THEME,
  DEFAULT_HUES,
  THEMES,
  ThemeChoice,
  accentNameKey,
} from '../core/themes';
import { ThemePreview } from '../shared/theme-preview/theme-preview';

/** An option of the theme picker: one of the themes or `auto`. */
interface ThemeOption {
  id: ThemeChoice;
  name: string;
  description: string;
}

/**
 * `/settings`: the language, the theme and the accent of the interface, kept on this device, and the account
 * (spec 3.8) in a build with Google sign-in.
 */
@Component({
  imports: [RouterLink, ThemePreview, TPipe, TpPipe],
  selector: 'app-settings',
  styleUrl: './settings.scss',
  templateUrl: './settings.html',
  host: { '(document:keydown.escape)': 'cancelPanels()' },
})
export class Settings {
  protected readonly prefs = inject(PrefsService);
  protected readonly i18n = inject(I18n);
  protected readonly auth = inject(AuthService);
  /** Moving the history of the device into the account (spec 3.5), offered after signing in here. */
  protected readonly transfer = inject(DeviceTransferService);
  private readonly google = inject(GOOGLE_SIGN_IN);
  private readonly outbox = inject(OutboxStore);
  private readonly injector = inject(Injector);

  /** An empty client id turns sign-in off: no account section, and Google is never contacted. */
  protected readonly accountEnabled = inject(GOOGLE_CLIENT_ID) !== '';
  /** A request of the account is running; its buttons wait. */
  protected readonly busy = signal(false);
  /** The text of the last failed account action; `null` when there is none. */
  protected readonly accountError = signal<string | null>(null);
  /** The script of Google did not load, so there is no button to sign in with. */
  protected readonly googleUnavailable = signal(false);
  /** The "delete the account?" panel is open. */
  protected readonly deleting = signal(false);
  /** Results not saved to the account yet, while the "sign out?" panel is open; 0 when it is closed. */
  protected readonly unsaved = signal(0);
  /** The device has a history or "already seen" to move, and no transfer is running. */
  protected readonly canTransfer = computed(() => {
    const { tests, seen } = this.transfer.device();
    return this.transfer.progress() === null && (tests > 0 || seen);
  });

  /** Exists only while signed out in a build with sign-in, so Google is asked for the button only then. */
  private readonly googleButton = viewChild<ElementRef<HTMLElement>>('googleButton');
  /** The safe answer of the "delete the account?" panel: it takes the focus when the panel opens (WAI-ARIA alertdialog). */
  private readonly cancelButton = viewChild<ElementRef<HTMLElement>>('cancelButton');
  private readonly deleteButton = viewChild<ElementRef<HTMLElement>>('deleteButton');
  private readonly signOutCancelButton = viewChild<ElementRef<HTMLElement>>('signOutCancelButton');
  private readonly signOutButton = viewChild<ElementRef<HTMLElement>>('signOutButton');
  private readonly transferLaterButton = viewChild<ElementRef<HTMLElement>>('transferLaterButton');
  private readonly transferButton = viewChild<ElementRef<HTMLElement>>('transferButton');

  /** Every language of the build, each named in its own language; empty with a single one (no switch then). */
  protected readonly languages =
    this.i18n.languages.length > 1
      ? this.i18n.languages.map((id) => ({ id, name: languageNameKey(id) }))
      : [];

  /** `translate()` reads the language signal, so the lists are rebuilt after a switch. */
  protected readonly themes = computed((): readonly ThemeOption[] => [
    ...THEMES.map((theme) => ({
      id: theme.id,
      name: theme.name,
      description: translate(theme.descriptionKey),
    })),
    {
      id: AUTO_THEME.id,
      name: translate(AUTO_THEME.nameKey),
      description: translate(AUTO_THEME.descriptionKey),
    },
  ]);
  protected readonly accents = computed(() =>
    ACCENT_PRESETS.map((preset) => ({ ...preset, name: translate(accentNameKey(preset.id)) })),
  );

  /** Without a picked accent the slider stands at the hue of the theme on screen. */
  protected readonly hue = computed(
    () => this.prefs.accent() ?? DEFAULT_HUES[this.prefs.resolvedTheme()],
  );

  constructor() {
    if (!this.accountEnabled) {
      return;
    }
    // Rendered again after a language switch, so the button speaks the language on screen.
    effect(() => {
      const host = this.googleButton()?.nativeElement;
      const locale = this.i18n.language();
      if (host) {
        untracked(() => this.renderGoogleButton(host, locale));
      }
    });
    // A session of an earlier visit may have ended on the server meanwhile; a 401 signs out here.
    if (untracked(this.auth.user) !== null) {
      void this.auth.check();
    }
    // The device may have got or lost data since the last visit; the count of the button reads it.
    this.transfer.refresh();
    // The question opens after signing in: its safe answer takes the focus (WAI-ARIA alertdialog).
    effect(() => {
      if (this.transfer.offered()) {
        afterNextRender(() => this.transferLaterButton()?.nativeElement.focus(), {
          injector: this.injector,
        });
      }
    });
  }

  /** "Not now" and Escape: the data stays here, and the focus goes to the button that moves it later. */
  protected transferLater(): void {
    if (!this.transfer.offered()) {
      return;
    }
    this.transfer.later();
    afterNextRender(() => this.transferButton()?.nativeElement.focus(), {
      injector: this.injector,
    });
  }

  /**
   * Results not saved to the account yet stay on this device after signing out, so the user is told first.
   * Without them, it signs out at once.
   */
  protected async signOut(): Promise<void> {
    const unsaved = this.outbox.list().length;
    if (unsaved > 0) {
      this.unsaved.set(unsaved);
      afterNextRender(() => this.signOutCancelButton()?.nativeElement.focus(), {
        injector: this.injector,
      });
      return;
    }
    await this.run(() => this.auth.signOut());
  }

  protected async confirmSignOut(): Promise<void> {
    this.unsaved.set(0);
    await this.run(() => this.auth.signOut());
  }

  /** "Cancel" and Escape: still signed in, and the focus goes back to the button. */
  protected cancelSignOut(): void {
    if (this.unsaved() === 0) {
      return;
    }
    this.unsaved.set(0);
    afterNextRender(() => this.signOutButton()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Escape closes whichever question is open. */
  protected cancelPanels(): void {
    this.cancelDelete();
    this.cancelSignOut();
    this.transferLater();
  }

  protected exportData(): Promise<void> {
    return this.run(() => this.auth.exportData());
  }

  protected requestDelete(): void {
    this.unsaved.set(0);
    this.deleting.set(true);
    afterNextRender(() => this.cancelButton()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async confirmDelete(): Promise<void> {
    this.deleting.set(false);
    await this.run(() => this.auth.deleteAccount());
  }

  /** "Cancel" and Escape: nothing is deleted, and the focus goes back to the button. */
  protected cancelDelete(): void {
    if (!this.deleting()) {
      return;
    }
    this.deleting.set(false);
    afterNextRender(() => this.deleteButton()?.nativeElement.focus(), { injector: this.injector });
  }

  /** The new theme grows out of the clicked card. */
  protected pickTheme(choice: ThemeChoice, event: MouseEvent): void {
    this.prefs.setTheme(choice, { x: event.clientX, y: event.clientY });
  }

  protected setHue(value: number): void {
    this.prefs.setAccent(value);
  }

  private renderGoogleButton(host: HTMLElement, locale: string): void {
    this.google
      .renderButton(host, { locale, onCredential: (credential) => void this.signIn(credential) })
      .then(
        () => this.googleUnavailable.set(false),
        () => this.googleUnavailable.set(true),
      );
  }

  private signIn(credential: string): Promise<void> {
    return this.run(() => this.auth.signIn(credential));
  }

  /** One account action at a time; its failure is shown under the account section. */
  private async run(action: () => Promise<void>): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.accountError.set(null);
    try {
      await action();
    } catch (error) {
      this.accountError.set(errorText(error));
    } finally {
      this.busy.set(false);
    }
  }
}

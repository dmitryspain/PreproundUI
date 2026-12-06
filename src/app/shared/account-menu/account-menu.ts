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
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink } from '@angular/router';
import { errorText } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { GOOGLE_CLIENT_ID } from '../../core/config';
import { DeviceTransferService } from '../../core/device-transfer.service';
import { GOOGLE_SIGN_IN } from '../../core/google-sign-in';
import { I18n } from '../../core/i18n/i18n.service';
import { TPipe, TpPipe } from '../../core/i18n/pipes';
import { OutboxStore } from '../../core/outbox.store';
import { SuggestAccess } from '../../core/suggest-access';

/**
 * Signing in and out from the header (spec 3.8). The button is the app's own and Google is asked for its button
 * only when the panel opens: a visitor who does not sign in never contacts Google.
 */
@Component({
  imports: [RouterLink, TPipe, TpPipe],
  selector: 'app-account-menu',
  styleUrl: './account-menu.scss',
  templateUrl: './account-menu.html',
  host: {
    '(document:keydown.escape)': 'dismiss()',
    '(document:click)': 'closeOutside($event)',
  },
})
export class AccountMenu {
  protected readonly auth = inject(AuthService);
  protected readonly suggest = inject(SuggestAccess);
  // Created with the header, so it hears a sign-in made outside /settings too.
  private readonly transfer = inject(DeviceTransferService);
  private readonly google = inject(GOOGLE_SIGN_IN);
  private readonly i18n = inject(I18n);
  private readonly outbox = inject(OutboxStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly enabled = inject(GOOGLE_CLIENT_ID) !== '';
  protected readonly open = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly googleUnavailable = signal(false);
  /** Results not saved to the account yet, while "sign out?" is asked; 0 when it is not. */
  protected readonly unsaved = signal(0);
  /** First letter of the name (or email); whole code points, so a name may start with any character. */
  protected readonly initial = computed(() => {
    const user = this.auth.user();
    return ([...(user?.name || user?.email || '')][0] ?? '').toUpperCase();
  });

  /** A photo that did not load gives way to the letter; another account's photo is tried anew. */
  protected readonly failedPicture = signal<string | null>(null);
  protected readonly picture = computed(() => {
    const url = this.auth.user()?.picture;
    return url && url !== this.failedPicture() ? url : null;
  });

  private readonly googleButton = viewChild<ElementRef<HTMLElement>>('googleButton');
  private readonly toggleButton = viewChild<ElementRef<HTMLElement>>('toggleButton');
  private readonly cancelButton = viewChild<ElementRef<HTMLElement>>('cancelButton');

  constructor() {
    effect(() => {
      const host = this.googleButton()?.nativeElement;
      const locale = this.i18n.language();
      if (host) {
        untracked(() => this.renderGoogleButton(host, locale));
      }
    });
    this.router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (event instanceof NavigationEnd) {
        this.close();
      }
    });
  }

  protected toggle(): void {
    if (this.open()) {
      this.close();
    } else {
      this.error.set(null);
      this.open.set(true);
    }
  }

  /** Escape: the focus goes back to the button that opened the panel. */
  protected dismiss(): void {
    if (this.open()) {
      this.close();
      this.toggleButton()?.nativeElement.focus();
    }
  }

  /** `composedPath`: the clicked element may already be gone from the panel by the time this runs. */
  protected closeOutside(event: Event): void {
    if (this.open() && !event.composedPath().includes(this.host.nativeElement)) {
      this.close();
    }
  }

  /** Unsaved results stay on this device after signing out, so the user is told first. */
  protected async signOut(): Promise<void> {
    const unsaved = this.outbox.list().length;
    if (unsaved > 0 && this.unsaved() === 0) {
      this.unsaved.set(unsaved);
      afterNextRender(() => this.cancelButton()?.nativeElement.focus(), {
        injector: this.injector,
      });
      return;
    }
    await this.run(async () => {
      await this.auth.signOut();
      this.close();
    });
  }

  protected close(): void {
    this.open.set(false);
    this.unsaved.set(0);
  }

  private async signIn(credential: string): Promise<void> {
    await this.run(async () => {
      await this.auth.signIn(credential);
      this.close();
      // The "move this device's history?" question is asked on /settings.
      if (this.transfer.offered()) {
        await this.router.navigateByUrl('/settings');
      }
    });
  }

  private renderGoogleButton(host: HTMLElement, locale: string): void {
    this.google
      .renderButton(host, { locale, onCredential: (credential) => void this.signIn(credential) })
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

import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AccountHistoryService } from './core/account-history.service';
import { THEORY_ENABLED } from './core/config';
import { TPipe } from './core/i18n/pipes';
import { keepApiAwake } from './core/keep-alive';
import { PrefsService } from './core/prefs.service';
import { SuggestAccess } from './core/suggest-access';
import { TestSessionService } from './core/test-session.service';
import { AccountMenu } from './shared/account-menu/account-menu';
import { LanguageSwitch } from './shared/language-switch/language-switch';

@Component({
  imports: [RouterOutlet, RouterLink, RouterLinkActive, TPipe, AccountMenu, LanguageSwitch],
  selector: 'app-root',
  styleUrl: './app.scss',
  templateUrl: './app.html',
})
export class App {
  protected readonly sessions = inject(TestSessionService);
  protected readonly suggest = inject(SuggestAccess);
  protected readonly theoryEnabled = inject(THEORY_ENABLED);

  constructor() {
    // Created with the shell, so the chosen theme, accent and language apply on every route, not only on /settings.
    inject(PrefsService);
    keepApiAwake();
    // Sends the results still waiting for the account at start, after signing in and when the tab is shown again.
    inject(AccountHistoryService);
  }
}

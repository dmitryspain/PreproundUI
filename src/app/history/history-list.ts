import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { Subject, of, startWith, switchMap } from 'rxjs';
import { AccountHistoryService, AccountListLoad } from '../core/account-history.service';
import { errorText } from '../core/api.service';
import { AuthStore } from '../core/auth.store';
import { CatalogService } from '../core/catalog.service';
import { formatDateTime } from '../core/format';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { HistorySummary } from '../core/models';
import { SeenStore } from '../core/seen.store';

/** One row of the list, ready for the screen. */
interface HistoryRow {
  id: number;
  date: string;
  topics: string;
  percent: number;
}

/**
 * `/history`: finished tests kept on this device, newest first (spec 3.5). Signed in, the tests of the account
 * (spec 5.6) together with the ones still waiting to reach it; the device's own history then stays out of sight.
 */
@Component({
  imports: [RouterLink, TPipe],
  selector: 'app-history-list',
  styleUrl: './history-list.scss',
  templateUrl: './history-list.html',
  host: { '(document:keydown.escape)': 'cancelClear()' },
})
export class HistoryList {
  private readonly history = inject(HistoryStore);
  private readonly seen = inject(SeenStore);
  private readonly accountHistory = inject(AccountHistoryService);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);
  private readonly authStore = inject(AuthStore);

  protected readonly signedIn = computed(() => this.authStore.session() !== null);

  /** Bumped by clearing the history of the device, so the list is read again. */
  private readonly localVersion = signal(0);
  /** Read again after a sign-out too, which moves the results still waiting for the account here. */
  private readonly local = computed(() => {
    this.signedIn();
    this.localVersion();
    return this.history.list();
  });

  /** The history of the account as it loads; `null` while signed out or before the first answer. */
  private readonly accountLoad = signal<AccountListLoad | null>(null);
  /** "Try again" after a failed load. */
  private readonly reloads = new Subject<void>();

  /** Until the account answers, the results still waiting for it are all there is to show. */
  private readonly entries = computed((): HistorySummary[] => {
    if (!this.signedIn()) {
      return this.local();
    }
    const load = this.accountLoad();
    return load?.kind === 'loaded' ? load.entries : untracked(() => this.accountHistory.pending());
  });

  /** The list is final: kept on the device, or the account has answered. */
  protected readonly ready = computed(
    () => !this.signedIn() || this.accountLoad()?.kind === 'loaded',
  );
  /** The API takes longer than `SLOW_CATALOG_HINT_MS` to answer (it wakes up, ADR 005). */
  protected readonly slow = computed(() => this.accountLoad()?.kind === 'slow');
  /** Why the history of the account could not be loaded; `null` when nothing failed. */
  protected readonly failure = computed(() => {
    const load = this.accountLoad();
    return load?.kind === 'failed' ? load.message : null;
  });

  /** The "clear the history?" panel is open. */
  protected readonly clearing = signal(false);
  /** `DELETE /api/me/results` is running. */
  protected readonly busy = signal(false);
  /** Why clearing the history of the account failed; `null` when it did not. */
  protected readonly clearError = signal<string | null>(null);

  /** The safe answer of the "clear the history?" panel: it takes the focus when the panel opens (WAI-ARIA alertdialog). */
  private readonly cancelButton = viewChild<ElementRef<HTMLElement>>('cancelButton');
  private readonly clearButton = viewChild<ElementRef<HTMLElement>>('clearButton');

  /**
   * Entries keep only ids, so topic titles come from the catalog in the language on screen;
   * an id the catalog does not know (yet, or any more) shows as it is.
   */
  protected readonly rows = computed((): HistoryRow[] => {
    const language = this.i18n.language();
    const fields = this.catalogs.catalog()?.fields ?? [];
    return this.entries().map((entry) => {
      const field = fields.find((candidate) => candidate.id === entry.setup.fieldId);
      const titles = new Map(field?.topics.map((topic) => [topic.id, topic.title]) ?? []);
      const finishedAt = Date.parse(entry.finishedAt);
      return {
        id: entry.id,
        date: formatDateTime(Number.isNaN(finishedAt) ? entry.id : finishedAt, language),
        topics: entry.setup.topics
          .map((topic) => titles.get(topic.topicId) ?? topic.topicId)
          .join(', '),
        percent: entry.percent,
      };
    });
  });

  constructor() {
    // Only for the topic titles: the list itself shows without the API.
    this.catalogs.use();

    toObservable(this.signedIn)
      .pipe(
        switchMap((signedIn) =>
          signedIn
            ? this.reloads.pipe(
                startWith(undefined),
                switchMap(() =>
                  this.accountHistory.loadList().pipe(startWith<AccountListLoad | null>(null)),
                ),
              )
            : of(null),
        ),
        takeUntilDestroyed(),
      )
      .subscribe((load) => this.accountLoad.set(load));
  }

  protected reload(): void {
    this.reloads.next();
  }

  protected requestClear(): void {
    this.clearError.set(null);
    this.clearing.set(true);
    afterNextRender(() => this.cancelButton()?.nativeElement.focus(), { injector: this.injector });
  }

  /**
   * Results and "already seen" go together (spec 3.5); the theme, accent and language stay. Signed in, they go
   * from the account, and the device's own history stays.
   */
  protected async confirmClear(): Promise<void> {
    if (!this.signedIn()) {
      this.history.clear();
      this.seen.clear();
      this.localVersion.update((version) => version + 1);
      this.clearing.set(false);
      return;
    }
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    this.clearError.set(null);
    try {
      await this.accountHistory.clear();
      this.accountLoad.set({ kind: 'loaded', entries: [] });
      this.clearing.set(false);
    } catch (error) {
      this.clearError.set(errorText(error));
    } finally {
      this.busy.set(false);
    }
  }

  /** "Cancel" and Escape: nothing is deleted, and the focus goes back to the button. */
  protected cancelClear(): void {
    if (!this.clearing()) {
      return;
    }
    this.clearing.set(false);
    afterNextRender(() => this.clearButton()?.nativeElement.focus(), { injector: this.injector });
  }
}

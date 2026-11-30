import { Component, computed, effect, inject, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, map, merge, of, startWith, switchMap } from 'rxjs';
import { AccountEntryLoad, AccountHistoryService } from '../core/account-history.service';
import { AuthStore } from '../core/auth.store';
import { CatalogService } from '../core/catalog.service';
import { formatDateTime } from '../core/format';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { HistoryEntry } from '../core/models';
import { ResultView, ResultViewModel } from '../result/result-view';

/** The id of `/history/:id` as the store keeps it; anything else matches no entry. */
export function historyId(param: string | null): number {
  return param === null ? Number.NaN : Number(param);
}

/**
 * `/history/:id`: a finished test from the history (spec 3.5). The route opens only for a kept entry.
 * History keeps no question texts, so there is no review. Signed in, the entry comes from the account (spec 5.6)
 * or from the results still waiting for it.
 */
@Component({
  imports: [ResultView, RouterLink, TPipe],
  selector: 'app-history-result',
  styleUrl: './history-result.scss',
  templateUrl: './history-result.html',
})
export class HistoryResult {
  private readonly history = inject(HistoryStore);
  private readonly accountHistory = inject(AccountHistoryService);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => historyId(params.get('id')))),
    { requireSync: true },
  );
  private readonly authStore = inject(AuthStore);
  protected readonly signedIn = computed(() => this.authStore.session() !== null);
  /** "Try again" after a failed request. */
  private readonly retries = new Subject<void>();

  /** The entry of the account as it loads; `null` while signed out or before the first answer. */
  private readonly accountLoad = toSignal(
    toObservable(computed(() => ({ id: this.id(), signedIn: this.signedIn() }))).pipe(
      switchMap(({ id, signedIn }) =>
        signedIn
          ? merge(of(false), this.retries.pipe(map(() => true))).pipe(
              switchMap((fresh) =>
                this.accountHistory.loadEntry(id, fresh).pipe(startWith<AccountEntryLoad | null>(null)),
              ),
            )
          : of(null),
      ),
    ),
    { initialValue: null },
  );

  private readonly entry = computed((): HistoryEntry | null => {
    if (!this.signedIn()) {
      return this.history.find(this.id());
    }
    const load = this.accountLoad();
    return load?.kind === 'found' ? load.entry : null;
  });

  /** The API takes longer than `SLOW_CATALOG_HINT_MS` to answer (it wakes up, ADR 005). */
  protected readonly slow = computed(() => this.accountLoad()?.kind === 'slow');
  /** Why the entry of the account could not be loaded; `null` when nothing failed. */
  protected readonly failure = computed(() => {
    const load = this.accountLoad();
    return load?.kind === 'failed' ? load.message : null;
  });

  protected readonly date = computed(() => {
    const entry = this.entry();
    if (!entry) {
      return '';
    }
    const finishedAt = Date.parse(entry.finishedAt);
    return formatDateTime(Number.isNaN(finishedAt) ? entry.id : finishedAt, this.i18n.language());
  });

  /** Topic titles from the catalog in the language on screen; an unknown id shows as it is. */
  protected readonly view = computed((): ResultViewModel | null => {
    const entry = this.entry();
    if (!entry) {
      return null;
    }
    const field = this.catalogs
      .catalog()
      ?.fields.find((candidate) => candidate.id === entry.setup.fieldId);
    const titles = new Map(field?.topics.map((topic) => [topic.id, topic.title]) ?? []);
    return {
      score: { correct: entry.correct, total: entry.total, percent: entry.percent },
      elapsedMs: entry.elapsedMs,
      topics: entry.topics.map((topic) => ({
        ...topic,
        title: titles.get(topic.topicId) ?? topic.topicId,
      })),
      review: null,
    };
  });

  constructor() {
    // Only for the topic titles: the result itself shows without the API.
    this.catalogs.use();
    // The guard lets a slow request through, so its "no such entry" may come only here.
    effect(() => {
      if (this.accountLoad()?.kind === 'missing') {
        untracked(() => void this.router.navigate(['/history'], { replaceUrl: true }));
      }
    });
  }

  protected retry(): void {
    this.retries.next();
  }
}

import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { CatalogService } from '../core/catalog.service';
import { formatDateTime } from '../core/format';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { ResultView, ResultViewModel } from '../result/result-view';

/** The id of `/history/:id` as the store keeps it; anything else matches no entry. */
export function historyId(param: string | null): number {
  return param === null ? Number.NaN : Number(param);
}

/**
 * `/history/:id`: a finished test from the history (spec 3.5). The route opens only for a kept entry.
 * History keeps no question texts, so there is no review.
 */
@Component({
  imports: [ResultView, RouterLink, TPipe],
  selector: 'app-history-result',
  styleUrl: './history-result.scss',
  templateUrl: './history-result.html',
})
export class HistoryResult {
  private readonly history = inject(HistoryStore);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => historyId(params.get('id')))),
    { requireSync: true },
  );
  private readonly entry = computed(() => this.history.find(this.id()));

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
  }
}

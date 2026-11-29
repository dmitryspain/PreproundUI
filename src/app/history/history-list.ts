import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from '../core/catalog.service';
import { formatDateTime } from '../core/format';
import { HistoryStore } from '../core/history.store';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe } from '../core/i18n/pipes';
import { SeenStore } from '../core/seen.store';

/** One row of the list, ready for the screen. */
interface HistoryRow {
  id: number;
  date: string;
  topics: string;
  percent: number;
}

/** `/history`: finished tests kept on this device, newest first (spec 3.5). */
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
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);
  private readonly injector = inject(Injector);

  private readonly entries = signal(this.history.list());
  /** The "clear the history?" panel is open. */
  protected readonly clearing = signal(false);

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
  }

  protected requestClear(): void {
    this.clearing.set(true);
    afterNextRender(() => this.cancelButton()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Results and "already seen" go together (spec 3.5); the theme, accent and language stay. */
  protected confirmClear(): void {
    this.history.clear();
    this.seen.clear();
    this.entries.set([]);
    this.clearing.set(false);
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

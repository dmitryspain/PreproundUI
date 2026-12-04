import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, map, skip } from 'rxjs';
import { errorText } from '../core/api.service';
import { CatalogService } from '../core/catalog.service';
import { SECONDS_PER_QUESTION } from '../core/config';
import {
  DEFAULT_QUESTIONS,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
  availableCount,
  distribute,
  distributedCount,
  isActive,
  maxFor,
  validate,
} from '../core/distribution';
import { RichPipe, TPipe, TpPipe } from '../core/i18n/pipes';
import { Catalog, Level, TestSetup, Topic } from '../core/models';
import { TestSessionService } from '../core/test-session.service';

/** A topic picked for the test; `max` follows the selected levels, 0 makes the topic inactive. */
interface TopicRow {
  topic: Topic;
  max: number;
  count: number;
}

/** Router navigation state of `/setup`: "Нові налаштування" on `/result` puts the settings of the test just finished. */
export interface SetupState {
  prefill?: TestSetup;
}

/**
 * `/setup`: the user builds a test from the catalog (spec 3.1); `?stack=<id>` comes from the start page's table,
 * the settings of the previous test from "Нові налаштування" (spec 3.4).
 */
@Component({
  imports: [TPipe, TpPipe, RichPipe, RouterLink],
  selector: 'app-setup',
  styleUrl: './setup.scss',
  templateUrl: './setup.html',
})
export class Setup {
  private readonly catalogs = inject(CatalogService);
  private readonly session = inject(TestSessionService);
  private readonly router = inject(Router);

  private readonly route = inject(ActivatedRoute);

  /**
   * The stack of `?stack=`, put into the form by the first catalog, or by the catalog once it comes when the
   * parameter changes on this page later; `null` once applied.
   */
  private pendingStackId = this.route.snapshot.queryParamMap.get('stack');
  /** The settings of the previous test, put into the form by the first catalog after the stack; taken once. */
  private pendingPrefill = prefillOf(this.router);

  protected readonly minQuestions = MIN_QUESTIONS;
  protected readonly maxQuestions = MAX_QUESTIONS;

  /** `null` while loading and after a failed load (then `loadError` is set). */
  protected readonly catalog = this.catalogs.catalog;
  protected readonly loadError = this.catalogs.error;
  /** The catalog takes longer than `SLOW_CATALOG_HINT_MS`; shown only while it still loads. */
  protected readonly slowCatalog = this.catalogs.slow;
  /**
   * A catalog request has no answer yet. After a language switch the previous catalog stays on screen
   * meanwhile, but no test starts from it: its titles would be in the other language. So the wait is shown
   * by "Почати", with the cold start hint as on the first load.
   */
  protected readonly catalogLoading = this.catalogs.loading;

  protected readonly fieldId = signal<string | null>(null);
  protected readonly directionId = signal<string | null>(null);
  protected readonly stackId = signal<string | null>(null);
  /** In scale order, never empty once a field is selected. */
  protected readonly levelIds = signal<string[]>([]);
  protected readonly total = signal(DEFAULT_QUESTIONS);
  protected readonly rows = signal<TopicRow[]>([]);
  protected readonly timerEnabled = signal(true);

  protected readonly addingTopic = signal(false);
  protected readonly query = signal('');

  protected readonly starting = signal(false);
  protected readonly startError = signal<string | null>(null);

  protected readonly field = computed(
    () => this.catalog()?.fields.find((field) => field.id === this.fieldId()) ?? null,
  );
  protected readonly levels = computed(() => byRank(this.field()?.levels ?? []));
  protected readonly selectedLevels = computed(() => new Set(this.levelIds()));
  protected readonly direction = computed(
    () => this.field()?.directions.find((direction) => direction.id === this.directionId()) ?? null,
  );

  /** Field topics not picked yet, in the server's order: the search only filters them, never re-sorts. */
  protected readonly candidates = computed(() => {
    const picked = new Set(this.rows().map((row) => row.topic.id));
    const query = this.query().trim().toLocaleLowerCase();
    return (this.field()?.topics ?? []).filter(
      (topic) => !picked.has(topic.id) && topic.title.toLocaleLowerCase().includes(query),
    );
  });

  protected readonly distributed = computed(() => distributedCount(this.rows()));
  /** Width of the `setup.distributed` bar ("Distributed X of Y"), in percent; never past the end. */
  protected readonly distributedShare = computed(() => {
    const total = this.total();
    return total > 0 ? Math.min(100, (this.distributed() * 100) / total) : 0;
  });
  /** Colour of that bar: the split still short of the total, equal to it, or past it. */
  protected readonly distribution = computed(() => {
    const distributed = this.distributed();
    const total = this.total();
    return distributed === total ? 'full' : distributed > total ? 'over' : 'under';
  });
  protected readonly available = computed(() => availableCount(this.rows()));
  protected readonly totalInRange = computed(() => {
    const total = this.total();
    return Number.isInteger(total) && total >= MIN_QUESTIONS && total <= MAX_QUESTIONS;
  });
  protected readonly timerMinutes = computed(() =>
    Math.ceil((this.total() * SECONDS_PER_QUESTION) / 60),
  );

  protected readonly setup = computed((): TestSetup | null => {
    const field = this.field();
    if (!field) {
      return null;
    }
    return {
      fieldId: field.id,
      levelIds: this.levelIds(),
      total: this.total(),
      topics: this.rows().map((row) => ({ topicId: row.topic.id, max: row.max, count: row.count })),
      timerEnabled: this.timerEnabled(),
    };
  });

  protected readonly canStart = computed(() => {
    const setup = this.setup();
    return setup !== null && validate(setup) && !this.starting() && !this.catalogLoading();
  });

  constructor() {
    // The catalog in the language on screen (spec 3.7), requested together with the page.
    this.catalogs.use();

    // Every catalog that comes, kept or loaded, in whatever language: the form follows it by id.
    effect(() => {
      const catalog = this.catalog();
      if (catalog) {
        untracked(() => {
          this.applyCatalog(catalog);
          this.applyStackParam(catalog);
          this.applyPrefill(catalog);
        });
      }
    });

    // Back/Forward between two `/setup?stack=…` keeps this page: a new stack replaces the topics, as in the select.
    // The first value is the snapshot, already pending; a dropped parameter leaves the form as it is.
    this.route.queryParamMap
      .pipe(
        map((params) => params.get('stack')),
        distinctUntilChanged(),
        skip(1),
        takeUntilDestroyed(),
      )
      .subscribe((stackId) => {
        if (!stackId) {
          return;
        }
        this.pendingStackId = stackId;
        const catalog = this.catalog();
        if (catalog) {
          this.applyStackParam(catalog);
        }
      });
  }

  /** Levels, topics and stack belong to the field, so switching it starts the setup over. */
  protected selectField(fieldId: string): void {
    const field = this.catalog()?.fields.find((candidate) => candidate.id === fieldId);
    if (!field) {
      return;
    }
    this.fieldId.set(field.id);
    this.directionId.set(null);
    this.stackId.set(null);
    this.levelIds.set(byRank(field.levels).map((level) => level.id));
    this.rows.set([]);
    this.query.set('');
  }

  protected selectDirection(directionId: string): void {
    this.directionId.set(directionId || null);
    this.stackId.set(null);
  }

  /** A stack only suggests topics: picking it replaces the list with its topics, in the stack's order. */
  protected selectStack(stackId: string): void {
    const stack = this.direction()?.stacks.find((candidate) => candidate.id === stackId);
    this.stackId.set(stack?.id ?? null);
    if (!stack) {
      return;
    }
    const topics = new Map((this.field()?.topics ?? []).map((topic) => [topic.id, topic]));
    this.setTopics(
      stack.topicIds.map((id) => topics.get(id)).filter((topic): topic is Topic => !!topic),
    );
  }

  protected addTopic(topic: Topic): void {
    this.setTopics([...this.rows().map((row) => row.topic), topic]);
  }

  protected removeTopic(topicId: string): void {
    this.setTopics(
      this.rows()
        .filter((row) => row.topic.id !== topicId)
        .map((row) => row.topic),
    );
  }

  /** At least one level stays selected: the last checked box is disabled, and this guard backs it up. */
  protected toggleLevel(levelId: string, box: HTMLInputElement): void {
    const selected = new Set(this.levelIds());
    if (box.checked) {
      selected.add(levelId);
    } else {
      selected.delete(levelId);
    }
    if (selected.size === 0) {
      box.checked = true;
      return;
    }

    const levelIds = this.levels()
      .filter((level) => selected.has(level.id))
      .map((level) => level.id);
    this.levelIds.set(levelIds);

    // Values above the new maximum drop to it (spec 3.1, item 5), so a topic left without questions gets 0.
    const before = this.rows();
    const after = before.map((row) => {
      const max = maxFor(row.topic, levelIds);
      return { ...row, max, count: Math.min(row.count, max) };
    });
    this.rows.set(after);
    const lowered = this.fitTotal();

    // A topic that just got questions joins the distribution, as if it had been added; so it is split again
    // when the total dropped.
    if (lowered || after.some((row, index) => isActive(row) && !isActive(before[index]))) {
      this.redistribute();
    }
  }

  protected setTotal(value: number): void {
    this.total.set(Number.isFinite(value) ? value : 0);
    this.redistribute();
  }

  protected setCount(topicId: string, value: number): void {
    const count = Number.isFinite(value) ? value : 0;
    this.rows.update((rows) =>
      rows.map((row) => (row.topic.id === topicId ? { ...row, count } : row)),
    );
  }

  protected toggleAddingTopic(): void {
    this.addingTopic.update((open) => !open);
    this.query.set('');
  }

  protected async start(): Promise<void> {
    const setup = this.setup();
    const field = this.field();
    // Checked before anything is awaited, so a double click sends a single request.
    if (this.starting() || this.catalogLoading() || !setup || !field || !validate(setup)) {
      return;
    }

    this.starting.set(true);
    this.startError.set(null);
    try {
      await this.session.start(setup, field, this.stackId());
      await this.router.navigate(['/test']);
    } catch (error) {
      this.startError.set(errorText(error));
    } finally {
      this.starting.set(false);
    }
  }

  /**
   * The stack of `?stack=` with its direction, by the same steps as the selects; its field first if it is not
   * the selected one. An unknown id leaves the form as it is.
   */
  private applyStackParam(catalog: Catalog): void {
    const stackId = this.pendingStackId;
    this.pendingStackId = null;
    if (!stackId) {
      return;
    }
    for (const field of catalog.fields) {
      const direction = field.directions.find((candidate) =>
        candidate.stacks.some((stack) => stack.id === stackId),
      );
      if (direction) {
        if (field.id !== this.fieldId()) {
          this.selectField(field.id);
        }
        this.selectDirection(direction.id);
        this.selectStack(stackId);
        return;
      }
    }
  }

  /**
   * The settings of the previous test against the catalog as it is now, in the language on screen: its levels,
   * topics in their order, counts, total and timer, when it was a test of the selected field. As after a language
   * switch, counts above the maxima drop to them, a topic without questions turns inactive, the total drops
   * by spec 3.1, item 4, and a topic the catalog no longer has is skipped.
   */
  private applyPrefill(catalog: Catalog): void {
    const prefill = this.pendingPrefill;
    this.pendingPrefill = null;
    const field = catalog.fields.find((candidate) => candidate.id === this.fieldId());
    if (!prefill || !field || prefill.fieldId !== field.id) {
      return;
    }

    const wanted = new Set(prefill.levelIds);
    const kept = byRank(field.levels)
      .map((level) => level.id)
      .filter((id) => wanted.has(id));
    const levelIds = kept.length > 0 ? kept : this.levelIds();
    this.levelIds.set(levelIds);

    const topics = new Map(field.topics.map((topic) => [topic.id, topic]));
    const before = prefill.topics.filter((share) => topics.has(share.topicId));
    const after = before.map((share) => {
      const topic = topics.get(share.topicId)!;
      const max = maxFor(topic, levelIds);
      return { topic, max, count: Math.min(share.count, max) };
    });
    this.rows.set(after);
    this.total.set(prefill.total);
    this.timerEnabled.set(prefill.timerEnabled);
    const lowered = this.fitTotal();

    // The same rule as in `applyCatalog`.
    if (
      lowered ||
      after.length < prefill.topics.length ||
      after.some((row, index) => isActive(row) && !isActive(before[index]))
    ) {
      this.redistribute();
    }
  }

  /**
   * The first catalog, or one without the selected field, starts the setup on the field of the pending prefill
   * when the catalog has it, otherwise on its first field. Any other is the same catalog in another language
   * (spec 3.7): the choice is kept by id, only titles and maxima change.
   */
  private applyCatalog(catalog: Catalog): void {
    const field = catalog.fields.find((candidate) => candidate.id === this.fieldId());
    if (!field) {
      // With a single field its step is hidden, so it has to be selected for the user.
      const prefillFieldId = this.pendingPrefill?.fieldId;
      const first =
        catalog.fields.find((candidate) => candidate.id === prefillFieldId) ?? catalog.fields[0];
      if (first) {
        this.selectField(first.id);
      }
      return;
    }

    const direction = field.directions.find((candidate) => candidate.id === this.directionId());
    this.directionId.set(direction?.id ?? null);
    this.stackId.set(direction?.stacks.find((stack) => stack.id === this.stackId())?.id ?? null);

    const scale = byRank(field.levels).map((level) => level.id);
    const selected = this.selectedLevels();
    const kept = scale.filter((id) => selected.has(id));
    const levelIds = kept.length > 0 ? kept : scale;
    this.levelIds.set(levelIds);

    // Values above the new maximum drop to it (spec 3.1, item 5), so a topic without questions
    // in this language gets 0 and turns inactive.
    const topics = new Map(field.topics.map((topic) => [topic.id, topic]));
    const rows = this.rows();
    const before = rows.filter((row) => topics.has(row.topic.id));
    const after = before.map((row) => {
      const topic = topics.get(row.topic.id)!;
      const max = maxFor(topic, levelIds);
      return { topic, max, count: Math.min(row.count, max) };
    });
    this.rows.set(after);
    const lowered = this.fitTotal();

    // As after a level change: a topic that just got questions joins the distribution, as if it had been added,
    // and so does a set of topics that lost one or a total that dropped.
    if (
      lowered ||
      after.length < rows.length ||
      after.some((row, index) => isActive(row) && !isActive(before[index]))
    ) {
      this.redistribute();
    }
  }

  /** The set of topics changed: they are split evenly again (spec 3.1, item 5). */
  private setTopics(topics: Topic[]): void {
    const levelIds = this.levelIds();
    this.rows.set(topics.map((topic) => ({ topic, max: maxFor(topic, levelIds), count: 0 })));
    this.fitTotal();
    this.redistribute();
  }

  /**
   * After topics, levels or the catalog's language changed: a total above all the questions of the active topics
   * drops to them (spec 3.1, item 4). It is never raised back, and stays as it is with no active topic. A total
   * typed by hand is not cut here, so the "add topics or levels" hint shows. Returns whether it dropped.
   */
  private fitTotal(): boolean {
    const available = availableCount(this.rows());
    if (available > 0 && available < this.total()) {
      this.total.set(available);
      return true;
    }
    return false;
  }

  private redistribute(): void {
    this.rows.update((rows) => {
      const counts = distribute(this.total(), rows);
      return rows.map((row, index) => ({ ...row, count: counts[index] }));
    });
  }
}

/**
 * `prefill` of the navigation that opens the page. The first navigation of the app is a page load: the browser
 * keeps the history state over a reload, but the test it came from is gone by then, so only `?stack=` applies.
 */
function prefillOf(router: Router): TestSetup | null {
  const navigation = router.currentNavigation();
  if (!navigation?.previousNavigation) {
    return null;
  }
  const prefill = (navigation.extras.state as SetupState | undefined)?.prefill;
  return prefill && Array.isArray(prefill.levelIds) && Array.isArray(prefill.topics)
    ? prefill
    : null;
}

function byRank(levels: readonly Level[]): Level[] {
  return [...levels].sort((a, b) => a.rank - b.rank);
}

import {
  Component,
  DOCUMENT,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Location } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { catchError, map, of, startWith, switchMap } from 'rxjs';
import { ApiService, errorText, isTheoryNotFound } from '../core/api.service';
import { CatalogService } from '../core/catalog.service';
import { I18n } from '../core/i18n/i18n.service';
import { TPipe, TpPipe } from '../core/i18n/pipes';
import { Level, TheoryArticle, TheorySection } from '../core/models';
import { TheoryService } from '../core/theory.service';
import { ContentTextPipe } from '../shared/content-text.pipe';
import { sourceLinks } from '../shared/source-links/source-links';

/** What the article request brought. */
type ArticleLoad =
  | { kind: 'loading' }
  | { kind: 'loaded'; article: TheoryArticle }
  | { kind: 'missing' }
  | { kind: 'failed'; message: string };

/**
 * `/theory/:id` (spec 3.11): one article in the language on screen, its sections from the lowest level to the
 * highest, with a filter "up to level" that is not kept. A language switch loads the article again.
 */
@Component({
  imports: [RouterLink, TPipe, TpPipe, ContentTextPipe],
  selector: 'app-theory-article',
  styleUrl: './theory-article.scss',
  templateUrl: './theory-article.html',
})
export class TheoryArticlePage {
  private readonly api = inject(ApiService);
  private readonly theory = inject(TheoryService);
  private readonly catalogs = inject(CatalogService);
  private readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly document = inject(DOCUMENT);
  private readonly injector = inject(Injector);

  private readonly id = toSignal(
    this.route.paramMap.pipe(map((params) => params.get('id') ?? '')),
    {
      initialValue: '',
    },
  );
  /** Bumped by "try again". */
  private readonly attempt = signal(0);

  /** Each id, language or attempt sends a new request; the answer to the previous one is dropped. */
  protected readonly load = toSignal(
    toObservable(
      computed(() => ({ id: this.id(), language: this.i18n.language(), attempt: this.attempt() })),
    ).pipe(
      switchMap(({ id }) =>
        this.api.theoryArticle(id).pipe(
          map((article): ArticleLoad => ({ kind: 'loaded', article })),
          catchError((error: unknown) =>
            of<ArticleLoad>(
              isTheoryNotFound(error)
                ? { kind: 'missing' }
                : { kind: 'failed', message: errorText(error) },
            ),
          ),
          startWith<ArticleLoad>({ kind: 'loading' }),
        ),
      ),
    ),
    { initialValue: { kind: 'loading' } as ArticleLoad },
  );

  protected readonly article = computed(() => {
    const load = this.load();
    return load.kind === 'loaded' ? load.article : null;
  });

  protected readonly failure = computed(() => {
    const load = this.load();
    return load.kind === 'failed' ? load.message : '';
  });

  /** The scale of the article's field; empty until the catalog is there. */
  protected readonly levels = computed((): Level[] => {
    const fieldId = this.article()?.fieldId;
    return this.catalogs.catalog()?.fields.find((field) => field.id === fieldId)?.levels ?? [];
  });

  /** "Up to level": `null` shows every section. */
  protected readonly upTo = signal<string | null>(null);

  protected readonly sections = computed((): TheorySection[] => {
    const sections = this.article()?.sections ?? [];
    const upTo = this.upTo();
    if (upTo === null) {
      return sections;
    }
    const levels = this.levels();
    const limit = levels.find((level) => level.id === upTo)?.rank ?? Number.POSITIVE_INFINITY;
    // A level the scale does not know counts as above any limit.
    const rank = (id: string) =>
      levels.find((level) => level.id === id)?.rank ?? Number.POSITIVE_INFINITY;
    return sections.filter((section) => rank(section.levelId) <= limit);
  });

  protected readonly hidden = computed(
    () => (this.article()?.sections.length ?? 0) - this.sections().length,
  );

  protected readonly updated = computed(() => {
    const article = this.article();
    return article === null
      ? ''
      : new Intl.DateTimeFormat(this.i18n.language(), {
          dateStyle: 'long',
          timeZone: 'UTC',
        }).format(new Date(article.updatedAt));
  });

  protected readonly sources = computed(() => sourceLinks(this.article()?.sources ?? []));

  /** The topic's other articles from the list, in its order. */
  protected readonly others = computed(() => {
    const article = this.article();
    return article === null
      ? []
      : (this.theory.articles() ?? []).filter(
          (other) =>
            other.fieldId === article.fieldId &&
            other.topicId === article.topicId &&
            other.id !== article.id,
        );
  });

  /** The anchor the page was opened with; scrolled to once, when its article first shows. */
  private pendingFragment = this.route.snapshot.fragment;

  constructor() {
    this.theory.use();
    this.catalogs.use();

    effect(() => {
      if (this.article() === null || this.pendingFragment === null) {
        return;
      }
      const fragment = this.pendingFragment;
      this.pendingFragment = null;
      afterNextRender(() => untracked(() => this.scrollTo(fragment)), { injector: this.injector });
    });
  }

  protected levelTitle(id: string): string {
    return this.levels().find((level) => level.id === id)?.title ?? id;
  }

  /** The address of a section, for copying the link; a click is handled by {@link goTo}. */
  protected sectionHref(sectionId: string): string {
    return this.location.prepareExternalUrl(
      `/theory/${encodeURIComponent(this.id())}#${sectionId}`,
    );
  }

  /**
   * Scrolls to the section and puts its anchor in the address without a navigation: the router would scroll the
   * page back to the top (`scrollPositionRestoration: 'top'`).
   */
  protected goTo(event: Event, sectionId: string): void {
    event.preventDefault();
    this.location.replaceState(`/theory/${encodeURIComponent(this.id())}#${sectionId}`);
    this.scrollTo(sectionId);
  }

  protected retry(): void {
    this.attempt.update((attempt) => attempt + 1);
  }

  private scrollTo(sectionId: string): void {
    const target = this.document.getElementById(sectionId);
    // jsdom has no scrollIntoView.
    if (target !== null && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView();
    }
  }
}

import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CatalogService } from '../core/catalog.service';
import { TPipe } from '../core/i18n/pipes';
import { TheoryArticleSummary, Topic } from '../core/models';
import { TheoryService } from '../core/theory.service';

/** An article of the list, ready for the screen. */
export interface TheoryListItem {
  id: string;
  title: string;
  summary: string;
  minutes: number;
  /** Titles of its levels in scale order. */
  levels: string;
}

/** A topic with its articles, in the server's order. */
export interface TheoryTopicGroup {
  topic: Topic;
  articles: TheoryListItem[];
}

/**
 * Groups the articles by topic in the order of the catalog's topics (spec 3.11). An article whose field or topic
 * is not in the catalog is left out: there is nothing to file it under.
 */
export function groupTheory(
  articles: readonly TheoryArticleSummary[],
  fields: readonly { id: string; levels: { id: string; title: string }[]; topics: Topic[] }[],
): TheoryTopicGroup[] {
  const groups: TheoryTopicGroup[] = [];
  for (const field of fields) {
    const levelTitles = new Map(field.levels.map((level) => [level.id, level.title]));
    for (const topic of field.topics) {
      const own = articles.filter((a) => a.fieldId === field.id && a.topicId === topic.id);
      if (own.length === 0) {
        continue;
      }
      groups.push({
        topic,
        articles: own.map((article) => ({
          id: article.id,
          title: article.title,
          summary: article.summary,
          minutes: article.readingMinutes,
          levels: article.levelIds.map((id) => levelTitles.get(id) ?? id).join(' · '),
        })),
      });
    }
  }
  return groups;
}

/** `/theory`: the topics that have articles in the language on screen, with their articles (spec 3.11). */
@Component({
  imports: [RouterLink, TPipe],
  selector: 'app-theory-list',
  styleUrl: './theory-list.scss',
  templateUrl: './theory-list.html',
})
export class TheoryList {
  private readonly theory = inject(TheoryService);
  private readonly catalogs = inject(CatalogService);

  protected readonly error = computed(() => this.theory.error() ?? this.catalogs.error());

  /** `null` until both the list and the catalog are there. */
  protected readonly groups = computed((): TheoryTopicGroup[] | null => {
    const articles = this.theory.articles();
    const catalog = this.catalogs.catalog();
    return articles === null || catalog === null ? null : groupTheory(articles, catalog.fields);
  });

  constructor() {
    this.theory.use();
    this.catalogs.use();
  }

  protected retry(): void {
    this.theory.load();
    this.catalogs.load();
  }

  /** As on the start page: a slug ending in `color` is a logo in its own colours, drawn as an image. */
  protected iconUrl(slug: string): string {
    return `url(tech/${slug}.svg)`;
  }

  protected ownColours(slug: string): boolean {
    return slug.endsWith('color');
  }
}

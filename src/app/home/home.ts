import { Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { CatalogService } from '../core/catalog.service';
import { TPipe, TpPipe } from '../core/i18n/pipes';
import { StackPick, StackTable } from './stack-table/stack-table';

/** Start page: the hero and the stack table; "Take a test" opens the setup page with the stack (spec 3.1). */
@Component({
  imports: [TPipe, TpPipe, StackTable],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home {
  private readonly catalogs = inject(CatalogService);
  private readonly router = inject(Router);

  protected readonly catalog = this.catalogs.catalog;
  protected readonly loadError = this.catalogs.error;
  protected readonly slowCatalog = this.catalogs.slow;
  protected readonly catalogLoading = this.catalogs.loading;

  /** The table shows the first field: the start page has no field to pick. */
  protected readonly field = computed(() => this.catalog()?.fields[0] ?? null);
  /** Numbers for the hero's notes: what the catalog holds in the language on screen. */
  protected readonly stats = computed(() => {
    const field = this.field();
    if (!field) {
      return null;
    }
    // Only topics with questions in this language count: an untranslated topic is not on offer.
    const perTopic = field.topics
      .map((topic) => Object.values(topic.questionCounts).reduce((a, b) => a + b, 0))
      .filter((n) => n > 0);
    const questions = perTopic.reduce((a, b) => a + b, 0);
    const stacks = field.directions.reduce((sum, direction) => sum + direction.stacks.length, 0);
    return questions > 0 ? { questions, topics: perTopic.length, stacks } : null;
  });

  constructor() {
    // The catalog in the language on screen (spec 3.7), requested together with the page.
    this.catalogs.use();
  }

  /** The setup page puts the stack's direction and the stack into its form, as its selects do. */
  protected takeTest(pick: StackPick): void {
    void this.router.navigate(['/setup'], { queryParams: { stack: pick.stackId } });
  }
}

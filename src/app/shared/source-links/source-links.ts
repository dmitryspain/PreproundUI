import { Component, computed, input } from '@angular/core';
import { TPipe } from '../../core/i18n/pipes';

/** A documentation link under the explanation; the text is the site's host. */
export interface SourceLinkView {
  href: string;
  host: string;
}

/**
 * Links of the "Learn more" block (spec 3.4): only `https://` strings that parse as a URL, labelled by the host
 * without `www.`. The API maps `sources` without checking the items, so anything else is dropped here.
 */
export function sourceLinks(sources: readonly unknown[]): SourceLinkView[] {
  const links: SourceLinkView[] = [];
  for (const source of sources) {
    if (typeof source !== 'string' || !source.startsWith('https://')) {
      continue;
    }
    let host: string;
    try {
      host = new URL(source).hostname;
    } catch {
      continue;
    }
    if (host === '' || links.some((link) => link.href === source)) {
      continue;
    }
    links.push({ href: source, host: host.replace(/^www\./, '') });
  }
  return links;
}

/**
 * The "Learn more" block under an explanation, shared by the test screen, `/result` and `/history/:id`.
 * Renders nothing when no link survives the filter.
 */
@Component({
  imports: [TPipe],
  selector: 'app-source-links',
  styleUrl: './source-links.scss',
  templateUrl: './source-links.html',
})
export class SourceLinks {
  readonly sources = input.required<readonly unknown[]>();

  /** Old local history may lack `sources`, so a missing list is read as empty. */
  protected readonly links = computed(() => sourceLinks(this.sources() ?? []));
}

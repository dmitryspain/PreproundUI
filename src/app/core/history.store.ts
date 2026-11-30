import { Injectable, inject } from '@angular/core';
import { HistoryEntry } from './models';
import { STORAGE } from './storage';

/** Where finished tests live, oldest first. */
export const HISTORY_KEY = 'prepround.history.v1';

/** Entries kept at most; a new one past it pushes out the oldest. */
export const HISTORY_LIMIT = 200;

/** Finished tests kept on this device (spec 3.5). Reads storage every time, so another tab's results show too. */
@Injectable({ providedIn: 'root' })
export class HistoryStore {
  private readonly storage = inject(STORAGE);

  /** Newest first. */
  list(): HistoryEntry[] {
    return this.read().sort((a, b) => b.id - a.id);
  }

  /** `null` for an id that is not kept (any more). */
  find(id: number): HistoryEntry | null {
    return this.read().find((entry) => entry.id === id) ?? null;
  }

  /** `false` when storage did not take it; the entry is not kept then. */
  add(entry: HistoryEntry): boolean {
    const entries = [...this.read(), entry].slice(-HISTORY_LIMIT);
    return this.storage.set(HISTORY_KEY, entries);
  }

  clear(): void {
    this.storage.remove(HISTORY_KEY);
  }

  /**
   * Drops these entries (taken by the account) and keeps the rest; with none left the key goes too.
   * Damaged entries go with them: nothing reads them. `false` when storage did not take the change.
   */
  remove(ids: readonly number[]): boolean {
    const gone = new Set(ids);
    const rest = this.read().filter((entry) => !gone.has(entry.id));
    if (rest.length === 0) {
      this.storage.remove(HISTORY_KEY);
      return true;
    }
    return this.storage.set(HISTORY_KEY, rest);
  }

  /** Broken JSON reads as `null` already; anything but a list of entries counts as an empty history too. */
  private read(): HistoryEntry[] {
    const raw = this.storage.get<unknown>(HISTORY_KEY);
    return Array.isArray(raw) ? raw.filter(isHistoryEntry) : [];
  }
}

/** Only the fields the pages read, so a damaged entry is skipped instead of breaking `/history`. */
export function isHistoryEntry(value: unknown): value is HistoryEntry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const entry = value as Partial<Record<keyof HistoryEntry, unknown>>;
  const setup = entry.setup as Partial<Record<string, unknown>> | null | undefined;
  return (
    typeof entry.id === 'number' &&
    Number.isFinite(entry.id) &&
    typeof entry.finishedAt === 'string' &&
    typeof setup === 'object' &&
    setup !== null &&
    typeof setup['fieldId'] === 'string' &&
    Array.isArray(setup['topics']) &&
    setup['topics'].every(isTopicRef) &&
    typeof entry.correct === 'number' &&
    typeof entry.total === 'number' &&
    typeof entry.percent === 'number' &&
    typeof entry.elapsedMs === 'number' &&
    Array.isArray(entry.topics) &&
    entry.topics.every(isTopicScore) &&
    Array.isArray(entry.answers)
  );
}

function isTopicRef(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['topicId'] === 'string'
  );
}

function isTopicScore(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const topic = value as Record<string, unknown>;
  return (
    typeof topic['topicId'] === 'string' &&
    typeof topic['correct'] === 'number' &&
    typeof topic['total'] === 'number'
  );
}

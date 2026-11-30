import { Injectable, inject } from '@angular/core';
import { HISTORY_LIMIT, HistoryStore, isHistoryEntry } from './history.store';
import { HistoryEntry, Question } from './models';
import { SeenStore } from './seen.store';
import { STORAGE } from './storage';

/** Where finished tests of the signed-in user wait for `POST /api/me/results`, oldest first (ADR 007, section 5). */
export const OUTBOX_KEY = 'prepround.outbox.v1';

/** A finished test on its way to the account. */
export interface OutboxItem {
  entry: HistoryEntry;
  /**
   * The topic of each question: the entry keeps only question ids, and "already seen" on the device is kept
   * by topic, which it needs when the entry never reaches the account.
   */
  questions: Pick<Question, 'id' | 'topicId'>[];
}

/**
 * Results of the signed-in user that the account does not have yet. They belong to the session that made
 * them, so every way out of it moves them to the history of the device: the next account signed in here
 * must never get them.
 */
@Injectable({ providedIn: 'root' })
export class OutboxStore {
  private readonly storage = inject(STORAGE);
  private readonly history = inject(HistoryStore);
  private readonly seen = inject(SeenStore);

  /** Oldest first, as they go to the server. */
  list(): OutboxItem[] {
    return this.read();
  }

  /** Ids of every question waiting here, for `excludeQuestionIds`: the account does not know them yet. */
  questionIds(): string[] {
    const ids = this.read().flatMap((item) => [
      ...item.entry.answers.map((answer) => (answer as Partial<typeof answer> | null)?.questionId),
      ...item.questions.map((question) => question.id),
    ]);
    return [...new Set(ids.filter((id): id is string => typeof id === 'string'))];
  }

  /** `false` when storage did not take it; the entry is not kept then. */
  add(item: OutboxItem): boolean {
    const items = [...this.read().filter((kept) => kept.entry.id !== item.entry.id), item];
    return this.storage.set(OUTBOX_KEY, items.slice(-HISTORY_LIMIT));
  }

  /** `true` once the entry is gone, also when it was not here; `false` when storage did not take the change. */
  remove(id: number): boolean {
    const items = this.read();
    const rest = items.filter((item) => item.entry.id !== id);
    if (rest.length === items.length) {
      return true;
    }
    if (rest.length === 0) {
      this.storage.remove(OUTBOX_KEY);
      return true;
    }
    return this.storage.set(OUTBOX_KEY, rest);
  }

  /** Drops everything waiting: "clear the history" of the account takes these results too. */
  clear(): void {
    this.storage.remove(OUTBOX_KEY);
  }

  /**
   * Moves one entry (by `id`) or all of them to the history and "already seen" of the device, so nothing is lost.
   * An entry the device has already is not added twice. Returns what {@link remove} does.
   */
  moveToDevice(id?: number): boolean {
    if (id === undefined) {
      // A broken record is dropped as well: it must not wait for the next account.
      if (this.storage.get<unknown>(OUTBOX_KEY) === null) {
        return true;
      }
      this.read().forEach((item) => this.keepOnDevice(item));
      this.storage.remove(OUTBOX_KEY);
      return true;
    }
    const item = this.read().find((kept) => kept.entry.id === id);
    if (!item) {
      return true;
    }
    this.keepOnDevice(item);
    return this.remove(id);
  }

  private keepOnDevice(item: OutboxItem): void {
    this.seen.add(item.questions);
    if (this.history.find(item.entry.id) === null) {
      this.history.add(item.entry);
    }
  }

  /** Anything but a list of whole items counts as nothing waiting: a broken record must not break the app. */
  private read(): OutboxItem[] {
    const raw = this.storage.get<unknown>(OUTBOX_KEY);
    return Array.isArray(raw) ? raw.filter(isItem).map(withValidQuestions) : [];
  }
}

function isItem(value: unknown): value is OutboxItem {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const item = value as Partial<Record<keyof OutboxItem, unknown>>;
  return isHistoryEntry(item.entry) && Array.isArray(item.questions);
}

/** Only questions with both ids reach "already seen". */
function withValidQuestions(item: OutboxItem): OutboxItem {
  return {
    entry: item.entry,
    questions: (item.questions as unknown[]).filter(
      (question): question is Pick<Question, 'id' | 'topicId'> =>
        typeof question === 'object' &&
        question !== null &&
        typeof (question as Record<string, unknown>)['id'] === 'string' &&
        typeof (question as Record<string, unknown>)['topicId'] === 'string',
    ),
  };
}

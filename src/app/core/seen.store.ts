import { Injectable, inject } from '@angular/core';
import { Question } from './models';
import { STORAGE } from './storage';

/** Where the ids of the questions already shown live, by topic: `{ [topicId]: questionId[] }`. */
export const SEEN_KEY = 'prepround.seen.v1';

type SeenByTopic = Record<string, string[]>;

/**
 * Questions already shown on this device (spec 3.5), so the next test can ask the server for others.
 * Only ids, so they serve every language: the ids of a question are the same in each of them.
 */
@Injectable({ providedIn: 'root' })
export class SeenStore {
  private readonly storage = inject(STORAGE);

  /** Ids already shown in these topics only, topic by topic in the order given. */
  forTopics(topicIds: readonly string[]): string[] {
    const seen = this.read();
    return [...new Set(topicIds)].flatMap((topicId) => seen[topicId] ?? []);
  }

  /** Adds the questions under their topics, skipping ids already kept; `false` when storage did not take it. */
  add(questions: readonly Pick<Question, 'id' | 'topicId'>[]): boolean {
    const seen = this.read();
    const sets = new Map(Object.entries(seen).map(([topicId, ids]) => [topicId, new Set(ids)]));
    for (const question of questions) {
      let ids = sets.get(question.topicId);
      if (!ids) {
        ids = new Set();
        sets.set(question.topicId, ids);
      }
      ids.add(question.id);
    }
    return this.storage.set(
      SEEN_KEY,
      Object.fromEntries([...sets].map(([topicId, ids]) => [topicId, [...ids]])),
    );
  }

  /** Every id kept, of all topics, each once. */
  all(): string[] {
    return [...new Set(Object.values(this.read()).flat())];
  }

  clear(): void {
    this.storage.remove(SEEN_KEY);
  }

  /** Drops these ids from every topic; with none left the key goes too. */
  remove(ids: readonly string[]): boolean {
    const gone = new Set(ids);
    const rest = Object.entries(this.read())
      .map(([topicId, kept]): [string, string[]] => [topicId, kept.filter((id) => !gone.has(id))])
      .filter(([, kept]) => kept.length > 0);
    if (rest.length === 0) {
      this.storage.remove(SEEN_KEY);
      return true;
    }
    return this.storage.set(SEEN_KEY, Object.fromEntries(rest));
  }

  /** Anything but an object of string lists counts as nothing seen: a broken record must not break a test. */
  private read(): SeenByTopic {
    const raw = this.storage.get<unknown>(SEEN_KEY);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return {};
    }
    const seen: SeenByTopic = {};
    for (const [topicId, ids] of Object.entries(raw)) {
      if (Array.isArray(ids)) {
        seen[topicId] = ids.filter((id): id is string => typeof id === 'string');
      }
    }
    return seen;
  }
}

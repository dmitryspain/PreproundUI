import { TestBed } from '@angular/core/testing';
import { HISTORY_KEY, HISTORY_LIMIT, HistoryStore } from './history.store';
import { HistoryEntry } from './models';
import { AppStorage, STORAGE, WebJsonStorage } from './storage';

class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();
  failSet = false;

  get<T>(key: string): T | null {
    return this.values.has(key) ? (structuredClone(this.values.get(key)) as T) : null;
  }

  set(key: string, value: unknown): boolean {
    if (this.failSet) {
      return false;
    }
    this.values.set(key, structuredClone(value));
    return true;
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

function entry(id: number, percent = 50): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: { fieldId: 'f', levelIds: ['l'], topics: [{ topicId: 'a', count: 2 }], timerEnabled: true },
    correct: 1,
    total: 2,
    percent,
    elapsedMs: 1000,
    topics: [{ topicId: 'a', correct: 1, total: 2 }],
    answers: [
      { questionId: 'q1', selectedKeys: [0] },
      { questionId: 'q2', selectedKeys: [] },
    ],
  };
}

describe('HistoryStore', () => {
  let storage: MemoryStorage;
  let history: HistoryStore;

  beforeEach(() => {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({ providers: [{ provide: STORAGE, useValue: storage }] });
    history = TestBed.inject(HistoryStore);
  });

  it('keeps entries under prepround.history.v1 and lists them newest first', () => {
    expect(HISTORY_KEY).toBe('prepround.history.v1');
    history.add(entry(2000));
    history.add(entry(1000));
    history.add(entry(3000));

    expect(history.list().map((e) => e.id)).toEqual([3000, 2000, 1000]);
    expect(storage.values.get(HISTORY_KEY)).toHaveLength(3);
  });

  it('find returns the kept entry by id, null for an unknown or NaN id', () => {
    history.add(entry(1000, 70));

    expect(history.find(1000)).toEqual(entry(1000, 70));
    expect(history.find(999)).toBeNull();
    expect(history.find(Number.NaN)).toBeNull();
  });

  it('the 201st entry pushes out the oldest, 200 are left', () => {
    expect(HISTORY_LIMIT).toBe(200);
    for (let i = 1; i <= 200; i++) {
      history.add(entry(i));
    }
    expect(history.list()).toHaveLength(200);

    history.add(entry(201));

    const ids = history.list().map((e) => e.id);
    expect(ids).toHaveLength(200);
    expect(ids[0]).toBe(201);
    expect(ids.at(-1)).toBe(2);
    expect(history.find(1)).toBeNull();
  });

  it('broken JSON in prepround.history.v1 reads as an empty history and does not throw; the next add starts over', () => {
    const items = new Map<string, string>([[HISTORY_KEY, '[{"id": 1,']]);
    const backend = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as unknown as Storage;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE, useValue: new WebJsonStorage(() => backend) }],
    });
    const store = TestBed.inject(HistoryStore);

    expect(store.list()).toEqual([]);
    expect(store.find(1)).toBeNull();
    expect(store.add(entry(5))).toBe(true);
    expect(JSON.parse(items.get(HISTORY_KEY)!)).toEqual([entry(5)]);
  });

  it('not a list, or damaged entries in it: those are skipped, valid ones stay', () => {
    storage.values.set(HISTORY_KEY, { id: 1 });
    expect(history.list()).toEqual([]);

    const { setup: _setup, ...noSetup } = entry(2);
    storage.values.set(HISTORY_KEY, [null, 'x', { id: 'a' }, noSetup, entry(3)]);
    expect(history.list().map((e) => e.id)).toEqual([3]);
  });

  it('add reports false when storage did not take it, and the history stays as it was', () => {
    history.add(entry(1));
    storage.failSet = true;

    expect(history.add(entry(2))).toBe(false);
    expect(history.list().map((e) => e.id)).toEqual([1]);
  });

  it('clear removes the key', () => {
    history.add(entry(1));

    history.clear();

    expect(storage.values.has(HISTORY_KEY)).toBe(false);
    expect(history.list()).toEqual([]);
  });
});

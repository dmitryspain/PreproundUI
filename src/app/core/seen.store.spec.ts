import { TestBed } from '@angular/core/testing';
import { SEEN_KEY, SeenStore } from './seen.store';
import { AppStorage, STORAGE, WebJsonStorage } from './storage';

/** Keeps values as the real storage would see them: cloned, never shared with the caller. */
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

describe('SeenStore', () => {
  let storage: MemoryStorage;
  let seen: SeenStore;

  beforeEach(() => {
    storage = new MemoryStorage();
    TestBed.configureTestingModule({ providers: [{ provide: STORAGE, useValue: storage }] });
    seen = TestBed.inject(SeenStore);
  });

  it('keeps ids by topic under prepround.seen.v1', () => {
    expect(
      seen.add([
        { id: 'a1', topicId: 'a' },
        { id: 'b1', topicId: 'b' },
        { id: 'a2', topicId: 'a' },
      ]),
    ).toBe(true);

    expect(SEEN_KEY).toBe('prepround.seen.v1');
    expect(storage.values.get('prepround.seen.v1')).toEqual({ a: ['a1', 'a2'], b: ['b1'] });
  });

  it('adding the same ids again does not duplicate them, new ones are appended', () => {
    seen.add([
      { id: 'a1', topicId: 'a' },
      { id: 'a2', topicId: 'a' },
    ]);

    seen.add([
      { id: 'a2', topicId: 'a' },
      { id: 'a1', topicId: 'a' },
      { id: 'a3', topicId: 'a' },
      { id: 'a3', topicId: 'a' },
    ]);

    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['a1', 'a2', 'a3'] });
    expect(seen.forTopics(['a'])).toEqual(['a1', 'a2', 'a3']);
  });

  it('forTopics returns ids of the given topics only, nothing for an unknown topic', () => {
    storage.values.set(SEEN_KEY, { a: ['a1'], b: ['b1', 'b2'], c: ['c1'] });

    expect(seen.forTopics(['b', 'a', 'nope'])).toEqual(['b1', 'b2', 'a1']);
    expect(seen.forTopics([])).toEqual([]);
  });

  it('nothing stored, a broken value or a wrong shape counts as nothing seen', () => {
    expect(seen.forTopics(['a'])).toEqual([]);

    for (const broken of ['x', 42, ['a1'], { a: 'a1' }, { a: [1, null, 'a1'] }]) {
      storage.values.set(SEEN_KEY, broken);
      expect(() => seen.forTopics(['a'])).not.toThrow();
    }
    // Strings survive inside a damaged list, the rest is dropped.
    expect(seen.forTopics(['a'])).toEqual(['a1']);
  });

  it('broken JSON in localStorage reads as nothing seen, and the next add overwrites it', () => {
    const items = new Map<string, string>([[SEEN_KEY, '{"a": ["a1"']]);
    const backend = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
      removeItem: (key: string) => void items.delete(key),
    } as unknown as Storage;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: STORAGE, useValue: new WebJsonStorage(() => backend) }],
    });
    const store = TestBed.inject(SeenStore);

    expect(store.forTopics(['a'])).toEqual([]);
    store.add([{ id: 'a2', topicId: 'a' }]);
    expect(JSON.parse(items.get(SEEN_KEY)!)).toEqual({ a: ['a2'] });
  });

  it('addTest starts a new round of a topic that gives a seen question again, other topics just grow', () => {
    storage.values.set(SEEN_KEY, { a: ['a1', 'a2', 'a3'], b: ['b1'], c: ['c1'] });

    expect(
      seen.addTest([
        { id: 'a3', topicId: 'a' },
        { id: 'a4', topicId: 'a' },
        { id: 'b2', topicId: 'b' },
      ]),
    ).toBe(true);

    // a3 was seen already, so topic a ran out: its round restarts with this test; c is not in the test and stays.
    expect(storage.values.get(SEEN_KEY)).toEqual({ b: ['b1', 'b2'], c: ['c1'], a: ['a3', 'a4'] });
  });

  it('addTest without a seen question only adds, as add does', () => {
    storage.values.set(SEEN_KEY, { a: ['a1'] });

    seen.addTest([{ id: 'a2', topicId: 'a' }]);

    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['a1', 'a2'] });
  });

  it('addTest reports false and keeps the old record when storage did not take it', () => {
    storage.values.set(SEEN_KEY, { a: ['a1'] });
    storage.failSet = true;

    expect(seen.addTest([{ id: 'a1', topicId: 'a' }])).toBe(false);
    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['a1'] });
  });

  it('add reports false when storage did not take it', () => {
    storage.failSet = true;

    expect(seen.add([{ id: 'a1', topicId: 'a' }])).toBe(false);
    expect(storage.values.has(SEEN_KEY)).toBe(false);
  });

  it('clear removes the key', () => {
    seen.add([{ id: 'a1', topicId: 'a' }]);

    seen.clear();

    expect(storage.values.has(SEEN_KEY)).toBe(false);
    expect(seen.forTopics(['a'])).toEqual([]);
  });
});

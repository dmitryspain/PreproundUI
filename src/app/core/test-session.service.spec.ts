import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Observable, Subject, of, throwError } from 'rxjs';
import { ApiService } from './api.service';
import { CLOCK } from './clock';
import { MAX_EXCLUDED_QUESTIONS } from './config';
import { ApiError, Field, HistoryEntry, Question, Test, TestRequest, TestSetup } from './models';
import { AppStorage, STORAGE } from './storage';
import { TestSessionService } from './test-session.service';

/** A fresh device per test instead of the real localStorage, which jsdom keeps between tests of a file. */
class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();
  /** Keys whose `set` fails like a full or blocked localStorage. */
  readonly failing = new Set<string>();

  get<T>(key: string): T | null {
    return this.values.has(key) ? (structuredClone(this.values.get(key)) as T) : null;
  }

  set(key: string, value: unknown): boolean {
    if (this.failing.has(key)) {
      return false;
    }
    this.values.set(key, structuredClone(value));
    return true;
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

/** Records every request; each call gets a fresh observable from `reply`. */
class FakeApi {
  readonly requests: TestRequest[] = [];
  reply: () => Observable<Test> = () => of(TEST);

  createTest(request: TestRequest): Observable<Test> {
    this.requests.push(request);
    return this.reply();
  }
}

const TEST: Test = { questions: [] };
const FIELD: Field = { id: 'it', title: 'IT', levels: [], directions: [], topics: [] };
const SETUP: TestSetup = {
  fieldId: 'it',
  levelIds: ['middle', 'senior'],
  total: 20,
  topics: [
    { topicId: 'a', max: 12, count: 10 },
    { topicId: 'empty', max: 0, count: 0 },
    { topicId: 'b', max: 12, count: 10 },
  ],
  timerEnabled: false,
};

describe('TestSessionService.start', () => {
  let api: FakeApi;
  let service: TestSessionService;
  let storage: MemoryStorage;

  beforeEach(() => {
    api = new FakeApi();
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: api },
        { provide: STORAGE, useValue: storage },
      ],
    });
    service = TestBed.inject(TestSessionService);
  });

  it('sends as excludeQuestionIds the seen ids of the requested topics only, not of other or inactive topics', async () => {
    storage.values.set('prepround.seen.v1', {
      a: ['a1', 'a2'],
      b: ['b1'],
      empty: ['e1'],
      other: ['x1', 'x2'],
    });

    await service.start(SETUP, FIELD);

    expect([...api.requests[0].excludeQuestionIds].sort()).toEqual(['a1', 'a2', 'b1']);
  });

  it('never sends more than the API limit of excludeQuestionIds (spec 5.2), keeping the latest seen', async () => {
    const many = Array.from({ length: MAX_EXCLUDED_QUESTIONS + 5 }, (_, i) => `a${i}`);
    storage.values.set('prepround.seen.v1', { a: many });

    await service.start(SETUP, FIELD);

    const sent = api.requests[0].excludeQuestionIds;
    expect(MAX_EXCLUDED_QUESTIONS).toBe(10_000);
    expect(sent).toHaveLength(10_000);
    expect(sent[0]).toBe('a5');
    expect(sent.at(-1)).toBe(`a${MAX_EXCLUDED_QUESTIONS + 4}`);
  });

  it('sends only the active topics with their counts and an empty excludeQuestionIds', async () => {
    await service.start(SETUP, FIELD);

    expect(api.requests).toStrictEqual([
      {
        fieldId: 'it',
        levelIds: ['middle', 'senior'],
        topics: [
          { topicId: 'a', count: 10 },
          { topicId: 'b', count: 10 },
        ],
        excludeQuestionIds: [],
      },
    ]);
    // PRP-043: without a stack the session keeps `stackId: null`; it never goes into the request.
    expect(service.session()).toEqual({ field: FIELD, setup: SETUP, stackId: null, test: TEST });
  });

  it('keeps the stack of the form in the session only, not in the request or the history (PRP-043)', async () => {
    await service.start(SETUP, FIELD, 'stack-x');

    expect(service.session()?.stackId).toBe('stack-x');
    expect(JSON.stringify(api.requests)).not.toContain('stack-x');
  });

  it('keeps the previous session and rejects with the ApiError when the request fails', async () => {
    await service.start(SETUP, FIELD);
    const previous = service.session();
    api.reply = () => throwError(() => new ApiError('Забагато запитів. Спробуйте за хвилину.'));

    await expect(service.start({ ...SETUP, total: 30 }, FIELD)).rejects.toEqual(
      new ApiError('Забагато запитів. Спробуйте за хвилину.'),
    );
    expect(service.session()).toBe(previous);
  });
});

describe('TestSessionService.finish', () => {
  let api: FakeApi;
  let service: TestSessionService;
  let now: number;
  let storage: MemoryStorage;

  const T0 = Date.UTC(2026, 10, 14, 12, 0, 0);
  const option = (key: number, isCorrect: boolean) => ({ key, text: `o${key}`, isCorrect });
  const QUESTIONS: Question[] = [
    {
      id: 'q1',
      topicId: 'a',
      levelId: 'l',
      type: 'single',
      text: '',
      code: null,
      explanation: '',
      sources: [],
      options: [option(1, false), option(0, true)],
    },
    {
      id: 'q2',
      topicId: 'b',
      levelId: 'l',
      type: 'multiple',
      text: '',
      code: null,
      explanation: '',
      sources: [],
      options: [option(2, true), option(0, true), option(1, false)],
    },
    {
      id: 'q3',
      topicId: 'a',
      levelId: 'l',
      type: 'single',
      text: '',
      code: null,
      explanation: '',
      sources: [],
      options: [option(0, true), option(1, false)],
    },
  ];

  beforeEach(() => {
    api = new FakeApi();
    api.reply = () => of({ questions: QUESTIONS });
    now = T0;
    storage = new MemoryStorage();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: '', children: [] },
          { path: 'result', children: [] },
        ]),
        { provide: ApiService, useValue: api },
        { provide: CLOCK, useValue: { now: () => now, ticks: new Subject<void>() } },
        { provide: STORAGE, useValue: storage },
      ],
    });
    service = TestBed.inject(TestSessionService);
  });

  it('PRP-069: a test started from a stack keeps its id in setup.stackId of the history entry', async () => {
    await service.start({ ...SETUP, timerEnabled: true }, FIELD, 'stack-x');
    now = T0 + 1_000;

    await service.finish({});

    const entries = storage.values.get('prepround.history.v1') as HistoryEntry[];
    expect(entries.map((entry) => entry.setup.stackId)).toEqual(['stack-x']);
  });

  it('writes one history entry with every field of spec 3.5 and adds every question of the test to seen by topic', async () => {
    await service.start({ ...SETUP, timerEnabled: true }, FIELD);
    now = T0 + 42_000;

    await service.finish({ q1: [0], q2: [2] });

    const entries = storage.values.get('prepround.history.v1') as HistoryEntry[];
    expect(entries).toHaveLength(1);
    expect(entries[0]).toStrictEqual({
      id: T0 + 42_000,
      finishedAt: '2026-11-14T12:00:42.000Z',
      setup: {
        fieldId: 'it',
        levelIds: ['middle', 'senior'],
        topics: [
          { topicId: 'a', count: 10 },
          { topicId: 'b', count: 10 },
        ],
        timerEnabled: true,
        // PRP-069: started without a stack.
        stackId: null,
      },
      correct: 1,
      total: 3,
      percent: 33,
      elapsedMs: 42_000,
      // b: 0/1 is weaker than a: 1/2.
      topics: [
        { topicId: 'b', correct: 0, total: 1 },
        { topicId: 'a', correct: 1, total: 2 },
      ],
      answers: [
        { questionId: 'q1', selectedKeys: [0] },
        { questionId: 'q2', selectedKeys: [2] },
        { questionId: 'q3', selectedKeys: [] },
      ],
    });
    expect(entries[0].finishedAt.endsWith('Z')).toBe(true);
    // q3 was left without an answer and is still seen.
    expect(storage.values.get('prepround.seen.v1')).toEqual({ a: ['q1', 'q3'], b: ['q2'] });
    expect(service.saveFailed()).toBe(false);
  });

  it('a topic that gives a seen question again starts a new round of "already seen" on finish', async () => {
    // The test has q1, q3 of topic a and q2 of b; q1 was seen, so a ran out of unseen questions.
    storage.values.set('prepround.seen.v1', { a: ['q1', 'q9'], b: ['q8'] });
    await service.start(SETUP, FIELD);

    await service.finish({});

    expect(storage.values.get('prepround.seen.v1')).toEqual({ b: ['q8', 'q2'], a: ['q1', 'q3'] });
  });

  it('a second finish adds no second history entry', async () => {
    await service.start(SETUP, FIELD);
    await service.finish({});
    await service.finish({ q1: [0] });

    expect(storage.values.get('prepround.history.v1')).toHaveLength(1);
  });

  it('the next start excludes every question of the finished test', async () => {
    await service.start(SETUP, FIELD);
    await service.finish({ q1: [0] });

    await service.start(SETUP, FIELD);

    expect(api.requests[0].excludeQuestionIds).toEqual([]);
    expect([...api.requests[1].excludeQuestionIds].sort()).toEqual(['q1', 'q2', 'q3']);
  });

  it('a history write that fails sets saveFailed and still keeps the result; the next start clears it', async () => {
    storage.failing.add('prepround.history.v1');
    await service.start(SETUP, FIELD);

    await service.finish({ q1: [0] });

    expect(service.saveFailed()).toBe(true);
    expect(service.result()?.score).toEqual({ correct: 1, total: 3, percent: 33 });
    expect(TestBed.inject(Router).url).toBe('/result');

    storage.failing.clear();
    await service.start(SETUP, FIELD);
    expect(service.saveFailed()).toBe(false);
  });

  it('with the timer off has no deadline and still counts the elapsed time, without a cap', async () => {
    await service.start({ ...SETUP, timerEnabled: false }, FIELD);
    expect(service.deadline()).toBeNull();

    now = T0 + 5 * 3600_000 + 1234;
    await service.finish({});

    expect(service.result()?.elapsedMs).toBe(5 * 3600_000 + 1234);
  });

  it('with the timer on the deadline is 60 s per question from the moment the test came, and elapsed time is capped by it', async () => {
    await service.start({ ...SETUP, timerEnabled: true }, FIELD);
    expect(service.deadline()).toBe(T0 + 3 * 60_000);

    now = T0 + 3 * 60_000 + 900;
    await service.finish({});

    expect(service.result()?.elapsedMs).toBe(180_000);
  });

  it('grades every question, keeps only the answered questions of this test, scores and opens /result', async () => {
    await service.start(SETUP, FIELD);
    expect(service.inProgress()).toBe(true);
    now = T0 + 42_000;

    await service.finish({ q1: [0], q2: [2], q3: [], other: [1] });

    expect(service.result()).toEqual({
      answers: { q1: [0], q2: [2] },
      grades: { q1: true, q2: false, q3: false },
      score: { correct: 1, total: 3, percent: 33 },
      elapsedMs: 42_000,
    });
    expect(service.inProgress()).toBe(false);
    expect(TestBed.inject(Router).url).toBe('/result');
  });

  it('a second finish (timer and button together) changes nothing', async () => {
    await service.start(SETUP, FIELD);
    await service.finish({ q1: [0] });
    const first = service.result();

    now = T0 + 99_000;
    await service.finish({ q1: [1], q2: [2, 0], q3: [0] });

    expect(service.result()).toBe(first);
  });

  it('does nothing before a test was created', async () => {
    await service.finish({ q1: [0] });

    expect(service.result()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('a new start after finish clears the result and restarts the clock', async () => {
    await service.start({ ...SETUP, timerEnabled: true }, FIELD);
    await service.finish({});

    now = T0 + 600_000;
    await service.start({ ...SETUP, timerEnabled: true }, FIELD);

    expect(service.result()).toBeNull();
    expect(service.inProgress()).toBe(true);
    expect(service.deadline()).toBe(T0 + 600_000 + 180_000);
  });

  it('abandon() drops the test in progress: no session, no result, no language, no deadline', async () => {
    await service.start({ ...SETUP, timerEnabled: true }, FIELD);
    expect(service.language()).not.toBeNull();

    service.abandon();

    expect(service.session()).toBeNull();
    expect(service.result()).toBeNull();
    expect(service.inProgress()).toBe(false);
    expect(service.language()).toBeNull();
    expect(service.deadline()).toBeNull();
    // A late finish (the timer of the dropped test) has nothing to grade and goes nowhere.
    await service.finish({ q1: [0] });
    expect(service.result()).toBeNull();
    expect(TestBed.inject(Router).url).toBe('/');
  });

  it('abandon() after finish keeps the result', async () => {
    await service.start(SETUP, FIELD);
    await service.finish({ q1: [0] });
    const result = service.result();
    const session = service.session();

    service.abandon();

    expect(service.result()).toBe(result);
    expect(service.session()).toBe(session);
  });

  it('abandon() without a test does nothing, and a new start works after it', async () => {
    service.abandon();
    expect(service.session()).toBeNull();

    await service.start(SETUP, FIELD);
    service.abandon();
    await service.start(SETUP, FIELD);

    expect(service.inProgress()).toBe(true);
  });
});

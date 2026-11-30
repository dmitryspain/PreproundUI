import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  TestRequest,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { NEVER } from 'rxjs';
import { AuthService } from './auth.service';
import { AUTH_KEY, AuthStore } from './auth.store';
import { CLOCK } from './clock';
import { API_BASE_URL } from './config';
import { DeviceTransferService, TRANSFER_BATCH } from './device-transfer.service';
import { FILE_DOWNLOAD } from './download';
import { GOOGLE_SIGN_IN } from './google-sign-in';
import { HISTORY_KEY } from './history.store';
import { BROWSER_LANGUAGES } from './i18n/languages';
import { HistoryEntry } from './models';
import { SEEN_KEY } from './seen.store';
import { AppStorage, STORAGE } from './storage';

class MemoryStorage implements AppStorage {
  readonly values = new Map<string, unknown>();

  get<T>(key: string): T | null {
    return this.values.has(key) ? (structuredClone(this.values.get(key)) as T) : null;
  }

  set(key: string, value: unknown): boolean {
    this.values.set(key, structuredClone(value));
    return true;
  }

  remove(key: string): void {
    this.values.delete(key);
  }
}

/** The account on the server: keeps results by id, as spec 5.6 does, and counts what each request did. */
class FakeAccount {
  readonly ids = new Set<number>();
  /** Ids the server refuses: a batch with any of them gets `400` and nothing of it is kept (spec 5.6). */
  readonly broken = new Set<number>();
  saved = 0;
  skipped = 0;
  requests = 0;

  answer(request: TestRequest): void {
    this.requests++;
    const ids = (request.request.body as { results: { id: number }[] }).results.map((r) => r.id);
    if (ids.some((id) => this.broken.has(id))) {
      request.flush({ code: 'Results.InvalidSetup', message: 'x' }, { status: 400, statusText: 'Bad Request' });
      return;
    }
    let saved = 0;
    let skipped = 0;
    for (const { id } of (request.request.body as { results: { id: number }[] }).results) {
      if (this.ids.has(id)) {
        skipped++;
      } else {
        this.ids.add(id);
        saved++;
      }
    }
    this.saved += saved;
    this.skipped += skipped;
    request.flush({ saved, skipped });
  }
}

function jwt(payload: object): string {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const base64 = btoa(String.fromCharCode(...bytes));
  return `h.${base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.s`;
}

const baseUrl = 'https://api.test/api';
const T0 = Date.UTC(2026, 10, 1, 10, 0, 0);
const session = (sub: string) => ({
  token: `tok-${sub}`,
  expiresAt: '2027-01-29T10:15:00+00:00',
  sub,
  name: 'N',
  email: 'e@x',
});

function entry(id: number): HistoryEntry {
  return {
    id,
    finishedAt: new Date(id).toISOString(),
    setup: { fieldId: 'it', levelIds: ['l1'], topics: [{ topicId: 'x', count: 1 }], timerEnabled: false },
    correct: 1,
    total: 1,
    percent: 100,
    elapsedMs: 1000,
    topics: [{ topicId: 'x', correct: 1, total: 1 }],
    answers: [{ questionId: `q-${id}`, selectedKeys: [0] }],
  };
}

/** `n` entries one minute apart, stored newest first, the way nothing on the device promises an order. */
const entries = (n: number) => Array.from({ length: n }, (_, i) => entry(T0 + i * 60_000)).reverse();
const settle = () => new Promise<void>((resolve) => setTimeout(resolve));

/** The mark of «Не зараз» for `sub`, computed here on its own: SHA-256 of `prepround:` + `sub`, first 16 hex. */
async function askedKey(sub: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`prepround:${sub}`));
  return [...new Uint8Array(digest).slice(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Lets the hashing of a mark (Web Crypto) finish. */
async function until(done: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !done(); i++) {
    await settle();
  }
  expect(done()).toBe(true);
}

describe('DeviceTransferService (PRP-057)', () => {
  let storage: MemoryStorage;
  let http: HttpTestingController;
  let transfer: DeviceTransferService;
  let auth: AuthService;

  function setUp(): void {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: baseUrl },
        { provide: STORAGE, useValue: storage },
        { provide: BROWSER_LANGUAGES, useValue: ['uk'] },
        { provide: CLOCK, useValue: { now: () => T0, ticks: NEVER } },
        {
          provide: GOOGLE_SIGN_IN,
          useValue: { renderButton: () => Promise.resolve(), revoke: () => Promise.resolve() },
        },
        { provide: FILE_DOWNLOAD, useValue: { save: () => undefined } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    // Created before the sign-in, as `/settings` does: the question follows the event of signing in.
    transfer = TestBed.inject(DeviceTransferService);
    auth = TestBed.inject(AuthService);
    TestBed.tick();
  }

  async function signIn(sub: string): Promise<void> {
    const done = auth.signIn(jwt({ sub, name: 'N', email: 'e@x' }));
    http.expectOne(`${baseUrl}/auth/google`).flush({
      token: `tok-${sub}`,
      expiresAt: '2027-01-29T10:15:00+00:00',
      user: { createdAt: '2026-11-30T10:15:00+00:00' },
    });
    await done;
    TestBed.tick();
  }

  async function signOut(): Promise<void> {
    const done = auth.signOut();
    http.expectOne({ method: 'DELETE', url: `${baseUrl}/auth/session` }).flush(null, { status: 204, statusText: '' });
    await done;
    TestBed.tick();
  }

  const seenPosts = () => http.match({ method: 'POST', url: `${baseUrl}/me/seen` });
  const resultPosts = () => http.match({ method: 'POST', url: `${baseUrl}/me/results` });
  const idsOf = (request: TestRequest) =>
    (request.request.body as { results: { id: number }[] }).results.map((result) => result.id);

  beforeEach(() => {
    storage = new MemoryStorage();
  });

  afterEach(() => http.verify());

  it('120 entries: one POST seen (flat, no duplicates), then 50/50/20 oldest first, one at a time; both keys gone after the third 200', async () => {
    const device = entries(120);
    storage.values.set(HISTORY_KEY, device);
    storage.values.set(SEEN_KEY, { a: ['q1', 'q2'], b: ['q2', 'q3'] });
    setUp();
    await signIn('s1');
    expect(transfer.offered()).toBe(true);
    expect(transfer.device()).toEqual({ tests: 120, seen: true });

    const running = transfer.transfer();
    expect(transfer.offered()).toBe(false);
    const seen = seenPosts();
    expect(seen).toHaveLength(1);
    expect(seen[0].request.headers.get('Authorization')).toBe('Bearer tok-s1');
    expect([...(seen[0].request.body as { questionIds: string[] }).questionIds].sort()).toEqual(['q1', 'q2', 'q3']);
    // Results wait for the answer on "already seen".
    expect(resultPosts()).toHaveLength(0);
    seen[0].flush({ saved: 3, skipped: 0 });
    await settle();

    const sent: number[][] = [];
    const progress: (object | null)[] = [transfer.progress()];
    for (let i = 0; i < 3; i++) {
      const pending = resultPosts();
      expect(pending).toHaveLength(1);
      sent.push(idsOf(pending[0]));
      // The device keeps everything until the last batch is saved.
      expect(storage.values.has(HISTORY_KEY)).toBe(true);
      expect(storage.values.has(SEEN_KEY)).toBe(true);
      pending[0].flush({ saved: sent[i].length, skipped: 0 });
      await settle();
      progress.push(transfer.progress());
    }
    await running;

    expect(sent.map((batch) => batch.length)).toEqual([50, 50, 20]);
    const all = sent.flat();
    expect(all).toEqual([...all].sort((a, b) => a - b));
    expect(new Set(all).size).toBe(120);
    expect(all[0]).toBe(T0);
    expect(progress).toEqual([
      { done: 0, total: 120 },
      { done: 50, total: 120 },
      { done: 100, total: 120 },
      null,
    ]);
    expect(storage.values.has(HISTORY_KEY)).toBe(false);
    expect(storage.values.has(SEEN_KEY)).toBe(false);
    expect(transfer.failure()).toBeNull();
    expect(transfer.device()).toEqual({ tests: 0, seen: false });
  });

  it('200 entries go in 4 batches of 50', async () => {
    storage.values.set(HISTORY_KEY, entries(200));
    setUp();
    await signIn('s1');
    const running = transfer.transfer();
    const sizes: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [pending] = resultPosts();
      sizes.push(idsOf(pending).length);
      pending.flush({ saved: TRANSFER_BATCH, skipped: 0 });
      await settle();
    }
    await running;
    expect(sizes).toEqual([50, 50, 50, 50]);
    http.expectNone(`${baseUrl}/me/seen`);
    expect(storage.values.has(HISTORY_KEY)).toBe(false);
  });

  it('500 on the second batch keeps both keys; running again against an account that keeps ids leaves 120 unique there', async () => {
    const device = entries(120);
    storage.values.set(HISTORY_KEY, device);
    storage.values.set(SEEN_KEY, { a: ['q1'] });
    setUp();
    await signIn('s1');
    const account = new FakeAccount();

    let running = transfer.transfer();
    seenPosts()[0].flush({ saved: 1, skipped: 0 });
    await settle();
    account.answer(resultPosts()[0]);
    await settle();
    resultPosts()[0].flush(null, { status: 500, statusText: 'Server Error' });
    await running;

    http.expectNone(`${baseUrl}/me/results`);
    expect(transfer.failure()).toBe('settings.transfer.failed');
    expect(transfer.progress()).toBeNull();
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['q1'] });
    expect(transfer.device()).toEqual({ tests: 120, seen: true });

    // Again: everything is sent again, and the account skips what it has.
    running = transfer.transfer();
    expect(transfer.failure()).toBeNull();
    seenPosts()[0].flush({ saved: 0, skipped: 1 });
    await settle();
    for (let i = 0; i < 3; i++) {
      account.answer(resultPosts()[0]);
      await settle();
    }
    await running;

    expect(account.ids.size).toBe(120);
    expect(account.saved).toBe(120);
    expect(account.skipped).toBe(50);
    expect(storage.values.has(HISTORY_KEY)).toBe(false);
    expect(storage.values.has(SEEN_KEY)).toBe(false);
  });

  it('400 Seen.TooMany on seen does not stop the results', async () => {
    storage.values.set(HISTORY_KEY, entries(60));
    storage.values.set(SEEN_KEY, { a: Array.from({ length: 10_001 }, (_, i) => `q${i}`) });
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    seenPosts()[0].flush({ code: 'Seen.TooMany', message: 'x' }, { status: 400, statusText: 'Bad Request' });
    await settle();
    const first = resultPosts();
    expect(first).toHaveLength(1);
    first[0].flush({ saved: 50, skipped: 0 });
    await settle();
    resultPosts()[0].flush({ saved: 10, skipped: 0 });
    await running;

    // The results are in the account; the refused "already seen" stay on the device, and the page says so.
    expect(transfer.failure()).toBe('settings.transfer.seenRefused');
    expect(storage.values.has(HISTORY_KEY)).toBe(false);
    expect((storage.values.get(SEEN_KEY) as { a: string[] }).a).toHaveLength(10_001);
    expect(transfer.device()).toEqual({ tests: 0, seen: true });
  });

  for (const [name, status, code] of [
    ['400 Seen.InvalidId', 400, 'Seen.InvalidId'],
    ['413', 413, null],
  ] as const) {
    it(`${name} on seen with no tests on the device: seen.v1 stays, «Список уже бачених…»`, async () => {
      storage.values.set(SEEN_KEY, { a: ['q1'] });
      setUp();
      await signIn('s1');

      const running = transfer.transfer();
      seenPosts()[0].flush(code === null ? null : { code, message: 'x' }, { status, statusText: 'x' });
      await running;

      http.expectNone(`${baseUrl}/me/results`);
      expect(transfer.failure()).toBe('settings.transfer.seenRefused');
      expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['q1'] });
      expect(transfer.device()).toEqual({ tests: 0, seen: true });
    });
  }

  it('refused «already seen» and a refused test: «Деякі тести…» wins, both keys keep what was not taken', async () => {
    storage.values.set(HISTORY_KEY, [entry(T0)]);
    storage.values.set(SEEN_KEY, { a: ['q1'] });
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    seenPosts()[0].flush({ code: 'Seen.TooMany', message: 'x' }, { status: 400, statusText: 'x' });
    await settle();
    resultPosts()[0].flush({ code: 'Results.InvalidSetup', message: 'x' }, { status: 400, statusText: 'x' });
    await running;

    expect(transfer.failure()).toBe('settings.transfer.partial');
    expect(storage.values.get(HISTORY_KEY)).toEqual([entry(T0)]);
    expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['q1'] });
  });

  for (const [name, fail] of [
    ['status 0', (r: TestRequest) => r.error(new ProgressEvent('error'))],
    ['429', (r: TestRequest) => r.flush(null, { status: 429, statusText: 'Too Many' })],
    ['503', (r: TestRequest) => r.flush(null, { status: 503, statusText: 'Unavailable' })],
  ] as const) {
    it(`${name} on seen stops before any result is sent; both keys stay`, async () => {
      const device = entries(3);
      storage.values.set(HISTORY_KEY, device);
      storage.values.set(SEEN_KEY, { a: ['q1'] });
      setUp();
      await signIn('s1');

      const running = transfer.transfer();
      fail(seenPosts()[0]);
      await running;

      http.expectNone(`${baseUrl}/me/results`);
      expect(transfer.failure()).toBe('settings.transfer.failed');
      expect(storage.values.get(HISTORY_KEY)).toEqual(device);
      expect(storage.values.get(SEEN_KEY)).toEqual({ a: ['q1'] });
    });
  }

  it('one broken entry among 120: its batch is split down to it; the other 119 reach the account and leave the device', async () => {
    const device = entries(120);
    const bad = T0 + 70 * 60_000;
    storage.values.set(HISTORY_KEY, device);
    setUp();
    await signIn('s1');
    const account = new FakeAccount();
    account.broken.add(bad);

    const running = transfer.transfer();
    const progress: number[] = [];
    for (let i = 0; i < 40; i++) {
      const pending = resultPosts();
      if (pending.length === 0) {
        break;
      }
      // One request at a time, even while splitting.
      expect(pending).toHaveLength(1);
      account.answer(pending[0]);
      await settle();
      progress.push(transfer.progress()?.done ?? -1);
    }
    await running;

    expect(account.ids.size).toBe(119);
    expect(account.ids.has(bad)).toBe(false);
    // 3 batches + halving 50 down to one entry: 2 requests per level, ceil(log2 50) = 6 levels.
    expect(account.requests).toBeLessThanOrEqual(3 + 12);
    expect(transfer.failure()).toBe('settings.transfer.partial');
    expect(storage.values.get(HISTORY_KEY)).toEqual([entry(bad)]);
    expect(transfer.device().tests).toBe(1);
    // Progress counts only what the account took, never goes back, and never passes 119.
    expect(progress.slice(0, -1)).toEqual([...progress.slice(0, -1)].sort((a, b) => a - b));
    expect(Math.max(...progress)).toBeLessThanOrEqual(119);

    // Again: only the broken one is left to send, and it stays.
    const again = transfer.transfer();
    const [last] = resultPosts();
    expect(idsOf(last)).toEqual([bad]);
    account.answer(last);
    await again;
    expect(storage.values.get(HISTORY_KEY)).toEqual([entry(bad)]);
    expect(account.ids.size).toBe(119);
  });

  it('a 500 while splitting stops the transfer and nothing leaves the device', async () => {
    const device = entries(10);
    storage.values.set(HISTORY_KEY, device);
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    resultPosts()[0].flush({ code: 'Results.InvalidSetup', message: 'x' }, { status: 400, statusText: 'x' });
    await settle();
    const [firstHalf] = resultPosts();
    expect(idsOf(firstHalf)).toHaveLength(5);
    firstHalf.flush({ saved: 5, skipped: 0 });
    await settle();
    resultPosts()[0].flush(null, { status: 500, statusText: 'x' });
    await running;

    http.expectNone(`${baseUrl}/me/results`);
    expect(transfer.failure()).toBe('settings.transfer.failed');
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
  });

  it('damaged entries are skipped and a half-broken one does not throw on the client', async () => {
    const whole = entry(T0);
    const odd = { ...entry(T0 + 1), setup: { ...entry(T0 + 1).setup, levelIds: 'l1' }, answers: [null] };
    storage.values.set(HISTORY_KEY, [null, 42, { id: 'x' }, { ...entry(T0 + 2), setup: null }, whole, odd]);
    setUp();
    await signIn('s1');
    expect(transfer.device().tests).toBe(2);

    const running = transfer.transfer();
    const [pending] = resultPosts();
    const body = pending.request.body as { results: { id: number; setup: { levelIds: unknown }; answers: unknown[] }[] };
    expect(body.results.map((r) => r.id)).toEqual([T0, T0 + 1]);
    expect(body.results[1].setup.levelIds).toEqual([]);
    expect(body.results[1].answers).toEqual([{ questionId: '', selectedKeys: [] }]);
    pending.flush({ saved: 2, skipped: 0 });
    await running;

    expect(storage.values.has(HISTORY_KEY)).toBe(false);
  });

  it('a second «Перенести» while one runs sends nothing more (API answering in 25 s)', async () => {
    storage.values.set(HISTORY_KEY, entries(60));
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    void transfer.transfer();
    void transfer.transfer();
    await settle();
    const pending = resultPosts();
    expect(pending).toHaveLength(1);
    expect(transfer.progress()).toEqual({ done: 0, total: 60 });
    pending[0].flush({ saved: 50, skipped: 0 });
    await settle();
    expect(transfer.progress()).toEqual({ done: 50, total: 60 });
    void transfer.transfer();
    await settle();
    const last = resultPosts();
    expect(last).toHaveLength(1);
    last[0].flush({ saved: 10, skipped: 0 });
    await running;
    http.expectNone(`${baseUrl}/me/results`);
  });

  it('signed out while a batch is in flight: no further request, nothing removed from the device', async () => {
    const device = entries(120);
    storage.values.set(HISTORY_KEY, device);
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    const inFlight = resultPosts();
    await signOut();
    inFlight[0].flush({ saved: 50, skipped: 0 });
    await running;

    http.expectNone(`${baseUrl}/me/results`);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
    expect(transfer.progress()).toBeNull();
    expect(transfer.offered()).toBe(false);
  });

  it('another account signed in while a batch is in flight: the transfer stops and B is not sent A\'s data', async () => {
    const device = entries(60);
    storage.values.set(HISTORY_KEY, device);
    setUp();
    await signIn('a');
    await TestBed.inject(AuthStore).markTransferAsked('b');

    const running = transfer.transfer();
    const inFlight = resultPosts();
    await signOut();
    await signIn('b');
    inFlight[0].flush({ saved: 50, skipped: 0 });
    await running;

    http.expectNone(`${baseUrl}/me/results`);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
  });

  it('empty device: no question after sign-in, and «Перенести» sends nothing', async () => {
    setUp();
    await signIn('s1');
    expect(transfer.offered()).toBe(false);
    expect(transfer.device()).toEqual({ tests: 0, seen: false });
    await transfer.transfer();
    http.expectNone(`${baseUrl}/me/seen`);
    http.expectNone(`${baseUrl}/me/results`);
    expect(storage.values.has(HISTORY_KEY)).toBe(false);
  });

  it('only «already seen» on the device: the question opens, one POST seen, no results, seen.v1 removed', async () => {
    storage.values.set(SEEN_KEY, { a: ['q1'] });
    setUp();
    await signIn('s1');
    expect(transfer.offered()).toBe(true);
    expect(transfer.device()).toEqual({ tests: 0, seen: true });

    const running = transfer.transfer();
    expect(transfer.progress()).toEqual({ done: 0, total: 0 });
    seenPosts()[0].flush({ saved: 1, skipped: 0 });
    await running;
    http.expectNone(`${baseUrl}/me/results`);
    expect(storage.values.has(SEEN_KEY)).toBe(false);
  });

  it('a session kept from before (no sign-in on this page) asks nothing', () => {
    storage.values.set(AUTH_KEY, session('s1'));
    storage.values.set(HISTORY_KEY, entries(3));
    setUp();
    expect(transfer.offered()).toBe(false);
    expect(transfer.device().tests).toBe(3);
  });

  it('«Не зараз» outlives sign-out: same sub is not asked again, another sub is; auth.v1 then holds only the list', async () => {
    storage.values.set(HISTORY_KEY, entries(3));
    setUp();
    await signIn('s1');
    expect(transfer.offered()).toBe(true);
    transfer.later();
    expect(transfer.offered()).toBe(false);
    http.expectNone(`${baseUrl}/me/results`);
    const k1 = await askedKey('s1');
    await until(() => JSON.stringify(storage.values.get(AUTH_KEY)).includes(k1));

    await signOut();
    expect(TestBed.inject(AuthStore).session()).toBeNull();
    // Only the hash outlives the session: no raw sub, name or email on the device.
    expect(storage.values.get(AUTH_KEY)).toEqual({ transferAsked: [k1] });
    expect(JSON.stringify(storage.values.get(AUTH_KEY))).not.toContain('s1');

    await signIn('s1');
    expect(transfer.offered()).toBe(false);
    expect(transfer.device().tests).toBe(3);

    await signOut();
    await signIn('s2');
    expect(transfer.offered()).toBe(true);
    // The session of s2 is saved next to the list, and the token reads as before.
    expect(TestBed.inject(AuthStore).token()).toBe('tok-s2');
    expect((storage.values.get(AUTH_KEY) as { transferAsked: string[] }).transferAsked).toEqual([k1]);
  });

  it('a raw sub kept by the earlier build counts for nothing: the account is asked again', async () => {
    storage.values.set(AUTH_KEY, { transferAsked: ['s1', 42, null] });
    storage.values.set(HISTORY_KEY, entries(1));
    setUp();
    await signIn('s1');
    expect(transfer.offered()).toBe(true);
    transfer.later();
    const k1 = await askedKey('s1');
    await until(() => JSON.stringify(storage.values.get(AUTH_KEY)).includes(k1));
    expect((storage.values.get(AUTH_KEY) as { transferAsked: unknown[] }).transferAsked).toEqual([k1]);
  });

  it('deleting the account forgets its «Не зараз»; others stay', async () => {
    storage.values.set(HISTORY_KEY, entries(1));
    setUp();
    const [k0, k1] = [await askedKey('s0'), await askedKey('s1')];
    await signIn('s0');
    transfer.later();
    await until(() => JSON.stringify(storage.values.get(AUTH_KEY)).includes(k0));
    await signOut();
    await signIn('s1');
    transfer.later();
    await until(() => JSON.stringify(storage.values.get(AUTH_KEY)).includes(k1));

    const done = auth.deleteAccount();
    http.expectOne({ method: 'DELETE', url: `${baseUrl}/me` }).flush(null, { status: 204, statusText: '' });
    await done;

    await until(() => !JSON.stringify(storage.values.get(AUTH_KEY)).includes(k1));
    expect(storage.values.get(AUTH_KEY)).toEqual({ transferAsked: [k0] });
  });

  it('a 401 on a batch signs out; the device keeps its data', async () => {
    const device = entries(3);
    storage.values.set(HISTORY_KEY, device);
    setUp();
    await signIn('s1');

    const running = transfer.transfer();
    resultPosts()[0].flush(null, { status: 401, statusText: 'Unauthorized' });
    await running;
    TestBed.tick();

    expect(auth.user()).toBeNull();
    expect(auth.sessionEnded()).toBe(true);
    expect(storage.values.get(HISTORY_KEY)).toEqual(device);
  });
});

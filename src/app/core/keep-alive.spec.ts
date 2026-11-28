import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject, of } from 'rxjs';
import { ApiService } from './api.service';
import { CLOCK } from './clock';
import { KEEP_ALIVE_INTERVAL_MS } from './config';
import { keepApiAwake } from './keep-alive';

class FakeClock {
  time = Date.UTC(2026, 10, 28, 12, 0, 0);
  readonly ticks = new Subject<void>();

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    this.time += ms;
    this.ticks.next();
  }
}

describe('keepApiAwake', () => {
  let clock: FakeClock;
  let pings: number;
  let page: { visibilityState: DocumentVisibilityState };

  beforeEach(() => {
    clock = new FakeClock();
    pings = 0;
    page = { visibilityState: 'visible' };
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOCK, useValue: clock },
        { provide: DOCUMENT, useValue: page },
        {
          provide: ApiService,
          useValue: {
            health: () => {
              pings++;
              return of('available');
            },
          },
        },
      ],
    });
    TestBed.runInInjectionContext(keepApiAwake);
  });

  it('pings once per interval while the tab is visible', () => {
    clock.advance(KEEP_ALIVE_INTERVAL_MS - 1);
    expect(pings).toBe(0);

    clock.advance(1);
    expect(pings).toBe(1);

    clock.advance(1000);
    expect(pings).toBe(1);

    clock.advance(KEEP_ALIVE_INTERVAL_MS);
    expect(pings).toBe(2);
  });

  it('a hidden tab does not ping; shown again, it pings on the next tick', () => {
    page.visibilityState = 'hidden';
    clock.advance(3 * KEEP_ALIVE_INTERVAL_MS);
    expect(pings).toBe(0);

    page.visibilityState = 'visible';
    clock.advance(1000);
    expect(pings).toBe(1);
  });

  it('stops when its injector is destroyed', () => {
    TestBed.resetTestingModule();
    clock.advance(KEEP_ALIVE_INTERVAL_MS);
    expect(pings).toBe(0);
  });
});

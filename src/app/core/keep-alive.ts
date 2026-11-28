import { DOCUMENT, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { exhaustMap, filter } from 'rxjs';
import { ApiService } from './api.service';
import { CLOCK } from './clock';
import { KEEP_ALIVE_INTERVAL_MS } from './config';

/**
 * For the shell's constructor: while the tab is visible, pings `GET /api/health` every `KEEP_ALIVE_INTERVAL_MS`,
 * so the free API host does not fall asleep in the middle of a session (ADR 005). A hidden tab does not ping, so a
 * forgotten one does not keep the host awake; once it is shown again, the next tick pings at once.
 */
export function keepApiAwake(): void {
  const api = inject(ApiService);
  const clock = inject(CLOCK);
  const document = inject(DOCUMENT);
  // Opening the site reaches the API anyway (the catalog), so the first ping is due one interval later.
  let lastPing = clock.now();
  clock.ticks
    .pipe(
      filter(
        () =>
          document.visibilityState === 'visible' &&
          clock.now() - lastPing >= KEEP_ALIVE_INTERVAL_MS,
      ),
      exhaustMap(() => {
        lastPing = clock.now();
        // `health` never errors, so a failed ping does not end the stream.
        return api.health();
      }),
      takeUntilDestroyed(inject(DestroyRef)),
    )
    .subscribe();
}

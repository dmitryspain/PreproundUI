import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router, Routes } from '@angular/router';
import { map, take } from 'rxjs';
import { AccountHistoryService } from './core/account-history.service';
import { AuthStore } from './core/auth.store';
import { THEORY_ENABLED } from './core/config';
import { HistoryStore } from './core/history.store';
import { SuggestAccess } from './core/suggest-access';
import { TestSessionService } from './core/test-session.service';
import { HistoryList } from './history/history-list';
import { HistoryResult, historyId } from './history/history-result';
import { Home } from './home/home';
import { Privacy } from './privacy/privacy';
import { Result } from './result/result';
import { Settings } from './settings/settings';
import { Setup } from './setup/setup';
import { TestRun } from './test-run/test-run';

/** The test lives only in memory: after a reload, a direct link or the end of the test there is nothing to show. */
const testInProgress: CanActivateFn = () =>
  inject(TestSessionService).inProgress() || inject(Router).createUrlTree(['/']);

/**
 * Leaving a running test loses its answers, so the test page asks first (spec 3.2); "leave" drops the test.
 * Finishing it, by the button or by the timer, sets the result before going to `/result` and passes without asking.
 */
export const leaveTest: CanDeactivateFn<TestRun> = async (component) => {
  const sessions = inject(TestSessionService);
  if (!sessions.inProgress()) {
    return true;
  }
  if (!(await component.confirmLeave())) {
    return false;
  }
  sessions.abandon();
  return true;
};

/** The result is kept in memory too, so a reload or a direct link to `/result` goes back to the start page. */
const hasResult: CanActivateFn = () =>
  inject(TestSessionService).result() !== null || inject(Router).createUrlTree(['/']);

/**
 * An entry that is not kept (a deleted one, a cleared history, a typo) sends to the list instead. Signed in, the
 * account is asked (spec 5.6): only its "no such entry" redirects. A failed request opens the page, which explains
 * it and offers to try again, and so does a slow one at the cold start hint: the page shows the hint while the same
 * request goes on.
 */
const historyEntryExists: CanActivateFn = (route) => {
  const id = historyId(route.paramMap.get('id'));
  const router = inject(Router);
  if (inject(AuthStore).session() === null) {
    return inject(HistoryStore).find(id) !== null || router.createUrlTree(['/history']);
  }
  return inject(AccountHistoryService)
    .loadEntry(id, true)
    .pipe(
      take(1),
      map((load) => (load.kind === 'missing' ? router.createUrlTree(['/history']) : true)),
    );
};

/**
 * The suggestion form exists only with sign-in, and while it is closed to people only for an admin (spec 3.9);
 * otherwise its address leads home. Who is an admin the server tells, so the guard may wait for it.
 */
const suggestAvailable: CanActivateFn = () => {
  const router = inject(Router);
  return inject(SuggestAccess)
    .allowed()
    .then((allowed) => allowed || router.createUrlTree(['/']));
};

/** Moderation is for an admin only (spec 3.10); anyone else, signed in or not, goes home. */
const adminOnly: CanActivateFn = () => {
  const router = inject(Router);
  return inject(SuggestAccess)
    .adminAllowed()
    .then((allowed) => allowed || router.createUrlTree(['/']));
};

/** Theory exists only where the build turns it on (spec 3.11); otherwise its addresses lead home. */
const theoryEnabled: CanActivateFn = () =>
  inject(THEORY_ENABLED) || inject(Router).createUrlTree(['/']);

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'setup', component: Setup },
  { path: 'test', component: TestRun, canActivate: [testInProgress], canDeactivate: [leaveTest] },
  { path: 'result', component: Result, canActivate: [hasResult] },
  { path: 'history', component: HistoryList },
  { path: 'history/:id', component: HistoryResult, canActivate: [historyEntryExists] },
  { path: 'settings', component: Settings },
  { path: 'privacy', component: Privacy },
  // Loaded on demand: few visitors open it, and the start of the app stays within its size budget.
  {
    path: 'suggest',
    loadComponent: () => import('./suggest/suggest').then((module) => module.Suggest),
    canActivate: [suggestAvailable],
  },
  {
    path: 'admin',
    loadComponent: () => import('./admin/admin').then((module) => module.Admin),
    canActivate: [adminOnly],
  },
  {
    path: 'theory',
    loadComponent: () => import('./theory/theory-list').then((module) => module.TheoryList),
    canActivate: [theoryEnabled],
  },
  {
    path: 'theory/:id',
    loadComponent: () =>
      import('./theory/theory-article').then((module) => module.TheoryArticlePage),
    canActivate: [theoryEnabled],
  },
  { path: '**', redirectTo: '' },
];

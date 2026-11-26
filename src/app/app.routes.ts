import { inject } from '@angular/core';
import { CanActivateFn, CanDeactivateFn, Router, Routes } from '@angular/router';
import { TestSessionService } from './core/test-session.service';
import { Home } from './home/home';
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

export const routes: Routes = [
  { path: '', component: Home },
  { path: 'setup', component: Setup },
  { path: 'test', component: TestRun, canActivate: [testInProgress], canDeactivate: [leaveTest] },
  { path: 'result', component: Result, canActivate: [hasResult] },
  { path: 'settings', component: Settings },
  { path: '**', redirectTo: '' },
];

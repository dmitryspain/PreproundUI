import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, withInMemoryScrolling, withRouterConfig } from '@angular/router';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Every page opens from its top: the buttons that lead to /result and /test sit at the bottom of a long page.
    // 'computed': when "Back" out of a test is cancelled, the router steps forward to `/test` again
    // instead of overwriting the previous history entry with it.
    provideRouter(
      routes,
      withInMemoryScrolling({ scrollPositionRestoration: 'top' }),
      withRouterConfig({ canceledNavigationResolution: 'computed' }),
    ),
    provideHttpClient()
  ]
};

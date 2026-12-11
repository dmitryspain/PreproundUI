export const environment = {
  // HTTPS only: under the API's https profile its plain HTTP port answers 307,
  // and the browser does not follow a redirect on a CORS preflight.
  apiBaseUrl: 'https://localhost:7120/api',
  // Languages of the interface in the order of the switch, and the one used when neither a saved choice
  // nor the browser names one of them (ADR 006). Read only through LANGUAGES / DEFAULT_LANGUAGE.
  languages: ['uk', 'en'] as const,
  defaultLanguage: 'en' as const,
  // Google sign-in (ADR 007). Empty = no sign-in in the interface; PRP-055 turns it on in production.
  // Read only through GOOGLE_CLIENT_ID.
  googleClientId: '152615280027-9mruqi0sc002mp4qm9f9soppoee8sjoa.apps.googleusercontent.com',
  // The suggestion form (ADR 009, spec 3.9). Off: only an admin sees it, so the owner can try it before it opens.
  // Read only through SUGGESTIONS_ENABLED.
  suggestionsEnabled: true,
  // Theory pages (ADR 010, spec 3.11). Read only through THEORY_ENABLED.
  theoryEnabled: true,
};

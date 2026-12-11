// Replaces environment.ts in the production build only (`fileReplacements` in angular.json),
// so the dev server and the tests keep the local API.
export const environment = {
  // The Render service (ADR 005). A renamed service changes only this line.
  apiBaseUrl: 'https://prepround-api.onrender.com/api',
  // As in environment.ts. Since PRP-031 every topic published in English has all of it: validate rejects
  // a gap (rule 12). Ship only after the prod import of the translation, or English opens without questions.
  languages: ['uk', 'en'] as const,
  defaultLanguage: 'en' as const,
  // Google sign-in (ADR 007). Empty = no sign-in in the interface; PRP-055 turns it on in production.
  // Read only through GOOGLE_CLIENT_ID.
  googleClientId: '152615280027-9mruqi0sc002mp4qm9f9soppoee8sjoa.apps.googleusercontent.com',
  // The suggestion form (ADR 009, spec 3.9). Off: only an admin sees it, so the owner can try it in production
  // before it opens to everyone (PRP-079). Read only through SUGGESTIONS_ENABLED.
  suggestionsEnabled: false,
  // Theory pages (ADR 010, spec 3.11). PRP-092 turns them on after the prod import. Read only through THEORY_ENABLED.
  theoryEnabled: false,
};

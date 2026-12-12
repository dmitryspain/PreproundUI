import type { Message } from './types';
import type { MessageKey } from './uk';

/** English. Typed against the Ukrainian keys: a missing or an extra key fails the build. */
export const en: Record<MessageKey, Message> = {
  /* ---- shell ---- */
  'common.loading': 'Loading…',
  'common.opensInNewTab': '(opens in a new tab)',
  'nav.settings': 'Settings',
  'nav.history': 'History',
  'nav.theory': 'Theory',
  'nav.privacy': 'Privacy',
  'nav.signIn': 'Sign in',
  'nav.account': 'Account',
  'nav.manageAccount': 'Manage account',
  'nav.suggest': 'Suggest a question',
  'nav.admin': 'Moderation',

  /* ---- languages: each in its own language, the same in every dictionary ---- */
  'language.uk': 'Українська',
  'language.en': 'English',

  /* ---- home (/) and setup (/setup) ---- */
  'setup.title': 'Test setup',
  'setup.hero.line1': 'The periodic',
  'setup.hero.line2': 'table of',
  'setup.hero.accent': 'interviews',
  'setup.hero.questions': { one: '{n} question', other: '{n} questions' },
  'setup.hero.pick': '// Pick an element and build a test your way.',
  'setup.table.label': 'Stacks by track',
  'setup.table.topics': 'topics: **{n}**',
  'setup.table.questions': 'questions: **{n}**',
  'setup.table.levels': 'levels: **{levels}**',
  'setup.table.soon': 'soon',
  'setup.table.takeTest': 'Take a test: {stack}',
  'setup.backToTable': 'Back to the stack table',
  'setup.stackStep.title': 'Track and stack',
  'setup.stackStep.sub': 'A stack fills in its own topics, and you can add any other topic.',
  'setup.field': 'Field',
  'setup.direction': 'Track',
  'setup.directionPlaceholder': 'Choose a track',
  'setup.stack': 'Stack',
  'setup.stackPlaceholder': 'Choose a stack',
  'setup.levelsStep.title': 'Levels',
  'setup.levelsStep.sub': 'One or more.',
  'setup.topicsStep.title': 'Questions and topics',
  'setup.topicsStep.sub': 'Split evenly between topics; you can change any of them by hand.',
  'setup.total': 'Number of questions',
  'setup.totalRange': {
    one: 'Between {min} and {n} question.',
    other: 'Between {min} and {n} questions.',
  },
  'setup.topicMax': 'max {max}',
  'setup.topicNone': '0 questions',
  'setup.topicCount': 'Questions from {topic}',
  'setup.removeTopic': 'Remove topic {topic}',
  'setup.noTopics': 'Choose a stack or add a topic.',
  'setup.addTopic': 'Add topic',
  'setup.searchPlaceholder': 'Search by name',
  'setup.searchLabel': 'Search topics by name',
  'setup.nothingFound': 'Nothing found.',
  'setup.distributed': 'Distributed **{distributed}** of {total}',
  'setup.notEnough': {
    one: 'Add more topics or levels ({n} question available).',
    other: 'Add more topics or levels ({n} questions available).',
  },
  'setup.timerOn': 'Timer: {minutes} min',
  'setup.timerOff': 'Timer: off',
  'setup.timerSub':
    'One timer for the whole test. When time runs out, unanswered questions count as wrong.',
  'setup.start': 'Start',
  'setup.emptyCatalog': 'The catalog is empty.',
  'setup.slowCatalog': 'The server is waking up after being idle, which can take up to a minute.',

  /* ---- test (/test) ---- */
  'test.timeLeft': '{time} left',
  'test.options': 'Answer options',
  'test.multiple': 'Select all that apply',
  'test.check': 'Check',
  'test.previous': 'Previous',
  'test.next': 'Next',
  'test.grid': 'Test questions',
  'test.cell': 'Question {number}: {state}',
  'test.state.unanswered': 'not answered',
  'test.state.answered': 'answered',
  'test.state.correct': 'checked, correct',
  'test.state.incorrect': 'checked, incorrect',
  'test.confirm': {
    one: '{n} question has no answer and will count as wrong. Finish the test?',
    other: '{n} questions have no answer and will count as wrong. Finish the test?',
  },
  'test.confirmFinish': 'Finish',
  'test.continue': 'Continue test',
  'test.finish': 'Finish test',
  'test.leave': "Leave the test? Your answers won't be saved.",
  'test.leaveConfirm': 'Leave',
  'test.leaveCancel': 'Stay',

  /* ---- answers and verdicts (/test and /result) ---- */
  'answer.correct': 'correct',
  'answer.yours': 'your answer',
  'verdict.correct': 'Correct',
  'verdict.incorrect': 'Incorrect',
  'verdict.unanswered': 'Not answered',

  /* ---- result (/result) ---- */
  'result.eyebrow': 'Test complete',
  'result.title': 'Result',
  'result.retry': 'Retake with the same settings',
  'result.newSetup': 'Set up a new test',
  'result.retryLanguage':
    'There are not enough questions in this language for these settings. Change them on the setup page.',
  'result.score': '{correct} of {total}',
  'result.elapsed': 'Time spent: {time}',
  'result.topics.title': 'Topics',
  'result.topics.sub': 'From the weakest to the strongest.',
  'result.topics.theory': 'Read the theory',
  'result.review': 'Review',
  'result.onlyMistakes': 'Only mistakes ({n})',
  'result.questionMeta': 'Question {number} · {topic} · {level}',
  'result.noMistakes': 'No mistakes.',
  'result.sources': 'Learn more',
  'result.saveFailed': 'Could not save the result on this device.',

  /* ---- history (/history, /history/:id) ---- */
  'history.eyebrow': 'Your tests',
  'history.title': 'History',
  'history.sub': 'Kept only on this device.',
  'history.subAccount': 'Kept in your account and the same on all your devices.',
  'history.empty': 'The history is empty.',
  'history.entryTitle': 'Result',
  'history.back': 'Back to history',
  'history.clear': 'Clear history',
  'history.clearQuestion':
    'Clear the history? The results and the list of questions already seen will be deleted from this device.',
  'history.clearQuestionAccount':
    'Clear the history of the account? The results and the list of questions already seen will be deleted from the account on all devices.',
  'history.clearConfirm': 'Clear',
  'history.clearCancel': 'Cancel',
  'history.slow': 'The server is waking up after being idle, which can take up to a minute.',
  'history.retry': 'Try again',
  'history.retakeUnavailable':
    "There aren't enough questions for these settings now. Change them on the setup page.",
  'history.review.unavailable': "This entry can't be reviewed: it is damaged.",
  'history.review.updated':
    'The question was updated after this test; the marks follow the new version.',
  'history.review.missing': {
    one: '{n} question of this test is no longer in the catalog.',
    other: '{n} questions of this test are no longer in the catalog.',
  },

  /* ---- settings (/settings) ---- */
  'settings.eyebrow': 'Personalization',
  'settings.title': 'Settings',
  'settings.savedOnDevice': 'Saved on this device only.',
  'settings.language.title': 'Language',
  'settings.theme.title': 'Theme',
  'settings.accent.title': 'Accent color',
  'settings.accent.sub':
    'The color of buttons and highlights. The theme sets its brightness, so text stays readable.',
  'settings.accent.reset': 'Theme color',
  'settings.accent.hue': 'Accent hue',
  'settings.account.title': 'Account',
  'settings.account.sub': 'Signing in is optional: without it, everything works on this device.',
  'settings.account.signedInAs': 'Signed in as {name} ({email})',
  'settings.account.signOut': 'Sign out',
  'settings.account.signOutQuestion': {
    one: 'Sign out? {n} result is not saved to the account yet — it will stay on this device.',
    other:
      'Sign out? {n} results are not saved to the account yet — they will stay on this device.',
  },
  'settings.account.signOutConfirm': 'Sign out',
  'settings.account.signOutCancel': 'Cancel',
  'settings.account.export': 'Download my data',
  'settings.account.delete': 'Delete account',
  'settings.account.deleteQuestion':
    'Delete the account and everything saved in it? It is gone from the working database at once; the database backups at Neon keep it for a while, until their restore window passes.',
  'settings.account.deleteConfirm': 'Delete',
  'settings.account.deleteCancel': 'Cancel',
  'settings.account.privacy': 'What we keep',
  'settings.account.googleUnavailable':
    'Could not load Google sign-in. Check your network or ad blocker and reload the page.',
  'settings.transfer.question': {
    one: 'This device has {n} test. Move it to the account?',
    other: 'This device has {n} tests. Move them to the account?',
  },
  'settings.transfer.questionSeen':
    'This device has a list of questions already seen. Move it to the account?',
  'settings.transfer.confirm': 'Move',
  'settings.transfer.later': 'Not now',
  'settings.transfer.button': 'Move from this device',
  'settings.transfer.buttonCount': 'Move from this device ({n})',
  'settings.transfer.running': 'Moving…',
  'settings.transfer.progress': 'Moved {done} of {total}',
  'settings.transfer.failed':
    'Could not move them: the server is unavailable or busy. The data stays on this device; try again.',
  'settings.transfer.partial': 'Some tests could not be moved. They stay on this device.',
  'settings.transfer.seenRefused':
    'The list of questions already seen could not be moved. It stays on this device.',

  /* ---- suggest a question (/suggest) ---- */
  'suggest.eyebrow': 'Your question',
  'suggest.title': 'Suggest a question',
  'suggest.sub':
    'Were you asked something interesting at an interview? Share it: we check the question, rewrite it in our own words, add an explanation and sources, and only then show it in tests.',
  'suggest.signIn.title': 'Sign-in needed',
  'suggest.signIn.text':
    'To suggest a question, sign in with Google: we will write to the email of that account about the outcome of the review.',
  'suggest.topicStep.title': 'Topic and level',
  'suggest.topic': 'Topic',
  'suggest.topicPlaceholder': 'Choose a topic',
  'suggest.level': 'Level',
  'suggest.levelPlaceholder': 'Choose a level',
  'suggest.questionStep.title': 'Question',
  'suggest.text': 'Question text',
  'suggest.code': 'Code',
  'suggest.optional': '(optional)',
  'suggest.optionsStep.title': 'Answer options',
  'suggest.optionsStep.sub':
    'Exactly four different options. Mark one to three of them as correct.',
  'suggest.option': 'Option {number}',
  'suggest.correct': 'Correct',
  'suggest.extraStep.title': 'Explanation and source',
  'suggest.explanation': 'Explanation',
  'suggest.sourceUrl': 'Link to a source',
  'suggest.sendStep.title': 'Sending',
  'suggest.consent':
    'I wrote this question myself and allow Prepround to edit and publish it without attribution',
  'suggest.confirm':
    'Confirm your email and send: Google confirms the address we will write to about the outcome of the review.',
  'suggest.send': 'Send',
  'suggest.hint.topic': 'Choose a topic.',
  'suggest.hint.level': 'Choose a level.',
  'suggest.hint.text': '{min} to {max} characters.',
  'suggest.hint.code': 'At most {max} characters.',
  'suggest.hint.options': 'Fill in all four options, each up to {max} characters.',
  'suggest.hint.optionsDistinct': 'The options must differ.',
  'suggest.hint.correct': 'Mark {min} to {max} options as correct.',
  'suggest.hint.explanation': 'At most {max} characters.',
  'suggest.hint.sourceUrl':
    'The address must start with https:// and be at most {max} characters long.',
  'suggest.hint.consent': 'Tick the consent box.',
  'suggest.hint.incomplete':
    'To send, fill in the required fields, mark the correct options and tick the consent box.',
  'suggest.sent.title': 'Thank you!',
  'suggest.sent.text':
    'Your question is under review. Once it is reviewed, we will write to {email}',
  'suggest.sent.another': 'Suggest another one',
  'suggest.error.credential': 'Google did not confirm your email. Confirm it again and send.',
  'suggest.error.identityMismatch':
    'The email was confirmed with another Google account. Choose the account you are signed in with.',
  'suggest.error.emailUnverified':
    'Google has not verified the address of this account, so we could not write to you.',
  'suggest.error.consent': 'Tick the consent box.',
  'suggest.error.language': 'Suggestions in this language are not accepted yet.',
  'suggest.error.topic':
    'This topic is no longer in the catalog. Reload the page and choose another one.',
  'suggest.error.level': 'This level does not exist for the chosen topic. Reload the page.',
  'suggest.error.text': 'The question text must be 10 to 600 characters long.',
  'suggest.error.code': 'The code must be at most 2000 characters long.',
  'suggest.error.options': 'Exactly four different options are needed, each up to 300 characters.',
  'suggest.error.correctCount': 'Mark one to three options as correct.',
  'suggest.error.explanation': 'The explanation must be at most 1500 characters long.',
  'suggest.error.sourceUrl': 'The link must be an https:// address of up to 500 characters.',
  'suggest.error.tooManyPending':
    'Several of your questions are still under review. Suggest a new one once we have answered them.',
  'suggest.error.queueFull': 'Too many questions are under review right now. Try again later.',
  'suggest.error.tooLarge': 'The suggestion is too large. Shorten the text.',

  /* ---- moderation (/admin) ---- */
  'admin.eyebrow': 'Suggested questions',
  'admin.title': 'Moderation',
  'admin.tabs': 'Suggestion status',
  'admin.status.pending': 'Pending',
  'admin.status.approved': 'Approved',
  'admin.status.rejected': 'Rejected',
  'admin.status.published': 'Published',
  'admin.reload': 'Reload',
  'admin.empty': 'Nothing here yet.',
  'admin.topic': 'Topic',
  'admin.level': 'Level',
  'admin.language': 'Language',
  'admin.createdAt': 'Sent',
  'admin.correct': 'Correct',
  'admin.explanation': 'Explanation',
  'admin.source': 'Source',
  'admin.rejectedFor': 'Rejected as: {reason}',
  'admin.reviewNote': 'Note: {note}',
  'admin.publishedAs': 'Question in the catalog: {id}',
  'admin.mailPending': 'Letter not sent',
  'admin.notify': 'Send again',
  'admin.approve': 'Approve',
  'admin.reject': 'Reject',
  'admin.publish': 'Publish',
  'admin.cancel': 'Cancel',
  'admin.reason': 'Reason',
  'admin.reasonPlaceholder': 'Choose a reason',
  'admin.reason.duplicate': 'Duplicate',
  'admin.reason.incorrect': 'Incorrect',
  'admin.reason.unclear': 'Unclear',
  'admin.reason.off-topic': 'Off topic',
  'admin.reason.other': 'Other',
  'admin.note': 'Note for the author',
  'admin.questionId': 'Question id in the catalog',
  'admin.questionIdHelp': 'Only a question already imported into the catalog can be published.',
  'admin.hint.reason': 'Choose a reason.',
  'admin.hint.note': 'At most {max} characters.',
  'admin.hint.questionId': 'Enter the question id.',
  'admin.mailNotSent':
    'The status changed, but the letter was not sent. Send it again from the “{status}” tab.',
  'admin.mailStillNotSent': 'The letter was not sent again. Try later.',
  'admin.error.forbidden': 'This account can no longer moderate.',
  'admin.error.notFound': 'This suggestion no longer exists. Reload the list.',
  'admin.error.invalidTransition':
    'The status of the suggestion has already changed. Reload the list.',
  'admin.error.questionNotPublished':
    'There is no active question with this id in the catalog. Import it first.',
  'admin.error.nothingToNotify': 'The letter is already sent.',

  /* ---- privacy (/privacy) ---- */
  'privacy.eyebrow': 'Your data',
  'privacy.title': 'Privacy',
  'privacy.updated': 'Last updated {date}',
  'privacy.owner.title': 'Who is responsible',
  'privacy.owner.text':
    'The author of Prepround is responsible for the data described on this page.',
  'privacy.owner.contact': 'For questions about your data, write to',
  'privacy.local.title': 'Without signing in',
  'privacy.local.text':
    'Your test history, the list of questions already seen and the settings (language, theme, accent) are kept only in the browser on this device. When you start a test, the server receives its settings together with the ids of questions already seen, so as not to repeat them, and keeps none of it.',
  'privacy.local.erase':
    'The "Clear history" button on the History page erases the history and the questions already seen; clearing the site data in the browser erases everything.',
  'privacy.account.title': 'Account (Google sign-in)',
  'privacy.account.stored.title': 'What we keep',
  'privacy.account.stored.text':
    'After you sign in with Google, the server keeps the identifier of your Google account (the sub field), the dates the account was created and last signed in, your test results and the list of questions already seen. The app gets your email, name and the address of your profile photo from Google only to show them: they stay on this device together with the session key and are not kept on the server. The photo itself is loaded by your browser from Google’s servers (lh3.googleusercontent.com), so Google sees that request, including your IP address. For signing in, the server also keeps session records: a hash of the session key (not the key itself) and the dates the session was created and last used. If you answered “Not now” to moving this device’s history to the account, after you sign out the device keeps only a de-identified mark of that (a hash of the account identifier).',
  'privacy.account.purpose.title': 'Why',
  'privacy.account.purpose.text':
    'So that your history and the questions already seen are the same on all your devices. You turn this sync on yourself by signing in; the legal basis is providing the service you asked for (GDPR Art. 6(1)(b)).',
  'privacy.account.retention.title': 'How long',
  'privacy.account.retention.text':
    'The data is kept as long as the account exists. A session on a device ends after 60 days without use, and then you need to sign in again. After an account is deleted, its data may remain for a while in the database backups at Neon until their restore window passes.',
  'privacy.account.rights.title': 'Your rights',
  'privacy.account.rights.text':
    'You can download all your data as a file or delete your account on the Settings page, with no emails and no waiting. Deleting erases everything from the working database at once; the backups at Neon keep it until their restore window passes.',
  'privacy.account.revoke': "Revoke this site's access to your Google account:",
  'privacy.suggestions.title': 'Suggested questions',
  'privacy.suggestions.stored':
    'If you suggest a question, the server keeps its text (question, code, options, explanation, source link), topic, level, language, date, review status, its link to your account and the email of your Google account, which Google confirms at the moment you send it.',
  'privacy.suggestions.purpose':
    'The email is needed only to write to you about the outcome of the review: approved, rejected or published. The legal basis is providing the service you asked for (GDPR Art. 6(1)(b)).',
  'privacy.suggestions.retention':
    'The email is deleted after the last letter, "rejected" or "published". The suggestion itself is kept as long as the account exists. After the account is deleted, the suggestion stays with no link to you and no email: we may use its text in the catalog, which you agreed to when sending it.',
  'privacy.suggestions.rights':
    '"Download my data" saves your suggestions too. "Delete account" erases the email and the link between the suggestions and you.',
  'privacy.suggestions.mail':
    'Letters are sent by Resend (Plus Five Five, Inc., USA): to send them, it receives your address and the text of the letter and keeps them under its own rules.',
  'privacy.analytics.title': 'Analytics',
  'privacy.analytics.text':
    'Visits are counted by Cloudflare Web Analytics: page views, countries, device types and the sites you came from. It sets no cookies, writes nothing to localStorage and is not tied to signing in.',
  'privacy.hosting.title': 'Hosting and logs',
  'privacy.hosting.text':
    'The site is served by Cloudflare. The API and the database run in Frankfurt (EU): the API on Render, the database on Neon. The API keeps your IP address only in memory, to limit the request rate, and does not write it to the database. The hosting providers keep their own request logs under their own rules.',
  'privacy.age.title': 'Age',
  'privacy.age.text': 'Prepround is not intended for children under 16.',

  /* ---- themes (names Aurora, Daylight, Terminal are brand names in core/themes.ts) ---- */
  'theme.aurora.description': 'Dark glass with a living gradient glow',
  'theme.daylight.description': 'Light, clean and precise',
  'theme.terminal.description': 'A monospace terminal with a phosphor glow',
  'theme.grid.description': 'Light, with a faint graph-paper grid',
  'theme.dots.description': 'Dark, with a fine dot grid',
  'theme.auto.name': 'Auto',
  'theme.auto.description': 'Follows the system: Aurora when dark, Daylight when light',

  /* ---- accent presets, by ACCENT_PRESETS id ---- */
  'accent.violet': 'Violet',
  'accent.indigo': 'Indigo',
  'accent.sky': 'Sky blue',
  'accent.emerald': 'Emerald',
  'accent.lime': 'Lime',
  'accent.amber': 'Amber',
  'accent.coral': 'Coral',
  'accent.raspberry': 'Raspberry',

  /* ---- /theory and /theory/:id (spec 3.11) ---- */
  'theory.title': 'Theory by topic',
  'theory.empty': 'There is no theory in this language yet.',
  'theory.minutes': '{n} min',
  'theory.updated': 'Updated {date}',
  'theory.contents': 'Contents',
  'theory.upTo': 'Up to level',
  'theory.allLevels': 'all',
  'theory.hidden': {
    one: '{n} section of a higher level is hidden.',
    other: '{n} sections of a higher level are hidden.',
  },
  'theory.interview': 'Asked at interviews',
  'theory.sources': 'Sources',
  'theory.more': 'More on this topic',
  'theory.notFound': 'This article is not available in this language.',
  'theory.all': 'All theory',
  'theory.retry': 'Try again',

  /* ---- API errors, by status and code (i18n/errors.ts) ---- */
  'errors.catalogChanged':
    'The catalog has been updated. Reload the page and check the distribution.',
  'errors.rejected': 'The server rejected the test settings.',
  'errors.tooManyRequests': 'Too many requests. Try again in a minute.',
  'errors.network': 'Could not reach the server.',
  'errors.server': 'The server could not process the request. Try again later.',
  'errors.requestRejected': 'The server rejected the request.',
  'errors.sessionEnded': 'Your session has ended. Please sign in again.',
  'errors.signInRejected': 'Google did not confirm the sign-in. Please try again.',
  'errors.signInDisabled': 'Sign-in is temporarily unavailable.',
  'errors.theoryNotFound': 'There is no such article.',
};

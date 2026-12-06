import type { Message } from './types';

/**
 * Ukrainian: the source dictionary. Its keys define `MessageKey`, and `en.ts` must have exactly the same keys
 * (a missing or an extra one fails the build). `{name}` marks a parameter, `**text**` marks bold (`richParts`),
 * and a message with plural forms is read through `translatePlural`, which fills `{n}`.
 */
export const uk = {
  /* ---- shell ---- */
  'common.loading': 'Завантаження…',
  'common.opensInNewTab': '(відкривається в новій вкладці)',
  'nav.settings': 'Налаштування',
  'nav.history': 'Історія',
  'nav.privacy': 'Конфіденційність',
  'nav.signIn': 'Увійти',
  'nav.account': 'Акаунт',
  'nav.manageAccount': 'Керувати акаунтом',
  'nav.suggest': 'Запропонувати питання',

  /* ---- languages: each in its own language, the same in every dictionary ---- */
  'language.uk': 'Українська',
  'language.en': 'English',

  /* ---- home (/) and setup (/setup) ---- */
  'setup.title': 'Налаштування тесту',
  'setup.hero.line1': 'Періодична',
  'setup.hero.line2': 'таблиця',
  'setup.hero.accent': 'співбесіди',
  'setup.hero.questions': {
    one: '{n} питання',
    few: '{n} питання',
    many: '{n} питань',
    other: '{n} питання',
  },
  'setup.hero.pick': '// Оберіть елемент і складіть тест під себе.',
  'setup.table.label': 'Стеки за напрямами',
  'setup.table.topics': 'тем: **{n}**',
  'setup.table.questions': 'питань: **{n}**',
  'setup.table.levels': 'рівні: **{levels}**',
  'setup.table.soon': 'скоро',
  'setup.table.takeTest': 'Скласти тест: {stack}',
  'setup.backToTable': 'До таблиці стеків',
  'setup.stackStep.title': 'Напрям і стек',
  'setup.stackStep.sub': 'Стек підставить свої теми, а додати можна будь-яку.',
  'setup.field': 'Галузь',
  'setup.direction': 'Напрям',
  'setup.directionPlaceholder': 'Виберіть напрям',
  'setup.stack': 'Стек',
  'setup.stackPlaceholder': 'Виберіть стек',
  'setup.levelsStep.title': 'Рівні',
  'setup.levelsStep.sub': 'Один або кілька.',
  'setup.topicsStep.title': 'Питання й теми',
  'setup.topicsStep.sub': 'Порівну між темами, кожну можна змінити вручну.',
  'setup.total': 'Кількість питань',
  'setup.totalRange': {
    one: 'Від {min} до {n} питання.',
    few: 'Від {min} до {n} питань.',
    many: 'Від {min} до {n} питань.',
    other: 'Від {min} до {n} питання.',
  },
  'setup.topicMax': 'макс. {max}',
  'setup.topicNone': '0 питань',
  'setup.topicCount': 'Питань з теми {topic}',
  'setup.removeTopic': 'Прибрати тему {topic}',
  'setup.noTopics': 'Виберіть стек або додайте тему.',
  'setup.addTopic': 'Додати тему',
  'setup.searchPlaceholder': 'Пошук за назвою',
  'setup.searchLabel': 'Пошук теми за назвою',
  'setup.nothingFound': 'Нічого не знайдено.',
  'setup.distributed': 'Розподілено **{distributed}** з {total}',
  'setup.notEnough': 'Додайте тем або рівнів (доступно питань: {n}).',
  'setup.timerOn': 'Таймер: {minutes} хв',
  'setup.timerOff': 'Таймер: вимкнено',
  'setup.timerSub':
    'Один на весь тест. Коли час вийде, питання без відповіді стануть неправильними.',
  'setup.start': 'Почати',
  'setup.emptyCatalog': 'Каталог порожній.',
  'setup.slowCatalog': 'Сервер прокидається після простою — це може тривати до хвилини.',

  /* ---- test (/test) ---- */
  'test.timeLeft': 'Залишилось {time}',
  'test.options': 'Варіанти відповіді',
  'test.multiple': 'Кілька правильних відповідей',
  'test.check': 'Перевірити',
  'test.previous': 'Назад',
  'test.next': 'Далі',
  'test.grid': 'Питання тесту',
  'test.cell': 'Питання {number}: {state}',
  'test.state.unanswered': 'без відповіді',
  'test.state.answered': 'з відповіддю',
  'test.state.correct': 'перевірено, правильно',
  'test.state.incorrect': 'перевірено, неправильно',
  'test.confirm': 'Питань без відповіді: {n}. Вони зарахуються як неправильні. Завершити тест?',
  'test.confirmFinish': 'Завершити',
  'test.continue': 'Продовжити тест',
  'test.finish': 'Завершити тест',
  'test.leave': 'Вийти з тесту? Відповіді не збережуться.',
  'test.leaveConfirm': 'Вийти',
  'test.leaveCancel': 'Залишитись',

  /* ---- answers and verdicts (/test and /result) ---- */
  'answer.correct': 'правильна',
  'answer.yours': 'ваша відповідь',
  'verdict.correct': 'Правильно',
  'verdict.incorrect': 'Неправильно',
  'verdict.unanswered': 'Без відповіді',

  /* ---- result (/result) ---- */
  'result.eyebrow': 'Тест завершено',
  'result.title': 'Результат',
  'result.retry': 'Пройти ще раз з тими самими налаштуваннями',
  'result.newSetup': 'Нові налаштування',
  'result.retryLanguage':
    'Цією мовою недостатньо питань для цих налаштувань. Змініть їх на сторінці налаштування.',
  'result.score': '{correct} з {total}',
  'result.elapsed': 'Витрачений час: {time}',
  'result.topics.title': 'Теми',
  'result.topics.sub': 'Від найслабшої до найсильнішої.',
  'result.review': 'Розбір',
  'result.onlyMistakes': 'Лише помилки ({n})',
  'result.questionMeta': 'Питання {number} · {topic} · {level}',
  'result.noMistakes': 'Помилок немає.',
  'result.sources': 'Детальніше',
  'result.saveFailed': 'Не вдалося зберегти результат на пристрої.',

  /* ---- history (/history, /history/:id) ---- */
  'history.eyebrow': 'Ваші тести',
  'history.title': 'Історія',
  'history.sub': 'Зберігається лише на цьому пристрої.',
  'history.subAccount': 'Зберігається в акаунті й однакова на всіх ваших пристроях.',
  'history.empty': 'Історія порожня.',
  'history.entryTitle': 'Результат',
  'history.back': 'До історії',
  'history.clear': 'Очистити історію',
  'history.clearQuestion':
    'Очистити історію? Результати й список уже бачених питань буде видалено з цього пристрою.',
  'history.clearQuestionAccount':
    'Очистити історію акаунта? Результати й список уже бачених питань буде видалено з акаунта на всіх пристроях.',
  'history.clearConfirm': 'Очистити',
  'history.clearCancel': 'Скасувати',
  'history.slow': 'Сервер прокидається після простою — це може тривати до хвилини.',
  'history.retry': 'Спробувати ще',
  'history.retakeUnavailable':
    'Для цих налаштувань зараз недостатньо питань. Змініть їх на сторінці налаштування.',
  'history.review.unavailable': 'Розбір цього запису недоступний: запис пошкоджено.',
  'history.review.updated': 'Питання оновлено після цього тесту, позначки — за новою версією.',
  'history.review.missing': {
    one: '{n} питання цього тесту вже немає в каталозі.',
    few: '{n} питання цього тесту вже немає в каталозі.',
    many: '{n} питань цього тесту вже немає в каталозі.',
    other: '{n} питання цього тесту вже немає в каталозі.',
  },

  /* ---- settings (/settings) ---- */
  'settings.eyebrow': 'Персоналізація',
  'settings.title': 'Налаштування',
  'settings.savedOnDevice': 'Зберігається лише на цьому пристрої.',
  'settings.language.title': 'Мова',
  'settings.theme.title': 'Тема оформлення',
  'settings.accent.title': 'Акцентний колір',
  'settings.accent.sub':
    'Колір кнопок і виділень. Яскравість підбирає тема, тож текст лишається читабельним.',
  'settings.accent.reset': 'Колір теми',
  'settings.accent.hue': 'Відтінок акценту',
  'settings.account.title': 'Акаунт',
  'settings.account.sub': "Вхід необов'язковий: без нього все працює на цьому пристрої.",
  'settings.account.signedInAs': 'Ви увійшли як {name} ({email})',
  'settings.account.signOut': 'Вийти',
  'settings.account.signOutQuestion': {
    one: 'Вийти? {n} результат ще не збережено в акаунті — він лишиться на цьому пристрої.',
    few: 'Вийти? {n} результати ще не збережено в акаунті — вони лишаться на цьому пристрої.',
    many: 'Вийти? {n} результатів ще не збережено в акаунті — вони лишаться на цьому пристрої.',
    other: 'Вийти? {n} результату ще не збережено в акаунті — вони лишаться на цьому пристрої.',
  },
  'settings.account.signOutConfirm': 'Вийти',
  'settings.account.signOutCancel': 'Скасувати',
  'settings.account.export': 'Завантажити мої дані',
  'settings.account.delete': 'Видалити акаунт',
  'settings.account.deleteQuestion':
    'Видалити акаунт і все, що в ньому збережено? Дані одразу зникнуть з робочої бази даних; у резервних копіях у Neon вони ще деякий час лишаються, доки не мине вікно відновлення.',
  'settings.account.deleteConfirm': 'Видалити',
  'settings.account.deleteCancel': 'Скасувати',
  'settings.account.privacy': 'Що ми зберігаємо',
  'settings.account.googleUnavailable':
    'Не вдалося завантажити вхід через Google. Перевірте мережу чи блокувальник реклами й оновіть сторінку.',
  'settings.transfer.question': {
    one: 'На цьому пристрої {n} тест. Перенести його в акаунт?',
    few: 'На цьому пристрої {n} тести. Перенести їх в акаунт?',
    many: 'На цьому пристрої {n} тестів. Перенести їх в акаунт?',
    other: 'На цьому пристрої {n} тесту. Перенести їх в акаунт?',
  },
  'settings.transfer.questionSeen':
    'На цьому пристрої є список уже бачених питань. Перенести його в акаунт?',
  'settings.transfer.confirm': 'Перенести',
  'settings.transfer.later': 'Не зараз',
  'settings.transfer.button': 'Перенести з цього пристрою',
  'settings.transfer.buttonCount': 'Перенести з цього пристрою ({n})',
  'settings.transfer.running': 'Переносимо…',
  'settings.transfer.progress': 'Перенесено {done} з {total}',
  'settings.transfer.failed':
    'Не вдалося перенести: сервер недоступний або зайнятий. Дані лишились на цьому пристрої, спробуйте ще раз.',
  'settings.transfer.partial': 'Деякі тести не вдалося перенести. Вони лишились на цьому пристрої.',
  'settings.transfer.seenRefused':
    'Список уже бачених питань не вдалося перенести. Він лишився на цьому пристрої.',

  /* ---- suggest a question (/suggest) ---- */
  'suggest.eyebrow': 'Ваше питання',
  'suggest.title': 'Запропонувати питання',
  'suggest.sub':
    'Питали на співбесіді щось цікаве? Поділіться: ми перевіримо питання, перепишемо своїми словами, додамо пояснення й джерела і лише тоді покажемо в тестах.',
  'suggest.signIn.title': 'Потрібен вхід',
  'suggest.signIn.text':
    'Щоб запропонувати питання, увійдіть через Google: на пошту цього акаунта ми напишемо, чим закінчився розгляд.',
  'suggest.topicStep.title': 'Тема й рівень',
  'suggest.topic': 'Тема',
  'suggest.topicPlaceholder': 'Виберіть тему',
  'suggest.level': 'Рівень',
  'suggest.levelPlaceholder': 'Виберіть рівень',
  'suggest.questionStep.title': 'Питання',
  'suggest.text': 'Умова',
  'suggest.code': 'Код',
  'suggest.optional': "(необов'язково)",
  'suggest.optionsStep.title': 'Варіанти відповіді',
  'suggest.optionsStep.sub': 'Рівно чотири різні варіанти. Позначте від одного до трьох правильних.',
  'suggest.option': 'Варіант {number}',
  'suggest.correct': 'Правильний',
  'suggest.extraStep.title': 'Пояснення й джерело',
  'suggest.explanation': 'Пояснення',
  'suggest.sourceUrl': 'Посилання на джерело',
  'suggest.sendStep.title': 'Надсилання',
  'suggest.consent':
    'Я сам(а) склав(ла) це питання й дозволяю Prepround змінювати й публікувати його без зазначення авторства',
  'suggest.confirm':
    'Підтвердьте пошту й надішліть: Google підтвердить адресу, на яку ми напишемо про результат розгляду.',
  'suggest.send': 'Надіслати',
  'suggest.hint.topic': 'Виберіть тему.',
  'suggest.hint.level': 'Виберіть рівень.',
  'suggest.hint.text': 'Від {min} до {max} символів.',
  'suggest.hint.code': 'Не більше {max} символів.',
  'suggest.hint.options': 'Заповніть усі чотири варіанти, кожен до {max} символів.',
  'suggest.hint.optionsDistinct': 'Варіанти мають бути різними.',
  'suggest.hint.correct': 'Позначте від {min} до {max} правильних варіантів.',
  'suggest.hint.explanation': 'Не більше {max} символів.',
  'suggest.hint.sourceUrl': 'Адреса має починатися з https:// і мати не більше {max} символів.',
  'suggest.hint.consent': 'Поставте галочку згоди.',
  'suggest.hint.incomplete':
    "Щоб надіслати, заповніть обов'язкові поля, позначте правильні варіанти й поставте галочку згоди.",
  'suggest.sent.title': 'Дякуємо!',
  'suggest.sent.text': 'Ваше питання на модерації. Після розгляду ми напишемо на {email}',
  'suggest.sent.another': 'Запропонувати ще одне',
  'suggest.error.credential': 'Google не підтвердив пошту. Підтвердьте її ще раз і надішліть.',
  'suggest.error.identityMismatch':
    'Пошту підтверджено іншим акаунтом Google. Виберіть той акаунт, яким ви увійшли.',
  'suggest.error.emailUnverified':
    'Google не підтвердив адресу цього акаунта, тож ми не зможемо вам написати.',
  'suggest.error.consent': 'Поставте галочку згоди.',
  'suggest.error.language': 'Цією мовою пропозиції поки не приймаються.',
  'suggest.error.topic': 'Цієї теми вже немає в каталозі. Оновіть сторінку й виберіть іншу.',
  'suggest.error.level': 'Цього рівня немає для вибраної теми. Оновіть сторінку.',
  'suggest.error.text': 'Умова має містити від 10 до 600 символів.',
  'suggest.error.code': 'Код має містити не більше 2000 символів.',
  'suggest.error.options': 'Потрібно рівно чотири різні варіанти, кожен до 300 символів.',
  'suggest.error.correctCount': 'Позначте від одного до трьох правильних варіантів.',
  'suggest.error.explanation': 'Пояснення має містити не більше 1500 символів.',
  'suggest.error.sourceUrl': 'Посилання має бути адресою https:// до 500 символів.',
  'suggest.error.tooManyPending':
    'Кілька ваших питань ще на розгляді. Запропонуйте нове, коли ми відповімо на них.',
  'suggest.error.queueFull': 'Зараз на розгляді забагато питань. Спробуйте пізніше.',
  'suggest.error.tooLarge': 'Пропозиція завелика. Скоротіть текст.',

  /* ---- privacy (/privacy) ---- */
  'privacy.eyebrow': 'Ваші дані',
  'privacy.title': 'Конфіденційність',
  'privacy.updated': 'Оновлено {date}',
  'privacy.owner.title': 'Хто відповідає',
  'privacy.owner.text': 'За дані, описані на цій сторінці, відповідає автор Prepround.',
  'privacy.owner.contact': 'З питань про ваші дані пишіть на',
  'privacy.local.title': 'Без входу',
  'privacy.local.text':
    'Історія тестів, список уже бачених питань і налаштування (мова, тема, акцент) зберігаються лише в браузері на цьому пристрої. Коли ви починаєте тест, сервер отримує його налаштування разом з id уже бачених питань, щоб їх не повторювати, і нічого з цього не зберігає.',
  'privacy.local.erase':
    'Історію й «вже бачені» стирає кнопка «Очистити історію» на сторінці «Історія», а все разом — очищення даних сайту в браузері.',
  'privacy.account.title': 'Акаунт (вхід через Google)',
  'privacy.account.stored.title': 'Що зберігаємо',
  'privacy.account.stored.text':
    "Після входу через Google на сервері зберігаються ідентифікатор вашого акаунта Google (поле sub), дати створення акаунта й останнього входу, результати тестів і список уже бачених питань. Email, ім'я й адресу фото профілю застосунок отримує від Google лише для показу: вони лишаються на цьому пристрої разом із ключем сесії й на сервері не зберігаються. Саме фото ваш браузер завантажує із серверів Google (lh3.googleusercontent.com), тож Google бачить цей запит, зокрема вашу IP-адресу. Для входу сервер також тримає записи сесій: хеш ключа сесії (не сам ключ) і дати її створення й останнього використання. Якщо на питання про перенесення історії з пристрою ви відповіли «Не зараз», після виходу на цьому пристрої лишається лише знеособлена позначка про це (хеш ідентифікатора акаунта).",
  'privacy.account.purpose.title': 'Навіщо',
  'privacy.account.purpose.text':
    'Щоб історія й «вже бачені» були однакові на всіх ваших пристроях. Цю синхронізацію вмикаєте ви самі, коли входите; підстава — надання послуги, яку ви запросили (ст. 6(1)(b) GDPR).',
  'privacy.account.retention.title': 'Скільки',
  'privacy.account.retention.text':
    'Дані зберігаються, доки існує акаунт. Сесія на пристрої закінчується після 60 днів без використання, і тоді треба ввійти знову. Після видалення акаунта його дані ще деякий час можуть лишатися в резервних копіях бази даних у Neon, доки не мине вікно відновлення.',
  'privacy.account.rights.title': 'Ваші права',
  'privacy.account.rights.text':
    'Завантажити всі свої дані файлом або видалити акаунт можна на сторінці «Налаштування», без листів і очікування. Видалення одразу стирає все з робочої бази даних; у резервних копіях у Neon дані лишаються, доки не мине вікно відновлення.',
  'privacy.account.revoke': 'Відкликати доступ цього сайту до акаунта Google:',
  'privacy.suggestions.title': 'Пропозиції питань',
  'privacy.suggestions.stored':
    "Якщо ви пропонуєте питання, на сервері зберігаються його текст (умова, код, варіанти, пояснення, посилання на джерело), тема, рівень, мова, дата, стан розгляду, зв'язок з вашим акаунтом і email вашого акаунта Google — його Google підтверджує в момент надсилання.",
  'privacy.suggestions.purpose':
    'Email потрібен лише для того, щоб написати вам про результат розгляду: схвалено, відхилено чи опубліковано. Підстава — надання послуги, яку ви запросили (ст. 6(1)(b) GDPR).',
  'privacy.suggestions.retention':
    "Email видаляється після останнього листа — «відхилено» або «опубліковано». Сама пропозиція зберігається, доки існує акаунт. Після видалення акаунта пропозиція лишається без зв'язку з вами й без email: її текст ми можемо використати в каталозі, на що ви погодились під час надсилання.",
  'privacy.suggestions.rights':
    "Ваші пропозиції є у файлі «Завантажити мої дані». «Видалити акаунт» стирає email і зв'язок пропозицій з вами.",
  'privacy.suggestions.mail':
    'Листи надсилає сервіс Resend (Plus Five Five, Inc., США): для цього він отримує вашу адресу й текст листа і зберігає їх за своїми правилами.',
  'privacy.analytics.title': 'Аналітика',
  'privacy.analytics.text':
    "Відвідування рахує Cloudflare Web Analytics: перегляди сторінок, країни, типи пристроїв і сайти, з яких перейшли. Він не ставить кукі, нічого не пише в localStorage і не пов'язаний із входом.",
  'privacy.hosting.title': 'Хостинг і журнали',
  'privacy.hosting.text':
    "Сайт роздає Cloudflare. API й база даних працюють у Франкфурті (ЄС): API — на Render, база — на Neon. IP-адресу API тримає лише в пам'яті, щоб обмежувати частоту запитів, і в базу не записує. Хостинги ведуть власні журнали запитів за своїми правилами.",
  'privacy.age.title': 'Вік',
  'privacy.age.text': 'Prepround не призначений для дітей до 16 років.',

  /* ---- themes (names Aurora, Daylight, Terminal are brand names in core/themes.ts) ---- */
  'theme.aurora.description': 'Темна скляна, з живим градієнтним сяйвом',
  'theme.daylight.description': 'Світла, чиста й точна',
  'theme.terminal.description': 'Моноширинний термінал із фосфорним сяйвом',
  'theme.grid.description': 'Світла, тонка сітка, як на міліметровому папері',
  'theme.dots.description': 'Темна, з дрібною крапковою сіткою',
  'theme.auto.name': 'Авто',
  'theme.auto.description': 'Як у системі: темна — Aurora, світла — Daylight',

  /* ---- accent presets, by ACCENT_PRESETS id ---- */
  'accent.violet': 'Фіалковий',
  'accent.indigo': 'Індиго',
  'accent.sky': 'Блакитний',
  'accent.emerald': 'Смарагд',
  'accent.lime': 'Лайм',
  'accent.amber': 'Бурштин',
  'accent.coral': 'Кораловий',
  'accent.raspberry': 'Малиновий',

  /* ---- API errors, by status and code (i18n/errors.ts) ---- */
  'errors.catalogChanged': 'Каталог оновився. Оновіть сторінку й перевірте розподіл.',
  'errors.rejected': 'Сервер відхилив налаштування тесту.',
  'errors.tooManyRequests': 'Забагато запитів. Спробуйте за хвилину.',
  'errors.network': "Не вдалося зв'язатися із сервером.",
  'errors.server': 'Сервер не зміг обробити запит. Спробуйте пізніше.',
  'errors.requestRejected': 'Сервер відхилив запит.',
  'errors.sessionEnded': 'Сесія закінчилась, увійдіть знову.',
  'errors.signInRejected': 'Google не підтвердив вхід, спробуйте ще раз.',
  'errors.signInDisabled': 'Вхід тимчасово недоступний.',
} satisfies Record<string, Message>;

export type MessageKey = keyof typeof uk;

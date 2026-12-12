# Сортировщик

Android-приложение: база людей + сортировщик логистических документов (СМГС) с ИИ-агентом и сохранением в Google Диск.

## Возможности
- **Люди** — карточки (ФИО, телефон, компания, город, метки, заметки). Нечёткий поиск (опечатки, латиница ↔ кириллица, телефон). Под каждым — краткое ИИ-описание, чтобы отличить тёзок.
- **Файлы** — загрузка PDF/фото. ИИ определяет тип (СМГС, CMR, инвойс…), кладёт в папку `Сортировщик/<тип>/` на Google Диске и добавляет строку в Google Таблицу «Сортировщик — СМГС»: откуда, куда, тонны, вагоны, логистическая компания, груз.
- **ИИ-агент** — вопросы по базе: «сколько тонн ушло через X в ноябре?», «кто такой Алексей из Ташкента?».
- ИИ: Claude (Anthropic) или GPT (OpenAI) по API-ключу, вводится в Настройках.

## Скачать APK
Раздел **Releases** — каждая сборка публикуется автоматически (GitHub Actions, `.github/workflows/build-apk.yml`).

## Структура
- `www/` — само приложение (HTML/JS, IndexedDB)
- `android/` — Capacitor-обёртка
- Плагины: `@capgo/capacitor-social-login` (вход Google с доступом к Диску), `@capacitor/filesystem`, `@capacitor/share`

## Режим «По подписке» (Claude и/или ChatGPT)

Приложение отдаёт задачи **мосту** — официальным Claude Code и Codex, вошедшим в ваши подписки. Можно включить одну подписку или обе (вторая подхватывает, если первая упёрлась в лимит). Только для личного пользования.

### На телефоне (Termux)
1. Установить **Termux** с F-Droid или GitHub (не из Play Market): https://github.com/termux/termux-app/releases
2. В Termux одной командой (10–15 мин, ~1 ГБ):
   ```
   curl -fsSL https://raw.githubusercontent.com/bekz0d2209/sortirovshik/main/bridge/termux-setup.sh | bash
   ```
3. Войти в подписки (одну или обе):
   ```
   sort-login-claude
   sort-login-gpt
   ```
4. Запустить мост: `sortbridge` — он покажет **код моста**.
5. В Сортировщике → Настройки → режим «По подписке», галочки Claude / GPT, адрес `http://127.0.0.1:8787`, код моста → «Проверить мост».

Termux должен оставаться запущенным в фоне (в уведомлении). Обновление: `sort-update`.

### На ПК (Windows), телефон в той же Wi-Fi
```
npm i -g @anthropic-ai/claude-code @openai/codex
claude          # войти подпиской, затем /exit
codex login     # войти ChatGPT
bridge\start-pc.bat
```
В приложении адрес: `http://<IP ПК>:8787` и код моста.

## Настройка Google
1. console.cloud.google.com → новый проект → включить **Google Drive API** и **Google Sheets API**.
2. OAuth consent screen → External, добавить свой Gmail в Test users.
3. Credentials → OAuth client ID:
   - тип **Web application** → его Client ID вставить в приложение (Настройки);
   - тип **Android**: package `uz.sortirovshik.app` + SHA-1 ключа подписи.

## Локальная сборка
```
npm ci
npx cap sync android
cd android && ./gradlew assembleDebug   # нужен JDK 21 и Android SDK
```

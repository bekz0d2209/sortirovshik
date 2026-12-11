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

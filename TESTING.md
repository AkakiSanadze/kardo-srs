# Kardo — Living Functional Test Plan (`TESTING.md`)

> **Policy:** Every feature addition, modification, or bug fix MUST update this test plan and its corresponding automated tests (`tests/*.test.js`), and pass `node --test tests/*.test.js` prior to commit.

---

## 1. Automated Unit Tests (`node --test tests/*.test.js`)

| Test File | Module Covered | Verified Scenarios |
|---|---|---|
| `tests/sm2.test.js` | `js/sm2.js`, `js/views/studyView.js` | New → `3d` → `6d` → `interval × easeFactor` progression; penalty-free `Again` on brand-new cards vs `lapses+1` & `ease-0.2` on studied cards; strictly increasing `Hard < Good < Easy` (`1d / 3d / 5d` on first review); `easeFactor` floor at `1.3`; `isCardNew`, `isReviewDue`, `getCardMaturity`; local calendar `toLocalDateKey` immunity to `00:30` vs `23:30`; `previewIntervals` & `formatInterval` (KA/EN); `createStudySession` (Review Due first, New cards chronological `1 -> 2 -> 3`, Practice shuffle); `applyRatingToSession` & `applyPracticeStepToSession` Undo support. |
| `tests/markdown.test.js` | `js/markdown.js` | Neutralizing `<script>`, `<img onerror=...>`, quotes & HTML injection; fenced code blocks (including `c++`/`c#` and trailing spaces) with copy button & language badge; inline code; bold/italic/headings/lists; Cloze `{{answer}}` & `{{answer::hint}}` hidden vs revealed states; `stripFormattingPreview` with colons inside Cloze answers. |
| `tests/importer.test.js` | `js/importer.js` | Parsing `Front :: Back`, `Front | Back`, `Front\tBack` (TSV), standalone Cloze lines, Cloze with hint `{{ans::hint}}` + note `:: note`, skipping empty/comment/malformed lines. |
| `tests/stats.test.js` | `js/stats.js` | `computeCurrentStreak` & `computeStats` (studied today, studied yesterday, broken streak); best streak across gaps; 30-day Retention % by unique `(cardId, dateKey)` outcome; New/Learning/Mastered maturity breakdown; 112-day (16-week) Heatmap generation & activity levels. |
| `tests/db-backup.test.js` | `js/backup.js`, `js/db.js` | `createBackupPayload` for full & single-deck scope; `validateBackupPayload` rejecting corrupted JSON, arrays, wrong app IDs, orphan cards, and orphan reviewLogs; `planImportMerge` in `merge` (no duplicates, newer `updatedAt` wins, clears restored tombstones) and `replace` (tombstones replaced-away items) modes; `buildCardRecord` new/edit normalization, SM-2 preservation, explicit image removal (`null`), and required `deckId`/`front` validation; 50-card AI terminology sample deck (`AI_SAMPLE_CARDS_KA` / `AI_SAMPLE_CARDS_EN`) integrity. |
| `tests/sync.test.js` | `js/backup.js`, `api/sync.js` | Two-way `planSyncMerge` across concurrent Telegram/Web edits, `deletedIds` tombstone enforcement (deleted cards/decks/undone logs do not resurrect), and constant-time `verifyBearerToken`. |
| `tests/i18n.test.js` | `js/i18n.js` | 100% key parity between `ka` and `en` dictionaries; placeholder interpolation (`t(lang, key, params)`). |

---

## 2. End-to-End Functional Test Matrix (Desktop + Mobile 390px)

| # | Area | Test Cases & Expected Behavior |
|---|---|---|
| 1 | **Onboarding** | Empty DB shows onboarding state; clicking `Load Sample Deck` creates sample deck with Basic, Code, and Cloze cards. |
| 2 | **Decks CRUD** | Create deck (name, description, color); edit deck; cascade delete deck with confirmation; verify separated `Due` (review due) / `New` / `Total` counts & mastery bar; empty deck shows `+ Add Card`; `Due + New = 0` shows `Practice Mode` / `Practice All`; export single deck JSON. |
| 3 | **Cards CRUD & Media** | Create/edit/delete Basic & Cloze cards (with `Ctrl/Cmd+Enter` submit & **Save & Add Another** preserving deck/type/tags); auto-switches to Cloze when `{{...}}` is typed; validates Basic back (text or image) and Cloze `{{...}}` syntax; clicking `+ Add Card` / `Bulk Import` with 0 decks opens New Deck first and continues afterward; Markdown toolbar (`B`, `Code`) inserts into active front/back textarea; Live Preview updates (with working `Copy` code button); image Paste (`Ctrl+V`), Upload compression, and Removal on edit; Cards library separates maturity (`New`/`Learning`/`Mastered`) from `Due` badge & filters accurately. |
| 4 | **Bulk Import** | Paste multi-line `::`, `|`, TSV, and Cloze lines; verify live detected/skipped count; import preserves line order (`createdAt`) and updates deck card count. |
| 5 | **Study Session (SM-2, Undo, Edit, Delete, Practice)** | Queue shows Review Due cards first, then New cards in `1 -> 2 -> 3` creation order; displays deck badge (in Study All) & New/Due pill; flip via click (ignoring text selection) & `Space`; Cloze hidden → revealed; rate via buttons & `1/2/3/4` with distinct intervals; `Again` re-queues at session end (without penalizing brand-new cards); **Undo (`↩️` / `Ctrl+Z`)** works in both SM-2 and Practice modes; **Quick Edit (`✏️` / `E`)** & **Delete (`🗑️`)** update queue & undo stack immediately; **Practice Mode** shuffles cards without changing SM-2 dates or stats. |
| 6 | **Progress & Heatmap** | Completing SM-2 reviews updates Current/Best Streak, Reviewed Today, 30d Retention % (unique card-day), Maturity bar, and today's Heatmap cell immediately. |
| 7 | **JSON Backup & Storage Safety** | Export full backup updates `Last backup` timestamp; `Replace` restores wiped DB and tombstones removed items for Cloud Sync; `Merge` combines without duplicating IDs and restores tombstoned items; `Delete All Data` tombstones deleted items and syncs; invalid JSON shows error toast; `Persistent` storage status displayed. |
| 8 | **Theme, Language & Responsive** | `System` / `Light` / `Dark` switch persists across reload & tabs; sidebar theme segmented control stays strictly inside the `248px` sidebar in both `KA` and `EN`; `KA` ↔ `EN` switches all labels/placeholders immediately; Desktop sidebar vs Mobile bottom bar (`390px`) with zero horizontal overflow. |
| 9 | **PWA & Offline** | Valid `manifest.json` + PNG icons (`180`, `192`, `512`); Service Worker registers cleanly (bypassing `/api/*` cache); 0 console errors; app loads & studies offline. |
| 10 | **Cloud Sync & Tombstones** | Entering `Sync Token` in Progress view connects & merges with `/api/sync` (Private Vercel Blob store, zero GitHub tokens); invalid token shows error toast without overwriting local DB; edits/deletes/reviews sync automatically across devices; deleted items remain deleted after merge. |
| 11 | **Hermes CLI & Telegram** | `kardo_cli.py` supports `decks`, `create-deck`, `add-card`, `add-bulk`, `edit-card`, `delete-card`, `next-due`, `rate`, `stats`, and `reminder` (UTF-8 Georgian safe) synced with live `/api/sync`. |

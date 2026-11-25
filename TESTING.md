# Kardo — Living Functional Test Plan (`TESTING.md`)

> **Policy:** Every feature addition, modification, or bug fix MUST update this test plan and its corresponding automated tests (`tests/*.test.js`), and pass `node --test tests/*.test.js` prior to commit.

---

## 1. Automated Unit Tests (`node --test tests/*.test.js`)

| Test File | Module Covered | Verified Scenarios |
|---|---|---|
| `tests/sm2.test.js` | `js/sm2.js` | New → 1d → 6d → `interval × easeFactor` progression; Again resets `repetitions=0, interval=0` and increments `lapses`; Hard/Good/Easy ease adjustments; `easeFactor` floor at `1.3`; local calendar `toLocalDateKey` immunity to late-night/early-morning hours (`00:30` vs `23:30`); `previewIntervals` & `formatInterval` (KA/EN). |
| `tests/markdown.test.js` | `js/markdown.js` | Neutralizing `<script>`, `<img onerror=...>`, quotes & HTML injection; fenced code blocks with copy button & language badge; inline code; bold/italic/headings/lists; Cloze `{{answer}}` & `{{answer::hint}}` hidden vs revealed states; multiple Cloze items per card. |
| `tests/importer.test.js` | `js/importer.js` | Parsing `Front :: Back`, `Front | Back`, `Front\tBack` (TSV), standalone Cloze lines, Cloze with hint `{{ans::hint}}` + note `:: note`, skipping empty/comment/malformed lines. |
| `tests/stats.test.js` | `js/stats.js` | Current streak (studied today, studied yesterday, broken streak); best streak across gaps; 30-day Retention % calculation; New/Learning/Mastered maturity breakdown; 112-day (16-week) Heatmap generation & activity levels. |
| `tests/db-backup.test.js` | `js/backup.js`, `js/db.js` | `createBackupPayload` for full & single-deck scope; `validateBackupPayload` rejecting corrupted JSON, arrays, wrong app IDs, or orphan cards; `planImportMerge` in `merge` (no duplicates, newer `updatedAt` wins) and `replace` modes; `buildCardRecord` new/edit normalization, SM-2 preservation, explicit image removal (`null`), and required `deckId`/`front` validation. |
| `tests/sync.test.js` | `js/backup.js`, `api/sync.js` | Two-way `planSyncMerge` across concurrent Telegram/Web edits, `deletedIds` tombstone enforcement (deleted cards/decks/undone logs do not resurrect), and constant-time `verifyBearerToken`. |
| `tests/i18n.test.js` | `js/i18n.js` | 100% key parity between `ka` and `en` dictionaries; placeholder interpolation (`t(lang, key, params)`). |
| *(Study session)* | `js/views/studyView.js` | `applyRatingToSession` removes non-Again cards, re-queues `Again` cards to tail, and preserves `previousCard` snapshot for Undo. |

---

## 2. End-to-End Functional Test Matrix (Desktop + Mobile 390px)

| # | Area | Test Cases & Expected Behavior |
|---|---|---|
| 1 | **Onboarding** | Empty DB shows onboarding state; clicking `Load Sample Deck` creates sample deck with Basic, Code, and Cloze cards. |
| 2 | **Decks CRUD** | Create deck (name, description, color); edit deck; cascade delete deck with confirmation; verify Due/New/Total counts & mastery bar; export single deck JSON. |
| 3 | **Cards CRUD & Media** | Create/edit/delete Basic & Cloze cards (with `Ctrl/Cmd+Enter` submit); clicking `+ Add Card` / `Bulk Import` with 0 decks shows a guidance toast, opens New Deck, and automatically continues to the Card/Bulk modal after saving; Card/Deck/Bulk modals keep `.modal-footer` (`Save`) pinned & visible while `.modal-body` scrolls cleanly on laptop (`660px`–`720px` height) and mobile (`390px`) viewports; Markdown mini-toolbar (`B`, `Code`, `{{Cloze}}`, `🖼️`); Live Preview updates on typing; image Paste (`Ctrl+V`), Upload compression, and Removal on edit; search + deck/status/tag filters (auto-resetting deleted deck filters). |
| 4 | **Bulk Import** | Paste multi-line `::`, `|`, TSV, and Cloze lines; verify live detected/skipped count; import updates deck card count. |
| 5 | **Study Session (SM-2, Undo, Edit, Practice)** | Flip via click & `Space`; Cloze hidden → revealed; rate via buttons & `1/2/3/4`; `Again` re-queues at session end; **Undo (`↩️` / `Ctrl+Z`)** restores previous SM-2 state & deletes review log; **Quick Edit (`✏️` / `E`)** updates active card immediately; **Practice Mode** runs without changing SM-2 dates or stats; reload (`F5`) preserves DB progress. |
| 6 | **Progress & Heatmap** | Completing SM-2 reviews updates Current/Best Streak, Reviewed Today, Retention %, Maturity bar, and today's Heatmap cell immediately. |
| 7 | **JSON Backup & Storage Safety** | Export full backup updates `Last backup` timestamp; `Replace` restores wiped DB; `Merge` combines without duplicating IDs; invalid JSON shows error toast; `Persistent` storage status displayed. |
| 8 | **Theme, Language & Responsive** | `System` / `Light` / `Dark` switch persists across reload & tabs; sidebar theme segmented control stays strictly inside the `248px` sidebar in both `KA` and `EN`; `KA` ↔ `EN` switches all labels/placeholders immediately; Desktop sidebar vs Mobile bottom bar (`390px`) with zero horizontal overflow. |
| 9 | **PWA & Offline** | Valid `manifest.json` + PNG icons (`180`, `192`, `512`); Service Worker registers cleanly (bypassing `/api/*` cache); 0 console errors; app loads & studies offline. |
| 10 | **Cloud Sync & Tombstones** | Entering `Sync Token` in Progress view connects & merges with `/api/sync` (Private Vercel Blob store, zero GitHub tokens); invalid token shows error toast without overwriting local DB; edits/deletes/reviews sync automatically across devices; deleted items remain deleted after merge. |
| 11 | **Hermes CLI & Telegram** | `kardo_cli.py` supports `decks`, `create-deck`, `add-card`, `add-bulk`, `edit-card`, `delete-card`, `next-due`, `rate`, `stats`, and `reminder` (UTF-8 Georgian safe) synced with live `/api/sync`. |

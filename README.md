# Kardo — Local-First Spaced Repetition (SM-2)

A fast, private, zero-build Spaced Repetition flashcard platform for web and mobile (PWA), built with Vanilla HTML/CSS/JS (ES Modules) and `IndexedDB`.

## Features
- **Local-First & Private:** All decks, cards, images, and review logs stay in your browser's `IndexedDB` (`navigator.storage.persist()` requested).
- **Card Formats:** Basic Flashcards (XSS-safe Markdown + fenced code blocks with Copy button), Cloze Deletions (`{{answer}}` / `{{answer::hint}}` with auto-detection), compressed images (Paste or Upload), **Save & Add Another**, and fast **Bulk Import** (`::`, `|`, TSV, or Cloze).
- **Autonomous Teach → Quiz → Auto-Schedule:** Brand-new cards are introduced in **Teach** mode first, then automatically quizzed via **4-option Multiple Choice (`A–D`)**, **Type-in Answer** (with typo tolerance), or **Flip**; the engine grades answers automatically into SM-2 intervals (`Again`, `Hard`, `Good`, `Easy`) without manual day picking, with **Undo (`Ctrl+Z`)**, **Quick Edit (`E`)**, **Delete**, and shuffled **Practice Mode**.
- **Progress Tracking:** Local-timezone-safe daily Streak, Best Streak, 30-day Retention % (by unique card-day outcome), Card Maturity bar, and 16-week GitHub-style Activity Heatmap.
- **Sync & Backup:** Two-way Cloud Sync (`/api/sync` backed by Private Vercel Blob storage with tombstone support), plus one-click Full JSON Export/Import (`Merge` or `Replace`) and single-deck JSON Export.
- **Bilingual & Themeable:** Georgian (`KA`) & English (`EN`), System/Light/Dark themes, and installable offline PWA.

## Running Locally
Serve the static directory with any HTTP server:
```bash
npx -y serve .
# or
python3 -m http.server 4173
```

## Running Tests
```bash
npm test
# or
node --test tests/*.test.js
```
See [TESTING.md](./TESTING.md) and [AGENTS.md](./AGENTS.md) for the living functional test plan and change policy.

## Deploying to Vercel from a Private GitHub Repo
1. Push this repository to a **Private** GitHub repository.
2. In the Vercel Dashboard, click **Add New → Project** and select your private GitHub repository.
3. Keep **Framework Preset** as `Other`, **Build Command** empty, and **Output Directory** as `.` (root), then click **Deploy**.
4. Every subsequent `git push` to `main` automatically deploys to Vercel.

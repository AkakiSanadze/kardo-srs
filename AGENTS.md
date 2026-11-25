# Project Rules & Change-Driven Testing Policy

This repository contains **Kardo**, a zero-build, local-first Spaced Repetition (SM-2) PWA written in Vanilla HTML/CSS/JS (ES Modules).

## Mandatory Rule for Every Change
Whenever you add a new feature, modify existing behavior, refactor core logic, or fix a bug:

1. **Update `TESTING.md`**: Add or update the corresponding test cases in the Living Test Plan (`TESTING.md`) so the functional test matrix stays 100% accurate.
2. **Update Automated Tests (`tests/*.test.js`)**: Add or update unit tests covering the new/changed behavior and edge cases.
3. **Verify Before Committing**: Run `node --test tests/*.test.js` (or `npm test`) and confirm **all** tests pass with 0 failures before committing or pushing.
4. **Keep Browser Support & Dependencies Clean**:
   - Preserve zero runtime dependencies and zero build step (Vercel serves static files directly).
   - Keep `sw.js` `PRECACHE_ASSETS` in sync if you add or rename files.
   - Keep `TRANSLATIONS.ka` and `TRANSLATIONS.en` keys in `js/i18n.js` 100% synchronized (`tests/i18n.test.js` enforces this).

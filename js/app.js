/**
 * Kardo SRS main application controller, router, dialogs, and global shortcuts.
 */

import {
  getAllDecks,
  getAllCards,
  getAllReviewLogs,
  saveDeck,
  deleteDeckCascade,
  saveCard,
  saveBulkCards,
  deleteCardCascade,
  recordReview,
  undoReview,
  exportAllData,
  exportDeckData,
  importAllData,
  clearAllData,
  loadSampleDeckData,
  ensureAiStarterDeck,
  requestPersistentStorage,
  isStoragePersisted,
  getLastBackupAt
} from './db.js';
import { t } from './i18n.js';
import {
  getSyncToken,
  setSyncToken,
  getLastSyncAt,
  syncWithCloud,
  scheduleCloudSync
} from './sync.js';
import { escapeHtml, renderMarkdown, hasClozeSyntax } from './markdown.js';
import { formatInterval } from './sm2.js';
import { extractQuizTarget, evaluateTypedAnswer } from './quiz.js';
import { parseBulkText, compressImage } from './importer.js';
import { renderDecksView } from './views/decksView.js';
import {
  renderStudyView,
  createStudySession,
  prepareNextStudyCard,
  completeTeachStep,
  applyQuizOutcomeToSession
} from './views/studyView.js';
import { renderCardsView } from './views/cardsView.js';
import { renderStatsView } from './views/statsView.js';
import { renderGuideView } from './views/guideView.js';

const THEME_KEY = 'kardo_theme';
const LANG_KEY = 'kardo_lang';
const DECK_COLORS = ['#4f46e5', '#059669', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];

let ratingInFlight = false;
let activeCardTextarea = null;

const state = {
  view: 'decks', // 'decks' | 'study' | 'cards' | 'stats'
  lang: loadStoredLang(),
  theme: loadStoredTheme(), // 'system' | 'light' | 'dark'
  decks: [],
  cards: [],
  reviewLogs: [],
  storagePersisted: false,
  lastBackupAt: getLastBackupAt(),
  syncToken: getSyncToken(),
  lastSyncAt: getLastSyncAt(),
  studySession: null,
  cardFilters: {
    query: '',
    deckId: 'all',
    status: 'all',
    tag: 'all'
  },
  editingDeckId: null,
  selectedDeckColor: DECK_COLORS[0],
  pendingModalAfterDeckCreate: null,
  editingCardId: null,
  cardModalFrontImage: null,
  cardModalBackImage: null,
  activeImageTarget: 'front'
};

function loadStoredLang() {
  try {
    const val = localStorage.getItem(LANG_KEY);
    return val === 'en' ? 'en' : 'ka';
  } catch {
    return 'ka';
  }
}

function loadStoredTheme() {
  try {
    const val = localStorage.getItem(THEME_KEY);
    return val === 'light' || val === 'dark' ? val : 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(mode) {
  state.theme = mode;
  const meta = document.querySelector('meta[name="color-scheme"]');
  const content = mode === 'light' ? 'light' : mode === 'dark' ? 'dark' : 'light dark';
  if (meta) meta.setAttribute('content', content);
  try {
    if (mode === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, mode);
  } catch {
    // ignore storage errors
  }
  updateChromeLabels();
}

function setLang(lang) {
  state.lang = lang === 'en' ? 'en' : 'ka';
  document.documentElement.lang = state.lang;
  try {
    localStorage.setItem(LANG_KEY, state.lang);
  } catch {
    // ignore
  }
  renderApp();
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 2600);
}

function downloadJson(payload, filename) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function refreshData() {
  const [decks, cards, reviewLogs, persisted] = await Promise.all([
    getAllDecks(),
    getAllCards(),
    getAllReviewLogs(),
    isStoragePersisted()
  ]);
  state.decks = decks;
  state.cards = cards;
  state.reviewLogs = reviewLogs;
  state.storagePersisted = persisted;
  state.lastBackupAt = getLastBackupAt();
  state.syncToken = getSyncToken();
  state.lastSyncAt = getLastSyncAt();

  if (state.cardFilters.deckId !== 'all' && !decks.some((d) => d.id === state.cardFilters.deckId)) {
    state.cardFilters.deckId = 'all';
  }
}

function queueCloudSync() {
  scheduleCloudSync(async () => {
    await refreshData();
    if (state.view !== 'study') {
      renderApp();
    }
  });
}

async function runCloudSync({ notify = false } = {}) {
  const res = await syncWithCloud();
  if (res.ok) {
    await refreshData();
    renderApp();
    if (notify) showToast(t(state.lang, 'toastSynced'));
  } else if (notify && !res.skipped) {
    showToast(t(state.lang, res.error === 'UNAUTHORIZED' ? 'toastSyncUnauthorized' : 'toastSyncError'));
  }
  return res;
}

function updateChromeLabels() {
  const lang = state.lang;
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(lang, el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(lang, el.dataset.i18nPlaceholder);
  });

  // Active nav indicator
  const activeRoute = state.view === 'study' ? 'decks' : state.view;
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.nav === activeRoute);
  });

  // Theme segmented control
  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.themeOpt === state.theme);
  });

  // Mobile theme cycle icon
  const mobileThemeBtn = document.getElementById('mobile-theme-btn');
  if (mobileThemeBtn) {
    mobileThemeBtn.textContent = state.theme === 'dark' ? '🌙' : state.theme === 'light' ? '☀️' : '🌓';
  }
}

function renderApp() {
  updateChromeLabels();
  const main = document.getElementById('view-root');
  if (!main) return;

  const ctx = {
    ...state,
    filters: state.cardFilters,
    session: state.studySession,
    actions
  };

  if (state.view === 'decks') {
    renderDecksView(main, ctx);
  } else if (state.view === 'study' && state.studySession) {
    renderStudyView(main, ctx);
  } else if (state.view === 'cards') {
    renderCardsView(main, ctx);
  } else if (state.view === 'stats') {
    renderStatsView(main, ctx);
  } else if (state.view === 'guide') {
    renderGuideView(main, ctx);
  } else {
    state.view = 'decks';
    renderDecksView(main, ctx);
  }
}

// --- Actions ---
const actions = {
  navigate(view) {
    if (view !== 'study') {
      state.studySession = null;
    }
    state.view = view;
    renderApp();
  },

  async loadSampleDeck() {
    await loadSampleDeckData(state.lang);
    await refreshData();
    showToast(t(state.lang, 'toastSampleLoaded'));
    renderApp();
    queueCloudSync();
  },

  startStudy(deckId = null, mode = 'due') {
    state.studySession = createStudySession(state.cards, { deckId, mode });
    state.view = 'study';
    renderApp();
  },

  exitStudy() {
    state.studySession = null;
    state.view = 'decks';
    renderApp();
  },

  revealCurrentCard() {
    const cur = state.studySession?.current;
    if (!cur || cur.phase !== 'quiz') return;
    cur.revealed = true;
    renderApp();
  },

  completeTeachCard() {
    const session = state.studySession;
    if (!session || !completeTeachStep(session, state.cards)) return;
    renderApp();
  },

  setStudyQuizFormat(format) {
    const session = state.studySession;
    const cur = session?.current;
    if (!cur || cur.phase !== 'quiz') return;
    if (format === 'choice' && cur.options.length < 2) return;
    if (format === 'type' && !cur.canType) return;

    session.preferredFormat = format === 'choice' ? 'auto' : format;
    cur.quizFormat = format;
    cur.revealed = false;
    cur.startedAt = Date.now();
    renderApp();
  },

  async commitQuizOutcome(outcomeArgs, { advanceImmediately = false } = {}) {
    const session = state.studySession;
    if (ratingInFlight || !session?.current || session.current.phase !== 'quiz') return;
    ratingInFlight = true;

    try {
      const now = new Date();
      const transition = applyQuizOutcomeToSession(session, { ...outcomeArgs, now });
      if (!transition) return;

      if (!transition.isPractice && transition.updatedCard) {
        const { log } = await recordReview(transition.updatedCard, transition.rating, now);
        session.undoStack.push({
          previousCard: transition.previousCard,
          logId: log.id,
          wasRequeued: transition.wasRequeued,
          wasFailedBefore: transition.wasFailedBefore,
          isPractice: false
        });
        await refreshData();
        session.allCardsSnapshot = state.cards;
        queueCloudSync();
      } else {
        session.undoStack.push({
          previousCard: transition.previousCard,
          logId: null,
          wasRequeued: transition.wasRequeued,
          wasFailedBefore: transition.wasFailedBefore,
          isPractice: true
        });
      }

      if (advanceImmediately) {
        const msg = transition.isPractice
          ? t(state.lang, 'studyPracticeBadge')
          : transition.wasRequeued
            ? t(state.lang, 'quizAutoRequeued')
            : t(state.lang, 'quizAutoScheduled', {
                interval: formatInterval(transition.updatedCard?.interval || 0, state.lang)
              });
        prepareNextStudyCard(session, { allCards: state.cards });
        showToast(msg);
      }

      renderApp();
    } finally {
      ratingInFlight = false;
    }
  },

  async submitQuizChoice(key) {
    const cur = state.studySession?.current;
    if (!cur || cur.phase !== 'quiz') return;
    const opt = cur.options.find((o) => o.key === key);
    if (!opt) return;
    await actions.commitQuizOutcome({
      isCorrect: opt.isCorrect,
      isClose: false,
      selectedKey: opt.key,
      answerMode: 'choice'
    });
  },

  async submitQuizTyped(rawInput) {
    const cur = state.studySession?.current;
    if (!cur || cur.phase !== 'quiz') return;
    const trimmed = String(rawInput || '').trim();
    if (!trimmed) return;
    const expected = extractQuizTarget(cur.card);
    const evalRes = evaluateTypedAnswer(trimmed, expected);
    await actions.commitQuizOutcome({
      isCorrect: evalRes.isCorrect,
      isClose: evalRes.isClose,
      typedValue: trimmed,
      answerMode: 'type'
    });
  },

  async skipQuizCard() {
    const cur = state.studySession?.current;
    if (!cur || cur.phase !== 'quiz') return;
    await actions.commitQuizOutcome({
      isCorrect: false,
      isClose: false,
      isSkipped: true,
      answerMode: cur.quizFormat === 'type' ? 'type' : 'choice'
    });
  },

  async submitFlipOutcome(isCorrect) {
    const cur = state.studySession?.current;
    if (!cur || cur.phase !== 'quiz' || !cur.revealed) return;
    await actions.commitQuizOutcome(
      {
        isCorrect,
        isClose: false,
        answerMode: 'self'
      },
      { advanceImmediately: true }
    );
  },

  advanceAfterResult() {
    const session = state.studySession;
    if (!session?.current || session.current.phase !== 'result') return;
    prepareNextStudyCard(session, { allCards: state.cards });
    renderApp();
  },

  async undoLastReview() {
    const session = state.studySession;
    if (ratingInFlight || !session || session.undoStack.length === 0) return;
    ratingInFlight = true;

    try {
      const entry = session.undoStack.pop();
      if (entry.isTeach) {
        const idx = session.queue.findIndex((c) => c.id === entry.previousCard.id);
        if (idx !== -1) session.queue.splice(idx, 1);
        session.taughtIds.delete(entry.previousCard.id);
        session.queue.unshift(entry.previousCard);
        prepareNextStudyCard(session, { allCards: state.cards });
        showToast(t(state.lang, 'toastUndo'));
        renderApp();
        return;
      }

      if (entry.wasRequeued) {
        const idx = session.queue.findLastIndex((c) => c.id === entry.previousCard.id);
        if (idx !== -1) session.queue.splice(idx, 1);
        if (!entry.wasFailedBefore) {
          session.failedIds.delete(entry.previousCard.id);
        }
      } else {
        session.completedCount = Math.max(0, session.completedCount - 1);
      }

      if (!entry.isPractice) {
        const restored = await undoReview(entry.previousCard, entry.logId);
        session.queue.unshift(restored);
        await refreshData();
        session.allCardsSnapshot = state.cards;
        queueCloudSync();
      } else {
        session.queue.unshift(entry.previousCard);
      }

      prepareNextStudyCard(session, { allCards: state.cards, forceQuiz: true });
      showToast(t(state.lang, 'toastUndo'));
      renderApp();
    } finally {
      ratingInFlight = false;
    }
  },

  async copyCode(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t(state.lang, 'copiedCode'));
    } catch {
      // ignore clipboard restrictions
    }
  },

  openDeckModal(deckId = null) {
    const dialog = document.getElementById('deck-dialog');
    const titleEl = document.getElementById('deck-dialog-title');
    const nameInput = document.getElementById('deck-name-input');
    const descInput = document.getElementById('deck-desc-input');
    const swatchesEl = document.getElementById('deck-color-swatches');

    state.editingDeckId = deckId;
    const existing = deckId ? state.decks.find((d) => d.id === deckId) : null;

    titleEl.textContent = t(state.lang, existing ? 'deckModalEdit' : 'deckModalCreate');
    nameInput.value = existing ? existing.name : '';
    descInput.value = existing ? existing.description || '' : '';
    state.selectedDeckColor = existing ? existing.color || DECK_COLORS[0] : DECK_COLORS[0];

    swatchesEl.innerHTML = DECK_COLORS.map(
      (c) =>
        `<button type="button" class="color-swatch ${c === state.selectedDeckColor ? 'is-selected' : ''}" data-color="${c}" style="background-color:${c}" aria-label="${c}"></button>`
    ).join('');

    dialog.showModal();
  },

  async deleteDeck(deckId) {
    const deck = state.decks.find((d) => d.id === deckId);
    if (!deck) return;
    const count = state.cards.filter((c) => c.deckId === deckId).length;
    if (!window.confirm(t(state.lang, 'confirmDeleteDeck', { name: deck.name, count }))) return;

    await deleteDeckCascade(deckId);
    await refreshData();
    showToast(t(state.lang, 'toastDeleted'));
    renderApp();
    queueCloudSync();
  },

  async exportDeck(deckId) {
    const payload = await exportDeckData(deckId);
    const safeName = (payload.deckName || 'deck').toLowerCase().replace(/[^a-z0-9-_]+/gi, '-');
    downloadJson(payload, `kardo-${safeName}.json`);
    showToast(t(state.lang, 'toastExported'));
  },

  async openCardModal(cardId = null, preferredDeckId = null) {
    if (state.decks.length === 0) {
      state.pendingModalAfterDeckCreate = 'card';
      showToast(t(state.lang, 'toastCreateDeckFirst'));
      actions.openDeckModal();
      return;
    }

    const dialog = document.getElementById('card-dialog');
    const titleEl = document.getElementById('card-dialog-title');
    const deckSelect = document.getElementById('card-deck-select');
    const typeSelect = document.getElementById('card-type-select');
    const frontInput = document.getElementById('card-front-input');
    const backInput = document.getElementById('card-back-input');
    const tagsInput = document.getElementById('card-tags-input');

    const existing = cardId ? state.cards.find((c) => c.id === cardId) : null;
    state.editingCardId = existing ? existing.id : null;
    state.cardModalFrontImage = existing?.frontImage || null;
    state.cardModalBackImage = existing?.backImage || null;

    titleEl.textContent = t(state.lang, existing ? 'cardModalEdit' : 'cardModalCreate');
    deckSelect.innerHTML = state.decks
      .map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`)
      .join('');

    const deckIdCandidates = [
      existing?.deckId,
      preferredDeckId,
      state.cardFilters.deckId !== 'all' ? state.cardFilters.deckId : null,
      state.decks[0]?.id
    ];
    const resolvedDeckId = deckIdCandidates.find((id) => id && state.decks.some((d) => d.id === id));
    if (resolvedDeckId) {
      deckSelect.value = resolvedDeckId;
    }

    typeSelect.value = existing?.type || 'basic';
    frontInput.value = existing?.front || '';
    backInput.value = existing?.back || '';
    tagsInput.value = (existing?.tags || []).join(', ');
    activeCardTextarea = frontInput;

    const saveAddBtn = document.getElementById('card-save-add-btn');
    if (saveAddBtn) {
      saveAddBtn.hidden = Boolean(existing);
    }

    syncCardModalUI();
    syncCardModalImages();
    dialog.showModal();
  },

  async deleteCard(cardId) {
    if (!window.confirm(t(state.lang, 'confirmDeleteCard'))) return;
    await deleteCardCascade(cardId);
    await refreshData();

    if (state.studySession) {
      const session = state.studySession;
      const wasCurrent = session.current?.card?.id === cardId;
      const beforeLen = session.queue.length;
      session.queue = session.queue.filter((c) => c.id !== cardId);
      if (session.queue.length < beforeLen || wasCurrent) {
        session.initialCount = Math.max(session.completedCount, session.initialCount - 1);
      }
      session.undoStack = session.undoStack.filter((e) => e.previousCard.id !== cardId);
      session.taughtIds.delete(cardId);
      session.failedIds.delete(cardId);
      if (wasCurrent) {
        prepareNextStudyCard(session, { allCards: state.cards });
      } else {
        session.allCardsSnapshot = state.cards;
      }
    }

    showToast(t(state.lang, 'toastDeleted'));
    renderApp();
    queueCloudSync();
  },

  openBulkModal(preferredDeckId = null) {
    if (state.decks.length === 0) {
      state.pendingModalAfterDeckCreate = 'bulk';
      showToast(t(state.lang, 'toastCreateDeckFirst'));
      actions.openDeckModal();
      return;
    }
    const dialog = document.getElementById('bulk-dialog');
    const deckSelect = document.getElementById('bulk-deck-select');
    const textInput = document.getElementById('bulk-text-input');
    const tagsInput = document.getElementById('bulk-tags-input');

    deckSelect.innerHTML = state.decks
      .map((d) => `<option value="${escapeHtml(d.id)}">${escapeHtml(d.name)}</option>`)
      .join('');
    const deckIdCandidates = [
      preferredDeckId,
      state.cardFilters.deckId !== 'all' ? state.cardFilters.deckId : null,
      state.decks[0]?.id
    ];
    const resolvedDeckId = deckIdCandidates.find((id) => id && state.decks.some((d) => d.id === id));
    if (resolvedDeckId) {
      deckSelect.value = resolvedDeckId;
    }
    textInput.value = '';
    tagsInput.value = '';
    updateBulkPreviewCount();
    dialog.showModal();
  },

  async exportAll() {
    const payload = await exportAllData();
    const dateStamp = new Date().toISOString().slice(0, 10);
    downloadJson(payload, `kardo-backup-${dateStamp}.json`);
    state.lastBackupAt = getLastBackupAt();
    showToast(t(state.lang, 'toastExported'));
    renderApp();
  },

  async importBackup(text, mode) {
    try {
      const stats = await importAllData(text, mode);
      await refreshData();
      showToast(
        t(state.lang, 'toastImported', {
          decks: stats.decksAdded,
          cards: stats.cardsAdded + stats.cardsUpdated
        })
      );
      renderApp();
      queueCloudSync();
    } catch {
      showToast(t(state.lang, 'toastImportError'));
    }
  },

  async connectAndSync(token) {
    setSyncToken(token);
    state.syncToken = getSyncToken();
    const res = await runCloudSync({ notify: true });
    if (!res.ok && res.error === 'UNAUTHORIZED') {
      setSyncToken('');
      state.syncToken = '';
      renderApp();
    }
  },

  disconnectSync() {
    setSyncToken('');
    state.syncToken = '';
    showToast(t(state.lang, 'toastSyncDisconnected'));
    renderApp();
  },

  async clearAll() {
    if (!window.confirm(t(state.lang, 'confirmClearAll'))) return;
    await clearAllData();
    state.studySession = null;
    await refreshData();
    showToast(t(state.lang, 'toastDeleted'));
    renderApp();
    queueCloudSync();
  }
};

// --- Modal Wiring & Helpers ---

function syncCardModalUI() {
  const lang = state.lang;
  const type = document.getElementById('card-type-select').value;
  const frontLabel = document.getElementById('card-front-label');
  const backLabel = document.getElementById('card-back-label');
  const clozeHint = document.getElementById('card-cloze-hint');
  const frontVal = document.getElementById('card-front-input').value;
  const backVal = document.getElementById('card-back-input').value;
  const previewEl = document.getElementById('card-live-preview');

  frontLabel.textContent = t(lang, type === 'cloze' ? 'cardFrontClozeLabel' : 'cardFrontLabel');
  backLabel.textContent = t(lang, type === 'cloze' ? 'cardBackNoteLabel' : 'cardBackLabel');
  clozeHint.hidden = type !== 'cloze';

  const frontHtml = renderMarkdown(frontVal, { cloze: type === 'cloze', revealed: false });
  const backHtml = renderMarkdown(backVal, { cloze: false, revealed: true });
  previewEl.innerHTML = frontHtml
    ? `${frontHtml}${backHtml ? `<hr class="card-divider"/>${backHtml}` : ''}`
    : `<span class="field-hint">${escapeHtml(t(lang, 'livePreviewLabel'))}</span>`;
}

function syncCardModalImages() {
  renderImageThumb('front', state.cardModalFrontImage);
  renderImageThumb('back', state.cardModalBackImage);
}

function renderImageThumb(side, dataUrl) {
  const wrap = document.getElementById(`card-${side}-img-preview`);
  if (!wrap) return;
  if (!dataUrl) {
    wrap.replaceChildren();
    return;
  }
  wrap.innerHTML = `
    <img class="image-thumb" src="${escapeHtml(dataUrl)}" alt="${side} attachment" />
    <button type="button" class="btn btn-ghost btn-sm" data-remove-img="${side}">${escapeHtml(t(state.lang, 'removeImageBtn'))}</button>
  `;
}

function updateBulkPreviewCount() {
  const text = document.getElementById('bulk-text-input').value;
  const { items, skipped } = parseBulkText(text);
  document.getElementById('bulk-preview-count').textContent = t(state.lang, 'bulkPreviewCount', {
    count: items.length,
    skipped
  });
}

function insertAtCursor(textarea, before, after = '', placeholder = '') {
  const start = textarea.selectionStart ?? textarea.value.length;
  const end = textarea.selectionEnd ?? textarea.value.length;
  const selected = textarea.value.slice(start, end) || placeholder;
  const next = textarea.value.slice(0, start) + before + selected + after + textarea.value.slice(end);
  textarea.value = next;
  textarea.focus();
  const cursorStart = start + before.length;
  const cursorEnd = cursorStart + selected.length;
  textarea.setSelectionRange(cursorStart, cursorEnd);
  syncCardModalUI();
}

function setupDialogs() {
  // Light-dismiss fallback for browsers without <dialog closedby="any">
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener('pointerdown', (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }
  }

  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
  }

  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    document.querySelectorAll('[commandfor][command="close"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.getAttribute('commandfor'))?.close();
      });
    });
  }

  // Deck Dialog
  const deckDialog = document.getElementById('deck-dialog');
  deckDialog.addEventListener('close', () => {
    state.pendingModalAfterDeckCreate = null;
  });

  document.getElementById('deck-color-swatches').onclick = (e) => {
    const sw = e.target.closest('[data-color]');
    if (!sw) return;
    state.selectedDeckColor = sw.dataset.color;
    document.querySelectorAll('#deck-color-swatches .color-swatch').forEach((el) => {
      el.classList.toggle('is-selected', el.dataset.color === state.selectedDeckColor);
    });
  };

  document.getElementById('deck-form').onsubmit = async (e) => {
    e.preventDefault();
    const name = document.getElementById('deck-name-input').value.trim();
    if (!name) return;
    const description = document.getElementById('deck-desc-input').value.trim();
    const nextModal = state.pendingModalAfterDeckCreate;

    try {
      const savedDeck = await saveDeck({
        id: state.editingDeckId,
        name,
        description,
        color: state.selectedDeckColor
      });
      await refreshData();
      state.pendingModalAfterDeckCreate = null;
      deckDialog.close();
      showToast(t(state.lang, 'toastSaved'));
      renderApp();
      queueCloudSync();

      if (nextModal === 'card') {
        actions.openCardModal(null, savedDeck.id);
      } else if (nextModal === 'bulk') {
        actions.openBulkModal(savedDeck.id);
      }
    } catch {
      showToast(t(state.lang, 'toastSaveError'));
    }
  };

  // Card Dialog
  const cardDialog = document.getElementById('card-dialog');
  const frontInput = document.getElementById('card-front-input');
  const backInput = document.getElementById('card-back-input');
  const typeSelect = document.getElementById('card-type-select');
  const imagePicker = document.getElementById('card-image-picker');

  frontInput.onfocus = () => {
    activeCardTextarea = frontInput;
  };
  backInput.onfocus = () => {
    activeCardTextarea = backInput;
  };
  frontInput.oninput = () => {
    if (typeSelect.value !== 'cloze' && hasClozeSyntax(frontInput.value)) {
      typeSelect.value = 'cloze';
    }
    syncCardModalUI();
  };
  backInput.oninput = syncCardModalUI;
  typeSelect.onchange = syncCardModalUI;

  // Markdown mini toolbar
  document.getElementById('card-md-toolbar').onclick = (e) => {
    const btn = e.target.closest('[data-md-tool]');
    if (!btn) return;
    const tool = btn.dataset.mdTool;
    const targetInput = activeCardTextarea === backInput ? backInput : frontInput;
    if (tool === 'bold') {
      insertAtCursor(targetInput, '**', '**', t(state.lang, 'mdPlaceholderText'));
    } else if (tool === 'code') {
      insertAtCursor(targetInput, '`', '`', 'code');
    } else if (tool === 'cloze') {
      typeSelect.value = 'cloze';
      insertAtCursor(frontInput, '{{', '}}', t(state.lang, 'mdPlaceholderAnswer'));
    } else if (tool === 'image') {
      state.activeImageTarget = 'front';
      imagePicker.click();
    }
  };

  document.querySelectorAll('[data-pick-img]').forEach((btn) => {
    btn.onclick = () => {
      state.activeImageTarget = btn.dataset.pickImg;
      imagePicker.click();
    };
  });

  imagePicker.onchange = async (e) => {
    const file = e.target.files?.[0];
    imagePicker.value = '';
    if (!file) return;
    try {
      const compressed = await compressImage(file);
      if (state.activeImageTarget === 'back') state.cardModalBackImage = compressed;
      else state.cardModalFrontImage = compressed;
      syncCardModalImages();
      showToast(t(state.lang, 'toastImageAdded'));
    } catch {
      showToast(t(state.lang, 'toastImageError'));
    }
  };

  // Paste image directly into front/back fields
  for (const [el, side] of [
    [frontInput, 'front'],
    [backInput, 'back']
  ]) {
    el.addEventListener('paste', async (e) => {
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault();
          const file = item.getAsFile();
          if (!file) return;
          try {
            const compressed = await compressImage(file);
            if (side === 'back') state.cardModalBackImage = compressed;
            else state.cardModalFrontImage = compressed;
            syncCardModalImages();
            showToast(t(state.lang, 'toastImageAdded'));
          } catch {
            showToast(t(state.lang, 'toastImageError'));
          }
          break;
        }
      }
    });
  }

  cardDialog.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-remove-img]');
    if (!rm) return;
    if (rm.dataset.removeImg === 'back') state.cardModalBackImage = null;
    else state.cardModalFrontImage = null;
    syncCardModalImages();
  });

  const cardForm = document.getElementById('card-form');
  const saveAddBtn = document.getElementById('card-save-add-btn');

  async function submitCardForm(keepOpen = false) {
    const deckSelect = document.getElementById('card-deck-select');
    const deckId = deckSelect.value || state.decks[0]?.id || '';
    const type = typeSelect.value;
    const front = frontInput.value.trim();
    const back = backInput.value.trim();

    if (!front) {
      frontInput.focus();
      showToast(t(state.lang, 'toastCardFrontRequired'));
      return;
    }
    if (type === 'cloze' && !hasClozeSyntax(front)) {
      frontInput.focus();
      showToast(t(state.lang, 'toastClozeSyntaxRequired'));
      return;
    }
    if (type === 'basic' && !back && !state.cardModalBackImage) {
      backInput.focus();
      showToast(t(state.lang, 'toastCardBackRequired'));
      return;
    }
    if (!deckId) {
      showToast(t(state.lang, 'toastSaveError'));
      return;
    }

    const tags = document
      .getElementById('card-tags-input')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const saved = await saveCard({
        id: state.editingCardId,
        deckId,
        type,
        front,
        back,
        frontImage: state.cardModalFrontImage,
        backImage: state.cardModalBackImage,
        tags
      });

      await refreshData();

      // If edited during active study session, reflect immediately in queue, current card, and undo stack
      if (state.studySession) {
        const session = state.studySession;
        session.allCardsSnapshot = state.cards;
        const movedOutOfScopedDeck = session.deckId && saved.deckId !== session.deckId;

        if (movedOutOfScopedDeck) {
          const wasCurrent = session.current?.card?.id === saved.id;
          session.queue = session.queue.filter((c) => c.id !== saved.id);
          session.undoStack = session.undoStack.filter((e) => e.previousCard.id !== saved.id);
          if (wasCurrent) {
            prepareNextStudyCard(session, { allCards: state.cards });
          }
        } else {
          const patchContent = (c) =>
            c.id === saved.id
              ? {
                  ...c,
                  deckId: saved.deckId,
                  type: saved.type,
                  front: saved.front,
                  back: saved.back,
                  frontImage: saved.frontImage,
                  backImage: saved.backImage,
                  tags: saved.tags,
                  updatedAt: saved.updatedAt
                }
              : c;

          session.queue = session.queue.map(patchContent);
          session.undoStack = session.undoStack.map((entry) => ({
            ...entry,
            previousCard: patchContent(entry.previousCard)
          }));
          if (session.current?.card?.id === saved.id) {
            session.current.card = patchContent(session.current.card);
            if (session.current.phase === 'quiz') {
              prepareNextStudyCard(session, { allCards: state.cards, forceQuiz: true });
            }
          }
        }
      }

      showToast(t(state.lang, 'toastSaved'));
      renderApp();
      queueCloudSync();

      if (keepOpen) {
        state.editingCardId = null;
        state.cardModalFrontImage = null;
        state.cardModalBackImage = null;
        frontInput.value = '';
        backInput.value = '';
        activeCardTextarea = frontInput;
        syncCardModalUI();
        syncCardModalImages();
        frontInput.focus();
      } else {
        cardDialog.close();
      }
    } catch {
      showToast(t(state.lang, 'toastSaveError'));
    }
  }

  cardForm.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      cardForm.requestSubmit();
    }
  });

  cardForm.onsubmit = async (e) => {
    e.preventDefault();
    await submitCardForm(false);
  };

  if (saveAddBtn) {
    saveAddBtn.onclick = async () => {
      await submitCardForm(true);
    };
  }

  // Bulk Import Dialog
  const bulkDialog = document.getElementById('bulk-dialog');
  document.getElementById('bulk-text-input').oninput = updateBulkPreviewCount;
  document.getElementById('bulk-form').onsubmit = async (e) => {
    e.preventDefault();
    const deckId = document.getElementById('bulk-deck-select').value || state.decks[0]?.id || '';
    const rawText = document.getElementById('bulk-text-input').value;
    const sharedTags = document
      .getElementById('bulk-tags-input')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const { items } = parseBulkText(rawText);
    if (!deckId || items.length === 0) return;

    try {
      await saveBulkCards(deckId, items, sharedTags);
      await refreshData();
      bulkDialog.close();
      showToast(t(state.lang, 'toastImported', { decks: 0, cards: items.length }));
      renderApp();
      queueCloudSync();
    } catch {
      showToast(t(state.lang, 'toastSaveError'));
    }
  };
}

function setupGlobalChromeAndShortcuts() {
  // Navigation
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => actions.navigate(btn.dataset.nav));
  });

  // Theme segmented buttons
  document.querySelectorAll('[data-theme-opt]').forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeOpt));
  });

  // Mobile theme cycle
  document.getElementById('mobile-theme-btn')?.addEventListener('click', () => {
    const order = ['system', 'light', 'dark'];
    const next = order[(order.indexOf(state.theme) + 1) % order.length];
    applyTheme(next);
  });

  // Language toggles
  document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => setLang(state.lang === 'ka' ? 'en' : 'ka'));
  });

  // Global code copy button handler (works in Study View and Card Live Preview)
  document.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('[data-copy-code]');
    if (!copyBtn) return;
    const code = copyBtn.closest('.md-code-wrap')?.querySelector('code')?.textContent || '';
    actions.copyCode(code);
  });

  // Cross-tab theme synchronization
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY) {
      applyTheme(loadStoredTheme());
    } else if (e.key === LANG_KEY) {
      state.lang = loadStoredLang();
      document.documentElement.lang = state.lang;
      renderApp();
    }
  });

  // Study keyboard shortcuts
  document.addEventListener('keydown', async (e) => {
    if (state.view !== 'study' || !state.studySession) return;
    if (document.querySelector('dialog[open]')) return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (
      (e.code === 'Space' || e.key === 'Enter') &&
      document.activeElement?.closest(
        '[data-study="back"], [data-study="undo"], [data-study="edit-card"], [data-study="delete-card"], [data-quiz-format], [data-study="dont-know"]'
      )
    ) {
      return;
    }

    const session = state.studySession;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      await actions.undoLastReview();
      return;
    }

    const cur = session.current;
    if (!cur) return;

    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      actions.openCardModal(cur.card.id);
      return;
    }

    if (cur.phase === 'teach') {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        actions.completeTeachCard();
      }
      return;
    }

    if (cur.phase === 'result') {
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        actions.advanceAfterResult();
      }
      return;
    }

    if (cur.phase === 'quiz') {
      if (cur.quizFormat === 'choice') {
        const keyMap = { '1': 0, '2': 1, '3': 2, '4': 3, a: 0, b: 1, c: 2, d: 3 };
        const idx = keyMap[e.key.toLowerCase()];
        if (idx !== undefined && cur.options[idx]) {
          e.preventDefault();
          await actions.submitQuizChoice(cur.options[idx].key);
          return;
        }
        if (e.code === 'Space') {
          e.preventDefault();
          await actions.skipQuizCard();
        }
      } else if (cur.quizFormat === 'flip') {
        if (e.code === 'Space' && !cur.revealed) {
          e.preventDefault();
          actions.revealCurrentCard();
        } else if (cur.revealed && (e.key === '1' || e.key === '3')) {
          e.preventDefault();
          await actions.submitFlipOutcome(e.key === '3');
        }
      }
    }
  });
}

async function init() {
  document.documentElement.lang = state.lang;
  applyTheme(state.theme);
  setupDialogs();
  setupGlobalChromeAndShortcuts();

  await ensureAiStarterDeck(state.lang);
  await refreshData();
  renderApp();

  if (state.syncToken) {
    runCloudSync({ notify: false });
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.syncToken && state.view !== 'study') {
      runCloudSync({ notify: false });
    }
  });

  window.addEventListener('online', () => {
    if (state.syncToken) {
      runCloudSync({ notify: false });
    }
  });

  // Request persistent storage & register Service Worker in background
  requestPersistentStorage().then((persisted) => {
    state.storagePersisted = persisted;
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

init();

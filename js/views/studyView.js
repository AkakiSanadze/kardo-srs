/**
 * Study session view: SM-2 & Practice mode, Cloze reveal, Undo stack,
 * Quick Edit inside session, and keyboard shortcuts.
 */

import { t } from '../i18n.js';
import { escapeHtml, renderMarkdown } from '../markdown.js';
import {
  calculateSM2,
  previewIntervals,
  formatInterval,
  isCardDue,
  isCardNew,
  isReviewDue,
  getCardMaturity
} from '../sm2.js';

export function createStudySession(cards, { deckId = null, mode = 'due', now = new Date(), shuffleFn = Math.random } = {}) {
  let scoped = deckId ? cards.filter((c) => c.deckId === deckId) : [...cards];

  if (mode === 'due') {
    scoped = scoped.filter((c) => isCardDue(c, now));
    // Order: Review Due cards first (oldest dueDate -> earliest created), then New cards (1 -> 2 -> 3)
    scoped.sort((a, b) => {
      const aNew = isCardNew(a);
      const bNew = isCardNew(b);
      if (aNew !== bNew) return aNew ? 1 : -1;
      if (!aNew) {
        return (
          (a.dueDate || '').localeCompare(b.dueDate || '') ||
          (a.createdAt || '').localeCompare(b.createdAt || '')
        );
      }
      return (a.createdAt || '').localeCompare(b.createdAt || '');
    });
  } else {
    // Shuffle cards for Practice mode so repeated sessions stay fresh
    for (let i = scoped.length - 1; i > 0; i--) {
      const j = Math.floor(shuffleFn() * (i + 1));
      [scoped[i], scoped[j]] = [scoped[j], scoped[i]];
    }
  }

  return {
    deckId,
    mode,
    queue: scoped.map((c) => ({ ...c })),
    initialCount: scoped.length,
    completedCount: 0,
    revealed: false,
    undoStack: [] // { previousCard, logId, wasRequeued, isPractice }
  };
}

export function renderStudyView(container, ctx) {
  const { session, decks, cards, lang, actions } = ctx;
  const deck = session.deckId ? decks.find((d) => d.id === session.deckId) : null;
  const title = deck ? deck.name : t(lang, 'studyAllTitle');

  if (session.queue.length === 0) {
    const hadCards = session.completedCount > 0;
    const canPractice = session.deckId
      ? cards.some((c) => c.deckId === session.deckId)
      : cards.length > 0;

    container.innerHTML = `
      <div class="study-wrap">
        <div class="study-topbar">
          <button type="button" class="btn btn-ghost btn-sm" data-study="back">${escapeHtml(t(lang, 'studyBackToDecks'))}</button>
          <div class="study-tools">
            <span class="field-hint">${escapeHtml(title)}</span>
            ${
              session.undoStack.length > 0
                ? `<button type="button" class="btn btn-secondary btn-sm" data-study="undo">${escapeHtml(t(lang, 'studyUndoBtn'))}</button>`
                : ''
            }
          </div>
        </div>

        <section class="empty-state">
          <div class="empty-state-icon">${hadCards ? '🎉' : '✅'}</div>
          <h2 class="empty-state-title">${escapeHtml(t(lang, hadCards ? 'studyDoneTitle' : 'studyNothingDueTitle'))}</h2>
          <p class="empty-state-desc">${escapeHtml(
            hadCards
              ? t(lang, 'studyDoneDesc', { count: session.completedCount })
              : t(lang, 'studyNothingDueDesc')
          )}</p>
          <div class="header-actions" style="justify-content:center; margin-top:8px;">
            <button type="button" class="btn btn-primary" data-study="back">${escapeHtml(t(lang, 'navDecks'))}</button>
            ${
              canPractice
                ? `<button type="button" class="btn btn-secondary" data-study="practice-again">${escapeHtml(t(lang, 'studyPracticeAgain'))}</button>`
                : ''
            }
          </div>
        </section>
      </div>
    `;

    container.onclick = async (e) => {
      const btn = e.target.closest('[data-study]');
      if (!btn) return;
      if (btn.dataset.study === 'back') actions.exitStudy();
      else if (btn.dataset.study === 'undo') await actions.undoLastReview();
      else if (btn.dataset.study === 'practice-again') actions.startStudy(session.deckId, 'practice');
    };
    return;
  }

  const now = new Date();
  const card = session.queue[0];
  const cardDeck = decks.find((d) => d.id === card.deckId);
  const isCloze = card.type === 'cloze';
  const progressPct = session.initialCount > 0
    ? Math.min(100, Math.round((session.completedCount / session.initialCount) * 100))
    : 0;
  const intervals = previewIntervals(card, now);

  const frontHtml = renderMarkdown(card.front, { cloze: isCloze, revealed: session.revealed });
  const backHtml = card.back ? renderMarkdown(card.back, { cloze: false, revealed: true }) : '';
  const tagsHtml = (card.tags || []).map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join('');

  const maturity = getCardMaturity(card);
  const statusPill =
    maturity === 'new'
      ? `<span class="pill pill-new">${escapeHtml(t(lang, 'statusNew'))}</span>`
      : isReviewDue(card, now)
        ? `<span class="pill pill-due">${escapeHtml(t(lang, 'statusDue'))}</span>`
        : `<span class="pill">${escapeHtml(t(lang, maturity === 'mastered' ? 'statusMastered' : 'statusLearning'))}</span>`;

  container.innerHTML = `
    <div class="study-wrap">
      <div class="study-topbar">
        <button type="button" class="btn btn-ghost btn-sm" data-study="back">${escapeHtml(t(lang, 'studyBackToDecks'))}</button>
        <div class="study-tools">
          <span class="field-hint">${escapeHtml(title)} · ${escapeHtml(t(lang, 'studyRemaining', { count: session.queue.length }))}</span>
          ${
            session.undoStack.length > 0
              ? `<button type="button" class="btn btn-secondary btn-sm" data-study="undo">${escapeHtml(t(lang, 'studyUndoBtn'))}</button>`
              : ''
          }
          <button type="button" class="btn btn-secondary btn-sm" data-study="edit-card">${escapeHtml(t(lang, 'studyEditBtn'))}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-study="delete-card" title="${escapeHtml(t(lang, 'studyDeleteBtn'))}" aria-label="${escapeHtml(t(lang, 'studyDeleteBtn'))}">🗑️</button>
        </div>
      </div>

      ${session.mode === 'practice' ? `<div class="practice-banner">${escapeHtml(t(lang, 'studyPracticeBadge'))}</div>` : ''}

      <div class="study-progress-bar">
        <div class="study-progress-fill" style="width:${progressPct}%"></div>
      </div>

      <article class="flashcard" data-study-card>
        <div class="flashcard-meta">
          <div class="tag-list">
            <span class="side-label">${escapeHtml(t(lang, isCloze ? 'studyClozeLabel' : 'studyFrontLabel'))}</span>
            ${!session.deckId && cardDeck ? `<span class="pill">${escapeHtml(cardDeck.name)}</span>` : ''}
            ${statusPill}
          </div>
          <div class="tag-list">${tagsHtml}</div>
        </div>

        <div class="card-content">${frontHtml}</div>
        ${card.frontImage ? `<img class="card-image" src="${escapeHtml(card.frontImage)}" alt="Card front" />` : ''}

        ${
          session.revealed && (backHtml || card.backImage)
            ? `
            <hr class="card-divider" />
            <span class="side-label">${escapeHtml(t(lang, isCloze ? 'cardBackNoteLabel' : 'studyBackLabel'))}</span>
            ${backHtml ? `<div class="card-content">${backHtml}</div>` : ''}
            ${card.backImage ? `<img class="card-image" src="${escapeHtml(card.backImage)}" alt="Card back" />` : ''}
          `
            : ''
        }
      </article>

      <div class="study-controls">
        ${
          !session.revealed
            ? `
            <button type="button" class="btn btn-primary reveal-btn" data-study="reveal">${escapeHtml(t(lang, 'studyShowAnswer'))}</button>
            <div class="field-hint" style="text-align:center;">${escapeHtml(t(lang, 'studyHintShortcut'))}</div>
          `
            : session.mode === 'practice'
              ? `
              <div class="rating-grid" style="grid-template-columns: repeat(2, 1fr);">
                <button type="button" class="rating-btn rating-again" data-study="practice-again-card">
                  <span>1 · ${escapeHtml(t(lang, 'ratingAgain'))}</span>
                </button>
                <button type="button" class="rating-btn rating-good" data-study="practice-next">
                  <span>3 · ${escapeHtml(t(lang, 'ratingGood'))}</span>
                </button>
              </div>
            `
              : `
              <div class="rating-grid">
                <button type="button" class="rating-btn rating-again" data-rate="1">
                  <span>1 · ${escapeHtml(t(lang, 'ratingAgain'))}</span>
                  <span class="rating-interval">${escapeHtml(formatInterval(intervals[1], lang))}</span>
                </button>
                <button type="button" class="rating-btn rating-hard" data-rate="2">
                  <span>2 · ${escapeHtml(t(lang, 'ratingHard'))}</span>
                  <span class="rating-interval">${escapeHtml(formatInterval(intervals[2], lang))}</span>
                </button>
                <button type="button" class="rating-btn rating-good" data-rate="3">
                  <span>3 · ${escapeHtml(t(lang, 'ratingGood'))}</span>
                  <span class="rating-interval">${escapeHtml(formatInterval(intervals[3], lang))}</span>
                </button>
                <button type="button" class="rating-btn rating-easy" data-rate="4">
                  <span>4 · ${escapeHtml(t(lang, 'ratingEasy'))}</span>
                  <span class="rating-interval">${escapeHtml(formatInterval(intervals[4], lang))}</span>
                </button>
              </div>
            `
        }
      </div>
    </div>
  `;

  container.onclick = async (e) => {
    if (e.target.closest('[data-copy-code]')) {
      return;
    }

    const rateBtn = e.target.closest('[data-rate]');
    if (rateBtn) {
      await actions.rateCurrentCard(Number(rateBtn.dataset.rate));
      return;
    }

    const studyBtn = e.target.closest('[data-study]');
    if (studyBtn) {
      const act = studyBtn.dataset.study;
      if (act === 'back') actions.exitStudy();
      else if (act === 'reveal') actions.revealCurrentCard();
      else if (act === 'undo') await actions.undoLastReview();
      else if (act === 'edit-card') actions.openCardModal(card.id);
      else if (act === 'delete-card') await actions.deleteCard(card.id);
      else if (act === 'practice-next') actions.advancePracticeCard(false);
      else if (act === 'practice-again-card') actions.advancePracticeCard(true);
      return;
    }

    if (!session.revealed && e.target.closest('[data-study-card]')) {
      const selected = window.getSelection?.()?.toString().trim();
      if (selected) return;
      actions.revealCurrentCard();
    }
  };
}

/**
 * Applies SM-2 rating to the head of the study queue and returns the state transition.
 */
export function applyRatingToSession(session, rating, now = new Date()) {
  const current = session.queue.shift();
  const previousCard = { ...current };
  const updatedFields = calculateSM2(current, rating, now);
  const updatedCard = { ...current, ...updatedFields };

  const wasRequeued = rating === 1;
  if (wasRequeued) {
    session.queue.push(updatedCard);
  } else {
    session.completedCount++;
  }

  session.revealed = false;
  return { previousCard, updatedCard, wasRequeued };
}

/**
 * Advances a card in Practice mode and pushes an Undo entry onto `session.undoStack`.
 */
export function applyPracticeStepToSession(session, requeue) {
  if (!session || session.queue.length === 0) return null;
  const card = session.queue.shift();
  const previousCard = { ...card };

  if (requeue) {
    session.queue.push(card);
  } else {
    session.completedCount++;
  }

  session.revealed = false;
  session.undoStack.push({
    previousCard,
    logId: null,
    wasRequeued: requeue,
    isPractice: true
  });
  return { previousCard, wasRequeued: requeue };
}

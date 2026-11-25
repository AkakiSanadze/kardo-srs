/**
 * Decks dashboard view: due summary, deck cards, sample deck onboarding, and deck actions.
 */

import { t } from '../i18n.js';
import { escapeHtml } from '../markdown.js';
import { isCardDue, isCardMastered } from '../sm2.js';
import { computeStats } from '../stats.js';

export function renderDecksView(container, ctx) {
  const { decks, cards, reviewLogs, lang, actions } = ctx;
  const now = new Date();
  const stats = computeStats(cards, reviewLogs, now);
  const totalDue = cards.filter((c) => isCardDue(c, now)).length;

  container.innerHTML = `
    <header class="page-header">
      <h1 class="page-title">${escapeHtml(t(lang, 'decksTitle'))}</h1>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" data-action="open-bulk">${escapeHtml(t(lang, 'bulkImportBtn'))}</button>
        <button type="button" class="btn btn-secondary" data-action="open-new-card">${escapeHtml(t(lang, 'newCardBtn'))}</button>
        <button type="button" class="btn btn-primary" data-action="open-new-deck">${escapeHtml(t(lang, 'newDeckBtn'))}</button>
      </div>
    </header>

    <section class="hero-summary">
      <div class="hero-metrics">
        <div class="metric-item">
          <span class="metric-value" data-testid="total-due-count">${totalDue}</span>
          <span class="metric-label">${escapeHtml(t(lang, 'dueTodayBadge'))}</span>
        </div>
        <div class="metric-item">
          <span class="metric-value">${stats.currentStreak} <span style="font-size:1rem">🔥</span></span>
          <span class="metric-label">${escapeHtml(t(lang, 'streakBadge'))}</span>
        </div>
      </div>
      ${
        totalDue > 0
          ? `<button type="button" class="btn btn-primary" data-action="study-all">${escapeHtml(t(lang, 'studyAllBtn'))} (${totalDue})</button>`
          : ''
      }
    </section>

    ${
      decks.length === 0
        ? `
        <section class="empty-state">
          <div class="empty-state-icon">🗂️</div>
          <h2 class="empty-state-title">${escapeHtml(t(lang, 'emptyDecksTitle'))}</h2>
          <p class="empty-state-desc">${escapeHtml(t(lang, 'emptyDecksDesc'))}</p>
          <div class="header-actions" style="justify-content:center; margin-top:6px;">
            <button type="button" class="btn btn-primary" data-action="load-sample">${escapeHtml(t(lang, 'sampleDeckBtn'))}</button>
            <button type="button" class="btn btn-secondary" data-action="open-new-deck">${escapeHtml(t(lang, 'newDeckBtn'))}</button>
          </div>
        </section>
      `
        : `<section class="deck-grid">${decks.map((deck) => renderDeckCard(deck, cards, lang, now)).join('')}</section>`
    }
  `;

  container.onclick = (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const deckId = btn.dataset.deckId || null;

    if (action === 'open-new-deck') actions.openDeckModal();
    else if (action === 'open-new-card') actions.openCardModal();
    else if (action === 'open-bulk') actions.openBulkModal();
    else if (action === 'load-sample') actions.loadSampleDeck();
    else if (action === 'study-all') actions.startStudy(null, 'due');
    else if (action === 'study-deck' && deckId) actions.startStudy(deckId, 'due');
    else if (action === 'practice-deck' && deckId) actions.startStudy(deckId, 'practice');
    else if (action === 'edit-deck' && deckId) actions.openDeckModal(deckId);
    else if (action === 'export-deck' && deckId) actions.exportDeck(deckId);
    else if (action === 'delete-deck' && deckId) actions.deleteDeck(deckId);
  };
}

function renderDeckCard(deck, allCards, lang, now) {
  const deckCards = allCards.filter((c) => c.deckId === deck.id);
  const dueCount = deckCards.filter((c) => isCardDue(c, now)).length;
  const newCount = deckCards.filter((c) => (c.repetitions || 0) === 0 && !c.lastReviewedAt).length;
  const masteredCount = deckCards.filter((c) => isCardMastered(c)).length;
  const progressPct = deckCards.length > 0 ? Math.round((masteredCount / deckCards.length) * 100) : 0;

  let primaryBtn = '';
  if (dueCount > 0) {
    primaryBtn = `<button type="button" class="btn btn-primary btn-sm" data-action="study-deck" data-deck-id="${escapeHtml(deck.id)}">${escapeHtml(t(lang, 'deckStudy'))} (${dueCount})</button>`;
  } else if (deckCards.length > 0) {
    primaryBtn = `<button type="button" class="btn btn-secondary btn-sm" data-action="practice-deck" data-deck-id="${escapeHtml(deck.id)}">${escapeHtml(t(lang, 'deckPractice'))}</button>`;
  } else {
    primaryBtn = `<span class="field-hint">${escapeHtml(t(lang, 'deckAllCaughtUp'))}</span>`;
  }

  return `
    <article class="deck-card" data-deck-id="${escapeHtml(deck.id)}">
      <div class="deck-accent-bar" style="background-color: ${escapeHtml(deck.color || '#4f46e5')}"></div>
      <div>
        <div class="deck-top">
          <div>
            <h2 class="deck-title">${escapeHtml(deck.name)}</h2>
            ${deck.description ? `<p class="deck-desc">${escapeHtml(deck.description)}</p>` : ''}
          </div>
          <div class="deck-menu-btns">
            <button type="button" class="btn btn-ghost btn-icon" title="${escapeHtml(t(lang, 'deckExport'))}" aria-label="${escapeHtml(t(lang, 'deckExport'))}" data-action="export-deck" data-deck-id="${escapeHtml(deck.id)}">⬇️</button>
            <button type="button" class="btn btn-ghost btn-icon" title="${escapeHtml(t(lang, 'deckEdit'))}" aria-label="${escapeHtml(t(lang, 'deckEdit'))}" data-action="edit-deck" data-deck-id="${escapeHtml(deck.id)}">✏️</button>
            <button type="button" class="btn btn-ghost btn-icon" title="${escapeHtml(t(lang, 'deckDelete'))}" aria-label="${escapeHtml(t(lang, 'deckDelete'))}" data-action="delete-deck" data-deck-id="${escapeHtml(deck.id)}">🗑️</button>
          </div>
        </div>
      </div>

      <div class="deck-counts">
        <span class="pill pill-due">${escapeHtml(t(lang, 'deckDue'))}: ${dueCount}</span>
        <span class="pill pill-new">${escapeHtml(t(lang, 'deckNew'))}: ${newCount}</span>
        <span class="pill">${escapeHtml(t(lang, 'deckTotal'))}: ${deckCards.length}</span>
      </div>

      <div class="deck-progress-track" title="${progressPct}%">
        <div class="deck-progress-fill" style="width:${progressPct}%; background-color:${escapeHtml(deck.color || '#4f46e5')}"></div>
      </div>

      <div class="deck-actions">
        ${primaryBtn}
      </div>
    </article>
  `;
}

/**
 * Cards library view: search, deck/status/tag filtering, and quick CRUD actions.
 */

import { t } from '../i18n.js';
import { escapeHtml, stripFormattingPreview } from '../markdown.js';
import { isCardDue, isCardMastered } from '../sm2.js';

function getCardStatus(card, now) {
  if ((card.repetitions || 0) === 0 && !card.lastReviewedAt) return 'new';
  if (isCardMastered(card)) return 'mastered';
  if (isCardDue(card, now)) return 'due';
  return 'learning';
}

export function renderCardsView(container, ctx) {
  const { decks, cards, lang, filters, actions } = ctx;
  const deckMap = new Map(decks.map((d) => [d.id, d]));

  // Collect all distinct tags
  const tagSet = new Set();
  for (const c of cards) {
    for (const tag of c.tags || []) tagSet.add(tag);
  }
  const allTags = Array.from(tagSet).sort((a, b) => a.localeCompare(b));

  container.innerHTML = `
    <header class="page-header">
      <h1 class="page-title">${escapeHtml(t(lang, 'cardsTitle'))}</h1>
      <div class="header-actions">
        <button type="button" class="btn btn-secondary" data-cards-action="bulk">${escapeHtml(t(lang, 'bulkImportBtn'))}</button>
        <button type="button" class="btn btn-primary" data-cards-action="new">${escapeHtml(t(lang, 'newCardBtn'))}</button>
      </div>
    </header>

    <section class="filters-bar">
      <input
        id="cards-search-input"
        type="search"
        class="input"
        placeholder="${escapeHtml(t(lang, 'cardsSearchPlaceholder'))}"
        value="${escapeHtml(filters.query)}"
        aria-label="${escapeHtml(t(lang, 'cardsSearchPlaceholder'))}"
      />
      <select id="cards-deck-filter" class="select" aria-label="${escapeHtml(t(lang, 'cardDeckLabel'))}">
        <option value="all">${escapeHtml(t(lang, 'filterAllDecks'))}</option>
        ${decks
          .map(
            (d) =>
              `<option value="${escapeHtml(d.id)}" ${filters.deckId === d.id ? 'selected' : ''}>${escapeHtml(d.name)}</option>`
          )
          .join('')}
      </select>
      <select id="cards-status-filter" class="select" aria-label="Status">
        <option value="all" ${filters.status === 'all' ? 'selected' : ''}>${escapeHtml(t(lang, 'filterAllStatuses'))}</option>
        <option value="due" ${filters.status === 'due' ? 'selected' : ''}>${escapeHtml(t(lang, 'filterStatusDue'))}</option>
        <option value="new" ${filters.status === 'new' ? 'selected' : ''}>${escapeHtml(t(lang, 'filterStatusNew'))}</option>
        <option value="learning" ${filters.status === 'learning' ? 'selected' : ''}>${escapeHtml(t(lang, 'filterStatusLearning'))}</option>
        <option value="mastered" ${filters.status === 'mastered' ? 'selected' : ''}>${escapeHtml(t(lang, 'filterStatusMastered'))}</option>
      </select>
      <select id="cards-tag-filter" class="select" aria-label="Tag">
        <option value="all">${escapeHtml(t(lang, 'filterAllTags'))}</option>
        ${allTags
          .map(
            (tg) =>
              `<option value="${escapeHtml(tg)}" ${filters.tag === tg ? 'selected' : ''}>#${escapeHtml(tg)}</option>`
          )
          .join('')}
      </select>
    </section>

    <div id="cards-list-container"></div>
  `;

  const listEl = container.querySelector('#cards-list-container');

  const updateList = () => {
    const now = new Date();
    const q = filters.query.trim().toLowerCase();
    const filtered = cards.filter((card) => {
      if (filters.deckId !== 'all' && card.deckId !== filters.deckId) return false;
      if (filters.tag !== 'all' && !(card.tags || []).includes(filters.tag)) return false;

      if (filters.status !== 'all') {
        const st = getCardStatus(card, now);
        if (filters.status === 'due') {
          if (!isCardDue(card, now)) return false;
        } else if (st !== filters.status) {
          return false;
        }
      }

      if (q) {
        const hay = `${card.front} ${card.back} ${(card.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <section class="empty-state">
          <div class="empty-state-icon">🃏</div>
          <h2 class="empty-state-title">${escapeHtml(t(lang, 'emptyCardsTitle'))}</h2>
          <p class="empty-state-desc">${escapeHtml(t(lang, 'emptyCardsDesc'))}</p>
        </section>
      `;
      return;
    }

    listEl.innerHTML = `
      <div class="field-hint" style="margin-bottom:8px;">${escapeHtml(t(lang, 'cardCountLabel', { count: filtered.length }))}</div>
      <div class="cards-list">
        ${filtered
          .map((card) => {
            const deck = deckMap.get(card.deckId);
            const status = getCardStatus(card, now);
            const statusKey =
              status === 'new'
                ? 'statusNew'
                : status === 'mastered'
                  ? 'statusMastered'
                  : status === 'due'
                    ? 'statusDue'
                    : 'statusLearning';

            return `
              <article class="card-row" data-card-id="${escapeHtml(card.id)}">
                <div class="card-row-main">
                  <div class="card-row-front">${escapeHtml(stripFormattingPreview(card.front))}</div>
                  ${
                    card.back
                      ? `<div class="card-row-back">${escapeHtml(stripFormattingPreview(card.back))}</div>`
                      : ''
                  }
                  <div class="card-row-meta">
                    ${deck ? `<span class="pill">${escapeHtml(deck.name)}</span>` : ''}
                    <span class="pill ${status === 'due' ? 'pill-due' : status === 'new' ? 'pill-new' : ''}">${escapeHtml(t(lang, statusKey))}</span>
                    ${card.type === 'cloze' ? '<span class="pill">Cloze</span>' : ''}
                    ${card.frontImage || card.backImage ? '<span class="pill">🖼️</span>' : ''}
                    ${(card.tags || []).map((tg) => `<span class="tag-chip">#${escapeHtml(tg)}</span>`).join('')}
                  </div>
                </div>
                <div class="deck-menu-btns">
                  <button type="button" class="btn btn-ghost btn-icon" title="${escapeHtml(t(lang, 'cardEdit'))}" aria-label="${escapeHtml(t(lang, 'cardEdit'))}" data-card-action="edit" data-card-id="${escapeHtml(card.id)}">✏️</button>
                  <button type="button" class="btn btn-ghost btn-icon" title="${escapeHtml(t(lang, 'cardDelete'))}" aria-label="${escapeHtml(t(lang, 'cardDelete'))}" data-card-action="delete" data-card-id="${escapeHtml(card.id)}">🗑️</button>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    `;
  };

  updateList();

  container.querySelector('#cards-search-input').oninput = (e) => {
    filters.query = e.target.value;
    updateList();
  };
  container.querySelector('#cards-deck-filter').onchange = (e) => {
    filters.deckId = e.target.value;
    updateList();
  };
  container.querySelector('#cards-status-filter').onchange = (e) => {
    filters.status = e.target.value;
    updateList();
  };
  container.querySelector('#cards-tag-filter').onchange = (e) => {
    filters.tag = e.target.value;
    updateList();
  };

  container.onclick = (e) => {
    const headerBtn = e.target.closest('[data-cards-action]');
    if (headerBtn) {
      if (headerBtn.dataset.cardsAction === 'new') actions.openCardModal();
      else if (headerBtn.dataset.cardsAction === 'bulk') actions.openBulkModal();
      return;
    }

    const rowBtn = e.target.closest('[data-card-action]');
    if (rowBtn) {
      const id = rowBtn.dataset.cardId;
      if (rowBtn.dataset.cardAction === 'edit') actions.openCardModal(id);
      else if (rowBtn.dataset.cardAction === 'delete') actions.deleteCard(id);
    }
  };
}

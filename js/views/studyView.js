/**
 * Autonomous Study Session View:
 * 1. Teach phase for brand-new cards (explanation first, then queued for quiz)
 * 2. Quiz phase (4-option Multiple Choice, Typed Answer, or Flip fallback)
 * 3. Auto-graded Result phase showing scheduled SM-2 interval (no manual day picking)
 */

import { t } from '../i18n.js';
import { escapeHtml, renderMarkdown } from '../markdown.js';
import {
  RATINGS,
  calculateSM2,
  formatInterval,
  isCardDue,
  isCardNew,
  isReviewDue,
  getCardMaturity
} from '../sm2.js';
import {
  extractQuizTarget,
  generateMultipleChoiceOptions,
  canTypeAnswer,
  computeAutoRating
} from '../quiz.js';

export function prepareNextStudyCard(session, { allCards, forceQuiz = false } = {}) {
  if (!session) return null;
  if (allCards) {
    session.allCardsSnapshot = allCards;
  }
  const pool = session.allCardsSnapshot || [];

  if (session.queue.length === 0) {
    session.current = null;
    return null;
  }

  const card = session.queue[0];
  const shouldTeach =
    !forceQuiz &&
    session.mode === 'due' &&
    isCardNew(card) &&
    !session.taughtIds.has(card.id);

  const options = generateMultipleChoiceOptions(card, pool);
  const allowType = canTypeAnswer(card);

  let quizFormat = 'flip';
  if (session.preferredFormat === 'type' && allowType) {
    quizFormat = 'type';
  } else if (session.preferredFormat === 'flip') {
    quizFormat = 'flip';
  } else if (options.length >= 2) {
    quizFormat = 'choice';
  } else if (allowType) {
    quizFormat = 'type';
  }

  session.current = {
    card,
    phase: shouldTeach ? 'teach' : 'quiz',
    quizFormat,
    canType: allowType,
    options,
    revealed: shouldTeach,
    startedAt: Date.now(),
    selectedKey: null,
    typedValue: '',
    result: null
  };
  return session.current;
}

export function createStudySession(
  cards,
  { deckId = null, mode = 'due', preferredFormat = 'auto', now = new Date(), shuffleFn = Math.random } = {}
) {
  let scoped = deckId ? cards.filter((c) => c.deckId === deckId) : [...cards];

  if (mode === 'due') {
    scoped = scoped.filter((c) => isCardDue(c, now));
    // Review Due cards first (oldest dueDate -> earliest created), then New cards (1 -> 2 -> 3)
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
    for (let i = scoped.length - 1; i > 0; i--) {
      const j = Math.floor(shuffleFn() * (i + 1));
      [scoped[i], scoped[j]] = [scoped[j], scoped[i]];
    }
  }

  const session = {
    deckId,
    mode,
    preferredFormat,
    allCardsSnapshot: [...cards],
    queue: scoped.map((c) => ({ ...c })),
    initialCount: scoped.length,
    completedCount: 0,
    taughtIds: new Set(),
    failedIds: new Set(),
    undoStack: [],
    current: null
  };

  prepareNextStudyCard(session);
  return session;
}

/**
 * Marks the current new card as taught and moves it 2–3 positions later in the queue for active quizzing.
 */
export function completeTeachStep(session, allCards) {
  if (!session?.current || session.current.phase !== 'teach' || session.queue.length === 0) {
    return null;
  }
  const card = session.queue.shift();
  const previousCard = { ...card };
  session.taughtIds.add(card.id);

  const insertIndex = Math.min(session.queue.length, 3);
  session.queue.splice(insertIndex, 0, card);

  session.undoStack.push({
    isTeach: true,
    previousCard,
    insertIndex
  });

  prepareNextStudyCard(session, { allCards });
  return { previousCard, insertIndex };
}

/**
 * Evaluates a Quiz/Flip answer, updates SM-2 & queue state, and transitions `session.current` to `result` (or advances on flip).
 */
export function applyQuizOutcomeToSession(
  session,
  {
    isCorrect,
    isClose = false,
    isSkipped = false,
    selectedKey = null,
    typedValue = '',
    answerMode = 'choice',
    now = new Date()
  }
) {
  if (!session?.current || session.queue.length === 0) return null;
  const cur = session.current;
  const head = session.queue.shift();
  const previousCard = { ...head };
  const elapsedMs = cur.startedAt ? Date.now() - cur.startedAt : 0;
  const isNewCard = isCardNew(head);
  const wasFailedBefore = session.failedIds.has(head.id);

  const rating = computeAutoRating({
    isCorrect,
    isClose,
    failedInSession: wasFailedBefore,
    elapsedMs,
    isNewCard,
    answerMode
  });

  if (session.mode === 'practice') {
    const wasRequeued = !isCorrect;
    if (wasRequeued) {
      session.queue.push(head);
    } else {
      session.completedCount++;
    }

    cur.phase = 'result';
    cur.revealed = true;
    cur.selectedKey = selectedKey;
    cur.typedValue = typedValue;
    cur.result = {
      isCorrect,
      isClose,
      isSkipped,
      rating,
      nextIntervalDays: null,
      wasRequeued,
      isPractice: true,
      expectedAnswer: extractQuizTarget(head)
    };

    return { previousCard, updatedCard: null, rating, wasRequeued, wasFailedBefore, isPractice: true };
  }

  const updatedFields = calculateSM2(head, rating, now);
  const updatedCard = { ...head, ...updatedFields };
  const wasRequeued = rating === RATINGS.AGAIN;

  if (wasRequeued) {
    session.failedIds.add(head.id);
    session.queue.push(updatedCard);
  } else {
    session.completedCount++;
  }

  cur.phase = 'result';
  cur.revealed = true;
  cur.selectedKey = selectedKey;
  cur.typedValue = typedValue;
  cur.result = {
    isCorrect,
    isClose,
    isSkipped,
    rating,
    nextIntervalDays: updatedCard.interval,
    wasRequeued,
    isPractice: false,
    expectedAnswer: extractQuizTarget(head)
  };

  return { previousCard, updatedCard, rating, wasRequeued, wasFailedBefore, isPractice: false };
}

export function renderStudyView(container, ctx) {
  const { session, decks, cards, lang, actions } = ctx;
  const deck = session.deckId ? decks.find((d) => d.id === session.deckId) : null;
  const title = deck ? deck.name : t(lang, 'studyAllTitle');

  if (!session.current) {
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
  const cur = session.current;
  const { card, phase, quizFormat, canType, options, revealed, result } = cur;
  const cardDeck = decks.find((d) => d.id === card.deckId);
  const isCloze = card.type === 'cloze';
  const remainingCount = phase === 'result' ? session.queue.length + 1 : session.queue.length;
  const progressPct = session.initialCount > 0
    ? Math.min(100, Math.round((session.completedCount / session.initialCount) * 100))
    : 0;

  const frontHtml = renderMarkdown(card.front, { cloze: isCloze, revealed });
  const backHtml = card.back ? renderMarkdown(card.back, { cloze: false, revealed: true }) : '';
  const tagsHtml = (card.tags || []).map((tag) => `<span class="tag-chip">#${escapeHtml(tag)}</span>`).join('');

  const maturity = getCardMaturity(card);
  const statusPill =
    phase === 'teach'
      ? `<span class="pill pill-new">${escapeHtml(t(lang, 'studyTeachBadge'))}</span>`
      : maturity === 'new'
        ? `<span class="pill pill-new">${escapeHtml(t(lang, 'statusNew'))}</span>`
        : isReviewDue(card, now)
          ? `<span class="pill pill-due">${escapeHtml(t(lang, 'statusDue'))}</span>`
          : `<span class="pill">${escapeHtml(t(lang, maturity === 'mastered' ? 'statusMastered' : 'statusLearning'))}</span>`;

  let controlsHtml = '';

  if (phase === 'teach') {
    controlsHtml = `
      <button type="button" class="btn btn-primary reveal-btn" data-study="teach-next">${escapeHtml(t(lang, 'studyTeachBtn'))}</button>
      <div class="field-hint" style="text-align:center;">${escapeHtml(t(lang, 'studyTeachHint'))}</div>
    `;
  } else if (phase === 'quiz') {
    if (quizFormat === 'choice') {
      controlsHtml = `
        <div class="quiz-options-grid">
          ${options
            .map(
              (opt, idx) => `
              <button type="button" class="quiz-option-btn" data-quiz-choice="${escapeHtml(opt.key)}">
                <span class="quiz-option-key">${idx + 1} · ${escapeHtml(opt.key)}</span>
                <span class="quiz-option-text">${escapeHtml(opt.text)}</span>
              </button>
            `
            )
            .join('')}
        </div>
        <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:8px;">
          <span class="field-hint">${escapeHtml(t(lang, 'quizShortcutChoice'))}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-study="dont-know">${escapeHtml(t(lang, 'quizDontKnowBtn'))}</button>
        </div>
      `;
    } else if (quizFormat === 'type') {
      controlsHtml = `
        <form id="quiz-type-form" class="quiz-type-form">
          <input
            id="quiz-type-input"
            type="text"
            class="input quiz-type-input"
            placeholder="${escapeHtml(t(lang, 'quizTypePlaceholder'))}"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            autofocus
          />
          <button type="submit" class="btn btn-primary">${escapeHtml(t(lang, 'quizCheckBtn'))}</button>
        </form>
        <div style="display:flex; justify-content:flex-end;">
          <button type="button" class="btn btn-ghost btn-sm" data-study="dont-know">${escapeHtml(t(lang, 'quizDontKnowBtn'))}</button>
        </div>
      `;
    } else {
      controlsHtml = !revealed
        ? `
          <button type="button" class="btn btn-primary reveal-btn" data-study="reveal">${escapeHtml(t(lang, 'studyShowAnswer'))}</button>
          <div class="field-hint" style="text-align:center;">${escapeHtml(t(lang, 'studyHintShortcut'))}</div>
        `
        : `
          <div class="rating-grid" style="grid-template-columns: repeat(2, 1fr);">
            <button type="button" class="rating-btn rating-again" data-flip-outcome="wrong">
              <span>1 · ${escapeHtml(t(lang, 'quizFlipAgain'))}</span>
            </button>
            <button type="button" class="rating-btn rating-good" data-flip-outcome="correct">
              <span>3 · ${escapeHtml(t(lang, 'quizFlipGood'))}</span>
            </button>
          </div>
        `;
    }
  } else if (phase === 'result' && result) {
    const bannerClass = result.isCorrect
      ? result.isClose
        ? 'is-close'
        : 'is-correct'
      : 'is-wrong';
    const bannerTitle = result.isCorrect
      ? result.isClose
        ? t(lang, 'quizCloseBanner')
        : t(lang, 'quizCorrectBanner')
      : t(lang, 'quizWrongBanner');

    const typedMeta =
      quizFormat === 'type' && cur.typedValue
        ? `<div class="quiz-result-meta">${escapeHtml(t(lang, 'quizYourAnswer'))} <strong>${escapeHtml(cur.typedValue)}</strong>${
            !result.isCorrect ? ` · ${escapeHtml(t(lang, 'quizCorrectAnswer'))} <strong>${escapeHtml(result.expectedAnswer)}</strong>` : ''
          }</div>`
        : '';

    const choiceGrid =
      quizFormat === 'choice'
        ? `
        <div class="quiz-options-grid">
          ${options
            .map((opt, idx) => {
              const cls = opt.isCorrect
                ? 'is-correct'
                : opt.key === cur.selectedKey
                  ? 'is-wrong'
                  : '';
              return `
                <button type="button" class="quiz-option-btn ${cls}" disabled>
                  <span class="quiz-option-key">${idx + 1} · ${escapeHtml(opt.key)}</span>
                  <span class="quiz-option-text">${escapeHtml(opt.text)}</span>
                </button>
              `;
            })
            .join('')}
        </div>
      `
        : '';

    const scheduleLabel = result.isPractice
      ? t(lang, 'studyPracticeBadge')
      : result.wasRequeued
        ? t(lang, 'quizAutoRequeued')
        : t(lang, 'quizAutoScheduled', { interval: formatInterval(result.nextIntervalDays, lang) });

    controlsHtml = `
      ${choiceGrid}
      <div class="quiz-result-banner ${bannerClass}">
        <span>${escapeHtml(bannerTitle)}</span>
        ${typedMeta}
      </div>
      <div class="auto-schedule-row">
        <span>${escapeHtml(scheduleLabel)}</span>
        <button type="button" class="btn btn-primary" data-study="next-card">${escapeHtml(t(lang, 'quizNextBtn'))}</button>
      </div>
      <div class="field-hint" style="text-align:center;">${escapeHtml(t(lang, 'quizShortcutNext'))}</div>
    `;
  }

  container.innerHTML = `
    <div class="study-wrap">
      <div class="study-topbar">
        <button type="button" class="btn btn-ghost btn-sm" data-study="back">${escapeHtml(t(lang, 'studyBackToDecks'))}</button>
        <div class="study-tools">
          <span class="field-hint">${escapeHtml(title)} · ${escapeHtml(t(lang, 'studyRemaining', { count: remainingCount }))}</span>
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
      ${phase === 'teach' ? `<div class="teach-banner">${escapeHtml(t(lang, 'studyTeachBadge'))}</div>` : ''}

      <div class="study-progress-bar">
        <div class="study-progress-fill" style="width:${progressPct}%"></div>
      </div>

      ${
        phase === 'quiz'
          ? `
          <div class="study-mode-bar">
            <div class="quiz-mode-pills" role="group" aria-label="Study format">
              <button type="button" class="quiz-mode-btn ${quizFormat === 'choice' ? 'is-active' : ''}" data-quiz-format="choice" ${options.length < 2 ? 'disabled' : ''}>${escapeHtml(t(lang, 'quizModeChoice'))}</button>
              <button type="button" class="quiz-mode-btn ${quizFormat === 'type' ? 'is-active' : ''}" data-quiz-format="type" ${!canType ? 'disabled' : ''}>${escapeHtml(t(lang, 'quizModeType'))}</button>
              <button type="button" class="quiz-mode-btn ${quizFormat === 'flip' ? 'is-active' : ''}" data-quiz-format="flip">${escapeHtml(t(lang, 'quizModeFlip'))}</button>
            </div>
          </div>
        `
          : ''
      }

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
          revealed && (backHtml || card.backImage)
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
        ${controlsHtml}
      </div>
    </div>
  `;

  if (phase === 'quiz' && quizFormat === 'type') {
    const input = container.querySelector('#quiz-type-input');
    input?.focus();
    const typeForm = container.querySelector('#quiz-type-form');
    if (typeForm) {
      typeForm.onsubmit = async (e) => {
        e.preventDefault();
        await actions.submitQuizTyped(input?.value || '');
      };
    }
  }

  container.onclick = async (e) => {
    if (e.target.closest('[data-copy-code]')) return;

    const formatBtn = e.target.closest('[data-quiz-format]');
    if (formatBtn && !formatBtn.disabled) {
      actions.setStudyQuizFormat(formatBtn.dataset.quizFormat);
      return;
    }

    const choiceBtn = e.target.closest('[data-quiz-choice]');
    if (choiceBtn && !choiceBtn.disabled) {
      await actions.submitQuizChoice(choiceBtn.dataset.quizChoice);
      return;
    }

    const flipBtn = e.target.closest('[data-flip-outcome]');
    if (flipBtn) {
      await actions.submitFlipOutcome(flipBtn.dataset.flipOutcome === 'correct');
      return;
    }

    const studyBtn = e.target.closest('[data-study]');
    if (studyBtn) {
      const act = studyBtn.dataset.study;
      if (act === 'back') actions.exitStudy();
      else if (act === 'teach-next') actions.completeTeachCard();
      else if (act === 'dont-know') await actions.skipQuizCard();
      else if (act === 'next-card') actions.advanceAfterResult();
      else if (act === 'reveal') actions.revealCurrentCard();
      else if (act === 'undo') await actions.undoLastReview();
      else if (act === 'edit-card') actions.openCardModal(card.id);
      else if (act === 'delete-card') await actions.deleteCard(card.id);
      return;
    }

    if (phase === 'quiz' && quizFormat === 'flip' && !revealed && e.target.closest('[data-study-card]')) {
      const selected = window.getSelection?.()?.toString().trim();
      if (selected) return;
      actions.revealCurrentCard();
    }
  };
}

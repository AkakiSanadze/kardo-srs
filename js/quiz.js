/**
 * Pure Quiz, Multiple-Choice Distractor Generation, Typed-Answer Evaluation,
 * and Automatic SM-2 Grading engine (zero DOM dependencies).
 */

import { RATINGS } from './sm2.js';
import { stripFormattingPreview } from './markdown.js';

const OPTION_KEYS = ['A', 'B', 'C', 'D'];

/**
 * Extracts Cloze answers from `{{answer}}` or `{{answer::hint}}` tokens.
 * @param {string} frontText
 * @returns {string[]}
 */
export function extractClozeAnswers(frontText) {
  const answers = [];
  const regex = /\{\{([\s\S]+?)\}\}/g;
  let match;
  while ((match = regex.exec(String(frontText ?? ''))) !== null) {
    const answer = match[1].split('::')[0].trim();
    if (answer) answers.push(answer);
  }
  return answers;
}

/**
 * Produces a clean, concise option string from raw Markdown/Cloze text.
 * @param {string} rawText
 * @param {number} [maxLen]
 * @returns {string}
 */
export function summarizeOptionText(rawText, maxLen = 155) {
  const cleaned = stripFormattingPreview(
    String(rawText ?? '')
      .replace(/\$([^$\n]{1,24})\$/g, '$1')
      .replace(/^\s*[-*•]\s+/gm, '')
      .replace(/\s+/g, ' ')
  );
  if (cleaned.length <= maxLen) return cleaned;
  const slice = cleaned.slice(0, maxLen - 1);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/**
 * Extracts the primary quiz target answer text for a Basic or Cloze card.
 * @param {object} card
 * @returns {string}
 */
export function extractQuizTarget(card) {
  if (!card) return '';
  if (card.type === 'cloze') {
    const answers = extractClozeAnswers(card.front);
    if (answers.length > 0) return answers.join(' · ');
  }
  return summarizeOptionText(card.back || '', 150);
}

/**
 * Normalizes answer text for deduplication and fuzzy comparison.
 * @param {string} text
 * @returns {string}
 */
export function normalizeAnswerText(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[`'"“”„«»()[\]{}.,!?;:–—\-_/\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = prev[j];
      if (a[i - 1] === b[j - 1]) {
        prev[j] = diag;
      } else {
        prev[j] = 1 + Math.min(diag, prev[j], prev[j - 1]);
      }
      diag = temp;
    }
  }
  return prev[b.length];
}

function buildAcceptedVariants(expectedText) {
  const raw = String(expectedText ?? '').trim();
  const variants = new Set();

  const add = (val) => {
    const norm = normalizeAnswerText(val);
    if (norm) variants.add(norm);
  };

  add(raw);
  // Allow omitting parenthetical clarifications, e.g. "Chain-of-Thought (CoT)" -> "Chain-of-Thought" or "CoT"
  const withoutParens = raw.replace(/\([^)]*\)/g, ' ').trim();
  add(withoutParens);

  const parenMatches = raw.matchAll(/\(([^)]+)\)/g);
  for (const m of parenMatches) {
    if (m[1].trim().length >= 2) add(m[1]);
  }

  // Allow comma/semicolon/slash separated answers for multi-gap Cloze cards
  if (raw.includes('·')) {
    const parts = raw.split('·').map((p) => p.trim()).filter(Boolean);
    add(parts.join(' '));
    // Also allow omitting parentheticals inside each part
    const strippedParts = parts.map((p) => p.replace(/\([^)]*\)/g, ' ').trim());
    add(strippedParts.join(' '));
  }

  return Array.from(variants);
}

/**
 * Evaluates a user's typed answer against the expected answer with typo tolerance.
 * @param {string} userInput
 * @param {string} expectedText
 * @returns {{ isCorrect: boolean, isClose: boolean, outcome: 'exact'|'close'|'wrong' }}
 */
export function evaluateTypedAnswer(userInput, expectedText) {
  const inputNorm = normalizeAnswerText(userInput);
  if (!inputNorm) {
    return { isCorrect: false, isClose: false, outcome: 'wrong' };
  }

  const variants = buildAcceptedVariants(expectedText);
  if (variants.includes(inputNorm)) {
    return { isCorrect: true, isClose: false, outcome: 'exact' };
  }

  for (const variant of variants) {
    const maxDist = variant.length >= 9 ? 2 : variant.length >= 4 ? 1 : 0;
    if (maxDist > 0 && levenshtein(inputNorm, variant) <= maxDist) {
      return { isCorrect: true, isClose: true, outcome: 'close' };
    }
  }

  return { isCorrect: false, isClose: false, outcome: 'wrong' };
}

function shuffleInPlace(arr, rng = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates up to 4 Multiple Choice options (`A..D`) using distractors from `allCards`.
 * Prioritizes cards from the same deck, type, and tags.
 * @param {object} card
 * @param {Array<object>} allCards
 * @param {{ count?: number, rng?: () => number }} [opts]
 * @returns {Array<{ key: string, text: string, isCorrect: boolean }>}
 */
export function generateMultipleChoiceOptions(card, allCards = [], { count = 4, rng = Math.random } = {}) {
  const correctText = extractQuizTarget(card);
  if (!correctText) return [];

  const seenNormalized = new Set([normalizeAnswerText(correctText)]);
  const cardTags = new Set((card.tags || []).map((t) => String(t).toLowerCase()));

  const candidates = [];
  for (const other of allCards) {
    if (!other || other.id === card.id) continue;
    const text = extractQuizTarget(other);
    const norm = normalizeAnswerText(text);
    if (!norm || seenNormalized.has(norm)) continue;

    let score = 0;
    if (other.deckId === card.deckId) score += 4;
    if (other.type === card.type) score += 3;
    if ((other.tags || []).some((t) => cardTags.has(String(t).toLowerCase()))) score += 2;

    candidates.push({ text, norm, score, tie: rng() });
  }

  candidates.sort((a, b) => b.score - a.score || a.tie - b.tie);

  const distractors = [];
  for (const cand of candidates) {
    if (distractors.length >= count - 1) break;
    if (seenNormalized.has(cand.norm)) continue;
    seenNormalized.add(cand.norm);
    distractors.push({ text: cand.text, isCorrect: false });
  }

  const combined = shuffleInPlace(
    [{ text: correctText, isCorrect: true }, ...distractors],
    rng
  );

  return combined.map((opt, idx) => ({
    key: OPTION_KEYS[idx] || String(idx + 1),
    text: opt.text,
    isCorrect: opt.isCorrect
  }));
}

/**
 * Checks whether a card is suitable for short typed-answer mode.
 * @param {object} card
 * @returns {boolean}
 */
export function canTypeAnswer(card) {
  if (!card) return false;
  if (card.type === 'cloze') return extractClozeAnswers(card.front).length > 0;
  const target = extractQuizTarget(card);
  return target.length > 0 && target.length <= 60;
}

/**
 * Automatically maps quiz performance to an SM-2 rating (1=Again, 2=Hard, 3=Good, 4=Easy).
 * @param {{ isCorrect: boolean, isClose?: boolean, failedInSession?: boolean, elapsedMs?: number, isNewCard?: boolean, answerMode?: 'choice'|'type'|'self' }} params
 * @returns {1|2|3|4}
 */
export function computeAutoRating({
  isCorrect,
  isClose = false,
  failedInSession = false,
  elapsedMs = 0,
  isNewCard = false,
  answerMode = 'choice'
}) {
  if (!isCorrect) {
    return RATINGS.AGAIN;
  }
  if (failedInSession || isClose) {
    return RATINGS.HARD;
  }
  if (!isNewCard && ((answerMode === 'type' && !isClose) || (elapsedMs > 0 && elapsedMs <= 4500))) {
    return RATINGS.EASY;
  }
  return RATINGS.GOOD;
}

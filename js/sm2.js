/**
 * SM-2 Spaced Repetition engine and timezone-safe local calendar helpers.
 * Pure functions with zero DOM dependencies.
 */

export const RATINGS = {
  AGAIN: 1,
  HARD: 2,
  GOOD: 3,
  EASY: 4
};

const MIN_EASE = 1.3;
const DEFAULT_EASE = 2.5;

/**
 * Formats a Date into a local YYYY-MM-DD calendar key (immune to UTC midnight shifts).
 * @param {Date|number|string} [input]
 * @returns {string}
 */
export function toLocalDateKey(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Parses a YYYY-MM-DD local calendar key into a Date at local noon (safe across DST).
 * @param {string} dateKey
 * @returns {Date}
 */
export function parseLocalDateKey(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0, 0);
}

/**
 * Adds N calendar days in the user's local timezone.
 * @param {Date|number|string} baseDate
 * @param {number} days
 * @returns {Date}
 */
export function addLocalDays(baseDate, days) {
  const d = baseDate instanceof Date ? new Date(baseDate.getTime()) : new Date(baseDate);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, 12, 0, 0, 0);
}

/**
 * Checks whether a card has never been reviewed yet.
 * @param {object} card
 * @returns {boolean}
 */
export function isCardNew(card) {
  return (card?.repetitions || 0) === 0 && !card?.lastReviewedAt;
}

/**
 * Checks whether a card is currently due for review on the local calendar date.
 * @param {object} card
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isCardDue(card, now = new Date()) {
  if (!card || !card.dueDate) return true;
  return card.dueDate <= toLocalDateKey(now);
}

/**
 * Checks whether an already-studied card is due for review on the local calendar date.
 * @param {object} card
 * @param {Date} [now]
 * @returns {boolean}
 */
export function isReviewDue(card, now = new Date()) {
  return !isCardNew(card) && isCardDue(card, now);
}

/**
 * Checks whether a card is considered mastered (interval >= 21 days).
 * @param {object} card
 * @returns {boolean}
 */
export function isCardMastered(card) {
  return (card?.interval || 0) >= 21;
}

/**
 * Returns the maturity bucket for a card.
 * @param {object} card
 * @returns {'new'|'learning'|'mastered'}
 */
export function getCardMaturity(card) {
  if (isCardNew(card)) return 'new';
  if (isCardMastered(card)) return 'mastered';
  return 'learning';
}

/**
 * Computes the next SM-2 scheduling state for a card without mutating the original object.
 * @param {object} card
 * @param {1|2|3|4} rating
 * @param {Date} [now]
 * @returns {object}
 */
export function calculateSM2(card, rating, now = new Date()) {
  if (![1, 2, 3, 4].includes(rating)) {
    throw new Error(`Invalid SM-2 rating: ${rating}`);
  }

  const prevReps = Number(card?.repetitions) || 0;
  const prevInterval = Number(card?.interval) || 0;
  const prevEase = Number(card?.easeFactor) || DEFAULT_EASE;
  const prevLapses = Number(card?.lapses) || 0;
  const firstExposure = isCardNew(card);

  let repetitions = prevReps;
  let interval = prevInterval;
  let easeFactor = prevEase;
  let lapses = prevLapses;

  if (rating === RATINGS.AGAIN) {
    repetitions = 0;
    interval = 0;
    if (firstExposure) {
      easeFactor = Math.max(MIN_EASE, +prevEase.toFixed(2));
    } else {
      easeFactor = Math.max(MIN_EASE, +(prevEase - 0.2).toFixed(2));
      lapses = prevLapses + 1;
    }
  } else {
    let hardInterval;
    let goodInterval;
    let easyInterval;

    if (prevReps === 0) {
      hardInterval = 1;
      goodInterval = 3;
      easyInterval = 5;
    } else if (prevReps === 1) {
      hardInterval = Math.max(prevInterval + 1, 4);
      goodInterval = Math.max(hardInterval + 2, 6);
      easyInterval = Math.max(goodInterval + 3, 10);
    } else {
      hardInterval = Math.max(prevInterval + 1, Math.round(prevInterval * 1.2));
      goodInterval = Math.max(hardInterval + 1, Math.round(prevInterval * prevEase));
      easyInterval = Math.max(goodInterval + 1, Math.round(prevInterval * prevEase * 1.3));
    }

    repetitions = prevReps + 1;

    if (rating === RATINGS.HARD) {
      interval = hardInterval;
      easeFactor = Math.max(MIN_EASE, +(prevEase - 0.15).toFixed(2));
    } else if (rating === RATINGS.GOOD) {
      interval = goodInterval;
      easeFactor = Math.max(MIN_EASE, +prevEase.toFixed(2));
    } else if (rating === RATINGS.EASY) {
      interval = easyInterval;
      easeFactor = Math.max(MIN_EASE, +(prevEase + 0.15).toFixed(2));
    }
  }

  const dueDate = interval === 0
    ? toLocalDateKey(now)
    : toLocalDateKey(addLocalDays(now, interval));

  return {
    repetitions,
    interval,
    easeFactor,
    lapses,
    dueDate,
    lastReviewedAt: now.toISOString()
  };
}

/**
 * Returns predicted interval (in days) for each of the 4 ratings.
 * @param {object} card
 * @param {Date} [now]
 * @returns {{1: number, 2: number, 3: number, 4: number}}
 */
export function previewIntervals(card, now = new Date()) {
  return {
    1: calculateSM2(card, RATINGS.AGAIN, now).interval,
    2: calculateSM2(card, RATINGS.HARD, now).interval,
    3: calculateSM2(card, RATINGS.GOOD, now).interval,
    4: calculateSM2(card, RATINGS.EASY, now).interval
  };
}

/**
 * Formats an interval in days into a concise localized string.
 * @param {number} days
 * @param {'ka'|'en'} [lang]
 * @returns {string}
 */
export function formatInterval(days, lang = 'ka') {
  const isKa = lang === 'ka';
  if (!days || days <= 0) {
    return isKa ? '< 10 წთ' : '< 10m';
  }
  if (days === 1) {
    return isKa ? '1 დღე' : '1d';
  }
  if (days < 14) {
    return isKa ? `${days} დღე` : `${days}d`;
  }
  if (days < 60) {
    const weeks = Math.round(days / 7);
    return isKa ? `${weeks} კვირა` : `${weeks}w`;
  }
  if (days < 365) {
    const months = Math.round(days / 30);
    return isKa ? `${months} თვე` : `${months}mo`;
  }
  const years = +(days / 365).toFixed(1);
  return isKa ? `${years} წელი` : `${years}y`;
}

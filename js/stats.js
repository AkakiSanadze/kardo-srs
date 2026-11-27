/**
 * Pure statistics calculations: Streak, Retention %, Card Maturity, and 16-week Heatmap.
 * All date keys use local calendar boundaries via sm2.js.
 */

import { toLocalDateKey, addLocalDays, parseLocalDateKey, getCardMaturity } from './sm2.js';

function buildDateCountMap(reviewLogs = []) {
  const countsByDate = new Map();
  for (const log of reviewLogs) {
    if (!log?.dateKey) continue;
    countsByDate.set(log.dateKey, (countsByDate.get(log.dateKey) || 0) + 1);
  }
  return countsByDate;
}

/**
 * Computes the active daily study streak (today or yesterday).
 * @param {Array<object>} reviewLogs
 * @param {Date} [now]
 * @returns {number}
 */
export function computeCurrentStreak(reviewLogs = [], now = new Date()) {
  const countsByDate = buildDateCountMap(reviewLogs);
  const todayKey = toLocalDateKey(now);
  const yesterdayKey = toLocalDateKey(addLocalDays(now, -1));

  let currentStreak = 0;
  let cursorDate = countsByDate.has(todayKey)
    ? now
    : countsByDate.has(yesterdayKey)
      ? addLocalDays(now, -1)
      : null;

  if (cursorDate) {
    while (countsByDate.has(toLocalDateKey(cursorDate))) {
      currentStreak++;
      cursorDate = addLocalDays(cursorDate, -1);
    }
  }

  return currentStreak;
}

/**
 * Computes comprehensive progress statistics from cards and review logs.
 * @param {Array<object>} cards
 * @param {Array<object>} reviewLogs
 * @param {Date} [now]
 * @returns {object}
 */
export function computeStats(cards = [], reviewLogs = [], now = new Date()) {
  const todayKey = toLocalDateKey(now);
  const countsByDate = buildDateCountMap(reviewLogs);
  const reviewedToday = countsByDate.get(todayKey) || 0;
  const currentStreak = computeCurrentStreak(reviewLogs, now);

  // Best streak across all recorded days
  const sortedDates = Array.from(countsByDate.keys()).sort();
  let bestStreak = 0;
  let running = 0;
  let prevKey = null;

  for (const key of sortedDates) {
    if (!prevKey) {
      running = 1;
    } else {
      const nextExpected = toLocalDateKey(addLocalDays(parseLocalDateKey(prevKey), 1));
      running = key === nextExpected ? running + 1 : 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevKey = key;
  }

  // Retention % over the last 30 days by unique (cardId, dateKey) outcome:
  // if a card was rated Again (1) on that day, intra-session retries do not inflate recall rate.
  const thirtyDaysAgoKey = toLocalDateKey(addLocalDays(now, -29));
  const dailyOutcomes = new Map();
  let recentTotalLogs = 0;
  for (const log of reviewLogs) {
    if (!log?.dateKey || log.dateKey < thirtyDaysAgoKey) continue;
    recentTotalLogs++;
    const outcomeKey = log.cardId ? `${log.cardId}::${log.dateKey}` : log.id;
    const passed = (log.rating || 0) >= 2;
    if (!dailyOutcomes.has(outcomeKey)) {
      dailyOutcomes.set(outcomeKey, passed);
    } else if (!passed) {
      dailyOutcomes.set(outcomeKey, false);
    }
  }

  let recentPassed = 0;
  for (const passed of dailyOutcomes.values()) {
    if (passed) recentPassed++;
  }
  const retentionRate = dailyOutcomes.size > 0
    ? Math.round((recentPassed / dailyOutcomes.size) * 100)
    : null;

  // Card maturity distribution
  let newCount = 0;
  let learningCount = 0;
  let masteredCount = 0;
  for (const card of cards) {
    const maturity = getCardMaturity(card);
    if (maturity === 'new') newCount++;
    else if (maturity === 'mastered') masteredCount++;
    else learningCount++;
  }

  // 16-week (112 days) Heatmap aligned up to today
  const heatmapDays = 112;
  const heatmap = [];
  for (let offset = heatmapDays - 1; offset >= 0; offset--) {
    const d = addLocalDays(now, -offset);
    const key = toLocalDateKey(d);
    const count = countsByDate.get(key) || 0;
    const level = count === 0 ? 0 : count <= 4 ? 1 : count <= 14 ? 2 : count <= 29 ? 3 : 4;
    heatmap.push({
      dateKey: key,
      count,
      level,
      dayOfWeek: d.getDay() // 0 Sun .. 6 Sat
    });
  }

  return {
    totalCards: cards.length,
    totalReviews: reviewLogs.length,
    reviewedToday,
    currentStreak,
    bestStreak,
    retentionRate,
    recentReviewsCount: recentTotalLogs,
    maturity: {
      new: newCount,
      learning: learningCount,
      mastered: masteredCount
    },
    heatmap
  };
}

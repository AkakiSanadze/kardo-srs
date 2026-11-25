/**
 * Pure statistics calculations: Streak, Retention %, Card Maturity, and 16-week Heatmap.
 * All date keys use local calendar boundaries via sm2.js.
 */

import { toLocalDateKey, addLocalDays, isCardMastered } from './sm2.js';

/**
 * Computes comprehensive progress statistics from cards and review logs.
 * @param {Array<object>} cards
 * @param {Array<object>} reviewLogs
 * @param {Date} [now]
 * @returns {object}
 */
export function computeStats(cards = [], reviewLogs = [], now = new Date()) {
  const todayKey = toLocalDateKey(now);
  const yesterdayKey = toLocalDateKey(addLocalDays(now, -1));

  // Group review logs by local dateKey
  const countsByDate = new Map();
  for (const log of reviewLogs) {
    if (!log?.dateKey) continue;
    countsByDate.set(log.dateKey, (countsByDate.get(log.dateKey) || 0) + 1);
  }

  const reviewedToday = countsByDate.get(todayKey) || 0;

  // Current streak: active if studied today or yesterday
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

  // Best streak across all recorded days
  const sortedDates = Array.from(countsByDate.keys()).sort();
  let bestStreak = 0;
  let running = 0;
  let prevKey = null;

  for (const key of sortedDates) {
    if (!prevKey) {
      running = 1;
    } else {
      const [py, pm, pd] = prevKey.split('-').map(Number);
      const nextExpected = toLocalDateKey(new Date(py, pm - 1, pd + 1, 12, 0, 0));
      running = key === nextExpected ? running + 1 : 1;
    }
    if (running > bestStreak) bestStreak = running;
    prevKey = key;
  }

  // Retention % over the last 30 days (rating >= 2 means recalled; rating === 1 Again means forgotten)
  const thirtyDaysAgoKey = toLocalDateKey(addLocalDays(now, -29));
  let recentTotal = 0;
  let recentPassed = 0;
  for (const log of reviewLogs) {
    if (!log?.dateKey || log.dateKey < thirtyDaysAgoKey) continue;
    recentTotal++;
    if ((log.rating || 0) >= 2) {
      recentPassed++;
    }
  }
  const retentionRate = recentTotal > 0 ? Math.round((recentPassed / recentTotal) * 100) : null;

  // Card maturity distribution
  let newCount = 0;
  let learningCount = 0;
  let masteredCount = 0;
  for (const card of cards) {
    if ((card.repetitions || 0) === 0 && !card.lastReviewedAt) {
      newCount++;
    } else if (isCardMastered(card)) {
      masteredCount++;
    } else {
      learningCount++;
    }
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
    recentReviewsCount: recentTotal,
    maturity: {
      new: newCount,
      learning: learningCount,
      mastered: masteredCount
    },
    heatmap
  };
}

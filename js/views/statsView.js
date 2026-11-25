/**
 * Progress dashboard & JSON Backup/Restore view.
 */

import { t } from '../i18n.js';
import { escapeHtml } from '../markdown.js';
import { computeStats } from '../stats.js';

export function renderStatsView(container, ctx) {
  const { cards, reviewLogs, lang, lastBackupAt, storagePersisted, syncToken, lastSyncAt, actions } = ctx;
  const stats = computeStats(cards, reviewLogs, new Date());

  const totalM = stats.maturity.new + stats.maturity.learning + stats.maturity.mastered;
  const pctNew = totalM ? (stats.maturity.new / totalM) * 100 : 0;
  const pctLearning = totalM ? (stats.maturity.learning / totalM) * 100 : 0;
  const pctMastered = totalM ? (stats.maturity.mastered / totalM) * 100 : 0;

  // Pad leading empty slots before the first heatmap cell so columns align to Sun..Sat rows
  const firstDayOfWeek = stats.heatmap[0]?.dayOfWeek || 0;
  const leadingBlanks = Array.from({ length: firstDayOfWeek }, () => '<div class="heat-cell" style="opacity:0"></div>').join('');

  const backupDisplay = lastBackupAt
    ? new Date(lastBackupAt).toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short'
      })
    : t(lang, 'lastBackupNever');

  const syncDisplay = lastSyncAt
    ? new Date(lastSyncAt).toLocaleString(lang === 'ka' ? 'ka-GE' : 'en-US', {
        dateStyle: 'medium',
        timeStyle: 'short'
      })
    : t(lang, 'syncNever');

  const syncConnected = Boolean(syncToken);

  container.innerHTML = `
    <header class="page-header">
      <h1 class="page-title">${escapeHtml(t(lang, 'statsTitle'))}</h1>
    </header>

    <section class="stats-grid">
      <div class="stat-card">
        <div class="stat-card-value">${stats.currentStreak} 🔥</div>
        <div class="stat-card-label">${escapeHtml(t(lang, 'statCurrentStreak'))}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-value">${stats.bestStreak}</div>
        <div class="stat-card-label">${escapeHtml(t(lang, 'statBestStreak'))}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-value">${stats.retentionRate !== null ? `${stats.retentionRate}%` : '—'}</div>
        <div class="stat-card-label">${escapeHtml(t(lang, 'statRetention'))}</div>
      </div>
      <div class="stat-card">
        <div class="stat-card-value">${stats.reviewedToday}</div>
        <div class="stat-card-label">${escapeHtml(t(lang, 'statReviewedToday'))}</div>
      </div>
    </section>

    <section class="section-card">
      <h2 class="section-title">${escapeHtml(t(lang, 'maturityTitle'))}</h2>
      <div class="maturity-bar">
        <div class="maturity-seg-new" style="width:${pctNew}%"></div>
        <div class="maturity-seg-learning" style="width:${pctLearning}%"></div>
        <div class="maturity-seg-mastered" style="width:${pctMastered}%"></div>
      </div>
      <div class="maturity-legend">
        <span><span class="legend-dot maturity-seg-new"></span>${escapeHtml(t(lang, 'maturityNew'))}: <strong>${stats.maturity.new}</strong></span>
        <span><span class="legend-dot maturity-seg-learning"></span>${escapeHtml(t(lang, 'maturityLearning'))}: <strong>${stats.maturity.learning}</strong></span>
        <span><span class="legend-dot maturity-seg-mastered"></span>${escapeHtml(t(lang, 'maturityMastered'))}: <strong>${stats.maturity.mastered}</strong></span>
      </div>
    </section>

    <section class="section-card">
      <h2 class="section-title">${escapeHtml(t(lang, 'heatmapTitle'))}</h2>
      <div class="heatmap-scroll">
        <div class="heatmap-grid">
          ${leadingBlanks}
          ${stats.heatmap
            .map(
              (cell) =>
                `<div class="heat-cell" data-level="${cell.level}" title="${escapeHtml(
                  t(lang, 'reviewsCountTooltip', { date: cell.dateKey, count: cell.count })
                )}"></div>`
            )
            .join('')}
        </div>
      </div>
      <div class="heatmap-footer">
        <span>${escapeHtml(t(lang, 'heatmapLess'))}</span>
        <div class="heat-cell" data-level="0"></div>
        <div class="heat-cell" data-level="1"></div>
        <div class="heat-cell" data-level="2"></div>
        <div class="heat-cell" data-level="3"></div>
        <div class="heat-cell" data-level="4"></div>
        <span>${escapeHtml(t(lang, 'heatmapMore'))}</span>
      </div>
    </section>

    <section class="section-card">
      <h2 class="section-title">${escapeHtml(t(lang, 'syncTitle'))}</h2>
      <p class="field-hint" style="font-size:0.88rem;">${escapeHtml(t(lang, 'syncDesc'))}</p>
      <div class="backup-meta">
        <span>${escapeHtml(t(lang, 'syncStatusLabel'))} <strong>${escapeHtml(
          t(lang, syncConnected ? 'syncConnected' : 'syncDisconnected')
        )}</strong></span>
        <span>${escapeHtml(t(lang, 'syncLastLabel'))} <strong>${escapeHtml(syncDisplay)}</strong></span>
      </div>
      <form id="cloud-sync-form" style="display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end;">
        <label class="field" style="flex:1; min-width:220px;">
          <span class="field-label">${escapeHtml(t(lang, 'syncTokenLabel'))}</span>
          <input
            id="sync-token-input"
            type="password"
            class="input"
            autocomplete="off"
            value="${escapeHtml(syncToken || '')}"
            placeholder="${escapeHtml(t(lang, 'syncTokenPlaceholder'))}"
          />
        </label>
        <button type="submit" class="btn btn-primary">${escapeHtml(
          t(lang, syncConnected ? 'syncNowBtn' : 'syncConnectBtn')
        )}</button>
        ${
          syncConnected
            ? `<button type="button" class="btn btn-secondary" data-sync-action="disconnect">${escapeHtml(t(lang, 'syncDisconnectBtn'))}</button>`
            : ''
        }
      </form>
    </section>

    <section class="section-card">
      <h2 class="section-title">${escapeHtml(t(lang, 'backupTitle'))}</h2>
      <p class="field-hint" style="font-size:0.88rem;">${escapeHtml(t(lang, 'backupDesc'))}</p>
      <div class="backup-meta">
        <span>${escapeHtml(t(lang, 'lastBackupLabel'))} <strong>${escapeHtml(backupDisplay)}</strong></span>
        <span>${escapeHtml(t(lang, 'storageStatusLabel'))} <strong>${escapeHtml(
          t(lang, storagePersisted ? 'storageProtected' : 'storageStandard')
        )}</strong></span>
      </div>
      <div class="backup-actions">
        <button type="button" class="btn btn-primary" data-backup="export">${escapeHtml(t(lang, 'exportAllBtn'))}</button>
        <button type="button" class="btn btn-secondary" data-backup="import-merge">${escapeHtml(t(lang, 'importMergeBtn'))}</button>
        <button type="button" class="btn btn-secondary" data-backup="import-replace">${escapeHtml(t(lang, 'importReplaceBtn'))}</button>
        <button type="button" class="btn btn-danger" data-backup="clear">${escapeHtml(t(lang, 'clearAllBtn'))}</button>
      </div>
      <input id="backup-file-input" type="file" accept=".json,application/json" hidden />
    </section>
  `;

  const fileInput = container.querySelector('#backup-file-input');
  let pendingMode = 'merge';

  fileInput.onchange = async (e) => {
    const file = e.target.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const text = await file.text();
    await actions.importBackup(text, pendingMode);
  };

  container.querySelector('#cloud-sync-form').onsubmit = async (e) => {
    e.preventDefault();
    const tokenVal = container.querySelector('#sync-token-input').value.trim();
    if (!tokenVal) return;
    await actions.connectAndSync(tokenVal);
  };

  container.onclick = async (e) => {
    const syncBtn = e.target.closest('[data-sync-action]');
    if (syncBtn?.dataset.syncAction === 'disconnect') {
      actions.disconnectSync();
      return;
    }

    const btn = e.target.closest('[data-backup]');
    if (!btn) return;
    const act = btn.dataset.backup;

    if (act === 'export') {
      await actions.exportAll();
    } else if (act === 'import-merge') {
      pendingMode = 'merge';
      fileInput.click();
    } else if (act === 'import-replace') {
      if (window.confirm(t(lang, 'confirmReplaceImport'))) {
        pendingMode = 'replace';
        fileInput.click();
      }
    } else if (act === 'clear') {
      await actions.clearAll();
    }
  };
}

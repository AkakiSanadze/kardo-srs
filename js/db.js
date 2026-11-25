/**
 * IndexedDB storage layer (`kardo_db`, v1) for 100% local-first persistence.
 */

import { toLocalDateKey } from './sm2.js';
import { createBackupPayload, validateBackupPayload, planImportMerge, normalizeDeletedIds } from './backup.js';

const DB_NAME = 'kardo_db';
const DB_VERSION = 1;
const LAST_BACKUP_KEY = 'kardo_last_backup_at';
const DELETED_IDS_KEY = 'kardo_deleted_ids';

let dbPromise = null;

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function openDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('decks')) {
        db.createObjectStore('decks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('cards')) {
        const cardsStore = db.createObjectStore('cards', { keyPath: 'id' });
        cardsStore.createIndex('deckId', 'deckId', { unique: false });
        cardsStore.createIndex('dueDate', 'dueDate', { unique: false });
      }
      if (!db.objectStoreNames.contains('reviewLogs')) {
        const logsStore = db.createObjectStore('reviewLogs', { keyPath: 'id' });
        logsStore.createIndex('dateKey', 'dateKey', { unique: false });
        logsStore.createIndex('cardId', 'cardId', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

/**
 * Requests browser persistent storage so IndexedDB is protected from eviction (especially iOS/Safari).
 * @returns {Promise<boolean>}
 */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      if (already) return true;
      if (typeof navigator.storage.persist === 'function') {
        return await navigator.storage.persist();
      }
    }
  } catch {
    // Graceful fallback
  }
  return false;
}

export async function isStoragePersisted() {
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      return await navigator.storage.persisted();
    }
  } catch {
    // ignore
  }
  return false;
}

export function getLastBackupAt() {
  try {
    return localStorage.getItem(LAST_BACKUP_KEY);
  } catch {
    return null;
  }
}

export function setLastBackupAt(iso = new Date().toISOString()) {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, iso);
  } catch {
    // ignore
  }
}

export function getDeletedIds() {
  try {
    const raw = localStorage.getItem(DELETED_IDS_KEY);
    return raw ? normalizeDeletedIds(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

export function saveDeletedIds(map) {
  try {
    localStorage.setItem(DELETED_IDS_KEY, JSON.stringify(normalizeDeletedIds(map)));
  } catch {
    // ignore
  }
}

function recordTombstones(ids, iso = new Date().toISOString()) {
  const current = getDeletedIds();
  for (const id of ids) {
    if (id) current[String(id)] = iso;
  }
  saveDeletedIds(current);
}

// --- Read All ---

export async function getAllDecks() {
  const db = await openDB();
  const tx = db.transaction('decks', 'readonly');
  const decks = await reqToPromise(tx.objectStore('decks').getAll());
  return decks.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

export async function getAllCards() {
  const db = await openDB();
  const tx = db.transaction('cards', 'readonly');
  const cards = await reqToPromise(tx.objectStore('cards').getAll());
  return cards.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function getAllReviewLogs() {
  const db = await openDB();
  const tx = db.transaction('reviewLogs', 'readonly');
  return reqToPromise(tx.objectStore('reviewLogs').getAll());
}

// --- Decks CRUD ---

export async function saveDeck({ id, name, description = '', color = '#4f46e5' }) {
  const db = await openDB();
  const now = new Date().toISOString();
  const tx = db.transaction('decks', 'readwrite');
  const store = tx.objectStore('decks');

  let deck;
  if (id) {
    const existing = await reqToPromise(store.get(id));
    deck = {
      ...(existing || { id, createdAt: now }),
      name: String(name).trim(),
      description: String(description).trim(),
      color,
      updatedAt: now
    };
  } else {
    deck = {
      id: generateId('deck'),
      name: String(name).trim(),
      description: String(description).trim(),
      color,
      createdAt: now,
      updatedAt: now
    };
  }

  store.put(deck);
  await txDone(tx);
  return deck;
}

export async function deleteDeckCascade(deckId) {
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const cardStore = tx.objectStore('cards');
  const logStore = tx.objectStore('reviewLogs');

  deckStore.delete(deckId);

  const cards = await reqToPromise(cardStore.index('deckId').getAll(deckId));
  const cardIds = new Set(cards.map((c) => c.id));
  for (const c of cards) {
    cardStore.delete(c.id);
  }

  const deletedLogIds = [];
  const allLogs = await reqToPromise(logStore.getAll());
  for (const log of allLogs) {
    if (log.deckId === deckId || cardIds.has(log.cardId)) {
      logStore.delete(log.id);
      deletedLogIds.push(log.id);
    }
  }

  await txDone(tx);
  recordTombstones([deckId, ...cardIds, ...deletedLogIds]);
}

// --- Cards CRUD ---

/**
 * Pure helper that constructs a normalized card record for creation or update.
 * Preserves SM-2 progress on edit and allows explicitly clearing images with `null`.
 */
export function buildCardRecord(draft, existing = null, { now = new Date().toISOString(), today = toLocalDateKey(), generateCardId = () => generateId('card') } = {}) {
  const deckId = String(draft.deckId || '').trim();
  const front = String(draft.front ?? '').trim();
  if (!deckId) throw new Error('DECK_REQUIRED');
  if (!front) throw new Error('FRONT_REQUIRED');

  const base = existing || {
    id: draft.id || generateCardId(),
    repetitions: 0,
    interval: 0,
    easeFactor: 2.5,
    lapses: 0,
    dueDate: today,
    lastReviewedAt: null,
    createdAt: now
  };

  return {
    ...base,
    deckId,
    type: draft.type === 'cloze' ? 'cloze' : 'basic',
    front,
    back: String(draft.back ?? '').trim(),
    frontImage: draft.frontImage !== undefined ? draft.frontImage : (existing?.frontImage ?? null),
    backImage: draft.backImage !== undefined ? draft.backImage : (existing?.backImage ?? null),
    tags: Array.isArray(draft.tags) ? draft.tags.map((t) => String(t).trim()).filter(Boolean) : [],
    updatedAt: now
  };
}

export async function saveCard(draft) {
  const db = await openDB();
  const now = new Date().toISOString();
  const today = toLocalDateKey();
  const tx = db.transaction('cards', 'readwrite');
  const store = tx.objectStore('cards');

  const existing = draft.id ? await reqToPromise(store.get(draft.id)) : null;
  const card = buildCardRecord(draft, existing, { now, today });

  store.put(card);
  await txDone(tx);
  return card;
}

export async function saveBulkCards(deckId, drafts, sharedTags = []) {
  const db = await openDB();
  const now = new Date().toISOString();
  const today = toLocalDateKey();
  const tx = db.transaction('cards', 'readwrite');
  const store = tx.objectStore('cards');

  const created = [];
  for (const draft of drafts) {
    const tags = Array.from(new Set([...(draft.tags || []), ...sharedTags]));
    const card = {
      id: generateId('card'),
      deckId,
      type: draft.type === 'cloze' ? 'cloze' : 'basic',
      front: String(draft.front).trim(),
      back: String(draft.back || '').trim(),
      frontImage: null,
      backImage: null,
      tags,
      repetitions: 0,
      interval: 0,
      easeFactor: 2.5,
      lapses: 0,
      dueDate: today,
      lastReviewedAt: null,
      createdAt: now,
      updatedAt: now
    };
    store.put(card);
    created.push(card);
  }

  await txDone(tx);
  return created;
}

export async function putCardExact(card) {
  const db = await openDB();
  const tx = db.transaction('cards', 'readwrite');
  tx.objectStore('cards').put(card);
  await txDone(tx);
  return card;
}

export async function deleteCardCascade(cardId) {
  const db = await openDB();
  const tx = db.transaction(['cards', 'reviewLogs'], 'readwrite');
  tx.objectStore('cards').delete(cardId);
  const logs = await reqToPromise(tx.objectStore('reviewLogs').index('cardId').getAll(cardId));
  const logIds = [];
  for (const log of logs) {
    tx.objectStore('reviewLogs').delete(log.id);
    logIds.push(log.id);
  }
  await txDone(tx);
  recordTombstones([cardId, ...logIds]);
}

// --- Review Logs & Undo ---

export async function recordReview(updatedCard, rating, now = new Date()) {
  const db = await openDB();
  const tx = db.transaction(['cards', 'reviewLogs'], 'readwrite');
  const cardToSave = {
    ...updatedCard,
    updatedAt: now.toISOString()
  };
  const log = {
    id: generateId('log'),
    cardId: updatedCard.id,
    deckId: updatedCard.deckId,
    rating,
    dateKey: toLocalDateKey(now),
    reviewedAt: now.toISOString()
  };

  tx.objectStore('cards').put(cardToSave);
  tx.objectStore('reviewLogs').put(log);
  await txDone(tx);
  return { card: cardToSave, log };
}

export async function undoReview(previousCard, logId) {
  const db = await openDB();
  const tx = db.transaction(['cards', 'reviewLogs'], 'readwrite');
  tx.objectStore('cards').put(previousCard);
  if (logId) {
    tx.objectStore('reviewLogs').delete(logId);
  }
  await txDone(tx);
  if (logId) {
    recordTombstones([logId]);
  }
}

// --- Export / Import / Clear ---

export async function exportAllData() {
  const [decks, cards, reviewLogs] = await Promise.all([
    getAllDecks(),
    getAllCards(),
    getAllReviewLogs()
  ]);
  setLastBackupAt();
  return createBackupPayload({ decks, cards, reviewLogs }, { scope: 'all' });
}

export async function exportDeckData(deckId) {
  const [decks, cards, reviewLogs] = await Promise.all([
    getAllDecks(),
    getAllCards(),
    getAllReviewLogs()
  ]);
  const deck = decks.find((d) => d.id === deckId);
  if (!deck) throw new Error('Deck not found');
  const deckCards = cards.filter((c) => c.deckId === deckId);
  const cardIds = new Set(deckCards.map((c) => c.id));
  const deckLogs = reviewLogs.filter((l) => l.deckId === deckId || cardIds.has(l.cardId));

  return createBackupPayload(
    { decks: [deck], cards: deckCards, reviewLogs: deckLogs },
    { scope: 'deck', deckName: deck.name }
  );
}

export async function importAllData(rawJson, mode = 'merge') {
  const incoming = validateBackupPayload(rawJson);
  const [decks, cards, reviewLogs] = await Promise.all([
    getAllDecks(),
    getAllCards(),
    getAllReviewLogs()
  ]);

  const planned = planImportMerge({ decks, cards, reviewLogs }, incoming, mode);
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const cardStore = tx.objectStore('cards');
  const logStore = tx.objectStore('reviewLogs');

  if (mode === 'replace') {
    deckStore.clear();
    cardStore.clear();
    logStore.clear();
  }

  for (const d of planned.decks) deckStore.put(d);
  for (const c of planned.cards) cardStore.put(c);
  for (const l of planned.reviewLogs) logStore.put(l);

  await txDone(tx);
  return planned.stats;
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  tx.objectStore('decks').clear();
  tx.objectStore('cards').clear();
  tx.objectStore('reviewLogs').clear();
  await txDone(tx);
  saveDeletedIds({});
}

export async function getLocalSyncSnapshot() {
  const [decks, cards, reviewLogs] = await Promise.all([
    getAllDecks(),
    getAllCards(),
    getAllReviewLogs()
  ]);
  return createBackupPayload(
    { decks, cards, reviewLogs, deletedIds: getDeletedIds() },
    { scope: 'all' }
  );
}

export async function applySyncedState(merged) {
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const cardStore = tx.objectStore('cards');
  const logStore = tx.objectStore('reviewLogs');

  deckStore.clear();
  cardStore.clear();
  logStore.clear();

  for (const d of merged.decks || []) deckStore.put(d);
  for (const c of merged.cards || []) cardStore.put(c);
  for (const l of merged.reviewLogs || []) logStore.put(l);

  await txDone(tx);
  saveDeletedIds(merged.deletedIds || {});
}

export async function loadSampleDeckData(lang = 'ka') {
  const isKa = lang === 'ka';
  const deck = await saveDeck({
    name: isKa ? 'საცდელი დასტა: Web & კოდი' : 'Sample Deck: Web & Code',
    description: isKa
      ? 'Basic, Cloze და კოდის ბლოკების მაგალითები Kardo-ს სწრაფი გაცნობისთვის.'
      : 'Basic, Cloze, and Code examples to explore Kardo right away.',
    color: '#4f46e5'
  });

  const sampleCards = isKa
    ? [
        {
          type: 'basic',
          front: 'რა არის **Spaced Repetition** (ინტერვალური გამეორება)?',
          back: 'სწავლის მეთოდი, რომელიც ზრდის გამეორებებს შორის ინტერვალს ზუსტად მაშინ, როცა ინფორმაცია დავიწყების ზღვარზეა — დაფუძნებული **SM-2** ალგორითმზე.',
          tags: ['მეთოდი', 'მეხსიერება']
        },
        {
          type: 'cloze',
          front: 'JavaScript-ში `const` ცვლადის ხელახალი მინიჭება იწვევს {{TypeError::შეცდომის ტიპი}}-ს, ხოლო ობიექტის თვისებების შეცვლა {{დაშვებულია}}.',
          back: '`const` იცავს მხოლოდ ბმულს (binding) და არა ობიექტის შიგთავსს (`Object.freeze` ყინავს შიგთავსს).',
          tags: ['javascript']
        },
        {
          type: 'basic',
          front: 'რას დაბეჭდავს ეს კოდი?\n```js\nconsole.log([1, 2, 3].map(n => n * 2));\n```',
          back: '`[2, 4, 6]` — `.map()` აბრუნებს ახალ მასივს თითოეული ელემენტის გარდაქმნით.',
          tags: ['javascript', 'კოდი']
        },
        {
          type: 'cloze',
          front: 'HTTP სტატუს კოდი {{404::კოდი}} ნიშნავს, რომ რესურსი ვერ მოიძებნა, ხოლო {{200}} ნიშნავს წარმატებულ პასუხს.',
          back: '4xx კოდები კლიენტის შეცდომებია, 5xx — სერვერის.',
          tags: ['web', 'http']
        }
      ]
    : [
        {
          type: 'basic',
          front: 'What is **Spaced Repetition**?',
          back: 'A learning technique that schedules reviews right before you forget, increasing intervals as recall strengthens — powered by **SM-2**.',
          tags: ['learning', 'memory']
        },
        {
          type: 'cloze',
          front: 'Reassigning a `const` variable in JavaScript throws a {{TypeError::error type}}, while mutating object properties is {{allowed}}.',
          back: '`const` locks the variable binding, not the object contents (use `Object.freeze()` for shallow immutability).',
          tags: ['javascript']
        },
        {
          type: 'basic',
          front: 'What does this snippet output?\n```js\nconsole.log([1, 2, 3].map(n => n * 2));\n```',
          back: '`[2, 4, 6]` — `.map()` returns a new array by transforming each element.',
          tags: ['javascript', 'code']
        },
        {
          type: 'cloze',
          front: 'HTTP status {{404::code}} means Not Found, while {{200}} means OK.',
          back: '4xx codes represent client errors; 5xx represent server errors.',
          tags: ['web', 'http']
        }
      ];

  await saveBulkCards(deck.id, sampleCards);
  return deck;
}

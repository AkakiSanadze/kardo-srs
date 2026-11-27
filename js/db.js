/**
 * IndexedDB storage layer (`kardo_db`, v1) for 100% local-first persistence.
 */

import { toLocalDateKey } from './sm2.js';
import {
  createBackupPayload,
  validateBackupPayload,
  planImportMerge,
  planSyncMerge,
  normalizeDeletedIds
} from './backup.js';

const DB_NAME = 'kardo_db';
const DB_VERSION = 1;
const LAST_BACKUP_KEY = 'kardo_last_backup_at';
const DELETED_IDS_KEY = 'kardo_deleted_ids';
const AI_DECK_SEEDED_KEY = 'kardo_ai_50_seeded_v1';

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
  const cardIds = cards.map((c) => c.id);
  const logIndex = logStore.index('cardId');

  for (const cardId of cardIds) {
    cardStore.delete(cardId);
    const cardLogs = await reqToPromise(logIndex.getAll(cardId));
    for (const log of cardLogs) {
      logStore.delete(log.id);
    }
  }

  await txDone(tx);
  recordTombstones([deckId, ...cardIds]);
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
  const baseMs = Date.now();
  const today = toLocalDateKey();
  const tx = db.transaction('cards', 'readwrite');
  const store = tx.objectStore('cards');

  const created = [];
  for (let i = 0; i < drafts.length; i++) {
    const draft = drafts[i];
    const ts = new Date(baseMs + i).toISOString();
    const tags = Array.from(new Set([...(draft.tags || []), ...sharedTags]));
    const card = buildCardRecord(
      {
        deckId,
        type: draft.type,
        front: draft.front,
        back: draft.back || '',
        tags
      },
      null,
      { now: ts, today }
    );
    store.put(card);
    created.push(card);
  }

  await txDone(tx);
  return created;
}

export async function deleteCardCascade(cardId) {
  const db = await openDB();
  const tx = db.transaction(['cards', 'reviewLogs'], 'readwrite');
  tx.objectStore('cards').delete(cardId);
  const logs = await reqToPromise(tx.objectStore('reviewLogs').index('cardId').getAll(cardId));
  for (const log of logs) {
    tx.objectStore('reviewLogs').delete(log.id);
  }
  await txDone(tx);
  recordTombstones([cardId]);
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

export async function undoReview(previousCard, logId, now = new Date()) {
  const db = await openDB();
  const tx = db.transaction(['cards', 'reviewLogs'], 'readwrite');
  const iso = now.toISOString();
  const restoredCard = {
    ...previousCard,
    updatedAt: iso
  };
  tx.objectStore('cards').put(restoredCard);
  if (logId) {
    tx.objectStore('reviewLogs').delete(logId);
  }
  await txDone(tx);
  if (logId) {
    recordTombstones([logId], iso);
  }
  return restoredCard;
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
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readonly');
  const deck = await reqToPromise(tx.objectStore('decks').get(deckId));
  if (!deck) throw new Error('Deck not found');

  const deckCards = await reqToPromise(tx.objectStore('cards').index('deckId').getAll(deckId));
  deckCards.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const logIndex = tx.objectStore('reviewLogs').index('cardId');
  const logChunks = await Promise.all(
    deckCards.map((c) => reqToPromise(logIndex.getAll(c.id)))
  );
  const deckLogs = logChunks.flat();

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

  const planned = planImportMerge(
    { decks, cards, reviewLogs, deletedIds: getDeletedIds() },
    incoming,
    mode
  );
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
  saveDeletedIds(planned.deletedIds);
  return planned.stats;
}

export async function clearAllData() {
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const cardStore = tx.objectStore('cards');
  const logStore = tx.objectStore('reviewLogs');

  const [decks, cards] = await Promise.all([
    reqToPromise(deckStore.getAll()),
    reqToPromise(cardStore.getAll())
  ]);

  deckStore.clear();
  cardStore.clear();
  logStore.clear();
  await txDone(tx);

  const idsToTombstone = [...decks.map((d) => d.id), ...cards.map((c) => c.id)];
  if (idsToTombstone.length > 0) {
    recordTombstones(idsToTombstone);
  }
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

export async function applySyncedState(remoteMerged) {
  const db = await openDB();
  const tx = db.transaction(['decks', 'cards', 'reviewLogs'], 'readwrite');
  const deckStore = tx.objectStore('decks');
  const cardStore = tx.objectStore('cards');
  const logStore = tx.objectStore('reviewLogs');

  const [localDecks, localCards, localLogs] = await Promise.all([
    reqToPromise(deckStore.getAll()),
    reqToPromise(cardStore.getAll()),
    reqToPromise(logStore.getAll())
  ]);

  const finalState = planSyncMerge(
    { decks: localDecks, cards: localCards, reviewLogs: localLogs, deletedIds: getDeletedIds() },
    remoteMerged
  );

  deckStore.clear();
  cardStore.clear();
  logStore.clear();

  for (const d of finalState.decks || []) deckStore.put(d);
  for (const c of finalState.cards || []) cardStore.put(c);
  for (const l of finalState.reviewLogs || []) logStore.put(l);

  await txDone(tx);
  saveDeletedIds(finalState.deletedIds || {});
}

export const AI_SAMPLE_CARDS_KA = [
  // 1–10: ML საფუძვლები
  {
    type: 'basic',
    front: 'რა განსხვავებაა **AI** (ხელოვნური ინტელექტი), **ML** (მანქანური სწავლება) და **Deep Learning** (ღრმა სწავლება) ცნებებს შორის?',
    back: '- **AI:** ყველაზე ფართო ცნება — სისტემა, რომელიც ასრულებს ინტელექტუალურ ამოცანებს.\n- **ML:** AI-ის ქვესფერო, სადაც ალგორითმი კანონზომიერებებს მონაცემებიდან სწავლობს.\n- **Deep Learning:** ML-ის ქვესფერო, რომელიც მრავალშრიან **ნეირონულ ქსელებს** იყენებს.',
    tags: ['ml-core']
  },
  {
    type: 'cloze',
    front: 'მანქანური სწავლების 3 ძირითადი პარადიგმაა: {{Supervised Learning::იარლიყიანი მონაცემებით}}, {{Unsupervised Learning::იარლიყების გარეშე}} და {{Reinforcement Learning::ჯილდო/ჯარიმის პრინციპით}}.',
    back: 'Supervised სწავლობს (შეტანა → სწორი პასუხი) წყვილებით; Unsupervised პოულობს ფარულ კლასტერებს; RL სწავლობს გარემოსთან ინტერაქციით.',
    tags: ['ml-core']
  },
  {
    type: 'basic',
    front: 'რას ნიშნავს **Features** (მახასიათებლები) და **Label** (სამიზნე იარლიყი) მანქანურ სწავლებაში?',
    back: '- **Features ($X$):** შემავალი ცვლადები, რომლებსაც მოდელი აანალიზებს (მაგ. სახლის ფართობი, უბანი, ოთახების რაოდენობა).\n- **Label ($y$):** გამომავალი პასუხი, რომლის პროგნოზირებასაც ვცდილობთ (მაგ. სახლის ფასი).',
    tags: ['ml-core']
  },
  {
    type: 'cloze',
    front: '{{Loss Function::ფუნქცია}} (დანაკარგის ფუნქცია) ზომავს, თუ რამდენად შორსაა მოდელის პროგნოზი რეალური სწორი პასუხისგან.',
    back: 'წვრთნის მიზანია Loss-ის მინიმიზაცია (მაგ. Cross-Entropy კლასიფიკაციისთვის, MSE რეგრესიისთვის).',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'რა არის **Gradient Descent** (გრადიენტული დაშვება)?',
    back: 'ოპტიმიზაციის ალგორითმი, რომელიც ითვლის **Loss ფუნქციის** წარმოებულს (გრადიენტს) და მოდელის წონებს ცვლის შეცდომის ყველაზე სწრაფი კლების მიმართულებით.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: '{{Backpropagation::ალგორითმი}} (შეცდომის უკუგავრცელება) ნეირონული ქსელის გამომავალი შრიდან უკანა მიმართულებით ითვლის თითოეული წონის წვლილს დაშვებულ შეცდომაში.',
    back: 'ეფუძნება მათემატიკურ რთული ფუნქციის წარმოებულის წესს (Chain Rule).',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'რა არის **Learning Rate** (სწავლის ბიჯი) და რა მოხდება, თუ ის ზედმეტად დიდი ან პატარაა?',
    back: 'ჰიპერპარამეტრი, რომელიც განსაზღვრავს წონების განახლების ნაბიჯის ზომას:\n- **ზედმეტად დიდი:** მოდელი „გადაახტება“ მინიმუმს და ვერ დასტაბილურდება.\n- **ზედმეტად პატარა:** წვრთნა იქნება უკიდურესად ნელი ან გაიჭედება ლოკალურ მინიმუმში.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: 'მთლიან სასწავლო მონაცემთა ბაზაზე მოდელის ერთ სრულ გავლას ეწოდება {{Epoch::ერთეული}}, ხოლო ერთ ნაბიჯზე დამუშავებულ ნიმუშთა ჯგუფს — {{Batch (Batch Size)::ერთეული}}.',
    back: 'თუ ბაზაში 10,000 ჩანაწერია და Batch Size = 100, მაშინ 1 Epoch შედგება 100 Iteration-ისგან.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: 'როცა მოდელი სასწავლო მონაცემებს იზეპირებს, მაგრამ ახალ მონაცემებზე ცდება, ამას ეწოდება {{Overfitting::პრობლემა}}, ხოლო როცა სასწავლო მონაცემებსაც ვერ სწავლობს — {{Underfitting}}.',
    back: 'Overfitting-ის დროს Training Loss დაბალია, ხოლო Validation Loss — მაღალი.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'რა არის **Dropout** და **Regularization** ნეირონულ ქსელებში?',
    back: '**Overfitting**-თან ბრძოლის მეთოდები:\n- **Regularization (L1/L2 / Weight Decay):** აჯარიმებს ზედმეტად დიდ წონებს.\n- **Dropout:** წვრთნისას შემთხვევით „თიშავს“ ნეირონების ნაწილს, რათა ქსელი კონკრეტულ ნეირონებზე არ გახდეს დამოკიდებული.',
    tags: ['ml-core', 'training']
  },

  // 11–20: ნეირონული ქსელები და Transformer არქიტექტურა
  {
    type: 'basic',
    front: 'რა როლი აქვს **Activation Function**-ს (მაგ. `ReLU`, `GELU`, `Softmax`) ნეირონულ ქსელში?',
    back: 'შემოაქვს **არაწრფივობა** (მის გარეშე მრავალშრიანი ქსელი ერთი წრფივი განტოლება იქნებოდა).\n- `ReLU / GELU`: გამოიყენება შიდა შრეებში.\n- `Softmax`: ბოლო შრის რიცხვებს (logits) გარდაქმნის ალბათობების განაწილებად (ჯამი = `1.0`).',
    tags: ['architecture']
  },
  {
    type: 'cloze',
    front: 'თანამედროვე LLM-ების საბაზისო არქიტექტურაა {{Transformer::არქიტექტურა}}, რომელიც 2017 წელს ნაშრომში „Attention Is All You Need“ წარადგინეს.',
    back: 'მან ჩაანაცვლა RNN/LSTM მოდელები, რადგან ტექსტს ამუშავებს პარალელურად და არა მკაცრად მიმდევრობით.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'basic',
    front: 'როგორ მუშაობს **Self-Attention** (თვით-ყურადღების მექანიზმი) და რას ნიშნავს **Q, K, V**?',
    back: 'საშუალებას აძლევს თითოეულ ტოკენს „შეხედოს“ კონტექსტის სხვა ტოკენებს და განსაზღვროს მათი მნიშვნელოვნება:\n- **Query ($Q$):** რას ეძებს მიმდინარე ტოკენი.\n- **Key ($K$):** რას სთავაზობს სხვა ტოკენი.\n- **Value ($V$):** შინაარსი, რომელიც წონების მიხედვით ჯამდება.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'cloze',
    front: '{{Multi-Head Attention::მექანიზმი}} ტრანსფორმერს საშუალებას აძლევს ერთდროულად დააკვირდეს ტექსტის სხვადასხვა ასპექტს (მაგ. გრამატიკულ კავშირს, ნაცვალსახელის მიმართებას და სემანტიკას).',
    back: 'რამდენიმე დამოუკიდებელი Attention „თავი“ პარალელურად მუშაობს და ბოლოს მათი შედეგები ერთიანდება.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'basic',
    front: 'რატომ სჭირდება Transformer-ს **Positional Encoding** (მაგ. **RoPE**)?',
    back: 'რადგან Self-Attention ტოკენებს პარალელურად ამუშავებს, მას ბუნებრივად არ აქვს სიტყვების რიგითობის აღქმა. **Positional Encoding** ვექტორებს ამატებს ინფორმაციას ტოკენის პოზიციისა და ტოკენებს შორის მანძილის შესახებ.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'cloze',
    front: 'ტექსტის მცირე ერთეულებად (სიტყვებად, სიტყვის ნაწილებად ან სიმბოლოებად) დაშლას, რომლებსაც LLM ამუშავებს, ეწოდება {{Tokenization::პროცესი}} (ყველაზე გავრცელებული ალგორითმია {{BPE::აბრევიატურა}} — Byte-Pair Encoding).',
    back: 'ინგლისურში 1 ტოკენი საშუალოდ ~0.75 სიტყვაა, ხოლო ქართულში უნიკოდ სიმბოლოების გამო 1 სიტყვა ხშირად რამდენიმე ტოკენად იშლება.',
    tags: ['llm']
  },
  {
    type: 'basic',
    front: 'რა არის **Embedding** (ვექტორული ჩაშენება)?',
    back: 'ტექსტის, სურათის ან აუდიოს გარდაქმნა ფიქსირებული სიგრძის ნამდვილ რიცხვთა მასივად (ვექტორად), სადაც **მსგავსი მნიშვნელობის** ობიექტები ვექტორულ სივრცეში ერთმანეთთან **ახლოს** განლაგდება.',
    tags: ['llm', 'rag']
  },
  {
    type: 'basic',
    front: 'როგორ იზომება ორი Embedding ვექტორის სემანტიკური სიახლოვე (**Cosine Similarity**)?\n```js\nfunction cosineSim(a, b) {\n  const dot = a.reduce((s, v, i) => s + v * b[i], 0);\n  const normA = Math.hypot(...a);\n  const normB = Math.hypot(...b);\n  return dot / (normA * normB);\n}\n```',
    back: 'ითვლის კუთხის კოსინუსს ორ ვექტორს შორის (`-1`-დან `1`-მდე):\n- `1.0` — იდენტური მიმართულება (მაქსიმალური მსგავსება)\n- `0.0` — ერთმანეთთან დაუკავშირებელი (ორთოგონალური)',
    tags: ['rag', 'llm']
  },
  {
    type: 'cloze',
    front: 'უზარმაზარ მონაცემებზე გაწვრთნილ ზოგადი დანიშნულების საბაზისო მოდელს ეწოდება {{Foundation Model::ტერმინი}}, ხოლო ტექსტზე სპეციალიზებულ დიდ მოდელს — {{LLM (Large Language Model)}}.',
    back: 'Foundation მოდელი შეიძლება მოერგოს ათასობით სხვადასხვა ამოცანას დამატებითი ნულიდან გაწვრთნის გარეშე.',
    tags: ['llm']
  },
  {
    type: 'basic',
    front: 'რას ნიშნავს **Multimodal Model** (მულტიმოდალური მოდელი)?',
    back: 'AI მოდელი, რომელსაც შეუძლია ერთდროულად რამდენიმე ტიპის მონაცემის (**ტექსტი, სურათი, აუდიო, ვიდეო**) მიღება, ერთ საერთო სივრცეში გააზრება და გენერირება.',
    tags: ['llm', 'architecture']
  },

  // 21–30: LLM-ის მუშაობა, პარამეტრები და წვრთნის ეტაპები
  {
    type: 'cloze',
    front: 'თანამედროვე LLM-ების უმეტესობა არის {{Autoregressive::ტიპი}} მოდელი — ისინი ყოველ მომდევნო ტოკენს წინასწარმეტყველებენ უკვე დაგენერირებული წინა ტოკენების საფუძველზე.',
    back: 'ყოველი ახალი ტოკენი ემატება შეტანას (კონტექსტს) და მოდელი თავიდან ითვლის მომდევნო ტოკენის ალბათობას.',
    tags: ['llm', 'inference']
  },
  {
    type: 'basic',
    front: 'რა არის **Context Window** (კონტექსტური ფანჯარა)?',
    back: 'ტოკენების მაქსიმალური რაოდენობა (შეტანილი Prompt + დაგენერირებული პასუხი ერთად), რომლის დამუშავება და „დამახსოვრება“ შეუძლია LLM-ს ერთი მიმართვის განმავლობაში.',
    tags: ['llm', 'inference']
  },
  {
    type: 'cloze',
    front: 'LLM-ის წვრთნის პირველი ეტაპია უზარმაზარ ტექსტებზე თვით-სწავლება ({{Pre-training::ეტაპი}}), რასაც მოსდევს ინსტრუქცია-პასუხის წყვილებზე დახვეწა — {{SFT (Supervised Fine-Tuning)::აბრევიატურა}}.',
    back: 'Pre-training ქმნის Base მოდელს (რომელიც უბრალოდ აგრძელებს ტექსტს), ხოლო SFT აქცევს მას ასისტენტად.',
    tags: ['llm', 'training']
  },
  {
    type: 'basic',
    front: 'რა არის **RLHF** (Reinforcement Learning from Human Feedback) და **DPO** (Direct Preference Optimization)?',
    back: 'მოდელის პასუხების ადამიანურ პრეფერენციებთან გასწორების (**Alignment**) მეთოდები:\n- **RLHF:** წვრთნის ცალკე Reward მოდელს და იყენებს RL-ს (PPO).\n- **DPO:** პირდაპირ ადარებს „სასურველ“ და „არასასურველ“ პასუხებს Reward მოდელის გარეშე.',
    tags: ['llm', 'training', 'safety']
  },
  {
    type: 'cloze',
    front: 'LLM-ის გენერაციისას {{Temperature::პარამეტრი}} აკონტროლებს შემთხვევითობას: `0` იძლევა ყველაზე მოსალოდნელ (დეტერმინისტულ) ტოკენს, ხოლო მაღალი მნიშვნელობა (`0.8–1.2`) ზრდის კრეატიულობას.',
    back: 'კოდის, მათემატიკისა და JSON-ის გენერაციისთვის სასურველია დაბალი Temperature (`0` – `0.2`).',
    tags: ['llm', 'inference']
  },
  {
    type: 'basic',
    front: 'რას აკონტროლებს **Top-p (Nucleus Sampling)** და **Top-k** პარამეტრები?',
    back: '- **Top-k:** არჩევანს ზღუდავს მხოლოდ ყველაზე მაღალი ალბათობის მქონე $k$ ცალი ტოკენით.\n- **Top-p:** დინამიკურად ირჩევს ტოკენების იმ მინიმალურ სიმრავლეს, რომელთა ჯამური ალბათობა აღწევს $p$-ს (მაგ. `0.9` = 90%).',
    tags: ['llm', 'inference']
  },
  {
    type: 'cloze',
    front: 'როდესაც LLM თავდაჯერებულად აგენერირებს ფაქტობრივად მცდარ ან გამოგონილ ინფორმაციას, ამ მოვლენას ეწოდება {{Hallucination::ტერმინი}} (ჰალუცინაცია).',
    back: 'მიზეზი: LLM ოპტიმიზებულია სტატისტიკურად დამაჯერებელი ტოკენების გასაგრძელებლად და არა ფაქტების ბაზაში გადასამოწმებლად.',
    tags: ['llm', 'safety']
  },
  {
    type: 'basic',
    front: 'რა არის **LoRA** (Low-Rank Adaptation) და **QLoRA**?',
    back: '**PEFT** (Parameter-Efficient Fine-Tuning) მეთოდები: მთლიანი მოდელის მილიარდობით წონის შეცვლის ნაცვლად, საბაზისო წონები იყინება და ემატება პატარა დაბალი რანგის მატრიცები (**ადაპტერები**). **QLoRA** ამას ამატებს 4-ბიტიან კვანტიზაციას VRAM-ის დასაზოგად.',
    tags: ['llm', 'training']
  },
  {
    type: 'cloze',
    front: 'დიდი და ძლიერი „მასწავლებელი“ (Teacher) მოდელის პასუხებით უფრო პატარა და სწრაფი „მოსწავლე“ (Student) მოდელის გაწვრთნას ეწოდება {{Knowledge Distillation::ტერმინი}} (ცოდნის დისტილაცია).',
    back: 'საშუალებას გვაძლევს მივიღოთ პატარა, იაფი მოდელი მაღალი ხარისხით კონკრეტულ დომენში.',
    tags: ['llm', 'training']
  },
  {
    type: 'basic',
    front: 'როგორ მუშაობს **MoE (Mixture of Experts)** არქიტექტურა?',
    back: 'მოდელი დაყოფილია რამდენიმე სპეციალიზებულ ქვე-ქსელად (**Experts**) და **Router**-ად. თითოეული ტოკენის დამუშავებისას აქტიურდება მხოლოდ 1–2 ექსპერტი, რაც ზრდის მოდელის ჯამურ ტევადობას ინფერენსის ფასის პროპორციული გაზრდის გარეშე.',
    tags: ['architecture', 'llm']
  },

  // 31–40: Prompt Engineering & RAG სისტემები
  {
    type: 'cloze',
    front: '{{System Prompt::პრომპტის ტიპი}} განსაზღვრავს AI ასისტენტის გლობალურ როლს, ქცევის წესებსა და შეზღუდვებს, ხოლო {{User Prompt}} წარმოადგენს მომხმარებლის მიმდინარე მოთხოვნას.',
    back: 'System Prompt-ს მოდელი უფრო მაღალი პრიორიტეტის ინსტრუქციად აღიქვამს.',
    tags: ['prompting', 'llm']
  },
  {
    type: 'basic',
    front: 'რა განსხვავებაა **Zero-Shot** და **Few-Shot Prompting**-ს შორის?',
    back: '- **Zero-Shot:** მოდელს ვაძლევთ მხოლოდ დავალების ინსტრუქციას მაგალითების გარეშე.\n- **Few-Shot (In-Context Learning):** პრომპტშივე ვურთავთ 2–5 ნიმუშს (`შეტანა → სასურველი პასუხი`), რაც მკვეთრად ზრდის ფორმატისა და სტილის სიზუსტეს.',
    tags: ['prompting']
  },
  {
    type: 'cloze',
    front: 'ტექნიკას, როდესაც მოდელს ვთხოვთ საბოლოო პასუხამდე ამოცანა ნაბიჯ-ნაბიჯ გაშალოს და იმსჯელოს, ეწოდება {{Chain-of-Thought (CoT)::ტექნიკა}}.',
    back: 'განსაკუთრებით ეფექტურია მათემატიკურ, ლოგიკურ და კოდის არქიტექტურულ ამოცანებზე.',
    tags: ['prompting', 'llm']
  },
  {
    type: 'basic',
    front: 'რა არის **Structured Outputs** (სტრუქტურირებული გამომავალი) LLM API-ებში?\n```json\n{\n  "type": "object",\n  "properties": {\n    "sentiment": { "type": "string", "enum": ["positive", "negative"] },\n    "score": { "type": "number" }\n  },\n  "required": ["sentiment", "score"]\n}\n```',
    back: 'მექანიზმი (Constrained Decoding), რომელიც მოდელს აიძულებს პასუხი დააბრუნოს მკაცრად განსაზღვრული **JSON Schema**-ს მიხედვით, რათა კოდში პარსინგი არასდროს ჩავარდეს.',
    tags: ['prompting', 'agents']
  },
  {
    type: 'cloze',
    front: '{{RAG (Retrieval-Augmented Generation)::არქიტექტურა}} პასუხის დაგენერირებამდე გარე ბაზიდან იძიებს რელევანტურ დოკუმენტებს და აწვდის LLM-ს კონტექსტში.',
    back: 'აგვარებს მოდელის მოძველებული ცოდნისა და კერძო მონაცემებზე წვდომის პრობლემას Fine-Tuning-ის გარეშე.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'რა არის **Vector Database** (ვექტორული მონაცემთა ბაზა) და **HNSW** ინდექსი?',
    back: 'ბაზა, რომელიც ინახავს Embedding ვექტორებს და სწრაფად პოულობს უახლოეს მეზობლებს (**ANN — Approximate Nearest Neighbor**). **HNSW** (Hierarchical Navigable Small World) არის გრაფზე დაფუძნებული ინდექსი მილიონობით ვექტორში მილიწამებში საძებნად.',
    tags: ['rag']
  },
  {
    type: 'cloze',
    front: 'RAG სისტემაში დიდი დოკუმენტების მცირე ფრაგმენტებად დაჭრას ეწოდება {{Chunking::პროცესი}}, ხოლო მეზობელ ფრაგმენტებს შორის საერთო ტექსტის დატოვებას — {{Chunk Overlap}}.',
    back: 'Overlap იცავს წინადადებას და აზრს შუაზე გაწყვეტისგან ფრაგმენტების საზღვარზე.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'რას ნიშნავს **Hybrid Search** თანამედროვე RAG სისტემებში?',
    back: 'ორი ძებნის კომბინაცია:\n1. **Dense (Vector) Search:** ეძებს სემანტიკური აზრით.\n2. **Sparse (BM25 / Keyword) Search:** ეძებს ზუსტი ტერმინებით, კოდებით, ID-ებითა და სახელებით.\nმათი შედეგები ერთიანდება (მაგ. **RRF — Reciprocal Rank Fusion**-ით).',
    tags: ['rag']
  },
  {
    type: 'cloze',
    front: 'ვექტორული ბაზიდან წამოღებული ტოპ-20 ფრაგმენტის უფრო ზუსტი Cross-Encoder მოდელით ხელახლა დალაგებას ეწოდება {{Reranking::პროცესი}}.',
    back: 'Bi-Encoder (Embedding) სწრაფია მილიონობით ჩანაწერის გასაფილტრად, ხოლო Reranker ზუსტად აფასებს კითხვისა და კონკრეტული ფრაგმენტის წყვილს.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'რას ნიშნავს **Grounding** (დამიწება) ხელოვნურ ინტელექტში?',
    back: 'მოდელის პასუხების მიბმა გადამოწმებად, რეალურ წყაროებზე (დოკუმენტები, ბაზა, ვებ-ძებნა) წყაროს ციტირებით (**Citations**), რაც მინიმუმამდე ამცირებს ჰალუცინაციებს.',
    tags: ['rag', 'safety']
  },

  // 41–50: AI აგენტები, ინფერენსის ოპტიმიზაცია და უსაფრთხოება
  {
    type: 'cloze',
    front: 'ავტონომიურ სისტემას, რომელიც LLM-ს იყენებს გეგმის შესადგენად, ხელსაწყოების გამოსაყენებლად და შედეგის გასაანალიზებლად, ეწოდება {{AI Agent::ტერმინი}}, ხოლო მის მთავარ ციკლს (მსჯელობა → მოქმედება → დაკვირვება) — {{ReAct (Reason + Act)::პატერნი}}.',
    back: 'ჩვეულებრივი ჩატბოტისგან განსხვავებით, აგენტს შეუძლია მრავალნაბიჯიანი დავალების დამოუკიდებლად შესრულება.',
    tags: ['agents']
  },
  {
    type: 'basic',
    front: 'როგორ მუშაობს **Tool Calling (Function Calling)** LLM-ებში?\n```json\n{\n  "tool": "get_weather",\n  "arguments": { "city": "Tbilisi", "unit": "celsius" }\n}\n```',
    back: 'LLM თვითონ არ ასრულებს კოდს — იგი აანალიზებს მომხმარებლის კითხვას, ირჩევს საჭირო ფუნქციას და აბრუნებს სტრუქტურირებულ **JSON არგუმენტებს**. აპლიკაცია უშვებს ფუნქციას და შედეგს უკან უბრუნებს მოდელს.',
    tags: ['agents', 'llm']
  },
  {
    type: 'cloze',
    front: '{{MCP (Model Context Protocol)::პროტოკოლი}} არის ღია სტანდარტი, რომელიც AI აგენტებსა და IDE-ებს საშუალებას აძლევს ერთიანი ინტერფეისით დაუკავშირდნენ გარე ხელსაწყოებს, მონაცემთა ბაზებსა და სერვისებს.',
    back: 'MCP გამორიცხავს თითოეული AI მოდელისთვის ინტეგრაციების ცალ-ცალკე ხელით დაწერის საჭიროებას.',
    tags: ['agents']
  },
  {
    type: 'basic',
    front: 'რა განსხვავებაა **Training** (წვრთნა) და **Inference** (ინფერენსი / გაშვება) პროცესებს შორის?',
    back: '- **Training:** მოდელის წონების გამოთვლა და განახლება (მოითხოვს გრადიენტების შენახვას და დიდ გამოთვლით რესურსს).\n- **Inference:** უკვე გაწვრთნილი, გაყინული წონებით ახალ კითხვებზე პასუხის გენერირება პროდაქშენში.',
    tags: ['inference', 'training']
  },
  {
    type: 'cloze',
    front: 'მოდელის წონების სიზუსტის შემცირებას (მაგ. 16-ბიტიანი `FP16`-დან 8-ბიტიან `INT8` ან 4-ბიტიან `INT4`-მდე) მეხსიერების დასაზოგად და ასაჩქარებლად ეწოდება {{Quantization::პროცესი}} (კვანტიზაცია).',
    back: '4-ბიტიანი კვანტიზაცია მოდელის VRAM-ის მოთხოვნას თითქმის 3–4-ჯერ ამცირებს ხარისხის მინიმალური კარგვით.',
    tags: ['inference']
  },
  {
    type: 'basic',
    front: 'რა არის **KV Cache** (Key-Value ქეში) LLM ინფერენსის დროს?',
    back: 'ოპტიმიზაცია, რომელიც GPU-ს მეხსიერებაში ინახავს წინა ტოკენების უკვე გამოთვლილ **Key** და **Value** მატრიცებს, რათა ყოველი ახალი ტოკენის გენერაციისას მოდელმა მთელი წინა ტექსტი თავიდან არ გადათვალოს.',
    tags: ['inference', 'architecture']
  },
  {
    type: 'cloze',
    front: 'LLM-ის სისწრაფის ორი მთავარი მეტრიკაა: {{TTFT (Time To First Token)::მეტრიკა}} — დრო პირველი ტოკენის გამოჩენამდე (Prefill ფაზა) და {{TPS (Tokens Per Second)::მეტრიკა}} — ტოკენების გენერაციის სიჩქარე.',
    back: 'სტრიმინგის დროს მომხმარებლის აღქმისთვის დაბალი TTFT გადამწყვეტია.',
    tags: ['inference']
  },
  {
    type: 'basic',
    front: 'რა არის **Speculative Decoding** და **Semantic Caching**?',
    back: '- **Speculative Decoding:** პატარა, სწრაფი „Draft“ მოდელი წინასწარ ვარაუდობს რამდენიმე ტოკენს, ხოლო დიდი მოდელი მათ ერთ ბიჯზე ამოწმებს (აჩქარებს გენერაციას 2–3-ჯერ).\n- **Semantic Caching:** ინახავს ხშირად დასმული მსგავსი კითხვების პასუხებს ვექტორულ ქეშში.',
    tags: ['inference', 'rag']
  },
  {
    type: 'cloze',
    front: 'შეტევას, როდესაც მომხმარებელი ან გარე დოკუმენტი მოდელს აწვდის მავნე ინსტრუქციას System Prompt-ის წესების გვერდის ასავლელად, ეწოდება {{Prompt Injection::შეტევის ტიპი}}.',
    back: 'არსებობს Direct (პირდაპირ ჩატიდან) და Indirect (როცა აგენტი კითხულობს ვებგვერდს ან იმეილს, სადაც დამალული ინსტრუქცია წერია).',
    tags: ['safety', 'agents']
  },
  {
    type: 'basic',
    front: 'რას წარმოადგენს **Guardrails** და **Evals (LLM-as-a-Judge)** AI ინჟინერიაში?',
    back: '- **Guardrails:** შემავალი და გამომავალი ტექსტის დამცავი ფილტრები (PII მონაცემების დაფარვა, ტოქსიკურობისა და Prompt Injection-ის ბლოკირება).\n- **Evals / LLM-as-a-Judge:** ავტომატიზებული ტესტების ნაკრები, სადაც ძლიერი მოდელი კრიტერიუმებით აფასებს სისტემის პასუხების სიზუსტეს.',
    tags: ['safety', 'llm']
  }
];

export const AI_SAMPLE_CARDS_EN = [
  {
    type: 'basic',
    front: 'What is the difference between **AI**, **Machine Learning (ML)**, and **Deep Learning (DL)**?',
    back: '- **AI:** Broadest field — any system performing tasks requiring human-like intelligence.\n- **ML:** Subset of AI where algorithms learn patterns directly from data.\n- **Deep Learning:** Subset of ML built on multi-layer **neural networks**.',
    tags: ['ml-core']
  },
  {
    type: 'cloze',
    front: 'The three core ML paradigms are {{Supervised Learning::labeled data}}, {{Unsupervised Learning::unlabeled data}}, and {{Reinforcement Learning::reward & penalty}}.',
    back: 'Supervised learns from (input → target) pairs; Unsupervised discovers structure/clusters; RL optimizes actions in an environment.',
    tags: ['ml-core']
  },
  {
    type: 'basic',
    front: 'What are **Features** ($X$) and **Labels** ($y$) in Machine Learning?',
    back: '- **Features ($X$):** Input variables used to make predictions (e.g., square footage, location).\n- **Label ($y$):** The target output variable being predicted (e.g., house price).',
    tags: ['ml-core']
  },
  {
    type: 'cloze',
    front: 'A {{Loss Function::term}} measures the discrepancy between a model’s prediction and the ground-truth target.',
    back: 'Training minimizes loss (e.g., Cross-Entropy for classification, MSE for regression).',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'What is **Gradient Descent**?',
    back: 'An iterative optimization algorithm that computes the gradient of the **Loss Function** and updates model weights in the direction of steepest error reduction.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: '{{Backpropagation::algorithm}} computes the gradient of the loss with respect to each weight by propagating errors backward from the output layer.',
    back: 'Powered by the calculus chain rule across neural network layers.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'What is the **Learning Rate** and what happens if it is too high or too low?',
    back: 'The step size used when updating weights:\n- **Too high:** Overshoots the minimum and diverges.\n- **Too low:** Converges very slowly or gets stuck in suboptimal local minima.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: 'One complete pass through the entire training dataset is called an {{Epoch::unit}}, while the subset of samples processed in one weight update is a {{Batch (Batch Size)::unit}}.',
    back: 'With 10,000 samples and Batch Size = 100, 1 Epoch equals 100 iterations.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'cloze',
    front: 'Memorizing training noise and failing on unseen data is called {{Overfitting::issue}}, whereas failing to capture the underlying trend even on training data is {{Underfitting}}.',
    back: 'Overfitting shows low training loss but high validation loss.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'How do **Regularization (Weight Decay)** and **Dropout** prevent overfitting?',
    back: '- **Regularization (L1/L2):** Penalizes overly large weights.\n- **Dropout:** Randomly zeroes a fraction of neurons during training so the network learns redundant, generalizable representations.',
    tags: ['ml-core', 'training']
  },
  {
    type: 'basic',
    front: 'What is the role of an **Activation Function** (`ReLU`, `GELU`, `Softmax`)?',
    back: 'Introduces **non-linearity** into neural networks.\n- `ReLU / GELU`: Used in hidden layers.\n- `Softmax`: Converts raw output logits into a normalized probability distribution summing to `1.0`.',
    tags: ['architecture']
  },
  {
    type: 'cloze',
    front: 'Modern LLMs are built on the {{Transformer::architecture}} architecture, introduced in the 2017 paper "Attention Is All You Need".',
    back: 'Replaced recurrent models (RNN/LSTM) by enabling parallel sequence processing via Self-Attention.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'basic',
    front: 'How does **Self-Attention** work and what are **Query (Q)**, **Key (K)**, and **Value (V)**?',
    back: 'Allows every token to weigh the relevance of other tokens in context:\n- **Query ($Q$):** What the current token is looking for.\n- **Key ($K$):** What each token advertises.\n- **Value ($V$):** The representation aggregated according to attention weights.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'cloze',
    front: '{{Multi-Head Attention::mechanism}} runs several attention projections in parallel so the model can attend to syntactic, semantic, and positional relationships simultaneously.',
    back: 'Outputs from all heads are concatenated and linearly projected.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'basic',
    front: 'Why do Transformers require **Positional Encoding** (such as **RoPE**)?',
    back: 'Because Self-Attention processes tokens in parallel with no built-in notion of order. **Positional Encoding** injects token order and relative distance into the representations.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'cloze',
    front: 'Splitting raw text into subword units processed by an LLM is called {{Tokenization::process}}, most commonly using {{BPE::acronym}} (Byte-Pair Encoding).',
    back: 'In English, 1 token is roughly 0.75 words.',
    tags: ['llm']
  },
  {
    type: 'basic',
    front: 'What is an **Embedding**?',
    back: 'A dense numerical vector representation of text, images, or audio where semantically similar items are located close together in high-dimensional space.',
    tags: ['llm', 'rag']
  },
  {
    type: 'basic',
    front: 'How does **Cosine Similarity** measure semantic closeness between two embeddings?\n```js\nfunction cosineSim(a, b) {\n  const dot = a.reduce((s, v, i) => s + v * b[i], 0);\n  return dot / (Math.hypot(...a) * Math.hypot(...b));\n}\n```',
    back: 'Computes the cosine of the angle between two vectors (`-1` to `1`), where `1.0` means identical direction and `0.0` means orthogonal/unrelated.',
    tags: ['rag', 'llm']
  },
  {
    type: 'cloze',
    front: 'A large model trained on broad data at scale adaptable to many downstream tasks is a {{Foundation Model::term}}, while a text-focused one is an {{LLM (Large Language Model)}}.',
    back: 'Foundation models serve as the base for specialized assistants and multimodal systems.',
    tags: ['llm']
  },
  {
    type: 'basic',
    front: 'What is a **Multimodal Model**?',
    back: 'An AI model capable of understanding and generating across multiple data modalities (**text, images, audio, video**) within a unified representation space.',
    tags: ['llm', 'architecture']
  },
  {
    type: 'cloze',
    front: 'Most modern LLMs are {{Autoregressive::type}} models — they generate text one token at a time by predicting the next token conditioned on all previous tokens.',
    back: 'Each generated token is appended to the context for the next step.',
    tags: ['llm', 'inference']
  },
  {
    type: 'basic',
    front: 'What is the **Context Window** of an LLM?',
    back: 'The maximum number of tokens (input prompt + generated output combined) the model can attend to in a single request.',
    tags: ['llm', 'inference']
  },
  {
    type: 'cloze',
    front: 'LLM training starts with self-supervised {{Pre-training::stage}} on massive text corpora, followed by instruction tuning known as {{SFT (Supervised Fine-Tuning)::acronym}}.',
    back: 'Pre-training builds world knowledge; SFT teaches instruction-following format.',
    tags: ['llm', 'training']
  },
  {
    type: 'basic',
    front: 'What are **RLHF** and **DPO** in post-training alignment?',
    back: '- **RLHF (Reinforcement Learning from Human Feedback):** Trains a reward model on human preferences and optimizes the LLM via RL.\n- **DPO (Direct Preference Optimization):** Directly aligns the LLM on preferred vs rejected responses without a separate reward model.',
    tags: ['llm', 'training', 'safety']
  },
  {
    type: 'cloze',
    front: 'During decoding, {{Temperature::parameter}} scales logit randomness: `0` yields greedy deterministic outputs, while higher values (`0.8+`) increase diversity and creativity.',
    back: 'Use low temperature (`0–0.2`) for coding, extraction, and factual tasks.',
    tags: ['llm', 'inference']
  },
  {
    type: 'basic',
    front: 'How do **Top-p (Nucleus Sampling)** and **Top-k** control token sampling?',
    back: '- **Top-k:** Samples only from the $k$ most likely tokens.\n- **Top-p:** Samples from the smallest set of top tokens whose cumulative probability reaches $p$ (e.g., `0.9`).',
    tags: ['llm', 'inference']
  },
  {
    type: 'cloze',
    front: 'When an LLM confidently generates fabricated or factually incorrect statements, it is called a {{Hallucination::term}}.',
    back: 'Occurs because LLMs optimize next-token plausibility rather than database truth verification.',
    tags: ['llm', 'safety']
  },
  {
    type: 'basic',
    front: 'What are **LoRA** and **QLoRA**?',
    back: '**Parameter-Efficient Fine-Tuning (PEFT)** techniques that freeze base weights and train small low-rank adapter matrices. **QLoRA** quantizes the frozen base model to 4-bit to drastically cut VRAM usage.',
    tags: ['llm', 'training']
  },
  {
    type: 'cloze',
    front: 'Training a compact "Student" model to mimic the outputs or logits of a larger "Teacher" model is called {{Knowledge Distillation::term}}.',
    back: 'Produces fast, low-cost models that retain high domain accuracy.',
    tags: ['llm', 'training']
  },
  {
    type: 'basic',
    front: 'How does a **Mixture of Experts (MoE)** model work?',
    back: 'Replaces dense feed-forward layers with multiple specialized **Expert** sub-networks and a **Router** that activates only top-$k$ experts per token, keeping inference fast despite high total parameter count.',
    tags: ['architecture', 'llm']
  },
  {
    type: 'cloze',
    front: 'The {{System Prompt::prompt type}} defines persistent role, rules, and constraints, whereas the {{User Prompt}} carries the specific task or query.',
    back: 'Models are trained to prioritize System Prompt constraints over user turns.',
    tags: ['prompting', 'llm']
  },
  {
    type: 'basic',
    front: 'What is the difference between **Zero-Shot** and **Few-Shot Prompting**?',
    back: '- **Zero-Shot:** Giving instructions with zero examples.\n- **Few-Shot (In-Context Learning):** Providing 2–5 input/output demonstrations inside the prompt to steer format and reasoning.',
    tags: ['prompting']
  },
  {
    type: 'cloze',
    front: 'Prompting an LLM to break down complex problems into intermediate reasoning steps before answering is called {{Chain-of-Thought (CoT)::technique}}.',
    back: 'Significantly boosts accuracy on math, logic, and multi-step code tasks.',
    tags: ['prompting', 'llm']
  },
  {
    type: 'basic',
    front: 'What are **Structured Outputs** in LLM APIs?\n```json\n{\n  "type": "object",\n  "properties": {\n    "sentiment": { "type": "string", "enum": ["positive", "negative"] },\n    "score": { "type": "number" }\n  },\n  "required": ["sentiment", "score"]\n}\n```',
    back: 'Constrained decoding that guarantees the LLM output strictly adheres to a supplied **JSON Schema**, preventing malformed JSON in production pipelines.',
    tags: ['prompting', 'agents']
  },
  {
    type: 'cloze',
    front: '{{RAG (Retrieval-Augmented Generation)::architecture}} retrieves relevant documents from an external knowledge base at query time and injects them into the LLM prompt.',
    back: 'Reduces hallucinations and enables up-to-date private data access without retraining.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'What is a **Vector Database** and an **HNSW** index?',
    back: 'A storage engine optimized for high-dimensional embeddings and **ANN (Approximate Nearest Neighbor)** search. **HNSW** is a multi-layer graph index enabling millisecond similarity search across millions of vectors.',
    tags: ['rag']
  },
  {
    type: 'cloze',
    front: 'Splitting documents into smaller passages for RAG indexing is called {{Chunking::process}}, while preserving shared context across boundaries is {{Chunk Overlap}}.',
    back: 'Overlap prevents cutting key sentences or thoughts in half at chunk edges.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'What is **Hybrid Search** in RAG pipelines?',
    back: 'Combining **Dense Vector Search** (semantic meaning) with **Sparse Keyword Search (BM25)** (exact terms, IDs, function names) and merging results via **Reciprocal Rank Fusion (RRF)**.',
    tags: ['rag']
  },
  {
    type: 'cloze',
    front: 'Re-scoring top retrieved passages with a cross-encoder model to place the most relevant chunks first is called {{Reranking::process}}.',
    back: 'Vector search is fast for candidate recall; cross-encoder reranking maximizes precision.',
    tags: ['rag']
  },
  {
    type: 'basic',
    front: 'What is **Grounding** in AI systems?',
    back: 'Anchoring model outputs in verifiable source documents or tool results with explicit **citations**, ensuring claims are traceable and factual.',
    tags: ['rag', 'safety']
  },
  {
    type: 'cloze',
    front: 'An autonomous system that uses an LLM to plan, invoke tools, and iterate on results is an {{AI Agent::term}}, often following the {{ReAct (Reason + Act)::pattern}} loop.',
    back: 'Agents loop through Thought → Action → Observation until the goal is achieved.',
    tags: ['agents']
  },
  {
    type: 'basic',
    front: 'How does **Tool Calling (Function Calling)** work?\n```json\n{\n  "tool": "get_weather",\n  "arguments": { "city": "Tbilisi", "unit": "celsius" }\n}\n```',
    back: 'The LLM emits a structured tool name and JSON arguments; the host application executes the actual function/API and feeds the result back to the model.',
    tags: ['agents', 'llm']
  },
  {
    type: 'cloze',
    front: '{{MCP (Model Context Protocol)::protocol}} is an open standard connecting AI agents and IDEs to external tools, data sources, and prompts through a unified protocol.',
    back: 'Eliminates bespoke per-model connector code.',
    tags: ['agents']
  },
  {
    type: 'basic',
    front: 'What is the difference between **Training** and **Inference**?',
    back: '- **Training:** Computing gradients and updating model weights on datasets.\n- **Inference:** Running a trained model with frozen weights to generate predictions for users.',
    tags: ['inference', 'training']
  },
  {
    type: 'cloze',
    front: 'Reducing weight precision (e.g., `FP16` → `INT8` or `INT4`) to shrink memory footprint and speed up execution is called {{Quantization::process}}.',
    back: '4-bit quantization cuts VRAM requirements by ~3–4x with minimal accuracy loss.',
    tags: ['inference']
  },
  {
    type: 'basic',
    front: 'What is the **KV Cache** in Transformer inference?',
    back: 'Caching previously computed **Key** and **Value** tensors in GPU memory during autoregressive decoding so earlier tokens do not need to be recomputed at every step.',
    tags: ['inference', 'architecture']
  },
  {
    type: 'cloze',
    front: 'Two key LLM latency metrics are {{TTFT (Time To First Token)::metric}} (prefill latency) and {{TPS (Tokens Per Second)::metric}} (decoding throughput).',
    back: 'Low TTFT makes streaming responses feel instantaneous.',
    tags: ['inference']
  },
  {
    type: 'basic',
    front: 'What are **Speculative Decoding** and **Semantic Caching**?',
    back: '- **Speculative Decoding:** A small draft model proposes several tokens that the target LLM verifies in parallel in a single forward pass.\n- **Semantic Caching:** Serving cached answers when a new query embedding closely matches a prior query.',
    tags: ['inference', 'rag']
  },
  {
    type: 'cloze',
    front: 'An attack where untrusted input hijacks the model’s instructions to bypass system rules or exfiltrate data is called {{Prompt Injection::attack}}.',
    back: 'Can be Direct (user input) or Indirect (hidden inside retrieved web pages, emails, or documents).',
    tags: ['safety', 'agents']
  },
  {
    type: 'basic',
    front: 'What are **Guardrails** and **Evals (LLM-as-a-Judge)**?',
    back: '- **Guardrails:** Input/output validation filters blocking PII leaks, toxicity, and prompt injections.\n- **Evals / LLM-as-a-Judge:** Automated test suites that score model accuracy, relevance, and safety across regression datasets.',
    tags: ['safety', 'llm']
  }
];

export async function loadSampleDeckData(lang = 'ka') {
  const isKa = lang === 'ka';
  const deck = await saveDeck({
    name: isKa ? '🤖 ხელოვნური ინტელექტი (AI) — 50 ტერმინი' : '🤖 Artificial Intelligence (AI) — 50 Terms',
    description: isKa
      ? 'ML საფუძვლები, Transformer, LLM, RAG, AI აგენტები, ინფერენსი და უსაფრთხოება — 50 სასწავლო ბარათი (Basic, Cloze და Code).'
      : 'ML fundamentals, Transformers, LLMs, RAG, AI Agents, Inference & Safety — 50 flashcards (Basic, Cloze & Code).',
    color: '#4f46e5'
  });

  const sampleCards = isKa ? AI_SAMPLE_CARDS_KA : AI_SAMPLE_CARDS_EN;
  await saveBulkCards(deck.id, sampleCards);
  try {
    localStorage.setItem(AI_DECK_SEEDED_KEY, '1');
  } catch {
    // ignore
  }
  return deck;
}

export async function ensureAiStarterDeck(lang = 'ka') {
  try {
    if (localStorage.getItem(AI_DECK_SEEDED_KEY)) return false;
  } catch {
    return false;
  }

  const existingDecks = await getAllDecks();
  const alreadyHasAiDeck = existingDecks.some(
    (d) => d.name.includes('ხელოვნური ინტელექტი') || d.name.includes('Artificial Intelligence')
  );
  if (alreadyHasAiDeck) {
    try {
      localStorage.setItem(AI_DECK_SEEDED_KEY, '1');
    } catch {
      // ignore
    }
    return false;
  }

  await loadSampleDeckData(lang);
  return true;
}

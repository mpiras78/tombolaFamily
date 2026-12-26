/**
 * Implementazione reale del livello di sincronizzazione, basata su Firebase Realtime
 * Database. Espone la stessa interfaccia di mock-sync.js (vedi quel file per i
 * commenti sul contratto dei singoli metodi), così che app.js possa scegliere quale
 * backend usare senza cambiare il resto del codice.
 *
 * Caricato come <script type="module">: usa gli import ES module dell'SDK Firebase
 * direttamente da CDN (nessuna installazione/build necessaria).
 */
import { firebaseConfig } from './firebase-config.js';
import {
  initializeApp,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getDatabase,
  ref,
  get,
  set,
  update,
  onValue,
  runTransaction,
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);

function randomGameId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // senza caratteri ambigui
  let id = '';
  for (let i = 0; i < 5; i++) id += chars[Math.floor(Math.random() * chars.length)];
  return id;
}

function randomId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultPrizePercentages() {
  return { ambo: 10, terno: 15, quaterna: 20, cinquina: 20, tombola: 35 };
}

async function createGame({ tombolaType, cardPrice, prizePercentages }) {
  const gameId = randomGameId();
  const game = {
    config: {
      tombolaType,
      cardPrice,
      prizePercentages: prizePercentages || defaultPrizePercentages(),
      status: 'waiting',
      createdAt: Date.now(),
    },
    players: {},
    cards: {},
    extraction: { drawnNumbers: [], currentNumber: null },
    wins: {},
  };
  await set(ref(db, `games/${gameId}`), game);
  return gameId;
}

function getOrCreatePlayerId(gameId) {
  const key = `tombola:playerId:${gameId}`;
  let id = localStorage.getItem(key);
  if (!id) {
    id = randomId();
    localStorage.setItem(key, id);
  }
  return id;
}

function cardsForPlayer(playerId, numCards) {
  const cards = window.TombolaGameLogic.generateCards(numCards);
  const result = {};
  cards.forEach((card, idx) => {
    // Non salvare mai `grid` così com'è: Firebase Realtime Database non conserva in
    // modo affidabile array con celle `null` (vengono eliminate silenziosamente,
    // "ricompattando" gli indici dei numeri). Si salva `positions` (array denso,
    // senza buchi) e si ricostruisce la griglia solo lato client per la
    // visualizzazione, tramite `TombolaGameLogic.positionsToGrid`.
    result[`${playerId}-${idx}`] = {
      playerId,
      positions: window.TombolaGameLogic.gridToPositions(card.grid),
      numbers: card.numbers,
    };
  });
  return result;
}

async function joinGame(gameId, { username, numCards, isMaster }) {
  const playerId = getOrCreatePlayerId(gameId);
  await update(ref(db, `games/${gameId}/players/${playerId}`), {
    username,
    numCards,
    ready: false,
    isMaster: !!isMaster,
  });
  // Rimuove eventuali cartelle precedenti del giocatore e ne scrive di nuove.
  const cardsSnap = await get(ref(db, `games/${gameId}/cards`));
  const existing = cardsSnap.exists() ? cardsSnap.val() : {};
  const updates = {};
  Object.keys(existing).forEach((cardId) => {
    if (existing[cardId].playerId === playerId) updates[`games/${gameId}/cards/${cardId}`] = null;
  });
  Object.assign(updates, prefixCards(gameId, cardsForPlayer(playerId, numCards)));
  await update(ref(db), updates);
  return playerId;
}

function prefixCards(gameId, cardsObj) {
  const updates = {};
  Object.entries(cardsObj).forEach(([cardId, card]) => {
    updates[`games/${gameId}/cards/${cardId}`] = card;
  });
  return updates;
}

async function updateNumCards(gameId, playerId, numCards) {
  const cardsSnap = await get(ref(db, `games/${gameId}/cards`));
  const existing = cardsSnap.exists() ? cardsSnap.val() : {};
  const updates = {};
  Object.keys(existing).forEach((cardId) => {
    if (existing[cardId].playerId === playerId) updates[`games/${gameId}/cards/${cardId}`] = null;
  });
  Object.assign(updates, prefixCards(gameId, cardsForPlayer(playerId, numCards)));
  updates[`games/${gameId}/players/${playerId}/numCards`] = numCards;
  await update(ref(db), updates);
}

async function setReady(gameId, playerId, ready) {
  await update(ref(db, `games/${gameId}/players/${playerId}`), { ready });
}

async function updateConfig(gameId, partialConfig) {
  await update(ref(db, `games/${gameId}/config`), partialConfig);
}

async function startGame(gameId) {
  await update(ref(db, `games/${gameId}/config`), { status: 'playing' });
}

async function drawNumber(gameId) {
  let next = null;
  const result = await runTransaction(ref(db, `games/${gameId}/extraction`), (extraction) => {
    const current = extraction || { drawnNumbers: [], currentNumber: null };
    const drawn = new Set(current.drawnNumbers || []);
    const pool = [];
    for (let n = 1; n <= 90; n++) if (!drawn.has(n)) pool.push(n);
    if (pool.length === 0) {
      next = null;
      return; // ritornare undefined annulla la transazione (nessun numero rimasto)
    }
    next = pool[Math.floor(Math.random() * pool.length)];
    return {
      drawnNumbers: [...(current.drawnNumbers || []), next],
      currentNumber: next,
    };
  });
  return result.committed ? next : null;
}

async function claimWin(gameId, category, playerId, drawNumber) {
  const result = await runTransaction(ref(db, `games/${gameId}/wins/${category}`), (existing) => {
    if (!existing) {
      return { drawNumber, playerIds: [playerId] };
    }
    if (existing.drawNumber === drawNumber) {
      if (!existing.playerIds.includes(playerId)) {
        return { ...existing, playerIds: [...existing.playerIds, playerId] };
      }
      return existing;
    }
    // Categoria già assegnata su un'estrazione precedente: non accettare claim tardivi.
    return existing;
  });
  return result.committed;
}

async function endGame(gameId) {
  await update(ref(db, `games/${gameId}/config`), { status: 'finished' });
}

function subscribeGame(gameId, callback) {
  const gameRef = ref(db, `games/${gameId}`);
  const unsubscribe = onValue(gameRef, (snapshot) => {
    if (snapshot.exists()) callback(snapshot.val());
  });
  return () => unsubscribe();
}

async function getGame(gameId) {
  const snap = await get(ref(db, `games/${gameId}`));
  return snap.exists() ? snap.val() : null;
}

const TombolaFirebaseSync = {
  backendName: 'firebase',
  createGame,
  getOrCreatePlayerId,
  joinGame,
  updateNumCards,
  setReady,
  updateConfig,
  startGame,
  drawNumber,
  claimWin,
  endGame,
  subscribeGame,
  getGame,
  defaultPrizePercentages,
};

window.TombolaFirebaseSync = TombolaFirebaseSync;
window.dispatchEvent(new CustomEvent('tombola-firebase-ready'));

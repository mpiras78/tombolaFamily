/**
 * Implementazione "mock" del livello di sincronizzazione, basata su localStorage.
 * Non richiede alcuna rete: utile per sviluppare/collaudare la logica di gioco e le
 * schermate su questa macchina (dove Firebase è bloccato dalla rete aziendale),
 * oppure per provare il flusso multi-giocatore aprendo più schede dello stesso
 * browser (le modifiche si propagano tra schede tramite l'evento nativo `storage`).
 *
 * NB: funziona solo tra schede/finestre dello STESSO browser sullo STESSO
 * dispositivo. Per giocare davvero su più telefoni serve l'implementazione reale
 * (firebase-sync.js).
 *
 * Espone la stessa interfaccia di firebase-sync.js, vedi commenti lì per i dettagli
 * dei singoli metodi.
 */
(function (root) {
  'use strict';

  const STORAGE_PREFIX = 'tombola:mock:game:';
  const listeners = new Map(); // gameId -> Set<callback>

  function storageKey(gameId) {
    return `${STORAGE_PREFIX}${gameId}`;
  }

  function readGame(gameId) {
    const raw = localStorage.getItem(storageKey(gameId));
    return raw ? JSON.parse(raw) : null;
  }

  function writeGame(gameId, game) {
    localStorage.setItem(storageKey(gameId), JSON.stringify(game));
    notifyLocal(gameId, game); // notifica anche la scheda corrente (storage event non scatta in-page)
  }

  function notifyLocal(gameId, game) {
    const set = listeners.get(gameId);
    if (set) set.forEach((cb) => cb(game));
  }

  window.addEventListener('storage', (event) => {
    if (!event.key || !event.key.startsWith(STORAGE_PREFIX)) return;
    const gameId = event.key.slice(STORAGE_PREFIX.length);
    const set = listeners.get(gameId);
    if (set && event.newValue) {
      set.forEach((cb) => cb(JSON.parse(event.newValue)));
    }
  });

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
    writeGame(gameId, game);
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

  async function joinGame(gameId, { username, numCards, isMaster }) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    const playerId = getOrCreatePlayerId(gameId);
    game.players[playerId] = {
      username,
      numCards,
      ready: false,
      isMaster: !!isMaster,
    };
    assignCardsToPlayer(game, playerId, numCards);
    writeGame(gameId, game);
    return playerId;
  }

  function assignCardsToPlayer(game, playerId, numCards) {
    // Rimuove le cartelle precedenti del giocatore e ne genera di nuove.
    Object.keys(game.cards).forEach((cardId) => {
      if (game.cards[cardId].playerId === playerId) delete game.cards[cardId];
    });
    const cards = root.TombolaGameLogic.generateCards(numCards);
    cards.forEach((card, idx) => {
      const cardId = `${playerId}-${idx}`;
      // Non salvare mai `grid` così com'è: contiene celle `null` che Firebase non
      // conserva in modo affidabile. Si salva invece `positions` (array denso, senza
      // buchi) e si ricostruisce la griglia solo lato client per la visualizzazione.
      game.cards[cardId] = {
        playerId,
        positions: root.TombolaGameLogic.gridToPositions(card.grid),
        numbers: card.numbers,
      };
    });
  }

  async function updateNumCards(gameId, playerId, numCards) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    game.players[playerId].numCards = numCards;
    assignCardsToPlayer(game, playerId, numCards);
    writeGame(gameId, game);
  }

  async function setReady(gameId, playerId, ready) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    game.players[playerId].ready = ready;
    writeGame(gameId, game);
  }

  async function updateConfig(gameId, partialConfig) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    Object.assign(game.config, partialConfig);
    writeGame(gameId, game);
  }

  async function startGame(gameId) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    game.config.status = 'playing';
    writeGame(gameId, game);
  }

  async function drawNumber(gameId) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    const drawn = new Set(game.extraction.drawnNumbers);
    const pool = [];
    for (let n = 1; n <= 90; n++) if (!drawn.has(n)) pool.push(n);
    if (pool.length === 0) return null;
    const next = pool[Math.floor(Math.random() * pool.length)];
    game.extraction.drawnNumbers.push(next);
    game.extraction.currentNumber = next;
    writeGame(gameId, game);
    return next;
  }

  async function claimWin(gameId, category, playerId, drawNumber) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    const existing = game.wins[category];
    if (!existing) {
      game.wins[category] = { drawNumber, playerIds: [playerId] };
    } else if (existing.drawNumber === drawNumber) {
      if (!existing.playerIds.includes(playerId)) existing.playerIds.push(playerId);
    } else {
      // Categoria già assegnata su un'estrazione precedente: non accettare claim tardivi.
      return false;
    }
    writeGame(gameId, game);
    return true;
  }

  async function endGame(gameId) {
    const game = readGame(gameId);
    if (!game) throw new Error('Partita non trovata');
    game.config.status = 'finished';
    writeGame(gameId, game);
  }

  function subscribeGame(gameId, callback) {
    if (!listeners.has(gameId)) listeners.set(gameId, new Set());
    listeners.get(gameId).add(callback);
    const current = readGame(gameId);
    if (current) callback(current);
    return () => {
      const set = listeners.get(gameId);
      if (set) set.delete(callback);
    };
  }

  async function getGame(gameId) {
    return readGame(gameId);
  }

  root.TombolaMockSync = {
    backendName: 'mock-localstorage',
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
})(typeof window !== 'undefined' ? window : globalThis);

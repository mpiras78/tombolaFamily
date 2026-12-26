/**
 * Orchestratore dell'applicazione (routing tra schermate, stato, collegamento con il
 * livello di sincronizzazione scelto e con i moduli di logica/voce/celebrazione).
 * Caricato come <script type="module">, così può usare `import()` dinamici per
 * caricare Firebase solo se effettivamente configurato e necessario.
 */
'use strict';

const qs = (sel, root = document) => root.querySelector(sel);
const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const VIEWS = ['home', 'master-setup', 'join', 'waiting-room', 'game', 'finished'];
const CATEGORIES = ['ambo', 'terno', 'quaterna', 'cinquina', 'tombola'];
const CATEGORY_LABELS = {
  ambo: 'Ambo',
  terno: 'Terno',
  quaterna: 'Quaterna',
  cinquina: 'Cinquina',
  tombola: 'TOMBOLA',
};

const State = {
  gameId: null,
  playerId: null,
  isMaster: false,
  backend: null,
  unsubscribe: null,
  game: null,
  achievedByCard: {},
  previousWins: {},
  autoDrawHandle: null,
  voiceEnabled: false,
  lastDrawnCount: 0,
  boardMinimized: localStorage.getItem('tombola:boardMinimized') === '1',
  prizesMinimized: localStorage.getItem('tombola:prizesMinimized') === '1',
  lastPhraseNumber: null,
  suspenseLevel: Infinity,
};

function showView(name) {
  VIEWS.forEach((v) => {
    const el = qs(`#view-${v}`);
    if (el) el.hidden = v !== name;
  });
}

// --- Selezione del backend di sincronizzazione ------------------------------

async function resolveBackend() {
  const params = new URLSearchParams(location.search);
  const forced = params.get('backend');
  if (forced === 'mock') {
    showBackendBanner('mock-forced');
    return window.TombolaMockSync;
  }

  let configured = false;
  try {
    const mod = await import('./firebase-config.js');
    configured =
      !!mod.firebaseConfig &&
      !!mod.firebaseConfig.apiKey &&
      !mod.firebaseConfig.apiKey.includes('INSERISCI');
  } catch (err) {
    console.warn('Impossibile leggere firebase-config.js', err);
  }

  if (!configured) {
    showBackendBanner('mock');
    return window.TombolaMockSync;
  }

  try {
    await import('./firebase-sync.js');
    showBackendBanner('firebase');
    return window.TombolaFirebaseSync;
  } catch (err) {
    console.error('Impossibile inizializzare Firebase, uso la modalità demo locale.', err);
    showBackendBanner('mock-fallback');
    return window.TombolaMockSync;
  }
}

function showBackendBanner(kind) {
  const banner = qs('#backend-banner');
  if (!banner) return;
  if (kind === 'firebase') {
    banner.hidden = true;
    return;
  }
  banner.hidden = false;
  const messages = {
    mock: 'ℹ️ Modalità demo locale (mock): configura js/firebase-config.js per giocare su più dispositivi diversi.',
    'mock-forced': 'ℹ️ Modalità demo locale forzata (?backend=mock).',
    'mock-fallback':
      '⚠️ Firebase non raggiungibile: modalità demo locale attiva (funziona solo tra schede di questo browser).',
  };
  banner.textContent = messages[kind] || '';
}

// --- Home ---------------------------------------------------------------------

function initHome() {
  qs('#btn-create-game').addEventListener('click', () => showView('master-setup'));
  qs('#btn-join-game').addEventListener('click', () => {
    const id = qs('#input-join-game-id').value.trim().toUpperCase();
    if (!id) return;
    startJoinFlow(id, false);
  });

  const params = new URLSearchParams(location.search);
  const gameFromUrl = params.get('game');
  if (gameFromUrl) {
    startJoinFlow(gameFromUrl.toUpperCase(), false);
  }
}

// --- Master setup ---------------------------------------------------------------

function initMasterSetup() {
  qs('#form-master-setup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const tombolaType = qs('#input-tombola-type').value;
    const cardPrice = parseFloat(qs('#input-card-price').value) || 0;
    const prizePercentages = {};
    let sum = 0;
    qsa('.prize-input').forEach((input) => {
      const v = parseFloat(input.value) || 0;
      prizePercentages[input.dataset.category] = v;
      sum += v;
    });
    const errorEl = qs('#prize-sum-error');
    if (Math.round(sum) !== 100) {
      errorEl.hidden = false;
      errorEl.textContent = `La somma delle percentuali è ${sum}%, deve essere 100%.`;
      return;
    }
    errorEl.hidden = true;

    const gameId = await State.backend.createGame({ tombolaType, cardPrice, prizePercentages });
    startJoinFlow(gameId, true);
  });
}

// --- Join -----------------------------------------------------------------------

async function startJoinFlow(gameId, isMasterFlag) {
  State.gameId = gameId;
  State.isMaster = isMasterFlag;

  let game;
  try {
    game = await State.backend.getGame(gameId);
  } catch (err) {
    console.error(err);
  }
  if (!game) {
    alert('Partita non trovata. Controlla il codice o il link.');
    showView('home');
    return;
  }

  // Aggiorna l'URL con ?game=<id>: senza questo, un refresh della pagina (in
  // particolare per il master, che crea la partita senza mai passare da un link con
  // ?game=) riparte dalla home e la partita sembra "persa", anche se sul backend è
  // ancora viva. Con ?game= in URL, al ricaricamento initHome() rilancia
  // automaticamente startJoinFlow e, grazie al playerId salvato in localStorage più
  // sotto, si rientra direttamente nella schermata corretta (attesa/gioco/fine).
  const url = new URL(location.href);
  url.searchParams.set('game', gameId);
  history.replaceState(null, '', url.toString());

  const existingPlayerId = localStorage.getItem(`tombola:playerId:${gameId}`);
  if (existingPlayerId && game.players && game.players[existingPlayerId]) {
    State.playerId = existingPlayerId;
    State.isMaster = !!game.players[existingPlayerId].isMaster;
    attachGameSubscription(game);
    return;
  }

  qs('#join-game-id-label').textContent = gameId;
  showView('join');
}

function initJoin() {
  qs('#form-join').addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = qs('#input-username').value.trim();
    const numCards = parseInt(qs('#input-num-cards').value, 10) || 1;
    if (!username) return;
    const playerId = await State.backend.joinGame(State.gameId, {
      username,
      numCards,
      isMaster: State.isMaster,
    });
    State.playerId = playerId;
    attachGameSubscription();
  });
}

function attachGameSubscription(initialGame) {
  if (State.unsubscribe) State.unsubscribe();
  State.achievedByCard = {};
  // Se ci si ricollega a una partita già avviata (es. dopo un refresh del master o di
  // un giocatore), inizializza lo stato "già visto" con i dati correnti della
  // partita invece di azzerarlo: altrimenti al primo aggiornamento ricevuto tutti i
  // numeri e le vincite già avvenuti verrebbero trattati come "nuovi", facendo
  // ripartire annunci vocali e toast di vincita già mostrati prima del refresh.
  const extraction = (initialGame && initialGame.extraction) || {};
  State.previousWins = (initialGame && initialGame.wins) || {};
  State.lastDrawnCount = (extraction.drawnNumbers || []).length;
  State.lastPhraseNumber = extraction.currentNumber || null;
  State.suspenseLevel = initialGame ? computeSuspenseLevel(initialGame, extraction.drawnNumbers || []) : Infinity;
  // Di default solo il master annuncia ad alta voce (un solo "banditore" per tutti);
  // gli altri giocatori possono attivarla manualmente dal pulsante nella schermata di gioco.
  State.voiceEnabled = State.isMaster;
  State.unsubscribe = State.backend.subscribeGame(State.gameId, onGameUpdate);
}

// --- Dispatch in base allo stato della partita -----------------------------------

// Il backend mock (localStorage) è sincrono: una claimWin innescata durante il
// rendering può richiamare onGameUpdate prima che la chiamata corrente sia
// terminata. Questa guardia evita la rientranza: gli aggiornamenti arrivati
// mentre uno è già in corso vengono accodati e processati subito dopo.
let isProcessingGameUpdate = false;
let pendingGameUpdate = null;

function onGameUpdate(game) {
  if (isProcessingGameUpdate) {
    pendingGameUpdate = game;
    return;
  }
  isProcessingGameUpdate = true;
  try {
    processGameUpdate(game);
  } finally {
    isProcessingGameUpdate = false;
    if (pendingGameUpdate) {
      const next = pendingGameUpdate;
      pendingGameUpdate = null;
      onGameUpdate(next);
    }
  }
}

function processGameUpdate(game) {
  State.game = game;
  const status = game.config.status;
  if (status === 'waiting') {
    renderWaitingRoom(game);
    showView('waiting-room');
  } else if (status === 'playing') {
    renderGame(game);
    showView('game');
  } else if (status === 'finished') {
    stopAutoDraw();
    renderFinished(game);
    showView('finished');
  }
}

// --- Sala d'attesa ----------------------------------------------------------------

function computePot(game) {
  const players = game.players || {};
  return Object.values(players).reduce(
    (sum, p) => sum + (p.numCards || 0) * (game.config.cardPrice || 0),
    0
  );
}

function renderWaitingRoom(game) {
  qs('#waiting-game-id').textContent = State.gameId;

  const link = `${location.origin}${location.pathname}?game=${State.gameId}`;
  qs('#share-link').value = link;
  renderQrCode(link);

  qs('#btn-whatsapp-share').href = `https://wa.me/?text=${encodeURIComponent(
    `Vieni a giocare a Tombola con noi! Entra da qui: ${link} (codice partita: ${State.gameId})`
  )}`;

  const playersList = qs('#players-list');
  playersList.innerHTML = '';
  Object.entries(game.players || {}).forEach(([pid, p]) => {
    const li = document.createElement('li');
    li.innerHTML = `<span>${escapeHtml(p.username)} ${
      p.isMaster ? '<span class="badge-master">Master</span>' : ''
    } — ${p.numCards} cartell${p.numCards === 1 ? 'a' : 'e'}</span>
      <span class="${p.ready ? 'badge-ready' : 'badge-not-ready'}">${p.ready ? '✅ Pronto' : '⏳ In attesa'}</span>`;
    playersList.appendChild(li);
  });

  const pot = computePot(game);
  qs('#total-pot').textContent = `€${pot.toFixed(2)}`;
  const prizeBreakdown = qs('#prize-breakdown');
  prizeBreakdown.innerHTML = '';
  CATEGORIES.forEach((cat) => {
    const pct = (game.config.prizePercentages && game.config.prizePercentages[cat]) || 0;
    const amount = (pot * pct) / 100;
    const li = document.createElement('li');
    li.innerHTML = `<span>${CATEGORY_LABELS[cat]} (${pct}%)</span><span>€${amount.toFixed(2)}</span>`;
    prizeBreakdown.appendChild(li);
  });

  qs('#master-start-card').hidden = !State.isMaster;
  const editor = qs('#master-prize-editor');
  editor.hidden = !State.isMaster;
  if (State.isMaster) {
    qsa('.edit-prize-input').forEach((input) => {
      const cat = input.dataset.category;
      if (document.activeElement !== input) {
        input.value = (game.config.prizePercentages && game.config.prizePercentages[cat]) || 0;
      }
    });
  }

  const me = game.players && game.players[State.playerId];
  if (me) {
    qs('#input-update-num-cards').value = me.numCards;
    const readyBtn = qs('#btn-toggle-ready');
    readyBtn.textContent = me.ready ? 'Annulla pronto' : 'Sono pronto';
  }
}

function renderQrCode(text) {
  const container = qs('#qrcode-container');
  container.innerHTML = '';
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    container.innerHTML = qr.createSvgTag(4, 2);
  } catch (err) {
    console.warn('Generazione QR code non riuscita, uso solo il link testuale.', err);
  }
}

function initWaitingRoom() {
  qs('#btn-copy-link').addEventListener('click', async () => {
    const link = qs('#share-link').value;
    try {
      await navigator.clipboard.writeText(link);
      alert('Link copiato!');
    } catch (err) {
      qs('#share-link').select();
      document.execCommand('copy');
    }
  });

  qs('#btn-update-num-cards').addEventListener('click', async () => {
    const numCards = parseInt(qs('#input-update-num-cards').value, 10) || 1;
    await State.backend.updateNumCards(State.gameId, State.playerId, numCards);
  });

  qs('#btn-toggle-ready').addEventListener('click', async () => {
    const me = State.game.players[State.playerId];
    await State.backend.setReady(State.gameId, State.playerId, !me.ready);
  });

  qs('#btn-update-prizes').addEventListener('click', async () => {
    const prizePercentages = {};
    let sum = 0;
    qsa('.edit-prize-input').forEach((input) => {
      const v = parseFloat(input.value) || 0;
      prizePercentages[input.dataset.category] = v;
      sum += v;
    });
    if (Math.round(sum) !== 100) {
      alert(`La somma delle percentuali è ${sum}%, deve essere 100%.`);
      return;
    }
    await State.backend.updateConfig(State.gameId, { prizePercentages });
  });

  qs('#btn-start-game').addEventListener('click', async () => {
    await State.backend.startGame(State.gameId);
  });
}

// --- Gioco ---------------------------------------------------------------------

function renderGame(game) {
  // Firebase non conserva campi vuoti/null: appena creata la partita, prima di
  // qualunque estrazione, "extraction" può non esistere affatto nel nodo letto.
  const extraction = game.extraction || {};
  const drawnNumbers = extraction.drawnNumbers || [];
  const drawnSet = new Set(drawnNumbers);
  const currentNumber = extraction.currentNumber;

  qs('#current-number').textContent = currentNumber || '—';
  qs('#btn-toggle-voice').textContent = `🔊 Voce: ${State.voiceEnabled ? 'on' : 'off'}`;
  updateCurrentNumberPhrase(game, currentNumber);

  qs('#master-controls').hidden = !State.isMaster;
  const drawBtn = qs('#btn-draw-number');
  drawBtn.disabled = drawnNumbers.length >= 90;
  drawBtn.textContent = drawnNumbers.length >= 90 ? 'Tutti i numeri estratti' : 'Estrai numero';

  applyPrizesMinimized();
  renderPrizeStatus(game);
  applyBoardMinimized();
  renderBoard(drawnSet);
  renderMyCards(game, drawnSet);
  handleNewDraw(game, drawnNumbers);
  handleWinDiff(game);
  checkSuspense(game, drawnNumbers);

  State.lastDrawnCount = drawnNumbers.length;
}

// Box "Premi": percentuale/importo per ogni categoria e, se già vinta, chi l'ha
// vinta (uno o più giocatori a pari merito sullo stesso numero).
function renderPrizeStatus(game) {
  const list = qs('#prize-status-list');
  const pot = computePot(game);
  const wins = game.wins || {};
  list.innerHTML = '';
  CATEGORIES.forEach((cat) => {
    const pct = (game.config.prizePercentages && game.config.prizePercentages[cat]) || 0;
    const amount = (pot * pct) / 100;
    const win = wins[cat];
    const li = document.createElement('li');
    li.className = 'prize-status-item' + (win ? ' won' : '');
    const winnerNames = win
      ? win.playerIds
          .map((pid) => (game.players && game.players[pid] ? game.players[pid].username : 'Un giocatore'))
          .map(escapeHtml)
          .join(', ')
      : null;
    li.innerHTML = `
      <span class="prize-status-label">${CATEGORY_LABELS[cat]}</span>
      <span class="prize-status-amount">€${amount.toFixed(2)}</span>
      <span class="prize-status-winner">${win ? `🏅 ${winnerNames}` : '— da vincere —'}</span>
    `;
    list.appendChild(li);
  });
}

function applyPrizesMinimized() {
  const list = qs('#prize-status-list');
  const btn = qs('#btn-toggle-prizes');
  list.hidden = State.prizesMinimized;
  btn.textContent = State.prizesMinimized ? 'Mostra premi' : 'Nascondi premi';
}

// Calcola il "livello di suspense" corrente (quanti numeri mancano al giocatore più
// vicino alla tombola, Infinity se non applicabile) a partire dallo stato di gioco.
function computeSuspenseLevel(game, drawnNumbers) {
  const lowerCategories = ['ambo', 'terno', 'quaterna', 'cinquina'];
  const wins = game.wins || {};
  const allLowerWon = lowerCategories.every((cat) => wins[cat] && wins[cat].playerIds && wins[cat].playerIds.length > 0);
  if (!allLowerWon || wins.tombola) return Infinity;

  const drawnSet = new Set(drawnNumbers);
  let minMissing = Infinity;
  Object.values(game.cards || {}).forEach((card) => {
    const numbers = card.numbers || [];
    const matched = numbers.filter((n) => drawnSet.has(n)).length;
    const missing = numbers.length - matched;
    if (missing > 0 && missing < minMissing) minMissing = missing;
  });
  return minMissing;
}

// Rileva momenti "di suspense": quando tutte le categorie fino alla cinquina sono
// già state vinte e a qualcuno manca pochissimo (2-3 numeri) per fare tombola.
// Il livello (3 -> 2 -> 1 numeri mancanti) viene tracciato in State.suspenseLevel
// per mostrare il messaggio solo quando la situazione diventa più "calda", non ad
// ogni singola estrazione.
function checkSuspense(game, drawnNumbers) {
  const minMissing = computeSuspenseLevel(game, drawnNumbers);
  if (minMissing > 3 || minMissing >= State.suspenseLevel) {
    State.suspenseLevel = minMissing;
    return;
  }

  State.suspenseLevel = minMissing;
  const messages = {
    3: '👀 Attenzione... c\'è qualcuno molto vicino a fare TOMBOLA!',
    2: '🔥 Suspense! A qualcuno mancano solo 2 numeri per la tombola!',
    1: '🚨 Un numero solo! Qualcuno è a un passo dalla TOMBOLA!',
  };
  const message = messages[minMissing] || messages[3];
  showSuspenseToast(message);
  if (State.voiceEnabled && window.TombolaVoice) {
    window.TombolaVoice.speak(message.replace(/[^\p{L}\p{N}\s!.,]/gu, ''), { rate: 1.05, pitch: 1.1 });
  }
}

function showSuspenseToast(message) {
  const container = qs('#win-toasts');
  const el = document.createElement('div');
  el.className = 'win-toast suspense-toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

// Mostra, solo al master, la frase associata al numero estratto (es. "47! Il morto
// che parla"): la stessa frase usata dalla voce, ma scritta a schermo anche se la
// voce è disattivata su quel dispositivo.
function updateCurrentNumberPhrase(game, currentNumber) {
  const el = qs('#current-number-phrase');
  if (!State.isMaster || !currentNumber || !window.TombolaVoice) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  if (State.lastPhraseNumber === currentNumber) return;
  State.lastPhraseNumber = currentNumber;
  window.TombolaVoice.getPhrase(currentNumber, game.config.tombolaType, 'data').then((phrase) => {
    if (State.lastPhraseNumber === currentNumber) el.textContent = phrase;
  });
}

function renderBoard(drawnSet) {
  const board = qs('#board');
  if (board.childElementCount === 0) {
    for (let n = 1; n <= 90; n++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.textContent = n;
      cell.dataset.number = n;
      board.appendChild(cell);
    }
  }
  qsa('.cell', board).forEach((cell) => {
    const n = parseInt(cell.dataset.number, 10);
    cell.classList.toggle('drawn', drawnSet.has(n));
  });
}

// Ricostruisce la griglia 3x9 (con null nelle celle vuote) di una cartella salvata,
// usando `positions` (formato attuale, sicuro per Firebase) con fallback su `grid`
// (formato legacy, per partite create prima di questo fix).
function cardGrid(card) {
  if (card.positions) return window.TombolaGameLogic.positionsToGrid(card.positions);
  return card.grid || [];
}

function renderMyCards(game, drawnSet) {
  const container = qs('#my-cards');
  const myCards = Object.entries(game.cards || {}).filter(([, c]) => c.playerId === State.playerId);

  container.innerHTML = '';
  myCards.forEach(([, card]) => {
    const cardEl = document.createElement('div');
    cardEl.className = 'tombola-card';
    const grid = cardGrid(card);
    grid.forEach((row) => {
      row.forEach((value) => {
        const cell = document.createElement('div');
        if (value === null) {
          cell.className = 'cell empty';
        } else {
          cell.className = 'cell' + (drawnSet.has(value) ? ' marked' : '');
          cell.textContent = value;
        }
        cardEl.appendChild(cell);
      });
    });
    container.appendChild(cardEl);
  });
}

function handleNewDraw(game, drawnNumbers) {
  if (drawnNumbers.length <= State.lastDrawnCount) return;
  const newNumber = drawnNumbers[drawnNumbers.length - 1];
  if (State.voiceEnabled && window.TombolaVoice) {
    window.TombolaVoice.announceNumber(newNumber, game.config.tombolaType, { basePath: 'data' });
  }
}

function handleWinDiff(game) {
  const events = [];
  CATEGORIES.forEach((category) => {
    const prevIds = (State.previousWins[category] && State.previousWins[category].playerIds) || [];
    const newIds = ((game.wins || {})[category] && game.wins[category].playerIds) || [];
    newIds.forEach((pid) => {
      if (!prevIds.includes(pid)) events.push({ category, playerId: pid });
    });
  });

  events.forEach(({ category, playerId }) => {
    const player = game.players && game.players[playerId];
    const username = player ? player.username : 'Un giocatore';
    showWinToast(category, username);
    if (State.voiceEnabled && window.TombolaVoice) {
      window.TombolaVoice.announceWin(category, username);
    }
    if (category === 'tombola' && window.TombolaCelebration) {
      window.TombolaCelebration.celebrateWinner(username);
    }
  });

  State.previousWins = game.wins || {};

  // Rileva anche i NUOVI traguardi raggiunti dalle proprie cartelle, per inviare il claim.
  if (game.config.status === 'playing') {
    checkOwnCardsForClaims(game);
  }
}

function checkOwnCardsForClaims(game) {
  const extraction = game.extraction || {};
  const drawnSet = new Set(extraction.drawnNumbers || []);
  const currentNumber = extraction.currentNumber;
  const myCards = Object.entries(game.cards || {}).filter(([, c]) => c.playerId === State.playerId);

  myCards.forEach(([cardId, card]) => {
    const previous = State.achievedByCard[cardId] || {
      ambo: false,
      terno: false,
      quaterna: false,
      cinquina: false,
      tombola: false,
    };
    const evaluation = window.TombolaGameLogic.evaluateCard(
      { grid: cardGrid(card), numbers: card.numbers },
      drawnSet
    );
    const { newOnes, currentFlags } = window.TombolaGameLogic.detectNewAchievements(previous, evaluation);
    State.achievedByCard[cardId] = currentFlags;
    newOnes.forEach((category) => {
      State.backend.claimWin(State.gameId, category, State.playerId, currentNumber);
    });
  });
}

function showWinToast(category, username) {
  const container = qs('#win-toasts');
  const toast = document.createElement('div');
  toast.className = 'win-toast';
  toast.textContent =
    category === 'tombola'
      ? `🎉 TOMBOLA! Ha vinto ${username}!`
      : `${CATEGORY_LABELS[category]} per ${username}!`;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4500);
}

function stopAutoDraw() {
  if (State.autoDrawHandle) {
    clearInterval(State.autoDrawHandle);
    State.autoDrawHandle = null;
  }
}

function applyBoardMinimized() {
  const board = qs('#board');
  const btn = qs('#btn-toggle-board');
  board.hidden = State.boardMinimized;
  btn.textContent = State.boardMinimized ? 'Mostra tabellone' : 'Nascondi tabellone';
}

function initGame() {
  qs('#btn-toggle-board').addEventListener('click', () => {
    State.boardMinimized = !State.boardMinimized;
    localStorage.setItem('tombola:boardMinimized', State.boardMinimized ? '1' : '0');
    applyBoardMinimized();
  });

  qs('#btn-toggle-prizes').addEventListener('click', () => {
    State.prizesMinimized = !State.prizesMinimized;
    localStorage.setItem('tombola:prizesMinimized', State.prizesMinimized ? '1' : '0');
    applyPrizesMinimized();
  });

  qs('#btn-draw-number').addEventListener('click', async () => {
    await State.backend.drawNumber(State.gameId);
  });

  qs('#input-auto-draw').addEventListener('change', (e) => {
    stopAutoDraw();
    if (e.target.checked) {
      const interval = parseInt(qs('#input-auto-draw-interval').value, 10);
      State.autoDrawHandle = setInterval(async () => {
        const game = State.game;
        if (!game || ((game.extraction || {}).drawnNumbers || []).length >= 90) {
          stopAutoDraw();
          return;
        }
        await State.backend.drawNumber(State.gameId);
      }, interval);
    }
  });

  qs('#btn-end-game').addEventListener('click', async () => {
    stopAutoDraw();
    await State.backend.endGame(State.gameId);
  });

  qs('#btn-toggle-voice').addEventListener('click', (e) => {
    State.voiceEnabled = !State.voiceEnabled;
    e.target.textContent = `🔊 Voce: ${State.voiceEnabled ? 'on' : 'off'}`;
  });

  populateVoiceSelect();
  if (window.speechSynthesis) {
    // Chrome carica l'elenco voci in modo asincrono: al primo giro potrebbe
    // essere ancora vuoto, quindi ripopoliamo quando l'evento scatta.
    window.speechSynthesis.addEventListener('voiceschanged', populateVoiceSelect);
  }

  qs('#input-voice-select').addEventListener('change', (e) => {
    window.TombolaVoice.setPreferredVoiceURI(e.target.value);
  });

  qs('#btn-test-voice').addEventListener('click', () => {
    if (window.TombolaVoice) {
      window.TombolaVoice.speak('Quarantasette, morto che parla! Prova voce completata.', { rate: 1 });
    }
  });
}

// Popola il menu a tendina delle voci italiane disponibili nel browser, mettendo
// per prime quelle "di rete" (più naturali) e segnandole con una ⭐.
function populateVoiceSelect() {
  if (!window.TombolaVoice) return;
  const select = qs('#input-voice-select');
  if (!select) return;
  const voices = window.TombolaVoice.listItalianVoices();
  if (voices.length === 0) return; // niente ancora: si riprova a 'voiceschanged'
  const preferred = window.TombolaVoice.getPreferredVoiceURI();
  const options = ['<option value="">Automatica (usa gli annunci pre-registrati, se disponibili)</option>'].concat(
    voices.map(
      (v) =>
        `<option value="${escapeHtml(v.voiceURI)}">${escapeHtml(v.name)}${v.localService ? '' : ' ⭐'}</option>`
    )
  );
  select.innerHTML = options.join('');
  select.value = voices.some((v) => v.voiceURI === preferred) ? preferred : '';
}

// --- Fine partita -----------------------------------------------------------------

function renderFinished(game) {
  const pot = computePot(game);
  const container = qs('#final-results');
  const items = CATEGORIES.map((cat) => {
    const win = (game.wins || {})[cat];
    const pct = (game.config.prizePercentages && game.config.prizePercentages[cat]) || 0;
    const amount = (pot * pct) / 100;
    const names = win
      ? win.playerIds
          .map((pid) => ((game.players || {})[pid] ? game.players[pid].username : pid))
          .join(', ')
      : 'Nessun vincitore';
    return `<li><strong>${CATEGORY_LABELS[cat]}</strong> (€${amount.toFixed(2)}): ${escapeHtml(names)}</li>`;
  }).join('');
  container.innerHTML = `<ul>${items}</ul>`;
}

function initFinished() {
  qs('#btn-new-game').addEventListener('click', () => {
    stopAutoDraw();
    if (State.unsubscribe) State.unsubscribe();
    const url = new URL(location.href);
    url.searchParams.delete('game');
    history.replaceState(null, '', url.toString());
    Object.assign(State, {
      gameId: null,
      playerId: null,
      isMaster: false,
      unsubscribe: null,
      game: null,
      achievedByCard: {},
      previousWins: {},
      lastDrawnCount: 0,
      lastPhraseNumber: null,
      suspenseLevel: Infinity,
    });
    showView('home');
  });
}

// --- Utilità -----------------------------------------------------------------------

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// --- Bootstrap -----------------------------------------------------------------------

async function bootstrap() {
  State.backend = await resolveBackend();
  initMasterSetup();
  initJoin();
  initWaitingRoom();
  initGame();
  initFinished();
  showView('home');
  initHome(); // registra gli handler e, se presente, gestisce subito ?game= in URL
}

bootstrap();

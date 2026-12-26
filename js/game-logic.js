/**
 * Logica di gioco pura (nessuna dipendenza da DOM/rete), condivisa tra UI e test.
 * Esposta sia come CommonJS (per i test Node) sia come globale `TombolaGameLogic`
 * (per l'uso diretto nel browser via <script>).
 */
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  }
  root.TombolaGameLogic = mod;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Range numerico di ciascuna delle 9 colonne della cartella (standard tombola 1-90).
  const COLUMN_RANGES = [
    [1, 9],
    [10, 19],
    [20, 29],
    [30, 39],
    [40, 49],
    [50, 59],
    [60, 69],
    [70, 79],
    [80, 90],
  ];

  const ROWS = 3;
  const COLS = 9;
  const NUMBERS_PER_CARD = 15;
  const NUMBERS_PER_ROW = 5;

  /** Fisher-Yates shuffle, non muta l'array originale. */
  function shuffle(array) {
    const a = array.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /** Estrae `count` numeri distinti e ordinati crescenti dal range [min, max]. */
  function pickRandomNumbersInRange(min, max, count) {
    const pool = [];
    for (let n = min; n <= max; n++) pool.push(n);
    const picked = shuffle(pool).slice(0, count);
    picked.sort((a, b) => a - b);
    return picked;
  }

  /**
   * Genera una singola cartella standard 3x9 con 15 numeri (5 per riga).
   * Algoritmo:
   *  1. Determina quante celle avrà ciascuna colonna (1, 2 o 3), con somma totale 15:
   *     si parte da 1 per colonna (9 numeri) e si distribuiscono 6 "extra" a caso,
   *     al massimo 2 extra per colonna (quindi max 3 per colonna).
   *  2. Si assegnano le righe a ciascuna colonna con un algoritmo greedy che, colonna
   *     per colonna (dalle più "affollate" alle meno affollate), sceglie le righe con
   *     più capacità residua: questo garantisce che ogni riga finisca con esattamente
   *     5 numeri, senza mai andare in sovraccarico.
   *  3. Per ogni colonna si estraggono a caso i numeri dal relativo range e si
   *     assegnano in ordine crescente alle righe scelte (ordinate), rispettando la
   *     convenzione per cui in una colonna i numeri crescono dall'alto in basso.
   */
  function generateCard() {
    // Passo 1: quante celle per colonna.
    const columnCounts = new Array(COLS).fill(1); // somma = 9
    const extraSlots = [];
    for (let c = 0; c < COLS; c++) {
      extraSlots.push(c, c); // 2 slot extra per colonna (max totale per colonna = 1+2 = 3)
    }
    const chosenExtras = shuffle(extraSlots).slice(0, NUMBERS_PER_CARD - COLS); // 15-9=6
    for (const c of chosenExtras) columnCounts[c]++;

    // Passo 2: assegnazione righe per colonna, dalle colonne più "affollate" alle meno.
    const columnOrder = shuffle([...Array(COLS).keys()]).sort(
      (a, b) => columnCounts[b] - columnCounts[a]
    );
    const rowCapacity = [NUMBERS_PER_ROW, NUMBERS_PER_ROW, NUMBERS_PER_ROW];
    const rowsForColumn = new Array(COLS); // es. rowsForColumn[2] = [0,2]

    for (const col of columnOrder) {
      const k = columnCounts[col];
      // Ordina le righe per capacità residua decrescente (con mescolamento per i pareggi).
      const rowsSorted = shuffle([0, 1, 2]).sort(
        (a, b) => rowCapacity[b] - rowCapacity[a]
      );
      const chosenRows = rowsSorted.slice(0, k).sort((a, b) => a - b);
      rowsForColumn[col] = chosenRows;
      for (const r of chosenRows) rowCapacity[r]--;
    }

    // Passo 3: griglia finale e numeri assegnati.
    const grid = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
    const allNumbers = [];
    for (let col = 0; col < COLS; col++) {
      const rows = rowsForColumn[col];
      const [min, max] = COLUMN_RANGES[col];
      const numbers = pickRandomNumbersInRange(min, max, rows.length);
      rows.forEach((row, idx) => {
        grid[row][col] = numbers[idx];
        allNumbers.push(numbers[idx]);
      });
    }

    allNumbers.sort((a, b) => a - b);
    return { grid, numbers: allNumbers };
  }

  /** Genera `count` cartelle indipendenti per un giocatore. */
  function generateCards(count) {
    const cards = [];
    for (let i = 0; i < count; i++) cards.push(generateCard());
    return cards;
  }

  /**
   * Converte una griglia 3x9 (con `null` nelle celle vuote) in un array denso di
   * posizioni `{r, c, v}` — una per ogni numero presente, senza buchi/null.
   * Usato per il salvataggio: Firebase Realtime Database non conserva in modo
   * affidabile array con `null`/celle vuote (vengono eliminati silenziosamente,
   * "ricompattando" gli indici), quindi non si deve mai scrivere `grid` così com'è.
   */
  function gridToPositions(grid) {
    const positions = [];
    for (let r = 0; r < grid.length; r++) {
      for (let c = 0; c < grid[r].length; c++) {
        const v = grid[r][c];
        if (v !== null) positions.push({ r, c, v });
      }
    }
    return positions;
  }

  /** Operazione inversa di `gridToPositions`: ricostruisce la griglia 3x9 con `null`
   * nelle celle vuote, da usare solo lato client per la visualizzazione (mai per il
   * salvataggio remoto). */
  function positionsToGrid(positions) {
    const grid = Array.from({ length: ROWS }, () => new Array(COLS).fill(null));
    (positions || []).forEach(({ r, c, v }) => {
      grid[r][c] = v;
    });
    return grid;
  }

  /** Valida che una cartella rispetti le regole standard (usata nei test). */
  function isValidCard(card) {
    const { grid, numbers } = card;
    if (grid.length !== ROWS) return false;
    if (numbers.length !== NUMBERS_PER_CARD) return false;
    if (new Set(numbers).size !== NUMBERS_PER_CARD) return false; // nessun duplicato

    for (let r = 0; r < ROWS; r++) {
      if (grid[r].length !== COLS) return false;
      const filled = grid[r].filter((v) => v !== null);
      if (filled.length !== NUMBERS_PER_ROW) return false;
    }

    for (let c = 0; c < COLS; c++) {
      const [min, max] = COLUMN_RANGES[c];
      let countInColumn = 0;
      let prev = -Infinity;
      for (let r = 0; r < ROWS; r++) {
        const v = grid[r][c];
        if (v === null) continue;
        countInColumn++;
        if (v < min || v > max) return false;
        if (v <= prev) return false; // deve crescere dall'alto in basso
        prev = v;
      }
      if (countInColumn < 1 || countInColumn > 3) return false;
    }
    return true;
  }

  // --- Riconoscimento vincite -------------------------------------------------

  const WIN_CATEGORIES = ['ambo', 'terno', 'quaterna', 'cinquina', 'tombola'];
  const CATEGORY_BY_ROW_COUNT = { 2: 'ambo', 3: 'terno', 4: 'quaterna', 5: 'cinquina' };

  /**
   * Calcola, per una cartella e un insieme di numeri estratti, il miglior risultato
   * raggiunto per ciascuna riga e per l'intera cartella.
   * Ritorna: {
   *   rows: [{ matched, achieved }, ...] (uno per riga, achieved es. 'terno'|null),
   *   bestRowCategory: la migliore categoria di riga raggiunta sull'intera cartella (o null),
   *   tombola: true/false (tutti i 15 numeri estratti)
   * }
   */
  function evaluateCard(card, drawnNumbersSet) {
    const rows = card.grid.map((rowCells) => {
      const rowNumbers = rowCells.filter((v) => v !== null);
      const matched = rowNumbers.filter((n) => drawnNumbersSet.has(n)).length;
      const achieved = CATEGORY_BY_ROW_COUNT[matched] || null;
      return { matched, achieved };
    });

    let bestRowCategory = null;
    let bestRank = -1;
    rows.forEach((r) => {
      if (r.achieved) {
        const rank = WIN_CATEGORIES.indexOf(r.achieved);
        if (rank > bestRank) {
          bestRank = rank;
          bestRowCategory = r.achieved;
        }
      }
    });

    const totalMatched = card.numbers.filter((n) => drawnNumbersSet.has(n)).length;
    const tombola = totalMatched === NUMBERS_PER_CARD;

    return { rows, bestRowCategory, tombola };
  }

  /**
   * Dato lo stato "precedente" delle categorie già raggiunte da una cartella
   * (es. { ambo:true, terno:false, ... }) e la valutazione corrente, ritorna la
   * lista di NUOVE categorie appena raggiunte (utile per decidere cosa comunicare/
   * rivendicare una sola volta).
   */
  function detectNewAchievements(previousAchieved, evaluation) {
    const newOnes = [];
    const currentFlags = {
      ambo: false,
      terno: false,
      quaterna: false,
      cinquina: false,
      tombola: evaluation.tombola,
    };
    if (evaluation.bestRowCategory) {
      const bestRank = WIN_CATEGORIES.indexOf(evaluation.bestRowCategory);
      for (let i = 0; i <= bestRank && i < 4; i++) {
        currentFlags[WIN_CATEGORIES[i]] = true;
      }
    }
    for (const cat of WIN_CATEGORIES) {
      if (currentFlags[cat] && !previousAchieved[cat]) {
        newOnes.push(cat);
      }
    }
    return { newOnes, currentFlags };
  }

  return {
    COLUMN_RANGES,
    ROWS,
    COLS,
    NUMBERS_PER_CARD,
    NUMBERS_PER_ROW,
    WIN_CATEGORIES,
    generateCard,
    generateCards,
    gridToPositions,
    positionsToGrid,
    isValidCard,
    evaluateCard,
    detectNewAchievements,
    shuffle,
  };
});

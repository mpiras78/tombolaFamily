/**
 * Test automatici per la logica di gioco (generazione cartelle e riconoscimento
 * vincite). Eseguire con: `node --test tests/game-logic.test.js`
 * (richiede Node.js >= 18, non necessita di dipendenze esterne).
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateCard,
  generateCards,
  isValidCard,
  evaluateCard,
  detectNewAchievements,
  gridToPositions,
  positionsToGrid,
  COLUMN_RANGES,
} = require('../js/game-logic.js');

test('generateCard produce una cartella valida (15 numeri, 5 per riga, colonne corrette)', () => {
  for (let i = 0; i < 200; i++) {
    const card = generateCard();
    assert.equal(isValidCard(card), true, `cartella non valida al tentativo ${i}: ${JSON.stringify(card)}`);
  }
});

test('generateCard rispetta i range di colonna standard', () => {
  const card = generateCard();
  for (let c = 0; c < 9; c++) {
    const [min, max] = COLUMN_RANGES[c];
    for (let r = 0; r < 3; r++) {
      const v = card.grid[r][c];
      if (v !== null) {
        assert.ok(v >= min && v <= max, `numero ${v} fuori range colonna ${c} (${min}-${max})`);
      }
    }
  }
});

test('gridToPositions/positionsToGrid: round-trip senza perdita di dati (anti-pattern Firebase)', () => {
  // Il salvataggio su Firebase Realtime Database non conserva in modo affidabile
  // array con celle `null`: per questo le cartelle si salvano come `positions`
  // (array denso, senza buchi) invece di `grid`. Questo test verifica che la
  // conversione avanti/indietro ricostruisca esattamente la griglia originale.
  for (let i = 0; i < 50; i++) {
    const card = generateCard();
    const positions = gridToPositions(card.grid);
    // Nessun buco: una posizione per ciascuno dei 15 numeri, nessun valore null.
    assert.equal(positions.length, 15);
    assert.ok(positions.every((p) => p.v !== null && Number.isInteger(p.r) && Number.isInteger(p.c)));
    const rebuilt = positionsToGrid(positions);
    assert.deepEqual(rebuilt, card.grid, `griglia ricostruita diversa dall'originale al tentativo ${i}`);
  }
});

test('generateCards genera il numero richiesto di cartelle, tutte valide e indipendenti', () => {
  const cards = generateCards(5);
  assert.equal(cards.length, 5);
  cards.forEach((card) => assert.equal(isValidCard(card), true));
});

test('evaluateCard riconosce ambo/terno/quaterna/cinquina su una riga', () => {
  const card = generateCard();
  const rowNumbers = card.grid[0].filter((v) => v !== null); // 5 numeri della prima riga

  const noneDrawn = new Set();
  assert.equal(evaluateCard(card, noneDrawn).bestRowCategory, null);

  const twoDrawn = new Set(rowNumbers.slice(0, 2));
  assert.equal(evaluateCard(card, twoDrawn).bestRowCategory, 'ambo');

  const threeDrawn = new Set(rowNumbers.slice(0, 3));
  assert.equal(evaluateCard(card, threeDrawn).bestRowCategory, 'terno');

  const fourDrawn = new Set(rowNumbers.slice(0, 4));
  assert.equal(evaluateCard(card, fourDrawn).bestRowCategory, 'quaterna');

  const fiveDrawn = new Set(rowNumbers);
  assert.equal(evaluateCard(card, fiveDrawn).bestRowCategory, 'cinquina');
});

test('evaluateCard riconosce la tombola quando tutti i 15 numeri sono estratti', () => {
  const card = generateCard();
  const allDrawn = new Set(card.numbers);
  const result = evaluateCard(card, allDrawn);
  assert.equal(result.tombola, true);
});

test('evaluateCard non segnala tombola se manca anche un solo numero', () => {
  const card = generateCard();
  const almostAllDrawn = new Set(card.numbers.slice(0, card.numbers.length - 1));
  const result = evaluateCard(card, almostAllDrawn);
  assert.equal(result.tombola, false);
});

test('detectNewAchievements segnala solo le categorie nuove rispetto allo stato precedente', () => {
  const card = generateCard();
  const rowNumbers = card.grid[0].filter((v) => v !== null);

  const previousAchieved = { ambo: false, terno: false, quaterna: false, cinquina: false, tombola: false };
  const evalAmbo = evaluateCard(card, new Set(rowNumbers.slice(0, 2)));
  const stepAmbo = detectNewAchievements(previousAchieved, evalAmbo);
  assert.deepEqual(stepAmbo.newOnes, ['ambo']);

  const evalTerno = evaluateCard(card, new Set(rowNumbers.slice(0, 3)));
  const stepTerno = detectNewAchievements(stepAmbo.currentFlags, evalTerno);
  assert.deepEqual(stepTerno.newOnes, ['terno']);

  // Richiamando di nuovo con lo stesso stato non deve rilevare nulla di nuovo.
  const stepTernoAgain = detectNewAchievements(stepTerno.currentFlags, evalTerno);
  assert.deepEqual(stepTernoAgain.newOnes, []);
});

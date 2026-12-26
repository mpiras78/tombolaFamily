#!/usr/bin/env node
/**
 * Genera tutte le icone del sito (favicon.ico, PNG per manifest/apple-touch-icon)
 * a partire dal sorgente vettoriale assets/icon.svg.
 *
 * Perché serve uno script a parte invece di committare direttamente i PNG/ICO?
 * Questo ambiente di sviluppo può creare solo file di testo (l'SVG è testo XML),
 * non file binari come PNG/ICO: la rasterizzazione va quindi fatta localmente,
 * da chi ha Node.js installato (tu), con questo script. Va eseguito una sola
 * volta (o ogni volta che modifichi assets/icon.svg).
 *
 * Requisiti:
 *   npm install
 *
 * Uso (dalla cartella "tombola"):
 *   node scripts/generate-icons.mjs
 *
 * Genera:
 *   favicon.ico                (16, 32, 48 px — icona "classica" nella barra del browser)
 *   assets/icons/icon-180.png  (apple-touch-icon, usata anche da molte "Aggiungi a schermata Home")
 *   assets/icons/icon-192.png  (manifest PWA, Android/Chrome)
 *   assets/icons/icon-512.png  (manifest PWA, splash screen / icona ad alta risoluzione)
 *
 * Questi sono gli stessi file referenziati da index.html e manifest.webmanifest:
 * una volta generati, "Crea collegamento" / "Installa app" dal browser mostrerà
 * l'icona della tombola sia sul desktop sia nella schermata Home del telefono.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SVG_PATH = path.join(ROOT, 'assets', 'icon.svg');
const ICONS_DIR = path.join(ROOT, 'assets', 'icons');

async function loadDeps() {
  try {
    const sharp = (await import('sharp')).default;
    const pngToIco = (await import('png-to-ico')).default;
    return { sharp, pngToIco };
  } catch (err) {
    console.error(
      "Mancano le dipendenze necessarie. Installale con:\n\n    npm install\n\n" +
        '(richiede le dipendenze "sharp" e "png-to-ico" elencate in package.json)\n'
    );
    throw err;
  }
}

async function renderPng(sharp, size, outPath) {
  await sharp(SVG_PATH, { density: 384 })
    .resize(size, size)
    .png()
    .toFile(outPath);
  console.log(`generato: ${path.relative(ROOT, outPath)} (${size}x${size})`);
}

async function main() {
  const { sharp, pngToIco } = await loadDeps();
  await mkdir(ICONS_DIR, { recursive: true });

  const sizes = {
    180: path.join(ICONS_DIR, 'icon-180.png'),
    192: path.join(ICONS_DIR, 'icon-192.png'),
    512: path.join(ICONS_DIR, 'icon-512.png'),
  };
  for (const [size, outPath] of Object.entries(sizes)) {
    await renderPng(sharp, Number(size), outPath);
  }

  // favicon.ico "classico": multi-risoluzione 16/32/48, generato da PNG temporanei.
  const icoSizes = [16, 32, 48];
  const icoBuffers = await Promise.all(
    icoSizes.map((size) => sharp(SVG_PATH, { density: 384 }).resize(size, size).png().toBuffer())
  );
  const icoBuffer = await pngToIco(icoBuffers);
  const icoPath = path.join(ROOT, 'favicon.ico');
  await (await import('node:fs/promises')).writeFile(icoPath, icoBuffer);
  console.log(`generato: ${path.relative(ROOT, icoPath)} (16/32/48 px)`);

  console.log('\nFatto! Ricarica la pagina (con hard refresh, es. Ctrl+F5) per vedere le nuove icone.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

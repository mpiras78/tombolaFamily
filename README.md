# Tombola in Famiglia 🎉

Web app per giocare a tombola in famiglia: un "master" crea la partita e la condivide
(link, QR code o WhatsApp); i giocatori entrano dal proprio telefono, scelgono username e
numero di cartelle (acquistate fisicamente, non in-app); il master estrae i numeri, che
vengono annunciati a voce (stile romanesco o smorfia napoletana a seconda del tipo di
tombola scelto) e marcati automaticamente sulle cartelle; ambo/terno/quaterna/cinquina/
tombola vengono riconosciuti in automatico, con tanto di festa finale animata per chi fa
tombola.

Nessun backend custom da scrivere o mantenere: è una pagina web statica (HTML/CSS/JS
"vanilla") che si sincronizza tra i dispositivi tramite **Firebase Realtime Database**
(gratuito, nessun server proprio da gestire).

## Struttura del progetto

```
tombola/
  index.html              pagina unica (le "schermate" sono sezioni mostrate/nascoste da app.js)
  css/style.css
  js/
    app.js                orchestratore: routing, stato, collegamento sync/voce/celebrazione
    game-logic.js          generazione cartelle e riconoscimento vincite (logica pura, testata)
    firebase-config.js     configurazione del TUO progetto Firebase (da compilare, vedi sotto)
    firebase-sync.js       sincronizzazione reale via Firebase Realtime Database
    mock-sync.js            sincronizzazione "demo" locale via localStorage (nessuna rete)
    voice.js                annuncio vocale dei numeri: riproduce i clip audio pre-registrati
                             in audio/ se presenti, altrimenti ripiega sulla sintesi vocale del
                             browser (Web Speech API); gestisce anche le battute
    celebration.js          animazione di festeggiamento quando qualcuno fa tombola
  data/
    smorfia-napoletana.json  significati tradizionali della smorfia napoletana (1-90)
    battute-romana.json      battute in stile romanesco
    battute-napoletana.json  battute in stile napoletano
  audio/                    clip mp3 pre-registrati (opzionali, generati con lo script sotto):
    romana/numero-1.mp3 ... numero-90.mp3, battuta-1.mp3 ... battuta-N.mp3
    napoletana/numero-1.mp3 ... numero-90.mp3, battuta-1.mp3 ... battuta-N.mp3
  assets/
    icon.svg                 icona del sito, sorgente vettoriale (committata, usata subito come favicon)
    icons/icon-180/192/512.png  PNG generati da icon.svg per apple-touch-icon/manifest (vedi sotto)
  manifest.webmanifest       web app manifest (nome, colori, icone) per "Installa app"/"Crea collegamento"
  scripts/
    generate-voice-clips.py  genera i clip in audio/ con voci neurali gratuite (Microsoft Edge,
                              via la libreria Python "edge-tts"); vedi istruzioni nel file stesso
    generate-icons.mjs       genera favicon.ico + assets/icons/*.png da assets/icon.svg
  tests/
    game-logic.test.js      test automatici (Node.js built-in test runner)
  firebase-database-rules.json  regole di sicurezza di esempio per il Realtime Database
```

### Generare favicon.ico e le icone PNG (una tantum)

`assets/icon.svg` è già collegato in `index.html` e funziona subito come favicon nei
browser moderni. Per generare anche `favicon.ico` e i PNG usati da
`manifest.webmanifest`/apple-touch-icon (serve per avere l'icona della tombola quando fai
"Crea collegamento sul desktop" o "Installa app"/"Aggiungi a schermata Home"):

```
npm install
npm run icons
```

Rigeneralo ogni volta che modifichi `assets/icon.svg`.


## Come giocare (modalità demo, senza configurare nulla)

> **Importante:** apri la pagina tramite un server HTTP locale (es. `npx serve .` dentro
> `tombola/`, oppure l'estensione "Live Server" di VS Code), non con doppio click sul
> file (`file://...`): il browser blocca le richieste `fetch()` usate per caricare i
> dati della smorfia/battute quando la pagina è aperta da file locale.

Aprendo `index.html` senza aver configurato Firebase, l'app passa automaticamente in
**modalità demo locale** (banner informativo in alto): la sincronizzazione avviene via
`localStorage` e funziona solo tra schede/finestre dello stesso browser sullo stesso
dispositivo (utile per provare rapidamente il flusso di gioco, non per giocare davvero su
più telefoni). Per forzarla esplicitamente: apri la pagina con `?backend=mock` in coda
all'URL.

## Configurare Firebase per giocare su più dispositivi

1. Vai su <https://console.firebase.google.com> e crea un progetto gratuito (piano
   "Spark", nessuna carta di credito richiesta).
2. Nel menu laterale apri **Realtime Database** → **Crea database** (scegli una
   posizione europea se disponibile) → avvialo in modalità test, poi sostituisci le
   regole con il contenuto di [`firebase-database-rules.json`](./firebase-database-rules.json)
   (permissive ma circoscritte al path `/games/$gameId`: adeguate per un gioco casalingo
   senza dati sensibili, non per un'app con utenti reali/dati privati).
3. In **Project settings** (icona ingranaggio) → **Your apps** → **Web app** (icona
   `</>`), registra una nuova app e copia l'oggetto di configurazione mostrato
   (`apiKey`, `authDomain`, `databaseURL`, ecc.).
4. Incolla quei valori in [`js/firebase-config.js`](./js/firebase-config.js), sostituendo
   i placeholder `INSERISCI_...`.
5. Ricarica la pagina: se la configurazione è valida, il banner di modalità demo sparisce
   e la sincronizzazione avviene tramite Firebase.

**Nota sulla rete:** il browser deve poter raggiungere i domini Google
(`*.firebaseio.com`, `*.googleapis.com`, `*.gstatic.com`). Su una rete aziendale
fortemente filtrata questo potrebbe essere bloccato: verifica aprendo
`https://console.firebase.google.com` dal dispositivo/rete che userai per giocare prima di
affidarti a Firebase il giorno della partita.

## Pubblicazione su GitHub Pages

Questo progetto vive come sottocartella `tombola/` di un repository più grande. Per
pubblicarlo su GitHub Pages hai due strade:

- **Repository dedicato**: crea un nuovo repository GitHub contenente solo il contenuto
  di questa cartella (root del repo = contenuto di `tombola/`), poi in
  *Settings → Pages* scegli il branch da pubblicare (es. `main`, cartella `/`).
- **Sottocartella nel monorepo**: usa una GitHub Action che pubblica solo `tombola/` su
  un branch `gh-pages` (ad es. con `peaceiris/actions-gh-pages`, impostando
  `publish_dir: tombola`), poi abilita Pages sul branch `gh-pages`.

In entrambi i casi, dato che è un sito statico puro, non serve alcun passo di build.

## Test automatici

La logica di generazione cartelle e riconoscimento vincite (`js/game-logic.js`) è
coperta da test automatici che non richiedono dipendenze esterne:

```
node --test tests/game-logic.test.js
```

(richiede Node.js 18 o superiore). Il resto dell'app (schermate, voce, sincronizzazione
multi-dispositivo) va invece collaudato manualmente, aprendo più schede/dispositivi.

## Checklist di collaudo manuale multi-dispositivo

La maggior parte dell'esperienza (voce, animazioni, flusso a più telefoni) non è
automatizzabile: usa questa checklist su almeno 2-3 dispositivi/browser reali prima di
giocare sul serio.

**Setup e join**
- [ ] Il master crea la partita, sceglie tipo tombola (romana/napoletana), prezzo
      cartella e percentuali premio; la somma delle percentuali deve dare 100% (verifica
      il messaggio di errore se non torna).
- [ ] Da un secondo dispositivo, apri il link condiviso (o scansiona il QR, o usa il
      pulsante WhatsApp) e verifica di arrivare direttamente alla schermata di join con
      l'ID partita corretto precompilato.
- [ ] Inserisci username e numero di cartelle: verifica che compaiano nella sala d'attesa
      di **tutti** i dispositivi connessi, con il numero di cartelle corretto.
- [ ] Chiudi e riapri la pagina sullo stesso dispositivo/browser: verifica che il
      giocatore venga riconosciuto come lo stesso (non ne crei uno duplicato).
- [ ] Il master modifica le percentuali premio dalla sala d'attesa: verifica che
      l'importo totale e la ripartizione si aggiornino su tutti i dispositivi.
- [ ] Un giocatore cambia il numero di cartelle dalla sala d'attesa prima di premere
      "pronto": verifica che il totale incassato si aggiorni di conseguenza.
- [ ] Tutti i giocatori premono "pronto"; solo il master vede il pulsante "Avvia la
      partita" ed è l'unico abilitato a premerlo.

**Partita**
- [ ] Il master estrae un numero manualmente: compare su tutti i dispositivi nello
      stesso istante (o quasi), con annuncio vocale solo sul dispositivo del master.
- [ ] I numeri estratti si marcano automaticamente sulle cartelle di ogni giocatore senza
      bisogno di toccare nulla.
- [ ] Attiva la voce anche su un dispositivo giocatore col pulsante dedicato: verifica che
      non vada in conflitto con l'annuncio del master (nessun doppio parlato fastidioso,
      oppure accettalo come scelta consapevole).
- [ ] Attiva l'estrazione automatica con un intervallo breve (es. 5s) e verifica che
      prosegua da sola finché il master non la ferma o i numeri finiscono.
- [ ] Fai in modo che un giocatore completi ambo/terno/quaterna/cinquina: verifica che il
      messaggio di vincita compaia su **tutti** i dispositivi, con il nome corretto.
- [ ] Fai in modo che due giocatori completino la stessa categoria sullo stesso numero
      estratto: verifica che vengano premiati entrambi a pari merito.
- [ ] Fai tombola: verifica che parta l'animazione di festeggiamento su tutti i
      dispositivi con il nome del vincitore.
- [ ] Il master termina la partita (o si arriva a tombola): verifica che tutti vedano la
      schermata di riepilogo finale con gli importi corretti per categoria/vincitore.

**Casi limite**
- [ ] Un giocatore chiude il browser a metà partita e lo riapre: riesce a rientrare nella
      stessa partita con le sue cartelle intatte.
- [ ] Prova su una rete mobile/dati e su Wi-Fi diversi per i vari dispositivi, per
      verificare che Firebase sia raggiungibile da tutte le reti che userete.
- [ ] Prova su almeno un iPhone/Safari e un Android/Chrome, dato che il supporto della
      Web Speech API varia tra browser (su alcuni Safari potrebbe non avere voci italiane
      installate di default).

## Pubblicazione su GitHub Pages — passi concreti

Se scegli la strada "repository dedicato" (la più semplice):

1. Crea un nuovo repository vuoto su GitHub (es. `tombola-famiglia`).
2. Dalla cartella `tombola/` di questo monorepo, copia tutti i file nella cartella del
   nuovo repository (mantenendo la stessa struttura: `index.html` nella root).
3. `git init` (se serve) → `git add .` → `git commit -m "Prima versione tombola"` →
   `git remote add origin <url-del-nuovo-repo>` → `git push -u origin main`.
4. Su GitHub, vai in *Settings → Pages*, in "Source" scegli il branch `main` e la
   cartella `/ (root)`, salva.
5. Dopo qualche minuto la app sarà raggiungibile su
   `https://<tuo-utente>.github.io/tombola-famiglia/`.

Se invece preferisci restare nel monorepo attuale (`ct-poc`), serve una GitHub Action che
pubblichi solo la sottocartella `tombola/` su un branch `gh-pages` dedicato (ad es. con
l'action `peaceiris/actions-gh-pages`, impostando `publish_dir: tombola`), per non
mescolare gli altri progetti del repo nel sito pubblicato. Questo passo non è stato
automatizzato in questa sessione: va impostato tu (o richiedimelo in una sessione dove
l'esecuzione di comandi/git non sia bloccata).

## Limiti noti e scelte di design

- **Un solo "banditore"**: di default solo il dispositivo del master annuncia i numeri ad
  alta voce (evita che tutti i telefoni parlino insieme); gli altri giocatori possono
  attivare la propria voce dal pulsante nella schermata di gioco.
- **Voce**: se nella cartella `audio/` sono presenti i clip pre-registrati (generati con
  `scripts/generate-voice-clips.py`, voci neurali gratuite di Microsoft Edge), vengono
  usati quelli — stessa qualità su ogni dispositivo/browser. In assenza dei clip (o se un
  file manca), si ripiega automaticamente sulla sintesi vocale del browser (Web Speech
  API); è possibile scegliere tra le voci italiane disponibili dal menu a tendina nella
  schermata di gioco. I testi sono comunque in stile romanesco o smorfia napoletana a
  seconda del tipo di tombola scelto. Gli annunci di vincita (ambo, terno, ecc., che
  contengono il nome del giocatore) usano sempre la sintesi vocale del browser, perché
  non possono essere pre-registrati in anticipo.
- **Il master guida l'estrazione**: tramite un pulsante manuale o un'estrazione
  automatica a intervallo configurabile; se il master chiude il browser durante la
  partita, l'estrazione si ferma (nessun backend che la sostituisca).
- **Celebrazione vincitore**: animazione "coriandoli" a schermo intero generata via
  Canvas/CSS (codice originale), non una GIF scaricata da internet.
- **Nessuna autenticazione**: l'identità del giocatore è un id locale salvato nel browser;
  chiunque conosca il codice/link della partita può leggerne e scriverne i dati (adeguato
  per un gioco casalingo, non per dati sensibili).

/**
 * Modulo voce: annuncia i numeri estratti tramite Web Speech API del browser,
 * con testi in stile romanesco o smorfia napoletana a seconda del tipo di tombola,
 * e battute occasionali. Pensato per essere attivo di default solo sul dispositivo
 * del master (un solo "banditore"), ma utilizzabile da chiunque lo attivi.
 */
(function (root) {
  'use strict';

  const JOKE_PROBABILITY = 0.18; // ~1 ogni 5-6 numeri estratti
  let smorfiaData = null;
  let jokesByType = { romana: [], napoletana: [] };
  let dataLoadPromise = null;
  let recentJokes = []; // evita di ripetere subito la stessa battuta

  function loadData(basePath) {
    if (dataLoadPromise) return dataLoadPromise;
    const base = basePath || 'data';
    dataLoadPromise = Promise.all([
      fetch(`${base}/smorfia-napoletana.json`).then((r) => r.json()),
      fetch(`${base}/battute-romana.json`).then((r) => r.json()),
      fetch(`${base}/battute-napoletana.json`).then((r) => r.json()),
    ]).then(([smorfia, battuteRomana, battuteNapoletana]) => {
      smorfiaData = smorfia;
      jokesByType = { romana: battuteRomana, napoletana: battuteNapoletana };
    });
    return dataLoadPromise;
  }

  const VOICE_PREF_KEY = 'tombola:voiceURI';

  /**
   * Elenca le voci italiane disponibili nel browser, ordinate mettendo per prime
   * quelle "di rete" (localService: false, tipicamente le voci Google/Microsoft
   * Online), che suonano molto più naturali delle voci di sistema offline
   * (es. eSpeak su Windows/Linux, spesso l'unica opzione di default).
   */
  function listItalianVoices() {
    const voices = root.speechSynthesis ? root.speechSynthesis.getVoices() : [];
    return voices
      .filter((v) => v.lang && v.lang.toLowerCase().startsWith('it'))
      .sort((a, b) => Number(a.localService) - Number(b.localService));
  }

  function getPreferredVoiceURI() {
    try {
      return localStorage.getItem(VOICE_PREF_KEY) || '';
    } catch (err) {
      return '';
    }
  }

  function setPreferredVoiceURI(voiceURI) {
    try {
      if (voiceURI) localStorage.setItem(VOICE_PREF_KEY, voiceURI);
      else localStorage.removeItem(VOICE_PREF_KEY);
    } catch (err) {
      /* storage non disponibile: ignora */
    }
  }

  function pickVoice() {
    const voices = root.speechSynthesis ? root.speechSynthesis.getVoices() : [];
    const preferredURI = getPreferredVoiceURI();
    if (preferredURI) {
      const preferred = voices.find((v) => v.voiceURI === preferredURI);
      if (preferred) return preferred;
    }
    // Nessuna preferenza salvata (o voce non più disponibile): sceglie la migliore
    // voce italiana disponibile secondo l'euristica di listItalianVoices().
    return listItalianVoices()[0] || null;
  }

  /**
   * Riproduce un clip audio pre-registrato (vedi scripts/generate-voice-clips.py).
   * Risolve a fine riproduzione; rifiuta se il file manca o la riproduzione fallisce
   * (es. path 404, formato non supportato, autoplay bloccato), così il chiamante può
   * ripiegare sulla sintesi vocale del browser.
   */
  function playClip(path) {
    return new Promise((resolve, reject) => {
      const audio = new Audio(path);
      audio.preload = 'auto';
      let settled = false;
      const settle = (ok) => {
        if (settled) return;
        settled = true;
        ok ? resolve() : reject(new Error(`Impossibile riprodurre il clip audio: ${path}`));
      };
      audio.addEventListener('ended', () => settle(true));
      audio.addEventListener('error', () => settle(false));
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => settle(false));
      }
    });
  }

  function speak(text, { rate = 1, pitch = 1 } = {}) {
    if (!root.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      console.warn('[voice] Web Speech API non disponibile su questo browser.');
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'it-IT';
      utter.rate = rate;
      utter.pitch = pitch;
      const voice = pickVoice();
      if (voice) utter.voice = voice;
      utter.onend = () => resolve();
      utter.onerror = () => resolve();
      root.speechSynthesis.speak(utter);
    });
  }

  function phraseForNumber(number, tombolaType) {
    if (tombolaType === 'napoletana' && smorfiaData && smorfiaData[String(number)]) {
      return `${number}! ${smorfiaData[String(number)]}`;
    }
    // Tombola romana: solo il numero, con un tocco romanesco.
    return `Numero ${number}!`;
  }

  function maybeJoke(tombolaType) {
    const jokes = jokesByType[tombolaType] || [];
    if (jokes.length === 0) return null;
    if (Math.random() > JOKE_PROBABILITY) return null;

    const available = jokes.filter((j) => !recentJokes.includes(j));
    const pool = available.length > 0 ? available : jokes;
    const joke = pool[Math.floor(Math.random() * pool.length)];

    recentJokes.push(joke);
    if (recentJokes.length > Math.min(3, jokes.length - 1)) recentJokes.shift();
    return joke;
  }

  /**
   * Annuncia un numero estratto: dice il numero (+ significato se smorfia
   * napoletana) e, ogni tanto, aggiunge una battuta scherzosa.
   * Se è stata scelta esplicitamente una voce dal menu "Voce da usare" (vedi
   * setPreferredVoiceURI), ha sempre la precedenza ed è usata via
   * speechSynthesis — altrimenti (opzione "Automatica"), se
   * options.audioBasePath (default 'audio') contiene i clip pre-registrati
   * generati da scripts/generate-voice-clips.py, li riproduce invece (voce
   * migliore e identica su ogni dispositivo); se un clip manca o la
   * riproduzione fallisce, ripiega in modo trasparente su speechSynthesis.
   * Ritorna una Promise che si risolve a fine lettura.
   */
  async function announceNumber(number, tombolaType, options = {}) {
    await loadData(options.basePath);
    const audioBase = options.audioBasePath || 'audio';
    const phrase = phraseForNumber(number, tombolaType);
    const useBrowserVoice = !!getPreferredVoiceURI();

    if (useBrowserVoice) {
      await speak(phrase, { rate: options.rate });
    } else {
      try {
        await playClip(`${audioBase}/${tombolaType}/numero-${number}.mp3`);
      } catch (err) {
        await speak(phrase, { rate: options.rate });
      }
    }

    const joke = maybeJoke(tombolaType);
    if (joke) {
      if (useBrowserVoice) {
        await speak(joke, { rate: options.rate });
      } else {
        const jokeIndex = (jokesByType[tombolaType] || []).indexOf(joke);
        try {
          if (jokeIndex < 0) throw new Error('battuta non trovata nell\'elenco caricato');
          await playClip(`${audioBase}/${tombolaType}/battuta-${jokeIndex + 1}.mp3`);
        } catch (err) {
          await speak(joke, { rate: options.rate });
        }
      }
    }
    return { phrase, joke };
  }

  /**
   * Restituisce la frase testuale associata a un numero (stessa logica usata per
   * la voce) senza pronunciarla: utile per mostrarla a schermo (es. solo al master).
   */
  async function getPhrase(number, tombolaType, basePath) {
    await loadData(basePath);
    return phraseForNumber(number, tombolaType);
  }

  function announceWin(category, username) {
    const labels = {
      ambo: 'Ambo',
      terno: 'Terno',
      quaterna: 'Quaterna',
      cinquina: 'Cinquina',
      tombola: 'TOMBOLA',
    };
    const label = labels[category] || category;
    const text =
      category === 'tombola'
        ? `Tombola! Ha vinto ${username}! Complimenti!`
        : `${label} per ${username}!`;
    return speak(text, { rate: category === 'tombola' ? 0.95 : 1.05, pitch: 1.1 });
  }

  function isSupported() {
    return typeof root.speechSynthesis !== 'undefined';
  }

  root.TombolaVoice = {
    loadData,
    announceNumber,
    announceWin,
    getPhrase,
    speak,
    isSupported,
    listItalianVoices,
    getPreferredVoiceURI,
    setPreferredVoiceURI,
  };
})(typeof window !== 'undefined' ? window : globalThis);

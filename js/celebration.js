/**
 * Celebrazione vincitore: overlay animato "coriandoli" a schermo intero + testo
 * TOMBOLA!, mostrato quando un giocatore completa la cartella.
 *
 * Nota implementativa: il piano originale prevedeva una GIF animata bundlata nel
 * progetto. Gli strumenti disponibili per questa implementazione possono creare solo
 * file di testo (non file binari come una vera GIF), e scaricare una GIF esistente da
 * internet avrebbe posto rischi di copyright. Questa animazione canvas/CSS, generata
 * interamente da codice originale, è l'equivalente funzionale: un'animazione a
 * schermo intero che annuncia il vincitore, senza asset esterni né problemi di
 * licenza.
 */
(function (root) {
  'use strict';

  const COLORS = ['#ffcc00', '#ff5e5e', '#4fd1c5', '#7f9cf5', '#f687b3', '#68d391'];

  let audioCtx = null;
  function getAudioContext() {
    const Ctor = root.AudioContext || root.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playTone(ctx, freq, startTime, duration, type, peakGain) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  /**
   * Piccola fanfara "di trombe" sintetizzata via Web Audio API (nessun file audio
   * esterno: niente asset da scaricare/bundlare, niente rischi di copyright),
   * suonata insieme ai coriandoli quando qualcuno fa tombola. Ogni nota è formata da
   * due oscillatori leggermente "detuned" per dare un timbro più pieno, da ottoni.
   */
  function playFanfare() {
    try {
      const ctx = getAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime + 0.05;
      const notes = [
        { freq: 523.25, start: 0, dur: 0.16 }, // Do5
        { freq: 523.25, start: 0.2, dur: 0.16 }, // Do5
        { freq: 523.25, start: 0.4, dur: 0.16 }, // Do5
        { freq: 659.25, start: 0.62, dur: 0.75 }, // Mi5, nota finale tenuta
      ];
      notes.forEach(({ freq, start, dur }) => {
        playTone(ctx, freq, now + start, dur, 'sawtooth', 0.22);
        playTone(ctx, freq * 1.004, now + start, dur, 'square', 0.12);
      });
    } catch (err) {
      console.warn('[celebration] Impossibile riprodurre la fanfara audio.', err);
    }
  }

  function createOverlay() {
    const overlay = document.createElement('div');
    overlay.className = 'tombola-celebration-overlay';

    const canvas = document.createElement('canvas');
    canvas.className = 'tombola-celebration-canvas';
    overlay.appendChild(canvas);

    const text = document.createElement('div');
    text.className = 'tombola-celebration-text';
    overlay.appendChild(text);

    const hint = document.createElement('div');
    hint.className = 'tombola-celebration-hint';
    hint.textContent = 'Tocca per chiudere';
    overlay.appendChild(hint);

    document.body.appendChild(overlay);
    return { overlay, canvas, text };
  }

  function runConfetti(canvas, durationMs) {
    const ctx = canvas.getContext('2d');
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener('resize', onResize);

    const particles = Array.from({ length: 160 }, () => ({
      x: Math.random() * width,
      y: -20 - Math.random() * height,
      size: 6 + Math.random() * 8,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      speedY: 2 + Math.random() * 3,
      speedX: -1.5 + Math.random() * 3,
      rotation: Math.random() * Math.PI,
      rotationSpeed: -0.1 + Math.random() * 0.2,
    }));

    let stop = false;
    const start = performance.now();

    function frame(now) {
      if (stop) return;
      ctx.clearRect(0, 0, width, height);
      particles.forEach((p) => {
        p.y += p.speedY;
        p.x += p.speedX;
        p.rotation += p.rotationSpeed;
        if (p.y > height + 20) {
          p.y = -20;
          p.x = Math.random() * width;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      });
      if (now - start < durationMs) {
        requestAnimationFrame(frame);
      } else {
        stop = true;
      }
    }
    requestAnimationFrame(frame);

    return () => {
      stop = true;
      window.removeEventListener('resize', onResize);
    };
  }

  /**
   * Mostra l'overlay di festeggiamento per `username`. Si chiude da solo dopo
   * `durationMs` (default 6000ms) o al tocco/click.
   */
  function celebrateWinner(username, durationMs = 6000) {
    const { overlay, canvas, text } = createOverlay();
    text.innerHTML = `🎉 TOMBOLA! 🎉<br><span class="tombola-celebration-name">${escapeHtml(
      username
    )}</span>`;

    playFanfare();
    const stopConfetti = runConfetti(canvas, durationMs);

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      stopConfetti();
      overlay.remove();
    }

    overlay.addEventListener('click', close);
    setTimeout(close, durationMs);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  root.TombolaCelebration = { celebrateWinner };
})(typeof window !== 'undefined' ? window : globalThis);

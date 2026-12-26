#!/usr/bin/env python3
"""
Genera i clip audio (mp3) per le frasi fisse della tombola, usando le voci
neurali gratuite di Microsoft Edge tramite la libreria "edge-tts" (nessuna API
key, nessun account cloud richiesto: sfrutta lo stesso servizio usato dalla
funzione "Leggi ad alta voce" di Edge).

Perché un approccio "pre-registrato" invece della sintesi vocale live nel
browser (Web Speech API)?
  - Qualità costante e identica su ogni dispositivo/browser (la Web Speech API
    usa invece le voci installate su ciascun telefono/PC, spesso scadenti).
  - Nessuna chiamata di rete durante la partita: i file mp3 vengono generati
    UNA VOLTA (da questo script, offline) e poi committati nel repo come
    normali asset statici, serviti da GitHub Pages: il progetto resta
    "zero backend".
  - Nessuna API key esposta lato client (a differenza di Google/Azure/Amazon
    TTS chiamati direttamente dal browser).

Limite: le frasi con un nome di un giocatore dentro (es. "Ambo per Mario!")
sono dinamiche e non possono essere pre-registrate per ogni username
possibile: per quelle l'app continuerà a usare la Web Speech API dal vivo.
Questo script copre invece tutte le frasi FISSE:
  - "Numero N!" (tombola romana, 1-90)
  - "N! <significato smorfia>" (tombola napoletana, 1-90)
  - le battute scherzose (romana e napoletana)

Requisiti:
    pip install edge-tts

Uso tipico (dalla cartella "tombola"):
    python scripts/generate-voice-clips.py --list-voices
    python scripts/generate-voice-clips.py --voice-romana it-IT-DiegoNeural --voice-napoletana it-IT-GiuseppeNeural

I file vengono creati in:
    audio/romana/numero-1.mp3 ... numero-90.mp3
    audio/romana/battuta-1.mp3 ...
    audio/napoletana/numero-1.mp3 ... numero-90.mp3
    audio/napoletana/battuta-1.mp3 ...

Rigenera solo i file mancanti per default; usa --force per rifare tutto.
"""
import argparse
import asyncio
import json
import ssl
import sys
from pathlib import Path

try:
    import edge_tts
except ImportError:
    print(
        "Manca la libreria 'edge-tts'. Installala con:\n\n    pip install edge-tts\n",
        file=sys.stderr,
    )
    sys.exit(1)


def patch_ssl_context(insecure: bool, ca_bundle: str | None):
    """
    edge-tts crea UN SOLO ssl.SSLContext al momento dell'import (basato sul
    bundle di CA di 'certifi'), condiviso da tutte le richieste interne.

    Sulle reti aziendali con un proxy che fa "SSL inspection" (un certificato
    radice autofirmato inserito nella catena per ispezionare il traffico
    HTTPS), la verifica fallisce con CERTIFICATE_VERIFY_FAILED / "self signed
    certificate in certificate chain": quel certificato aziendale non è nel
    bundle di certifi, e non basta che sia installato nello store Windows,
    perché certifi/edge-tts non lo consultano.

    Qui MUTIAMO IN PLACE l'oggetto SSLContext già importato da edge-tts
    (non lo sostituiamo con uno nuovo): deve restare lo stesso oggetto che i
    moduli interni (communicate.py, voices.py) hanno già agganciato con
    `from .network import SSL_CTX`, altrimenti la modifica non avrebbe effetto.
    """
    import edge_tts.network as _edge_network

    if ca_bundle:
        _edge_network.SSL_CTX.load_verify_locations(cafile=ca_bundle)
        print(f"[ssl] Aggiunto il certificato CA aziendale alla verifica: {ca_bundle}")

    if insecure:
        _edge_network.SSL_CTX.check_hostname = False
        _edge_network.SSL_CTX.verify_mode = ssl.CERT_NONE
        print(
            "[ssl] ATTENZIONE: verifica del certificato TLS DISATTIVATA (--insecure-ssl). "
            "Usalo solo come soluzione temporanea su una rete fidata."
        )

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
AUDIO_DIR = ROOT / "audio"

# Voci neurali italiane consigliate (le uniche due attualmente offerte da Edge
# per l'italiano, verificate con --list-voices: una maschile e una femminile).
SUGGESTED_VOICES = {
    "romana": "it-IT-DiegoNeural",       # voce maschile, buona per un "banditore" romano
    "napoletana": "it-IT-IsabellaNeural",  # voce femminile, per differenziarla dalla romana
}


async def list_voices():
    voices = await edge_tts.list_voices()
    italian = [v for v in voices if v["Locale"].lower().startswith("it-")]
    print("Voci italiane disponibili:")
    for v in italian:
        print(f"  {v['ShortName']:<22} {v['Gender']:<8} {v['FriendlyName']}")


async def synthesize(text: str, voice: str, out_path: Path, force: bool):
    if out_path.exists() and not force:
        return False
    out_path.parent.mkdir(parents=True, exist_ok=True)
    communicate = edge_tts.Communicate(text, voice)
    await communicate.save(str(out_path))
    return True


def phrase_for_number_romana(n: int) -> str:
    return f"Numero {n}!"


def phrase_for_number_napoletana(n: int, smorfia: dict) -> str:
    meaning = smorfia.get(str(n), "")
    return f"{n}! {meaning}" if meaning else f"Numero {n}!"


async def generate_all(voice_romana: str, voice_napoletana: str, force: bool, only: str | None):
    with open(DATA_DIR / "smorfia-napoletana.json", encoding="utf-8") as f:
        smorfia = json.load(f)
    with open(DATA_DIR / "battute-romana.json", encoding="utf-8") as f:
        battute_romana = json.load(f)
    with open(DATA_DIR / "battute-napoletana.json", encoding="utf-8") as f:
        battute_napoletana = json.load(f)

    tasks = []

    if only in (None, "romana"):
        for n in range(1, 91):
            tasks.append(
                (phrase_for_number_romana(n), voice_romana, AUDIO_DIR / "romana" / f"numero-{n}.mp3")
            )
        for i, joke in enumerate(battute_romana, start=1):
            tasks.append((joke, voice_romana, AUDIO_DIR / "romana" / f"battuta-{i}.mp3"))

    if only in (None, "napoletana"):
        for n in range(1, 91):
            tasks.append(
                (
                    phrase_for_number_napoletana(n, smorfia),
                    voice_napoletana,
                    AUDIO_DIR / "napoletana" / f"numero-{n}.mp3",
                )
            )
        for i, joke in enumerate(battute_napoletana, start=1):
            tasks.append((joke, voice_napoletana, AUDIO_DIR / "napoletana" / f"battuta-{i}.mp3"))

    total = len(tasks)
    done = 0
    skipped = 0
    for text, voice, out_path in tasks:
        created = await synthesize(text, voice, out_path, force)
        done += 1
        if created:
            print(f"[{done}/{total}] generato: {out_path.relative_to(ROOT)}")
        else:
            skipped += 1
            print(f"[{done}/{total}] già esistente, saltato: {out_path.relative_to(ROOT)}")

    print(f"\nFatto. Generati {total - skipped} file, saltati {skipped} già presenti.")
    print(f"Cartella di output: {AUDIO_DIR}")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--list-voices", action="store_true", help="Elenca le voci italiane disponibili ed esce.")
    parser.add_argument("--voice-romana", default=SUGGESTED_VOICES["romana"], help="Voce da usare per la tombola romana.")
    parser.add_argument("--voice-napoletana", default=SUGGESTED_VOICES["napoletana"], help="Voce da usare per la smorfia napoletana.")
    parser.add_argument("--only", choices=["romana", "napoletana"], default=None, help="Genera solo un tipo di tombola.")
    parser.add_argument("--force", action="store_true", help="Rigenera anche i file già esistenti.")
    parser.add_argument(
        "--ca-bundle",
        default=None,
        help="Percorso a un file .pem/.crt con il certificato radice della tua rete aziendale, "
        "da aggiungere a quelli fidati (soluzione consigliata se la tua azienda usa un proxy con SSL inspection).",
    )
    parser.add_argument(
        "--insecure-ssl",
        action="store_true",
        help="Disattiva la verifica del certificato TLS (workaround rapido per errori "
        "CERTIFICATE_VERIFY_FAILED su reti aziendali; usare solo su reti fidate).",
    )
    args = parser.parse_args()

    patch_ssl_context(args.insecure_ssl, args.ca_bundle)

    if args.list_voices:
        asyncio.run(list_voices())
        return

    asyncio.run(generate_all(args.voice_romana, args.voice_napoletana, args.force, args.only))


if __name__ == "__main__":
    main()

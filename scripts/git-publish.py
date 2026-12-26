#!/usr/bin/env python3
"""
Automatizza `git add` + `git commit` + `git push` per il repo della tombola.

Uso (dalla cartella "tombola", o da qualunque sottocartella del repo):
    python scripts/git-publish.py "messaggio di commit"

Se non passi un messaggio, ne viene proposto uno di default con data/ora.
Se non ci sono modifiche da committare, lo script lo segnala ed esce senza errori
(non prova a fare push "a vuoto").
"""
import argparse
import subprocess
import sys
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent


def run(args, check=True):
    print(f"$ git {' '.join(args)}")
    result = subprocess.run(["git", *args], cwd=REPO_ROOT, text=True, capture_output=True)
    if result.stdout.strip():
        print(result.stdout.strip())
    if result.stderr.strip():
        print(result.stderr.strip(), file=sys.stderr)
    if check and result.returncode != 0:
        sys.exit(result.returncode)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "message",
        nargs="?",
        default=f"Aggiornamento tombola {datetime.now():%Y-%m-%d %H:%M}",
        help="Messaggio di commit (tra virgolette se contiene spazi).",
    )
    args = parser.parse_args()

    run(["add", "."])

    status = run(["status", "--porcelain"])
    if not status.stdout.strip():
        print("Nessuna modifica da committare: repo già allineato.")
        return

    run(["commit", "-m", args.message])
    run(["push"])
    print("\nFatto: modifiche pubblicate su GitHub.")


if __name__ == "__main__":
    main()

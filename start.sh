#!/bin/bash
# Bouwt de frontend (indien nodig) en start de altijd-actieve dienst.
# Gebruikt de lokale, portable Node.js-runtime in .runtime/node als die er is,
# anders een gewone Node.js-installatie.
set -e
cd "$(dirname "$0")"

# Machine-eigen instellingen (bv. jouw agenda-namen op een andere Mac) staan
# in .env.local — nooit in git (zie .gitignore), dus elke machine kan zijn
# eigen config hebben zonder de code aan te passen. Zie .env.local.example.
#
# Bewust geen `source`: dan breekt het opstarten al op één verkeerd teken
# (krulquotes uit Teksteditor, spaties rond de =, Windows-regeleinden). Hier
# lezen we gewoon per regel NAAM=waarde en ruimen aanhalingstekens op.
if [ -f .env.local ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    case "$line" in ''|\#*) continue ;; esac
    case "$line" in *=*) ;; *) continue ;; esac
    key="$(printf '%s' "${line%%=*}" | tr -d '[:space:]')"
    value="$(printf '%s' "${line#*=}" | sed -E \
      -e 's/^[[:space:]]+//' -e 's/[[:space:]]+$//' \
      -e 's/^("|'\''|“|”|‘|’)//' -e 's/("|'\''|“|”|‘|’)$//')"
    if [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]]; then
      export "$key=$value"
    fi
  done < .env.local
fi

# launchd en de Mac-app starten dit script met een kaal PATH (geen
# Terminal-instellingen), dus node/npm moeten hier expliciet vindbaar gemaakt
# worden: eerst de eigen portable runtime, dan de gebruikelijke plekken op
# macOS (Homebrew Intel/Apple silicon, de installer van nodejs.org, Volta, nvm).
NVM_BIN="$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -1 || true)"
export PATH="$(pwd)/.runtime/node/bin:/usr/local/bin:/opt/homebrew/bin:$HOME/.volta/bin${NVM_BIN:+:$NVM_BIN}:$PATH"

# Draait de dienst al? Dan is er niets te doen (ook niet als de autostart
# hem elke 10 minuten opnieuw aanroept). Alleen een proces dat echt de
# cockpit is telt, zodat een verouderd pid-bestand geen herstart blokkeert.
if [ -f data/server.pid ]; then
  RUNNING_PID="$(cat data/server.pid 2>/dev/null)"
  if [ -n "$RUNNING_PID" ] && ps -p "$RUNNING_PID" -o command= 2>/dev/null | grep -q "src/index.js"; then
    exit 0
  fi
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "FOUT: Node.js is niet gevonden. Installeer Node.js 22 of nieuwer via https://nodejs.org"
  echo "(de knop voor de macOS-installer) en start de cockpit daarna opnieuw."
  exit 1
fi
if ! node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=12)||(a===20&&b>=19)?0:1)'; then
  echo "FOUT: Node.js $(node -v) is te oud. Installeer Node.js 22 of nieuwer via https://nodejs.org"
  exit 1
fi

# Eerste keer na het downloaden: benodigde onderdelen installeren.
if [ ! -d node_modules ]; then
  echo "Eerste start: onderdelen installeren (duurt even)..."
  npm install --no-audit --no-fund --loglevel=error
fi

if [ ! -f "web/dist/index.html" ]; then
  echo "Frontend nog niet gebouwd, bezig met bouwen..."
  npm run build
fi

# Logbestanden niet eindeloos laten groeien: boven ~5 MB beginnen we opnieuw.
for log in logs/*.log; do
  [ -f "$log" ] || continue
  if [ "$(wc -c < "$log")" -gt 5000000 ]; then : > "$log"; fi
done

exec npm run start

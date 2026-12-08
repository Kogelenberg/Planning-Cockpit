#!/bin/bash
# Bouwt de frontend (indien nodig) en start de altijd-actieve dienst.
# Gebruikt de lokale, portable Node.js-runtime in .runtime/node — er hoeft
# niets systeemgebreed geïnstalleerd te zijn.
set -e
cd "$(dirname "$0")"

# Machine-eigen instellingen (bv. jouw agenda-namen op een andere Mac) staan
# in .env.local — nooit in git (zie .gitignore), dus elke machine kan zijn
# eigen config hebben zonder de code aan te passen. Zie .env.local.example.
if [ -f .env.local ]; then
  set -a
  source .env.local
  set +a
fi

# launchd start dit script met een kaal PATH (geen Terminal-instellingen),
# dus npm/node moeten hier expliciet vindbaar gemaakt worden. Eerst de eigen
# portable runtime (indien aanwezig), dan de gebruikelijke installatielocaties
# op macOS (Homebrew Intel/Apple silicon, handmatige installer), dan wat al
# in PATH stond.
export PATH="$(pwd)/.runtime/node/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

# Draait de dienst al? Dan is er niets te doen (ook niet als de autostart
# hem elke 10 minuten opnieuw aanroept). Alleen een proces dat echt de
# cockpit is telt, zodat een verouderd pid-bestand geen herstart blokkeert.
if [ -f data/server.pid ]; then
  RUNNING_PID="$(cat data/server.pid 2>/dev/null)"
  if [ -n "$RUNNING_PID" ] && ps -p "$RUNNING_PID" -o command= 2>/dev/null | grep -q "src/index.js"; then
    exit 0
  fi
fi

if [ ! -d "web/dist" ]; then
  echo "Frontend nog niet gebouwd, bezig met bouwen..."
  npm run build
fi

exec npm run start

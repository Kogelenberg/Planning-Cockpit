#!/bin/bash
# Haalt de laatste versie van Planning Cockpit op van GitHub en past hem toe.
# Je eigen instellingen (.env.local) en agendadata (data/) blijven altijd staan,
# want die staan niet in git (zie .gitignore) en worden dus nooit aangeraakt.
#
# Gebruik: open Terminal, ga naar deze map en typ: ./update.sh
set -e
cd "$(dirname "$0")"

# Zelfde zoekpad als start.sh: eerst de eigen portable Node (.runtime/node),
# dan de gebruikelijke installatielocaties. Zonder dit vindt Terminal "npm"
# niet als Node alleen als portable runtime in deze map staat.
export PATH="$(pwd)/.runtime/node/bin:/usr/local/bin:/opt/homebrew/bin:$PATH"

if [ ! -d .git ]; then
  echo "Deze map is niet met git gedownload (geen .git), dus bijwerken met"
  echo "./update.sh kan hier niet. Download de nieuwste ZIP van GitHub, pak hem"
  echo "uit en kopieer je bestanden .env.local en de map data/ naar de nieuwe map."
  exit 1
fi
if ! command -v npm > /dev/null 2>&1; then
  echo "Node.js (npm) niet gevonden: er staat geen .runtime/node in deze map en"
  echo "Node.js is niet systeembreed geïnstalleerd. Installeer Node.js (v20+) van"
  echo "nodejs.org en draai ./update.sh opnieuw."
  exit 1
fi

echo "Stap 1/4: laatste versie ophalen van GitHub..."
git fetch origin
if ! git merge --ff-only origin/main; then
  echo ""
  echo "Kon niet automatisch bijwerken: er zijn lokale wijzigingen die"
  echo "conflicteren met de nieuwe versie op GitHub. Los dit handmatig op"
  echo "(bekijk 'git status' en 'git diff'), of vraag het aan Claude."
  exit 1
fi

echo "Stap 2/4: dependencies installeren..."
npm install

echo "Stap 3/4: frontend bouwen..."
npm run build

echo "Stap 4/4: dienst herstarten..."
mkdir -p logs
if [ -f data/server.pid ]; then
  OLD_PID=$(cat data/server.pid)
  if kill -0 "$OLD_PID" 2>/dev/null; then
    kill "$OLD_PID"
    sleep 1
  fi
fi

# Draait de cockpit als LaunchAgent (autostart)? Dan herstart launchd het
# proces vanzelf na de kill hierboven (KeepAlive). Zo niet, start het hier
# gewoon zelf weer op.
sleep 1
if ! pgrep -f "node src/index.js" > /dev/null 2>&1; then
  nohup ./start.sh > logs/update-restart.log 2>&1 &
  disown
fi

# Staat de Mac-app al op deze Mac (gemaakt met ./maak-app.sh)? Dan vernieuwen we
# hem hier stilletjes mee, zodat hij altijd bij de nieuwste versie hoort.
if [ -d "$HOME/Applications/Planning Cockpit.app" ] && [ -x ./maak-app.sh ]; then
  ./maak-app.sh --quiet > /dev/null 2>&1 || true
fi

sleep 1
echo ""
echo "Klaar! Planning Cockpit draait weer op http://localhost:4173 met de nieuwste versie van GitHub."

#!/bin/bash
# Haalt de laatste versie van Cockpit op van GitHub en past hem toe.
# Je eigen instellingen (.env.local) en agendadata (data/) blijven altijd staan,
# want die staan niet in git (zie .gitignore) en worden dus nooit aangeraakt.
#
# Gebruik: open Terminal, ga naar deze map en typ: git pull && ./update.sh
# (De "git pull" ervoor zorgt dat je altijd de nieuwste versie van dit script
# zelf draait.)
set -e
cd "$(dirname "$0")"

# Alles staat in één blok, zodat bash het hele script inleest vóór het draait.
# Anders kan "git merge" hieronder dit bestand midden in het draaien vervangen
# en gaat het script door op een verkeerde plek.
{

  # Zelfde zoekpad als start.sh: eerst de eigen portable Node (.runtime/node),
  # dan de gebruikelijke installatielocaties. Zonder dit vindt Terminal "npm"
  # niet als Node alleen als portable runtime in deze map staat.
  NVM_BIN="$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -1 || true)"
  export PATH="$(pwd)/.runtime/node/bin:/usr/local/bin:/opt/homebrew/bin:$HOME/.volta/bin${NVM_BIN:+:$NVM_BIN}:$PATH"

  if [ ! -d .git ]; then
    echo "Deze map is niet met git gedownload (geen .git), dus bijwerken met"
    echo "./update.sh kan hier niet. Download de nieuwste ZIP van GitHub, pak hem"
    echo "uit en kopieer je bestanden .env.local en de map data/ naar de nieuwe map."
    exit 1
  fi
  if ! command -v npm > /dev/null 2>&1; then
    echo "Node.js (npm) niet gevonden: er staat geen .runtime/node in deze map en"
    echo "Node.js is niet systeembreed geïnstalleerd. Installeer Node.js 22 of nieuwer van"
    echo "nodejs.org en draai ./update.sh opnieuw."
    exit 1
  fi

  echo "Stap 1/4: laatste versie ophalen van GitHub..."
  # npm past package-lock.json soms een klein beetje aan; dat mag een update
  # nooit blokkeren (het bestand wordt hieronder toch opnieuw gemaakt).
  git checkout -- package-lock.json 2>/dev/null || true
  git fetch origin
  if ! git merge --ff-only origin/main; then
    echo ""
    echo "Kon niet automatisch bijwerken: er zijn lokale wijzigingen die"
    echo "conflicteren met de nieuwe versie op GitHub. Los dit handmatig op"
    echo "(bekijk 'git status' en 'git diff'), of vraag het aan Claude."
    exit 1
  fi

  echo "Stap 2/4: onderdelen installeren..."
  npm install --no-audit --no-fund --loglevel=error

  echo "Stap 3/4: cockpit bouwen..."
  npm run build

  echo "Stap 4/4: dienst herstarten..."
  mkdir -p logs

  # De oude dienst stoppen (alleen als het pid-bestand echt bij de cockpit hoort:
  # na een herstart van de Mac kan dat nummer bij een ander programma horen).
  if [ -f data/server.pid ]; then
    OLD_PID=$(cat data/server.pid)
    if [ -n "$OLD_PID" ] && ps -p "$OLD_PID" -o command= 2>/dev/null | grep -q "src/index.js"; then
      kill "$OLD_PID" 2>/dev/null || true
      for _ in 1 2 3 4 5 6 7 8 9 10; do
        kill -0 "$OLD_PID" 2>/dev/null || break
        sleep 0.5
      done
    fi
  fi

  # Staat de Mac-app al op deze Mac (gemaakt met ./maak-app.sh)? Dan vernieuwen we
  # hem hier stilletjes mee, zodat hij altijd bij de nieuwste versie hoort. (De app
  # heette eerst "Planning Cockpit"; maak-app.sh ruimt die oude versie op.)
  if { [ -d "$HOME/Applications/Cockpit.app" ] || [ -d "$HOME/Applications/Planning Cockpit.app" ]; } \
     && [ -x ./maak-app.sh ]; then
    ./maak-app.sh --quiet > /dev/null 2>&1 || true
  fi

  # Automatisch starten vernieuwen (zie autostart.sh). Dat start de dienst meteen
  # weer, via de app als die er is.
  if [ -x ./autostart.sh ]; then
    ./autostart.sh || true
  fi

  PORT_NR="$(grep -E '^[[:space:]]*PORT[[:space:]]*=' .env.local 2>/dev/null | tail -1 | sed -E 's/.*=[[:space:]"]*([0-9]+).*/\1/')"
  PORT_NR="${PORT_NR:-4173}"
  is_up() { curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT_NR/api/state"; }

  # Kwam de dienst niet vanzelf terug (bijvoorbeeld zonder Mac-app)? Dan starten
  # we hem hier. Er kan er altijd maar één tegelijk draaien.
  for _ in $(seq 1 16); do is_up && break; sleep 0.5; done
  if ! is_up; then
    nohup ./start.sh >> logs/update-restart.log 2>&1 &
    disown
  fi
  for _ in $(seq 1 60); do is_up && break; sleep 1; done

  echo ""
  if is_up; then
    echo "Klaar! Cockpit draait weer met de nieuwste versie van GitHub."
    echo "Staat het venster open? Dat ververst vanzelf."
  else
    echo "De update is binnen, maar de cockpit start nog niet. Open de app Cockpit;"
    echo "lukt dat niet, stuur dan de inhoud van logs/update-restart.log naar Martijn."
  fi
  exit 0
}

#!/bin/bash
# Zorgt dat de cockpit-dienst vanzelf start zodra je inlogt op de Mac, en
# zichzelf herstelt als hij ooit stopt. Zo werkt het automatisch verplaatsen om
# 18:00 ook als de app niet openstaat.
#
# Gebruik:
#   ./autostart.sh          aanzetten (of vernieuwen; opnieuw draaien is veilig)
#   ./autostart.sh --uit    uitzetten
#
# Het is een LaunchAgent in ~/Library/LaunchAgents (alleen voor jouw gebruiker,
# geen beheerderswachtwoord nodig). Bij het inloggen, en daarna elke 10 minuten,
# controleert hij of de dienst draait en start hem zo nodig. Draait de dienst al,
# dan gebeurt er niets. Er mag er altijd maar één dienst tegelijk draaien (zie
# server/src/singleInstance.js).
#
# Staat de Mac-app er (./maak-app.sh), dan start de agent de dienst via die app,
# onzichtbaar op de achtergrond. Dat is nodig omdat macOS een los launchd-script
# de toegang tot mappen als Bureaublad, Documenten en Downloads weigert ("Operation
# not permitted"), terwijl de app daar wel toestemming voor heeft.
set -e
cd "$(dirname "$0")"
PROJECT="$(pwd)"

LABEL="nl.vankogelenberg.planningcockpit"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
DOMAIN="gui/$(id -u)"

if [ "$1" = "--uit" ]; then
  launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
  rm -f "$PLIST"
  echo "Automatisch starten staat uit. De dienst die nu draait blijft gewoon doorlopen."
  exit 0
fi

mkdir -p "$HOME/Library/LaunchAgents" "$PROJECT/logs"

APP="$HOME/Applications/Planning Cockpit.app"
if [ -d "$APP" ]; then
  PROGRAM_ARGS="    <string>/usr/bin/open</string>
    <string>-g</string>
    <string>-j</string>
    <string>-a</string>
    <string>$APP</string>
    <string>--args</string>
    <string>--background</string>"
else
  PROGRAM_ARGS="    <string>/bin/bash</string>
    <string>$PROJECT/start.sh</string>"
  case "$PROJECT" in
    "$HOME/Desktop"*|"$HOME/Documents"*|"$HOME/Downloads"*|"$HOME/Library/Mobile Documents"*)
      echo "Let op: zonder de Mac-app kan macOS het automatisch starten blokkeren, omdat de"
      echo "cockpit in Bureaublad, Documenten of Downloads staat. Draai eerst ./maak-app.sh."
      ;;
  esac
fi

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
$PROGRAM_ARGS
  </array>
  <key>WorkingDirectory</key><string>$HOME</string>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>600</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/PlanningCockpit-autostart.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/PlanningCockpit-autostart.log</string>
</dict>
</plist>
PLIST

# Vernieuwen: eerst de oude weghalen (als die er was), dan opnieuw laden.
launchctl bootout "$DOMAIN/$LABEL" >/dev/null 2>&1 || true
if launchctl bootstrap "$DOMAIN" "$PLIST" >/dev/null 2>&1; then
  echo "Automatisch starten staat aan: de cockpit-dienst start voortaan vanzelf bij het inloggen."
else
  echo "Het aanzetten van automatisch starten lukte niet. Probeer later opnieuw: ./autostart.sh"
  exit 1
fi

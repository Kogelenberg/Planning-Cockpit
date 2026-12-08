#!/bin/bash
# Maakt van de cockpit een gewone Mac-app: "Cockpit" in je map
# Programma's (~/Applications), met een eigen icoon en venster — geen
# localhost-pagina in de browser meer. Dubbelklik op de app (of sleep hem naar
# het Dock); de app start de achtergronddienst zelf als die nog niet draait.
#
# Gebruik: open Terminal, ga naar deze map en typ: ./maak-app.sh
# Opnieuw draaien is veilig: de app wordt dan gewoon vernieuwd. De dienst wordt
# ook ingesteld om bij het inloggen vanzelf te starten (zie ./autostart.sh).
set -e
cd "$(dirname "$0")"
PROJECT="$(pwd)"
# --quiet: gebruikt ./update.sh om een bestaande app stilletjes te vernieuwen
# (geen vragen, geen Finder-venster).
QUIET=0
[ "$1" = "--quiet" ] && QUIET=1

APP_NAME="Cockpit"
DEST_DIR="$HOME/Applications"
APP="$DEST_DIR/$APP_NAME.app"
# Blijft hetzelfde als vroeger, zodat venstergrootte en zoom bewaard blijven.
BUNDLE_ID="nl.vankogelenberg.planningcockpit"
# De app heette eerst "Planning Cockpit"; die oude versie ruimen we op.
OLD_APP="$DEST_DIR/Planning Cockpit.app"

if [ ! -x app/bin/PlanningCockpit ] || [ ! -f app/icon.icns ]; then
  echo "De app-bestanden ontbreken (app/bin/PlanningCockpit of app/icon.icns)."
  echo "Haal eerst de nieuwste versie op met ./update.sh."
  exit 1
fi

echo "Stap 1/3: de app maken in $DEST_DIR ..."
mkdir -p "$DEST_DIR"
REOPEN=0
if [ -d "$OLD_APP" ]; then
  if pgrep -f "Planning Cockpit.app/Contents/MacOS" >/dev/null 2>&1; then
    pkill -f "Planning Cockpit.app/Contents/MacOS" >/dev/null 2>&1 || true
    REOPEN=1
    sleep 1
  fi
  rm -rf "$OLD_APP"
fi
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp app/bin/PlanningCockpit "$APP/Contents/MacOS/PlanningCockpit"
cp app/icon.icns "$APP/Contents/Resources/AppIcon.icns"
# De app weet zo waar de cockpit-map van déze Mac staat.
printf '%s' "$PROJECT" > "$APP/Contents/Resources/project-path"

cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>$APP_NAME</string>
  <key>CFBundleDisplayName</key><string>$APP_NAME</string>
  <key>CFBundleIdentifier</key><string>$BUNDLE_ID</string>
  <key>CFBundleExecutable</key><string>PlanningCockpit</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
  <key>LSUIElement</key><true/>
  <key>NSAppTransportSecurity</key>
  <dict>
    <key>NSAllowsLocalNetworking</key><true/>
    <key>NSExceptionDomains</key>
    <dict>
      <key>localhost</key>
      <dict>
        <key>NSExceptionAllowsInsecureHTTPLoads</key><true/>
        <key>NSIncludesSubdomains</key><false/>
      </dict>
    </dict>
  </dict>
</dict>
</plist>
PLIST

echo "Stap 2/3: de app klaarzetten (geen waarschuwing bij openen)..."
xattr -cr "$APP" 2>/dev/null || true
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
touch "$APP"

if [ "$QUIET" = "1" ]; then
  # Stond de oude app open, dan openen we de nieuwe meteen op zijn plek.
  [ "$REOPEN" = "1" ] && open "$APP" >/dev/null 2>&1
  echo "App vernieuwd."
  exit 0
fi

# De app nu openen (vóór de autostart, zodat zijn venster zeker verschijnt): dan
# vraagt macOS meteen, terwijl je erbij bent, om toestemming om bestanden in de
# map van de cockpit te gebruiken. Klik daar op OK / Sta toe.
open "$APP" >/dev/null 2>&1 || true
sleep 2

echo "Stap 3/3: automatisch starten bij inloggen..."
if [ "$1" = "--geen-autostart" ]; then
  echo "Overgeslagen (op verzoek)."
else
  # Zo werkt het automatisch verplaatsen om 18:00 ook als de app niet openstaat.
  ./autostart.sh || true
fi

echo ""
echo "Klaar! \"$APP_NAME\" staat in $DEST_DIR."
echo "Vraagt macOS of \"$APP_NAME\" bestanden mag gebruiken (map Bureaublad, Documenten"
echo "of Downloads)? Klik dan op OK. Anders kan de dienst niet automatisch starten."
echo "Later terugvinden: Cmd+spatie en typ Cockpit. Klik met rechts op het icoon in het"
echo "Dock en kies Opties › Houd in Dock om hem daar te houden."

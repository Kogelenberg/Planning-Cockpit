#!/bin/bash
# Maakt van Planning Cockpit een gewone Mac-app: "Planning Cockpit" in je map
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

APP_NAME="Planning Cockpit"
DEST_DIR="$HOME/Applications"
APP="$DEST_DIR/$APP_NAME.app"
BUNDLE_ID="nl.vankogelenberg.planningcockpit"

if [ ! -x app/bin/PlanningCockpit ] || [ ! -f app/icon.icns ]; then
  echo "De app-bestanden ontbreken (app/bin/PlanningCockpit of app/icon.icns)."
  echo "Haal eerst de nieuwste versie op met ./update.sh."
  exit 1
fi

echo "Stap 1/3: de app maken in $DEST_DIR ..."
mkdir -p "$DEST_DIR"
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
  echo "App vernieuwd."
  exit 0
fi

echo "Stap 3/3: automatisch starten bij inloggen..."
if [ "$1" = "--geen-autostart" ]; then
  echo "Overgeslagen (op verzoek)."
else
  # Zo werkt het automatisch verplaatsen om 18:00 ook als de app niet openstaat.
  ./autostart.sh || true
fi

# De app één keer openen: dan vraagt macOS meteen (en nu zij erbij is) om toestemming
# om bestanden in de map van de cockpit te gebruiken. Klik daar op OK / Sta toe.
open "$APP" >/dev/null 2>&1 || true

echo ""
echo "Klaar! \"$APP_NAME\" staat in $DEST_DIR."
echo "Vraagt macOS of \"$APP_NAME\" bestanden mag gebruiken (map Bureaublad, Documenten"
echo "of Downloads)? Klik dan op OK. Anders kan de dienst niet automatisch starten."
echo "Je vindt hem in de map Programma's in je persoonlijke map; sleep hem naar het Dock"
echo "als je hem daar wilt houden."

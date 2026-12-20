#!/bin/bash
# Richtet die tägliche verschlüsselte Zweitsicherung ein (z.B. auf eine USB-Platte oder ein NAS).
# Aufruf:   bash /Users/Shared/Zeiterfassung/sicherung-einrichten.sh "/Volumes/Backup/Zeiterfassung"
#
# Danach läuft sicherung.sh jeden Tag um 02:30 Uhr. Das Ergebnis erscheint im Admin unter
# Einstellungen → Datensicherung und (falls eingerichtet) in der Statusmail.
set -euo pipefail

ZIEL_ORDNER="${1:-}"
BASIS="${BASIS:-/Users/Shared/Zeiterfassung}"
DIENST="de.praxis.zeiterfassung.sicherung"
PLIST="/Library/LaunchDaemons/${DIENST}.plist"
BENUTZER="$(id -un)"
PASSWORT_DATEI="${HOME}/.zeiterfassung-sicherung"

if [[ -z "${ZIEL_ORDNER}" ]]; then
  echo "Bitte Zielordner angeben, z.B.: $0 /Volumes/Backup/Zeiterfassung" >&2
  exit 1
fi

# Einmal von Hand ausführen: legt das Passwort an und prüft, ob alles klappt
PASSWORT_DATEI="${PASSWORT_DATEI}" "${BASIS}/sicherung.sh" "${ZIEL_ORDNER}"

echo "-- Richte tägliche Sicherung um 02:30 Uhr ein (Passwort des Mac-Benutzers wird abgefragt) …"
sudo tee "${PLIST}" >/dev/null <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${DIENST}</string>
  <key>UserName</key><string>${BENUTZER}</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${BASIS}/sicherung.sh</string>
    <string>${ZIEL_ORDNER}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PASSWORT_DATEI</key><string>${PASSWORT_DATEI}</string>
    <key>STATUS_DATEI</key><string>${BASIS}/sicherung-status.json</string>
    <key>QUELLE</key><string>${BASIS}/pb_data/data.db</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>2</integer><key>Minute</key><integer>30</integer></dict>
  <key>StandardOutPath</key><string>${BASIS}/sicherung.log</string>
  <key>StandardErrorPath</key><string>${BASIS}/sicherung.log</string>
</dict>
</plist>
PLIST
sudo chown root:wheel "${PLIST}"
sudo chmod 644 "${PLIST}"
sudo launchctl bootout system "${PLIST}" 2>/dev/null || true
sudo launchctl bootstrap system "${PLIST}"

cat <<INFO

✅ Tägliche Sicherung eingerichtet: ${ZIEL_ORDNER}
   Passwort der Sicherung: ${PASSWORT_DATEI}  (aufschreiben und sicher verwahren!)

Hinweis: Falls die nächtliche Sicherung mit „Operation not permitted“ scheitert, in den
Systemeinstellungen → Datenschutz & Sicherheit → Festplattenvollzugriff „bash“ (/bin/bash) erlauben.
INFO

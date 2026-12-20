#!/bin/bash
# Spielt eine neue Version der Zeiterfassung ein (nach "git pull" im Repository-Ordner).
# Aufruf:   bash server/scripts/aktualisieren.sh
set -euo pipefail

ZIEL="${ZIEL:-/Users/Shared/Zeiterfassung}"
DIENST="de.praxis.zeiterfassung"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ ! -d "${ZIEL}/pb_data" ]]; then
  echo "Keine Installation in ${ZIEL} gefunden. Bitte zuerst installieren.sh ausführen." >&2
  exit 1
fi

echo "-- Sicherung vor dem Update …"
STAMP="$(date +%Y-%m-%d_%H%M)"
mkdir -p "${ZIEL}/vor-update"
sqlite3 "${ZIEL}/pb_data/data.db" ".backup '${ZIEL}/vor-update/data_${STAMP}.db'"

echo "-- Kopiere neue Programmdateien …"
rm -rf "${ZIEL}/pb_hooks" "${ZIEL}/pb_migrations" "${ZIEL}/pb_public"
cp -R "${REPO}/server/pb_hooks" "${REPO}/server/pb_migrations" "${REPO}/server/pb_public" "${ZIEL}/"
cp "${REPO}/server/scripts/sicherung.sh" "${REPO}/server/scripts/sicherung-einrichten.sh" "${ZIEL}/"
chmod +x "${ZIEL}/sicherung.sh" "${ZIEL}/sicherung-einrichten.sh"

echo "-- Starte den Server neu (Datenbank-Änderungen werden dabei automatisch eingespielt) …"
sudo launchctl kickstart -k "system/${DIENST}"
sleep 3
if curl -fs "http://127.0.0.1:8090/api/health" >/dev/null; then
  echo "✅ Update fertig, der Server läuft."
else
  echo "⚠️  Der Server antwortet nicht. Details: ${ZIEL}/server.log"
  echo "    Zurück zur alten Version: Ordner wiederherstellen und ${ZIEL}/vor-update/data_${STAMP}.db als pb_data/data.db einsetzen."
fi

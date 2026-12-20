#!/bin/bash
# Installiert den Zeiterfassungs-Server auf einem Mac (mini).
# Aufruf aus dem Repository-Ordner:   bash server/scripts/installieren.sh
#
# Was passiert:
#  1. PocketBase (eine einzige Programmdatei) wird nach /Users/Shared/Zeiterfassung geladen.
#  2. Datenmodell, Regeln und Admin-Oberfläche werden dorthin kopiert.
#  3. Ein Systemdienst sorgt dafür, dass der Server beim Einschalten des Macs startet.
#  4. Ein Server-Administrator (für Notfälle) wird angelegt.
set -euo pipefail

PB_VERSION="${PB_VERSION:-0.40.6}"
ZIEL="${ZIEL:-/Users/Shared/Zeiterfassung}"
PORT="${PORT:-8090}"
DIENST="de.praxis.zeiterfassung"
PLIST="/Library/LaunchDaemons/${DIENST}.plist"
REPO="$(cd "$(dirname "$0")/../.." && pwd)"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "Dieses Skript ist für macOS gedacht." >&2
  exit 1
fi

case "$(uname -m)" in
  arm64) ARCH="darwin_arm64" ;;
  x86_64) ARCH="darwin_amd64" ;;
  *) echo "Unbekannte Prozessor-Architektur $(uname -m)" >&2; exit 1 ;;
esac

echo "== Zeiterfassung: Installation nach ${ZIEL} =="
mkdir -p "${ZIEL}"

if [[ ! -x "${ZIEL}/pocketbase" ]] || ! "${ZIEL}/pocketbase" --version | grep -q "${PB_VERSION}"; then
  echo "-- Lade PocketBase ${PB_VERSION} (${ARCH}) …"
  TMP="$(mktemp -d)"
  curl -fL --progress-bar -o "${TMP}/pb.zip" \
    "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_${ARCH}.zip"
  unzip -o -q "${TMP}/pb.zip" pocketbase -d "${ZIEL}"
  rm -rf "${TMP}"
  xattr -d com.apple.quarantine "${ZIEL}/pocketbase" 2>/dev/null || true
  chmod +x "${ZIEL}/pocketbase"
fi

echo "-- Kopiere Programmdateien …"
rm -rf "${ZIEL}/pb_hooks" "${ZIEL}/pb_migrations" "${ZIEL}/pb_public"
cp -R "${REPO}/server/pb_hooks" "${REPO}/server/pb_migrations" "${REPO}/server/pb_public" "${ZIEL}/"
cp "${REPO}/server/scripts/sicherung.sh" "${REPO}/server/scripts/sicherung-einrichten.sh" "${ZIEL}/"
chmod +x "${ZIEL}/sicherung.sh" "${ZIEL}/sicherung-einrichten.sh"

echo "-- Richte Datenbank ein …"
"${ZIEL}/pocketbase" migrate up --dir="${ZIEL}/pb_data" --migrationsDir="${ZIEL}/pb_migrations" >/dev/null

ERSTINSTALLATION=0
if [[ ! -f "${ZIEL}/.superuser_angelegt" ]]; then
  ERSTINSTALLATION=1
  echo
  echo "Jetzt den Server-Administrator anlegen (nur für Notfälle und Updates, nicht für den Alltag)."
  read -r -p "E-Mail des Server-Administrators: " SU_MAIL
  read -r -s -p "Passwort (mind. 10 Zeichen): " SU_PASS
  echo
  "${ZIEL}/pocketbase" superuser upsert "${SU_MAIL}" "${SU_PASS}" --dir="${ZIEL}/pb_data"
  touch "${ZIEL}/.superuser_angelegt"
fi

echo "-- Richte Systemdienst ein (Passwort des Mac-Benutzers wird abgefragt) …"
BENUTZER="$(id -un)"
sudo tee "${PLIST}" >/dev/null <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${DIENST}</string>
  <key>UserName</key><string>${BENUTZER}</string>
  <key>WorkingDirectory</key><string>${ZIEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${ZIEL}/pocketbase</string>
    <string>serve</string>
    <string>--http=0.0.0.0:${PORT}</string>
    <string>--dir=${ZIEL}/pb_data</string>
    <string>--hooksDir=${ZIEL}/pb_hooks</string>
    <string>--migrationsDir=${ZIEL}/pb_migrations</string>
    <string>--publicDir=${ZIEL}/pb_public</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict><key>TZ</key><string>Europe/Berlin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${ZIEL}/server.log</string>
  <key>StandardErrorPath</key><string>${ZIEL}/server.log</string>
</dict>
</plist>
PLIST
sudo chown root:wheel "${PLIST}"
sudo chmod 644 "${PLIST}"
sudo launchctl bootout system "${PLIST}" 2>/dev/null || true
sudo launchctl bootstrap system "${PLIST}"
sudo launchctl enable "system/${DIENST}"

echo
read -r -p "Ruhezustand ausschalten und nach Stromausfall automatisch starten? (empfohlen) [J/n] " SCHLAF
if [[ ! "${SCHLAF}" =~ ^[nN] ]]; then
  sudo pmset -a sleep 0 disksleep 0 autorestart 1 womp 1
  sudo pmset -a displaysleep 10
fi

sleep 2
json_text() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g'; }

if [[ "${ERSTINSTALLATION}" == "1" ]] && curl -fs "http://127.0.0.1:${PORT}/api/health" >/dev/null; then
  echo
  echo "Jetzt den Praxis-Admin anlegen (damit meldest du dich täglich in der Admin-Oberfläche an)."
  read -r -p "Dein Name: " ADM_NAME
  read -r -p "Deine E-Mail: " ADM_MAIL
  read -r -s -p "Passwort (mind. 8 Zeichen): " ADM_PASS
  echo
  SU_TOKEN="$(curl -fs -X POST "http://127.0.0.1:${PORT}/api/collections/_superusers/auth-with-password" \
    -H 'Content-Type: application/json' \
    -d "{\"identity\":\"$(json_text "${SU_MAIL}")\",\"password\":\"$(json_text "${SU_PASS}")\"}" |
    sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
  if curl -fs -o /dev/null -X POST "http://127.0.0.1:${PORT}/api/collections/users/records" \
    -H 'Content-Type: application/json' -H "Authorization: ${SU_TOKEN}" \
    -d "{\"name\":\"$(json_text "${ADM_NAME}")\",\"email\":\"$(json_text "${ADM_MAIL}")\",\"password\":\"$(json_text "${ADM_PASS}")\",\"passwordConfirm\":\"$(json_text "${ADM_PASS}")\",\"rolle\":\"admin\",\"aktiv\":true}"; then
    echo "✅ Praxis-Admin angelegt."
  else
    echo "⚠️  Praxis-Admin konnte nicht angelegt werden. Bitte in der Server-Verwaltung (/_/) unter users anlegen."
  fi
fi

IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "<IP-Adresse>")"
echo
if curl -fs "http://127.0.0.1:${PORT}/api/health" >/dev/null; then
  echo "✅ Der Server läuft."
else
  echo "⚠️  Der Server antwortet noch nicht. Details: ${ZIEL}/server.log"
fi
cat <<INFO

Adressen:
  Admin-Oberfläche:          http://${IP}:${PORT}/
  Server-Verwaltung (Notfall): http://${IP}:${PORT}/_/
  Server-Adresse für die App: ${IP}

Nächste Schritte (Anleitung: docs/INSTALLATION-MAC-MINI.md):
  1. Im Router dem Mac mini eine feste IP-Adresse geben.
  2. Mit dem Praxis-Admin unter http://${IP}:${PORT}/ anmelden und Einstellungen, Mitarbeiter, NFC-Tags pflegen.
INFO

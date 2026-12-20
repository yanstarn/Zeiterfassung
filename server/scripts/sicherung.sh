#!/bin/bash
# Verschlüsselte Sicherung der Zeiterfassung an einen zweiten Ort (USB-Platte, NAS, Cloud-Ordner).
#
# Aufruf:   /Users/Shared/Zeiterfassung/sicherung.sh "/Volumes/Backup/Zeiterfassung"
#
# Das Passwort für die Verschlüsselung steht in der Datei ~/.zeiterfassung-sicherung (nur für dich lesbar).
# Ohne dieses Passwort lässt sich die Sicherung NICHT wiederherstellen: zusätzlich auf Papier im Tresor ablegen.
#
# Wiederherstellen:
#   openssl enc -d -aes-256-cbc -pbkdf2 -in zeiterfassung_DATUM.db.enc -out data.db -pass file:$HOME/.zeiterfassung-sicherung
set -euo pipefail

ZIEL_ORDNER="${1:-}"
QUELLE="${QUELLE:-/Users/Shared/Zeiterfassung/pb_data/data.db}"
PASSWORT_DATEI="${PASSWORT_DATEI:-$HOME/.zeiterfassung-sicherung}"
BEHALTEN_TAGE="${BEHALTEN_TAGE:-90}"
# Ergebnis für die Statusmail der Zeiterfassung
STATUS_DATEI="${STATUS_DATEI:-/Users/Shared/Zeiterfassung/sicherung-status.json}"

status_schreiben() {
  # $1 = true/false, $2 = Datei oder Fehlertext
  local zeit
  zeit="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  local text="${2//\"/\'}"
  if [[ "$1" == "true" ]]; then
    printf '{"ok":true,"zeit":"%s","datei":"%s"}\n' "${zeit}" "${text}" >"${STATUS_DATEI}" 2>/dev/null || true
  else
    printf '{"ok":false,"zeit":"%s","fehler":"%s"}\n' "${zeit}" "${text}" >"${STATUS_DATEI}" 2>/dev/null || true
  fi
}
fehler() {
  echo "$1" >&2
  status_schreiben false "$1"
  exit 1
}
trap 'status_schreiben false "Sicherung abgebrochen (Zeile ${LINENO})"' ERR

if [[ -z "${ZIEL_ORDNER}" ]]; then
  fehler "Bitte Zielordner angeben, z.B.: $0 /Volumes/Backup/Zeiterfassung"
fi
# Externe Platte nicht angeschlossen? Dann nicht versehentlich auf die interne Platte schreiben.
if [[ "${ZIEL_ORDNER}" == /Volumes/* ]]; then
  VOLUME="/Volumes/$(echo "${ZIEL_ORDNER}" | cut -d/ -f3)"
  [[ -d "${VOLUME}" ]] || fehler "Die Sicherungsplatte ${VOLUME} ist nicht angeschlossen."
fi
if [[ ! -f "${PASSWORT_DATEI}" ]]; then
  echo "Lege Passwortdatei ${PASSWORT_DATEI} an …"
  openssl rand -base64 32 >"${PASSWORT_DATEI}"
  chmod 600 "${PASSWORT_DATEI}"
  echo "WICHTIG: Dieses Passwort aufschreiben und sicher verwahren:"
  cat "${PASSWORT_DATEI}"
fi

mkdir -p "${ZIEL_ORDNER}"
STAMP="$(date +%Y-%m-%d_%H%M)"
TMP="$(mktemp -d)"
trap 'rm -rf "${TMP}"' EXIT

# Konsistente Kopie auch während der Server läuft
sqlite3 "${QUELLE}" ".backup '${TMP}/data.db'"
openssl enc -aes-256-cbc -pbkdf2 -salt -in "${TMP}/data.db" -out "${ZIEL_ORDNER}/zeiterfassung_${STAMP}.db.enc" -pass "file:${PASSWORT_DATEI}"

# Alte Sicherungen aufräumen (die Daten selbst bleiben in der Datenbank dauerhaft erhalten)
find "${ZIEL_ORDNER}" -name 'zeiterfassung_*.db.enc' -mtime "+${BEHALTEN_TAGE}" -delete

status_schreiben true "${ZIEL_ORDNER}/zeiterfassung_${STAMP}.db.enc"
echo "Sicherung gespeichert: ${ZIEL_ORDNER}/zeiterfassung_${STAMP}.db.enc"

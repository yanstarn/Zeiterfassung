# Zeiterfassung für die Praxis

Eigene, schlanke Zeiterfassung für eine Praxis mit bis zu etwa 50 Mitarbeitern. Läuft komplett lokal auf einem Mac mini in der Praxis, ohne Cloud und ohne laufende Kosten.

- **Mitarbeiter-App** (iPhone und Android): Stempeln per NFC-Tag am Eingang oder per Knopf, Stundenkonto, Urlaubsantrag, Krankmeldung, Korrekturantrag bei vergessenem Stempeln.
- **Admin-Oberfläche im Browser**: Wer ist da, Anträge genehmigen, Zeiten korrigieren (mit Protokoll), Abwesenheitskalender, Mitarbeiter und Arbeitszeitmodelle, Monatsabschluss, CSV-Export fürs Lohnbüro, Stundenzettel drucken.
- **Server**: [PocketBase](https://pocketbase.io) (eine Programmdatei, Datenbank in einer Datei) mit eigenen Regeln für Stundenkonto, Pausen nach ArbZG, Feiertage NRW und Urlaub.

## Für die Praxis

| Dokument | Inhalt |
|---|---|
| [docs/INSTALLATION-MAC-MINI.md](docs/INSTALLATION-MAC-MINI.md) | Schritt für Schritt: Server einrichten, NFC-Tags beschreiben, Sicherung, VPN, Updates |
| [docs/APP-BAUEN-UND-VERTEILEN.md](docs/APP-BAUEN-UND-VERTEILEN.md) | App bauen und auf iPhones (TestFlight) und Android-Handys (APK) bringen |
| [docs/REGELN-UND-STANDARDWERTE.md](docs/REGELN-UND-STANDARDWERTE.md) | Wie gerechnet wird und welche Werte voreingestellt sind |

## Aufbau

```
server/
  pb_migrations/     Datenmodell und Zugriffsrechte (wird beim Start automatisch eingespielt)
  pb_hooks/          API-Routen (/api/zeit/...) und Regeln
    lib/zeit.js      Rechenkern: Soll/Ist, Pausen, Feiertage NRW, Urlaub, Zeitzone (ohne Abhängigkeiten, getestet)
    lib/daten.js     Laden der Daten aus der Datenbank
  pb_public/         Admin-Oberfläche (HTML/CSS/JS ohne Build-Schritt)
  scripts/           Installation, Update und Sicherung für macOS
  tests/             Tests für Rechenkern und API
app/                 Flutter-App für iPhone und Android
docs/                Anleitungen
```

### Datenmodell

| Tabelle | Inhalt |
|---|---|
| `users` | Mitarbeiter und Admins (Rolle, Eintritt/Austritt, aktiv, gebundenes Handy) |
| `arbeitszeitmodelle` | Soll-Minuten je Wochentag und Urlaubstage, gültig ab einem Datum |
| `buchungen` | Stempelungen. Nur Einfügen, nie Ändern oder Löschen; Korrekturen ersetzen alte Buchungen |
| `abwesenheiten` | Urlaub, Krank, Kind krank, Freizeitausgleich, Sonstiges, Unbezahlt |
| `korrekturantraege` | Vergessenes Stempeln, vom Admin zu bestätigen |
| `saldobuchungen` | Startsaldo, Auszahlung, Korrektur des Stundenkontos |
| `urlaubskorrekturen` | Resturlaub-Übernahme, Verfall |
| `nfc_tags` | Angelernte Tags (geheimer Code) |
| `monatsabschluesse` | Eingefrorene Monatswerte, sperren Änderungen |
| `einstellungen` | Praxisname, Pausenregel, Praxis-Netz, freie Tage, Stichtag |
| `protokoll` | Jede Änderung durch Admins mit altem und neuem Wert |

### API (zusätzlich zur PocketBase-API)

| Route | Zweck |
|---|---|
| `POST /api/zeit/stempeln` | Stempeln mit Server-Zeit (NFC-Tag oder Knopf, Gerätebindung, Praxis-WLAN-Prüfung) |
| `GET /api/zeit/status` | Startseite der App: Status, heute, Woche, Monat, Stundenkonto, Resturlaub |
| `GET /api/zeit/konto?monat=JJJJ-MM` | Tageszeilen mit Soll, Ist, Saldo, Hinweisen |
| `GET /api/zeit/urlaub?jahr=` | Urlaubskonto |
| `GET /api/zeit/arbeitstage?von=&bis=` | Urlaubstage eines Zeitraums |
| `GET /api/zeit/team?von=&bis=` | Wer ist wann weg (Kollegen sehen nur „abwesend“) |
| `GET /api/zeit/feiertage?jahr=` | Feiertage NRW und freie Tage |
| `GET /api/zeit/uebersicht` | Admin: Anwesenheit, offene Anträge, Warnungen |
| `GET /api/zeit/monat?monat=` | Admin: Monatsauswertung |
| `GET /api/zeit/export?monat=&art=monat\|tage` | Admin: CSV fürs Lohnbüro |
| `POST /api/zeit/abschluss` | Admin: Monat abschließen |

## Entwickeln und testen

Voraussetzungen: Node.js 22, [PocketBase 0.40](https://github.com/pocketbase/pocketbase/releases), Flutter 3.50.

```bash
# Rechenkern
cd server && npm test

# Server lokal starten
pocketbase superuser upsert admin@example.com Geheim12345 --dir=pb_data
pocketbase serve --dir=pb_data --http=127.0.0.1:8090    # im Ordner server/
# Admin-Oberfläche: http://127.0.0.1:8090/   Server-Verwaltung: http://127.0.0.1:8090/_/

# API-Integrationstest (gegen einen frischen Server)
PB_SU_EMAIL=admin@example.com PB_SU_PASS=Geheim12345 npm run test:api

# App
cd app && flutter pub get && flutter analyze && flutter test
```

## Stand und nächste Schritte

Phase 1 ist umgesetzt: Stempeln (NFC und manuell), Stundenkonto mit Überstunden, Pausenregeln, Feiertage NRW, Urlaub und Krankheit, Admin-Oberfläche, Monatsabschluss und Export.

Noch offen (Phase 2+): Push-Nachrichten (Antrag genehmigt, Ausstempeln vergessen), Offline-Stempeln mit späterem Senden, PDF-Export direkt aus dem Server, DATEV-Format falls das Lohnbüro es braucht.

# Installation auf dem Mac mini in der Praxis

Diese Anleitung bringt die Zeiterfassung auf einen Mac mini, der dauerhaft in der Praxis läuft. Alle Daten bleiben auf diesem Gerät, es gibt keine Cloud und keine laufenden Kosten. Zeitaufwand: etwa eine Stunde.

## Was du brauchst

- Einen Mac mini (Apple-Chip oder Intel) mit aktuellem macOS, per Kabel am Praxis-Router.
- Eine kleine USV (unterbrechungsfreie Stromversorgung, ca. 60 bis 80 €) wird empfohlen, damit ein kurzer Stromausfall die Datenbank nicht beschädigt.
- Eine externe Festplatte für Time Machine und eine zweite Sicherung außer Haus (z.B. USB-Stick, der wöchentlich mit nach Hause geht, oder ein NAS).
- NFC-Aufkleber vom Typ **NTAG213, NTAG215 oder NTAG216** (ca. 1 € pro Stück).

## 1. Feste IP-Adresse für den Mac mini

Die Handys finden den Server über seine IP-Adresse. Damit sie sich nicht ändert:

1. Am Mac: Systemeinstellungen → Netzwerk → Ethernet → Details → TCP/IP. Die angezeigte IPv4-Adresse notieren (z.B. `192.168.178.10`).
2. In der FRITZ!Box (oder im Router): Heimnetz → Netzwerk → den Mac mini suchen → bearbeiten → **„Diesem Netzwerkgerät immer die gleiche IPv4-Adresse zuweisen“** anhaken.

Den IP-Bereich deines WLANs merken: Bei einer FRITZ!Box ist das meist `192.168.178.0/24`. Das trägst du später in den Einstellungen als „Praxis-Netz“ ein.

## 2. Programm installieren

1. Am Mac das Programm **Terminal** öffnen (Programme → Dienstprogramme).
2. Das Repository herunterladen. Beim ersten Mal fragt macOS, ob die Entwicklerwerkzeuge installiert werden sollen: mit „Installieren“ bestätigen und danach den Befehl wiederholen.

   ```bash
   cd ~
   git clone https://github.com/yanstarn/Zeiterfassung.git
   cd Zeiterfassung
   ```

3. Installation starten:

   ```bash
   bash server/scripts/installieren.sh
   ```

   Das Skript fragt nacheinander:
   - **Server-Administrator** (E-Mail und Passwort): nur für Notfälle und die technische Verwaltung. Gut aufschreiben.
   - Dein **Mac-Passwort** (für den Systemdienst).
   - Ob der **Ruhezustand ausgeschaltet** werden soll: mit Enter bestätigen. Der Mac startet dann auch nach einem Stromausfall von selbst.
   - Den **Praxis-Admin** (dein Name, E-Mail, Passwort): Mit diesem Zugang arbeitest du täglich in der Admin-Oberfläche.

Am Ende zeigt das Skript die Adressen an, z.B.:

| Was | Adresse |
|---|---|
| Admin-Oberfläche (täglich) | `http://192.168.178.10:8090/` |
| Server-Verwaltung (Notfall) | `http://192.168.178.10:8090/_/` |
| Server-Adresse für die App | `192.168.178.10` |

Der Server startet ab jetzt automatisch mit dem Mac, auch ohne dass sich jemand anmeldet. Die Programmdateien und die Datenbank liegen in `/Users/Shared/Zeiterfassung`.

## 3. Einrichten in der Admin-Oberfläche

Im Browser (an jedem PC im Praxis-Netz) die Admin-Adresse öffnen und mit dem Praxis-Admin anmelden.

1. **Einstellungen**
   - Praxisname eintragen.
   - **Stundenkonto führen ab**: den Tag, ab dem die App gilt (am besten ein Monatserster, z.B. 01.01.2027). Ältere Überstunden trägst du als Startsaldo ein (siehe unten).
   - **Praxis-Netz**: der IP-Bereich aus Schritt 1, z.B. `192.168.178.0/24`.
   - **Praxislogo** hochladen (quadratisch, PNG oder JPG). Es erscheint in der App als großer runder Stempel-Knopf. Ohne Logo zeigt die App eine Uhr als Platzhalter.
   - Freie Tage wie Heiligabend und Silvester prüfen (sind als ganze freie Tage voreingestellt, „0,5“ für halbe Tage).
2. **Mitarbeiter** → „Mitarbeiter anlegen“: Name, E-Mail, Start-Passwort, Eintrittsdatum.
   Danach in der Mitarbeiter-Ansicht:
   - **Neues Modell**: Soll-Stunden je Wochentag und Urlaubstage pro Jahr.
   - Unter **Zeiten** → „Stunden gutschreiben“ mit Art **Startsaldo** die bestehenden Überstunden eintragen (Datum: Tag vor dem Start, z.B. 31.12.2026).
   - Unter **Urlaubskorrekturen** den Resturlaub aus dem Vorjahr eintragen (z.B. Jahr 2027, +4 Tage, „Resturlaub 2026“).
3. **Einstellungen → NFC-Tags** → „Tag anlernen“. Es erscheint ein Text wie
   `zeiterfassung://stempeln?tag=k7m2p9xq4t`. Den brauchst du im nächsten Schritt.

## 4. NFC-Tag beschreiben

1. Auf einem Handy die kostenlose App **„NFC Tools“** installieren (iPhone und Android).
2. „Schreiben“ → „Datensatz hinzufügen“ → **„Benutzerdefinierte URL / URI“** (nicht „Link/URL“, der ergänzt sonst `https://`).
3. Den Text aus der Admin-Oberfläche genau so eintragen: `zeiterfassung://stempeln?tag=k7m2p9xq4t`.
4. „Schreiben“ tippen und das Handy an den Aufkleber halten.
5. Optional, aber empfohlen: unter „Weitere Optionen“ → „Schreibschutz“ den Tag sperren, damit niemand ihn überschreibt.
6. Den Tag gut erreichbar neben die Eingangstür kleben (nicht auf Metall, dort funktioniert NFC schlecht).

Ein Tag geht verloren oder wurde kopiert? In den Einstellungen sperren und einen neuen anlernen.

## 5. Handys der Mitarbeiter

Die App installieren (siehe [APP-BAUEN-UND-VERTEILEN.md](APP-BAUEN-UND-VERTEILEN.md)). Beim ersten Start trägt jeder ein:

- **Server-Adresse**: die IP aus Schritt 1, z.B. `192.168.178.10`
- **E-Mail und Start-Passwort** aus der Admin-Oberfläche. Das Passwort kann jeder in der App unter „Profil“ ändern.

Beim ersten Stempeln wird das Handy an den Mitarbeiter gebunden. Neues Handy? In der Admin-Oberfläche beim Mitarbeiter „Handy zurücksetzen“.

**Android:** Entsperrtes Handy an den Tag halten, die App öffnet sich und stempelt. Kommen oder Gehen erkennt sie selbst.

**iPhone:** In der App „NFC-Tag scannen“ tippen und das iPhone an den Tag halten. Schneller geht es mit einer Kurzbefehl-Automation, die Anleitung steht in der App unter „Profil“. Danach reicht entsperren und dranhalten.

Wer kein Handy nutzen möchte, kann in der App auf einem Praxis-Tablet am Empfang angemeldet werden, oder der Admin trägt die Zeiten nach.

## 6. Sicherung (Pflicht)

Arbeitszeitnachweise müssen mindestens 2 Jahre aufbewahrt werden, Lohnunterlagen länger. Es gibt drei Sicherungsebenen:

1. **Automatisch jede Nacht um 02:00** legt der Server eine Sicherung in `/Users/Shared/Zeiterfassung/pb_data/backups` an (die letzten 30 werden behalten). Ändern unter Server-Verwaltung `/_/` → Settings → Backups.
2. **Time Machine** auf einer externen Platte einschalten (Systemeinstellungen → Allgemein → Time Machine). Sie sichert auch `/Users/Shared`.
3. **Verschlüsselte Kopie außer Haus**, z.B. auf einen USB-Stick:

   ```bash
   /Users/Shared/Zeiterfassung/sicherung.sh "/Volumes/MEIN-STICK/Zeiterfassung"
   ```

   Beim ersten Aufruf wird ein Passwort erzeugt und angezeigt. **Aufschreiben und im Tresor ablegen**, ohne dieses Passwort ist die Sicherung wertlos. Täglich automatisch (wenn der Stick steckt) geht es mit einem Eintrag in der Crontab: `crontab -e` und die Zeile
   `30 3 * * * /Users/Shared/Zeiterfassung/sicherung.sh "/Volumes/MEIN-STICK/Zeiterfassung"`.

**Wiederherstellen:** Server stoppen (`sudo launchctl bootout system /Library/LaunchDaemons/de.praxis.zeiterfassung.plist`), die Datei `pb_data/data.db` durch die Sicherung ersetzen (bei der verschlüsselten Kopie vorher mit dem Befehl oben in `sicherung.sh` entschlüsseln), Server starten (`sudo launchctl bootstrap system /Library/LaunchDaemons/de.praxis.zeiterfassung.plist`). Einmal im Jahr testweise wiederherstellen.

## 7. Von zu Hause zugreifen (optional, VPN)

Stempeln ist nur im Praxis-WLAN gedacht. Wer von zu Hause Urlaub beantragen oder als Admin Anträge genehmigen will, braucht ein VPN. Empfehlung: **Tailscale** (für bis zu 3 Nutzer kostenlos).

1. Tailscale auf dem Mac mini und auf dem eigenen Handy/Laptop installieren und mit demselben Konto anmelden.
2. In der App als Server-Adresse die Tailscale-Adresse des Mac mini eintragen (beginnt mit `100.`), oder zusätzlich zur Praxis-IP.

Die App erkennt, dass die Verbindung nicht aus dem Praxis-WLAN kommt: Stempeln ohne NFC-Tag geht dann nur mit Kommentar und wird im Admin markiert.

Alternative ohne Zusatzsoftware: FRITZ!Box-VPN (WireGuard), in der FRITZ!Box unter Internet → Freigaben → VPN.

## 8. Updates

```bash
cd ~/Zeiterfassung
git pull
bash server/scripts/aktualisieren.sh
```

Das Skript sichert vorher die Datenbank, kopiert die neuen Dateien und startet den Server neu.

## Hilfe bei Problemen

| Problem | Lösung |
|---|---|
| App meldet „Server nicht erreichbar“ | Ist das Handy im Praxis-WLAN (nicht Gäste-WLAN)? Läuft der Mac? Im Browser am Handy `http://IP:8090/api/health` öffnen. |
| iPhone fragt nach „Lokales Netzwerk“ | Erlauben, sonst kann die App den Server nicht erreichen (Einstellungen → Datenschutz → Lokales Netzwerk). |
| „Dieses Handy ist nicht für dich freigeschaltet“ | Admin → Mitarbeiter → Handy „zurücksetzen“. |
| „Unbekannter oder gesperrter NFC-Tag“ | Tag in den Einstellungen freigeben oder neu beschreiben. |
| Server startet nicht | Protokoll ansehen: `tail -50 /Users/Shared/Zeiterfassung/server.log` |
| Neustart des Servers | `sudo launchctl kickstart -k system/de.praxis.zeiterfassung` |

## Datenschutz (kurz)

- Rechtsgrundlage ist das Arbeitsverhältnis und die gesetzliche Pflicht zur Zeiterfassung (Art. 6 DSGVO, § 26 BDSG). Eine Einwilligung ist nicht nötig.
- Die Mitarbeiter mit einem einseitigen Infoblatt (Art. 13 DSGVO) informieren und die Zeiterfassung ins Verarbeitungsverzeichnis aufnehmen.
- Gespeichert werden nur Stempelzeiten, Abwesenheiten (bei Krankheit nur der Zeitraum, nie eine Diagnose) und die IP-Adresse beim Stempeln (für die Prüfung „im Praxis-WLAN“). Kein GPS.
- Kollegen sehen bei Abwesenheiten nur „abwesend“, den Grund sieht nur der Admin.
- Weil der Server in der Praxis steht, ist kein Auftragsverarbeitungsvertrag mit einem Cloud-Anbieter nötig.

Keine Rechtsberatung: Vor dem Start sollte das Lohnbüro kurz auf den Export und die Regeln schauen.

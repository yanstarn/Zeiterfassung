# Rechenregeln und Standardwerte

Solange noch nicht alles geklärt ist, arbeitet die App mit diesen Standardwerten. Alles Markierte lässt sich in der Admin-Oberfläche ändern.

## Stundenkonto

- Jeden Tag gilt: **Saldo = Ist + Gutschrift für Abwesenheit − Soll**. Die Tagessalden werden zum Stundenkonto aufsummiert.
- **Soll** kommt aus dem Arbeitszeitmodell des Mitarbeiters (Stunden je Wochentag, mit „gültig ab“). *Änderbar: Mitarbeiter → Arbeitszeitmodelle.*
- Gesetzliche Feiertage NRW: Soll = 0. Sie werden jedes Jahr automatisch aus dem Osterdatum berechnet.
- Zusätzliche freie Tage der Praxis: **Heiligabend und Silvester ganz frei**. *Änderbar: Einstellungen → Freie Tage (auch halbe Tage oder einmalige Brückentage).*
- Tage in der Zukunft zählen noch nicht, damit der laufende Monat nicht vorab im Minus steht.
- Das Stundenkonto beginnt am **Stichtag** (Standard 01.01.2027). Ältere Überstunden kommen als **Startsaldo** dazu. *Änderbar: Einstellungen und Zeiten → Stunden gutschreiben.*
- **Keine Rundung**: Es wird minutengenau gerechnet.

## Pausen (Arbeitszeitgesetz § 4)

- Mehr als 6 Stunden Arbeit: mindestens 30 Minuten Pause, mehr als 9 Stunden: mindestens 45 Minuten.
- Als Pause zählen gestempelte Pausen und Lücken zwischen Gehen und erneutem Kommen.
- Fehlt Pause, wird sie **automatisch abgezogen** und der Tag markiert. Der Abzug drückt die Zeit nie unter die Schwelle (6:10 h ohne Pause werden 6:00 h). *Abschaltbar: Einstellungen.*
- Hinweise in der Übersicht: mehr als 10 Stunden am Tag, weniger als 11 Stunden Ruhezeit, Ausstempeln vergessen, Arbeit an einem freien Tag.

## Stempeln

- In der App ist das **Praxislogo der Stempel-Knopf**. Nicht eingestempelt: antippen = Kommen. Während der Arbeit (auch per NFC-Tag oder Kurzbefehl) fragt die App mit zwei großen Knöpfen **„Pause“ oder „Feierabend“**, damit niemand versehentlich ausstempelt; in der Pause „Pause beenden“ oder „Feierabend“. Der Ring um das Logo zeigt den Status (grün eingestempelt, orange Pause, grau nicht da). *Logo änderbar: Einstellungen → Praxislogo.*
- **Rückfrage bei frühem Feierabend:** Fehlt noch mehr als eine Stunde zum Soll des Tages, fragt die App bzw. das Empfangs-Tablet „Wirklich Feierabend?“ und schlägt „Pause“ vor.
- **Aus Versehen ausgestempelt?** Wer am selben Tag wieder einstempelt, dem wird die Zeit dazwischen automatisch als Pause gewertet: Sie zählt nicht als Arbeitszeit, aber für die gesetzliche Pause. Es entsteht also kein Nachteil.
- Die Uhrzeit kommt immer vom Server, nicht vom Handy.
- Am NFC-Tag erkennt die App selbst, ob Kommen oder Gehen. Ein zweites Antippen innerhalb einer Minute wird ignoriert.
- Ohne Tag (Knopf in der App) außerhalb des Praxis-WLANs nur mit Kommentar; der Admin sieht diese Buchungen markiert. *Abschaltbar: Einstellungen.*
- Ein Handy pro Mitarbeiter: das erste Handy wird gebunden.
- **Offline-Stempeln (z.B. Hausbesuche):** Erreicht die App den Server nicht, speichert sie die Buchung auf dem Handy mit der Handy-Uhrzeit und sendet sie automatisch, sobald der Server wieder erreichbar ist (beim Öffnen der App und jede Minute, solange sie offen ist). Der Server nimmt Offline-Buchungen bis **7 Tage** rückwirkend an. *Änderbar: Einstellungen (0 = aus).*
  - Im Admin ist jede Offline-Buchung markiert („offline · übertragen am …“), in der Übersicht steht eine Liste der letzten 14 Tage, in der CSV-Tagesliste eine eigene Spalte.
  - Doppeltes Senden erzeugt keine Doppelbuchung. Lehnt der Server eine Buchung ab (zu alt, Monat abgeschlossen), zeigt die App das an und bietet einen Korrekturantrag an.
  - Weil die Uhrzeit vom Handy kommt, zeigt der Admin zusätzlich, wann übertragen wurde; mehr als einen Tag Verzögerung hebt die Übersicht hervor.
- **Empfangs-Tablet:** Wer kein Handy nutzt oder es vergessen hat, stempelt am Tablet am Empfang: Namen antippen, PIN (4 bis 6 Ziffern) eingeben. Nach 5 falschen PINs ist die Person 5 Minuten gesperrt. Das Tablet zeigt nur „da“, „Pause“ oder „nicht da“, nie den Grund einer Abwesenheit. Buchungen vom Tablet sind im Admin als „Empfangs-Tablet“ markiert.
- **Erinnerung „Noch eingestempelt?“:** Die App erinnert auf dem Handy, wenn man **60 Minuten** nach dem erwarteten Feierabend (Beginn + Soll + gesetzliche Pause) noch eingestempelt ist. Das funktioniert auch ohne Internet. *Änderbar: Einstellungen (0 = aus).*
- Buchungen werden nie gelöscht. Eine Korrektur durch den Admin ist eine neue Buchung mit Pflicht-Grund, die alte bleibt durchgestrichen sichtbar. Jede Änderung steht im Protokoll.
- Vergessen zu stempeln: Mitarbeiter stellt in der App einen Korrekturantrag, der Admin übernimmt ihn mit einem Klick.

## Abwesenheiten

| Art | Wirkung auf das Stundenkonto | Wer trägt ein |
|---|---|---|
| Urlaub | zählt wie Soll gearbeitet | Mitarbeiter beantragt, Admin genehmigt |
| Krank | zählt wie Soll gearbeitet (Entgeltfortzahlung) | Mitarbeiter meldet, gilt sofort |
| Kind krank | wie Krank (kein Minus im Konto) | Mitarbeiter meldet, gilt sofort |
| Freizeitausgleich | Soll wird vom Konto abgezogen (Überstundenabbau) | Mitarbeiter beantragt |
| Sonstiges (bezahlt) | zählt wie Soll gearbeitet | nur Admin |
| Unbezahlt | Soll entfällt, Konto unverändert | nur Admin |

- Halbe Tage sind möglich (nur für einzelne Tage).
- Nach 6 Wochen Krankheit am Stück erscheint ein Hinweis (Ende der Entgeltfortzahlung).
- Wird jemand im Urlaub krank (mit AU): Admin kürzt den Urlaub und trägt Krankheit ein.
- Betriebsferien: Admin → Abwesenheiten → „Alle“ als Mitarbeiter wählen.
- **Vertretung:** Beim Urlaubsantrag kann eine Kollegin oder ein Kollege als Vertretung gewählt werden; der Admin sieht sie beim Antrag und im Kalender.
- **Mindestbesetzung:** Pro Wochentag einstellbar (voreingestellt 0 = keine Prüfung). Würde ein Urlaubsantrag die Besetzung unter das Minimum drücken, steht das beim Antrag („unterbesetzt an 2 Tagen“). Der Kalender zeigt je Tag, wie viele eingeplant sind, und färbt zu dünne Tage rot; die Übersicht warnt für die nächsten 4 Wochen. Eingeplant ist, wer laut Arbeitszeitmodell an dem Tag Soll hat und nicht ganztägig abwesend ist. An Feiertagen und Tagen, an denen niemand Soll hat, gilt keine Mindestbesetzung.
- Wird ein Antrag genehmigt oder abgelehnt, zeigt die App das beim nächsten Öffnen als Mitteilung. Im Admin steht die Zahl offener Anträge im Menü und im Browser-Tab und aktualisiert sich alle 2 Minuten.

## Urlaub

- Anspruch pro Jahr laut Arbeitszeitmodell (vertragliche Tage). Gesetzliches Minimum: 20 Tage bei 5 Arbeitstagen pro Woche, bei weniger Tagen anteilig.
- Eintritt oder Austritt im Jahr: **1/12 pro vollem Monat**, ab einem halben Tag wird aufgerundet (§ 5 BUrlG).
- Urlaubstage zählen nur an Tagen mit Soll > 0, also ohne Wochenende, Feiertage und freie Tage laut Modell.
- Resturlaub wird ins nächste Jahr übertragen und mit dem Hinweis „bitte bis 31.03. nehmen“ angezeigt. Er verfällt **nicht automatisch**, weil der Verfall nur gilt, wenn der Arbeitgeber rechtzeitig schriftlich darauf hingewiesen hat. Verfall oder Übernahme bucht der Admin als Urlaubskorrektur.

## Überstunden

- Werden fortlaufend gesammelt, ohne Obergrenze.
- Warnung in der Übersicht ab **40 Stunden**. *Änderbar: Einstellungen.*
- Abbau durch Freizeitausgleich (Abwesenheit) oder Auszahlung (Admin → Zeiten → Stunden gutschreiben/auszahlen).

## Monatsabschluss und Lohnbüro

- Admin → Berichte: Monatsübersicht aller Mitarbeiter (Soll, Ist, Saldo, Konto gesamt, Urlaubs- und Krankheitstage).
- **CSV fürs Lohnbüro**: eine Zeile pro Mitarbeiter, Dezimalstunden mit Komma, Semikolon getrennt, öffnet direkt in Excel.
- **CSV Tagesliste**: alle Tage aller Mitarbeiter.
- **Stundenzettel zum Unterschreiben**: Admin → Zeiten → „Stundenzettel drucken“ für eine Person, oder Admin → Berichte → **„Alle Stundenzettel drucken / PDF“** für alle (eine Seite pro Person; im Druckdialog „Als PDF sichern“ wählen).
- **DATEV LODAS**: Admin → Berichte → „DATEV LODAS“ erzeugt eine Importdatei (ASCII, Bewegungsdaten) fürs Lohnbüro. Übergeben werden je Mitarbeiter die Werte, für die unter Einstellungen eine Lohnart eingetragen ist: Arbeitsstunden, Überstunden des Monats, Urlaubs-, Krankheits- und Kind-krank-Tage. Bearbeitungsschlüssel 1 = Stunden, 10 = Tage. Berater- und Mandantennummer, Lohnarten und Personalnummern müssen gepflegt sein. **Bitte einmal mit dem Lohnbüro abstimmen**, welche Lohnarten sie erwarten, und die erste Datei gemeinsam testen.
- **Monat abschließen** friert die Werte ein und sperrt Änderungen in diesem Monat. Entsperren ist möglich und wird protokolliert.

## Offene Fragen an die Praxis

Diese Punkte bestimmen, ob die Standardwerte passen:

1. Arbeitszeitmodelle und Urlaubstage aller Mitarbeiter.
2. Überstunden: Obergrenze, Auszahlung oder nur Freizeitausgleich?
3. Welches Format braucht das Lohnbüro (CSV oder DATEV LODAS, und welche Lohnarten)?
4. Haben alle ein Smartphone und wollen es nutzen? Sonst stempeln sie am Empfangs-Tablet mit PIN.
5. Sind Heiligabend und Silvester ganz, halb oder gar nicht frei?
6. Wie viele Personen müssen je Wochentag mindestens da sein (Mindestbesetzung)?

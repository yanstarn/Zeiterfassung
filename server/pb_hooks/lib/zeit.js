/**
 * Rechenkern der Zeiterfassung.
 *
 * Reine Funktionen ohne PocketBase-Abhängigkeit: läuft im PocketBase-JSVM
 * (per require) und unter Node (für die Tests in server/tests).
 *
 * Konventionen:
 *  - Datum immer als String "YYYY-MM-DD" (Ortszeit Europe/Berlin).
 *  - Zeitpunkte als Millisekunden seit 1970 (UTC).
 *  - Dauern in Minuten (ganze Zahlen).
 *  - Wochentag: 0 = Montag … 6 = Sonntag.
 */

// ---------------------------------------------------------------------------
// Datum und Zeitzone
// ---------------------------------------------------------------------------

function pad(n) {
  return (n < 10 ? "0" : "") + n;
}

function datumAusUtc(y, m, d) {
  // m: 1..12
  var dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() + "-" + pad(dt.getUTCMonth() + 1) + "-" + pad(dt.getUTCDate());
}

function teile(datum) {
  var p = String(datum).substring(0, 10).split("-");
  return { y: parseInt(p[0], 10), m: parseInt(p[1], 10), d: parseInt(p[2], 10) };
}

function plusTage(datum, n) {
  var t = teile(datum);
  return datumAusUtc(t.y, t.m, t.d + n);
}

function plusMonate(datum, n) {
  var t = teile(datum);
  var ziel = new Date(Date.UTC(t.y, t.m - 1 + n, 1));
  var letzter = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  return datumAusUtc(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, Math.min(t.d, letzter));
}

/** 0 = Montag … 6 = Sonntag */
function wochentag(datum) {
  var t = teile(datum);
  var w = new Date(Date.UTC(t.y, t.m - 1, t.d)).getUTCDay(); // 0 = So
  return (w + 6) % 7;
}

function letzterSonntag(jahr, monat) {
  // monat 1..12, liefert Tag im Monat
  var letzter = new Date(Date.UTC(jahr, monat, 0));
  return letzter.getUTCDate() - letzter.getUTCDay();
}

/** Abstand Europe/Berlin zu UTC in Minuten (60 oder 120) für einen UTC-Zeitpunkt. */
function berlinOffset(ms) {
  var j = new Date(ms).getUTCFullYear();
  var beginn = Date.UTC(j, 2, letzterSonntag(j, 3), 1, 0, 0); // 01:00 UTC
  var ende = Date.UTC(j, 9, letzterSonntag(j, 10), 1, 0, 0);
  return ms >= beginn && ms < ende ? 120 : 60;
}

/** UTC-Zeitpunkt -> { datum, minute } in Ortszeit Berlin. */
function ortszeit(ms) {
  var lokal = new Date(ms + berlinOffset(ms) * 60000);
  return {
    datum: lokal.getUTCFullYear() + "-" + pad(lokal.getUTCMonth() + 1) + "-" + pad(lokal.getUTCDate()),
    minute: lokal.getUTCHours() * 60 + lokal.getUTCMinutes(),
  };
}

/** Ortszeit Berlin (datum + Minuten seit Mitternacht) -> UTC-Millisekunden. */
function utcAusOrtszeit(datum, minute) {
  var t = teile(datum);
  var naiv = Date.UTC(t.y, t.m - 1, t.d, 0, minute || 0, 0);
  var ms = naiv - 60 * 60000; // erste Schätzung mit Winterzeit
  ms = naiv - berlinOffset(ms) * 60000;
  return naiv - berlinOffset(ms) * 60000;
}

function uhrzeit(minute) {
  if (minute === null || minute === undefined) return "";
  var m = Math.round(minute);
  return pad(Math.floor(m / 60)) + ":" + pad(m % 60);
}

/** Minuten als "+1:30" / "-0:15" */
function stunden(minuten, mitVorzeichen) {
  var m = Math.round(minuten || 0);
  var vz = m < 0 ? "-" : mitVorzeichen ? "+" : "";
  m = Math.abs(m);
  return vz + Math.floor(m / 60) + ":" + pad(m % 60);
}

/** Akzeptiert ms, Date, ISO-String oder PocketBase-Datumsstring ("2026-12-19 08:00:00.000Z"). */
function zuMs(wert) {
  if (wert === null || wert === undefined || wert === "") return null;
  if (typeof wert === "number") return wert;
  if (wert instanceof Date) return wert.getTime();
  var s = String(wert).trim().replace(" ", "T");
  if (s.length === 10) s += "T00:00:00Z";
  if (!/[zZ]$|[+-]\d\d:?\d\d$/.test(s)) s += "Z";
  var ms = Date.parse(s);
  return isNaN(ms) ? null : ms;
}

/** Datumsfeld aus PocketBase ("2027-01-04 00:00:00.000Z" oder "2027-01-04") -> "2027-01-04" */
function nurDatum(wert) {
  if (!wert) return "";
  return String(wert).substring(0, 10);
}

// ---------------------------------------------------------------------------
// Feiertage NRW
// ---------------------------------------------------------------------------

/** Ostersonntag nach der Gaußschen Osterformel (anonymer gregorianischer Algorithmus). */
function ostersonntag(jahr) {
  var a = jahr % 19;
  var b = Math.floor(jahr / 100);
  var c = jahr % 100;
  var d = Math.floor(b / 4);
  var e = b % 4;
  var f = Math.floor((b + 8) / 25);
  var g = Math.floor((b - f + 1) / 3);
  var h = (19 * a + b - d - g + 15) % 30;
  var i = Math.floor(c / 4);
  var k = c % 4;
  var l = (32 + 2 * e + 2 * i - h - k) % 7;
  var m = Math.floor((a + 11 * h + 22 * l) / 451);
  var monat = Math.floor((h + l - 7 * m + 114) / 31);
  var tag = ((h + l - 7 * m + 114) % 31) + 1;
  return datumAusUtc(jahr, monat, tag);
}

var _feiertagCache = {};

/** Gesetzliche Feiertage in Nordrhein-Westfalen: { "YYYY-MM-DD": "Name" } */
function feiertageNRW(jahr) {
  if (_feiertagCache[jahr]) return _feiertagCache[jahr];
  var o = ostersonntag(jahr);
  var f = {};
  f[jahr + "-01-01"] = "Neujahr";
  f[plusTage(o, -2)] = "Karfreitag";
  f[o] = "Ostersonntag";
  f[plusTage(o, 1)] = "Ostermontag";
  f[jahr + "-05-01"] = "Tag der Arbeit";
  f[plusTage(o, 39)] = "Christi Himmelfahrt";
  f[plusTage(o, 49)] = "Pfingstsonntag";
  f[plusTage(o, 50)] = "Pfingstmontag";
  f[plusTage(o, 60)] = "Fronleichnam";
  f[jahr + "-10-03"] = "Tag der Deutschen Einheit";
  f[jahr + "-11-01"] = "Allerheiligen";
  f[jahr + "-12-25"] = "1. Weihnachtstag";
  f[jahr + "-12-26"] = "2. Weihnachtstag";
  _feiertagCache[jahr] = f;
  return f;
}

function feiertag(datum) {
  return feiertageNRW(teile(datum).y)[datum] || null;
}

// ---------------------------------------------------------------------------
// Einstellungen und Arbeitszeitmodell
// ---------------------------------------------------------------------------

var STANDARD_EINSTELLUNGEN = {
  praxisname: "Praxis",
  pausen_automatisch: true,
  // Zusätzliche (halbe) freie Tage der Praxis, Format MM-TT. anteil 1 = ganzer Tag frei.
  freie_tage: [
    { tag: "12-24", name: "Heiligabend", anteil: 1 },
    { tag: "12-31", name: "Silvester", anteil: 1 },
  ],
  ueberstunden_warnung_minuten: 40 * 60,
  // Wie viele Tage eine offline erfasste Buchung alt sein darf, wenn sie übertragen wird (0 = aus)
  offline_max_tage: 7,
  // Erinnerung „Noch eingestempelt?“ so viele Minuten nach dem Soll-Ende (0 = aus)
  erinnerung_minuten: 60,
  // Ab diesem Tag führt die App das Stundenkonto (älteres steckt im Startsaldo).
  startdatum: "2027-01-01",
};

function einstellungenMitStandard(e) {
  var r = {};
  var k;
  for (k in STANDARD_EINSTELLUNGEN) r[k] = STANDARD_EINSTELLUNGEN[k];
  if (e) {
    for (k in e) {
      if (e[k] !== undefined && e[k] !== null && e[k] !== "") r[k] = e[k];
    }
  }
  if (typeof r.freie_tage === "string") {
    try {
      r.freie_tage = JSON.parse(r.freie_tage);
    } catch (err) {
      r.freie_tage = [];
    }
  }
  if (!Array.isArray(r.freie_tage)) r.freie_tage = [];
  return r;
}

var WOCHENTAG_FELDER = ["soll_mo", "soll_di", "soll_mi", "soll_do", "soll_fr", "soll_sa", "soll_so"];
var WOCHENTAG_NAMEN = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

/** Gültiges Modell für ein Datum: das mit dem spätesten gueltig_ab <= datum. */
function modellFuer(datum, modelle) {
  var best = null;
  for (var i = 0; i < (modelle || []).length; i++) {
    var m = modelle[i];
    var ab = nurDatum(m.gueltig_ab);
    if (ab <= datum && (!best || ab > nurDatum(best.gueltig_ab))) best = m;
  }
  return best;
}

function imArbeitsverhaeltnis(datum, ma) {
  if (ma && ma.eintritt && datum < nurDatum(ma.eintritt)) return false;
  if (ma && ma.austritt && datum > nurDatum(ma.austritt)) return false;
  return true;
}

/**
 * Soll-Minuten eines Tages.
 * Liefert { soll, vertragSoll, feiertag, freierTag }.
 * vertragSoll = Soll laut Modell ohne Feiertage (für Anzeige).
 */
function sollTag(datum, ma, modelle, einstellungen) {
  var e = einstellungenMitStandard(einstellungen);
  var r = { soll: 0, vertragSoll: 0, feiertag: null, freierTag: null };
  if (!imArbeitsverhaeltnis(datum, ma)) return r;
  var m = modellFuer(datum, modelle);
  if (!m) return r;
  var basis = Number(m[WOCHENTAG_FELDER[wochentag(datum)]]) || 0;
  r.vertragSoll = basis;
  r.feiertag = feiertag(datum);
  if (r.feiertag) return r;
  var anteil = 0;
  var mmtt = datum.substring(5);
  for (var i = 0; i < e.freie_tage.length; i++) {
    var ft = e.freie_tage[i];
    if (ft && (ft.tag === mmtt || ft.tag === datum)) {
      anteil = Math.max(anteil, ft.anteil === undefined ? 1 : Number(ft.anteil));
      r.freierTag = ft.name || "frei";
    }
  }
  r.soll = Math.round(basis * (1 - Math.min(1, anteil)));
  return r;
}

// ---------------------------------------------------------------------------
// Buchungen
// ---------------------------------------------------------------------------

var BUCHUNGSTYPEN = ["kommen", "gehen", "pause_start", "pause_ende", "storno"];

/**
 * Entfernt ersetzte und stornierte Buchungen.
 * Eine Korrektur ist eine neue Buchung mit `ersetzt` = id der alten.
 * Typ "storno" ersetzt die alte Buchung durch nichts.
 */
function wirksameBuchungen(buchungen) {
  var ersetzt = {};
  var i;
  for (i = 0; i < buchungen.length; i++) {
    if (buchungen[i].ersetzt) ersetzt[buchungen[i].ersetzt] = true;
  }
  var r = [];
  for (i = 0; i < buchungen.length; i++) {
    var b = buchungen[i];
    if (ersetzt[b.id] || b.typ === "storno") continue;
    r.push({
      id: b.id,
      typ: b.typ,
      ms: zuMs(b.zeitpunkt),
      quelle: b.quelle,
      im_praxisnetz: b.im_praxisnetz,
      offline: !!b.offline,
      uebertragenMs: b.offline ? zuMs(b.created) : null,
    });
  }
  r.sort(function (a, b) {
    return a.ms - b.ms;
  });
  return r;
}

/** Status nach der letzten Buchung: "aus" | "da" | "pause" */
function statusNach(buchungenSortiert) {
  var s = "aus";
  for (var i = 0; i < buchungenSortiert.length; i++) {
    var t = buchungenSortiert[i].typ;
    if (t === "kommen") s = "da";
    else if (t === "gehen") s = "aus";
    else if (t === "pause_start" && s === "da") s = "pause";
    else if (t === "pause_ende" && s === "pause") s = "da";
  }
  return s;
}

/**
 * Welcher Buchungstyp entsteht beim Stempeln?
 * wunsch "auto" (NFC): kommen wenn aus, sonst gehen (eine laufende Pause wird damit beendet).
 */
function naechsterTyp(status, wunsch) {
  wunsch = wunsch || "auto";
  if (wunsch === "auto") return status === "aus" ? "kommen" : "gehen";
  var erlaubt = {
    aus: ["kommen"],
    da: ["gehen", "pause_start"],
    pause: ["pause_ende", "gehen"],
  };
  if (erlaubt[status].indexOf(wunsch) === -1) {
    var texte = {
      aus: "Du bist nicht eingestempelt.",
      da: "Du bist bereits eingestempelt.",
      pause: "Du bist gerade in der Pause.",
    };
    throw new Error(texte[status] + " Aktion '" + wunsch + "' ist nicht möglich.");
  }
  return wunsch;
}

/**
 * Zieht fehlende Pausen nach ArbZG §4 ab: > 6 h -> 30 min, > 9 h -> 45 min.
 * Der Abzug drückt die Arbeitszeit nie unter die jeweilige Schwelle.
 */
function pausenAbzug(arbeit, pause) {
  var abzug = 0;
  for (var runde = 0; runde < 3; runde++) {
    var pflicht = arbeit > 540 ? 45 : arbeit > 360 ? 30 : 0;
    if (pause >= pflicht) break;
    var schwelle = pflicht === 45 ? 540 : 360;
    var d = Math.min(pflicht - pause, arbeit - schwelle);
    if (d <= 0) break;
    arbeit -= d;
    pause += d;
    abzug += d;
  }
  return { arbeit: arbeit, pause: pause, abzug: abzug };
}

/**
 * Ist-Zeit eines Tages aus seinen (wirksamen, sortierten) Buchungen.
 * opts.jetztMs: wenn gesetzt und der Tag offen ist, wird bis jetzt gerechnet.
 */
function tagesIst(buchungen, opts) {
  opts = opts || {};
  var r = {
    arbeit: 0,
    pause: 0,
    pauseGestempelt: 0,
    pausenabzug: 0,
    beginnMs: null,
    endeMs: null,
    status: "aus",
    offen: false,
    hinweise: [],
  };
  var status = "aus";
  var segStart = null;
  var pauseStart = null;
  var letzteGehen = null;
  for (var i = 0; i < buchungen.length; i++) {
    var b = buchungen[i];
    if (b.typ === "kommen") {
      if (status !== "aus") {
        r.hinweise.push("doppelt_kommen");
        continue;
      }
      if (r.beginnMs === null) r.beginnMs = b.ms;
      if (letzteGehen !== null) r.pause += Math.round((b.ms - letzteGehen) / 60000);
      segStart = b.ms;
      status = "da";
    } else if (b.typ === "pause_start") {
      if (status !== "da") continue;
      r.arbeit += (b.ms - segStart) / 60000;
      pauseStart = b.ms;
      status = "pause";
    } else if (b.typ === "pause_ende") {
      if (status !== "pause") continue;
      var p = (b.ms - pauseStart) / 60000;
      r.pause += p;
      r.pauseGestempelt += p;
      segStart = b.ms;
      status = "da";
    } else if (b.typ === "gehen") {
      if (status === "aus") {
        r.hinweise.push("gehen_ohne_kommen");
        continue;
      }
      if (status === "da") r.arbeit += (b.ms - segStart) / 60000;
      if (status === "pause") {
        var p2 = (b.ms - pauseStart) / 60000;
        r.pause += p2;
        r.pauseGestempelt += p2;
      }
      r.endeMs = b.ms;
      letzteGehen = b.ms;
      status = "aus";
    }
  }
  r.status = status;
  if (status !== "aus") {
    if (opts.jetztMs) {
      r.offen = true;
      if (status === "da") r.arbeit += Math.max(0, (opts.jetztMs - segStart) / 60000);
      if (status === "pause") r.pause += Math.max(0, (opts.jetztMs - pauseStart) / 60000);
    } else {
      r.hinweise.push("ausstempeln_vergessen");
    }
  }
  r.arbeit = Math.round(r.arbeit);
  r.pause = Math.round(r.pause);
  r.pauseGestempelt = Math.round(r.pauseGestempelt);
  if (opts.pausenAutomatisch !== false && !r.offen) {
    var a = pausenAbzug(r.arbeit, r.pause);
    if (a.abzug > 0) {
      r.arbeit = a.arbeit;
      r.pause = a.pause;
      r.pausenabzug = a.abzug;
      r.hinweise.push("pause_abgezogen");
    }
  }
  if (r.arbeit > 600) r.hinweise.push("ueber_10_stunden");
  return r;
}

// ---------------------------------------------------------------------------
// Abwesenheiten
// ---------------------------------------------------------------------------

var ABWESENHEITSARTEN = {
  urlaub: { name: "Urlaub", gutschrift: true },
  krank: { name: "Krank", gutschrift: true },
  kind_krank: { name: "Kind krank", gutschrift: true },
  freizeitausgleich: { name: "Freizeitausgleich", gutschrift: false },
  sonstiges: { name: "Sonstiges (bezahlt)", gutschrift: true },
  unbezahlt: { name: "Unbezahlt", gutschrift: false, sollEntfaellt: true },
};

function abwesenheitAm(datum, abwesenheiten, status) {
  status = status || "genehmigt";
  for (var i = 0; i < (abwesenheiten || []).length; i++) {
    var a = abwesenheiten[i];
    if (a.status !== status) continue;
    if (nurDatum(a.von) <= datum && datum <= nurDatum(a.bis || a.von)) return a;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Stundenkonto
// ---------------------------------------------------------------------------

/**
 * Berechnet Tageszeilen und Summen für einen Zeitraum.
 *
 * daten = {
 *   mitarbeiter: { eintritt, austritt },
 *   modelle: [...], buchungen: [...], abwesenheiten: [...],
 *   saldobuchungen: [{ datum, minuten, art, grund }],
 *   einstellungen: {...}, jetztMs
 * }
 */
function berechneZeitraum(von, bis, daten) {
  var e = einstellungenMitStandard(daten.einstellungen);
  var wirksam = wirksameBuchungen(daten.buchungen || []);
  var jetzt = daten.jetztMs || Date.now();
  var heute = ortszeit(jetzt).datum;

  // Buchungen nach Ortsdatum gruppieren
  var proTag = {};
  for (var i = 0; i < wirksam.length; i++) {
    var d = ortszeit(wirksam[i].ms).datum;
    (proTag[d] = proTag[d] || []).push(wirksam[i]);
  }
  // letztes "gehen" vor dem Zeitraum für die Ruhezeitprüfung
  var letztesEnde = null;
  for (i = 0; i < wirksam.length; i++) {
    if (ortszeit(wirksam[i].ms).datum < von && wirksam[i].typ === "gehen") letztesEnde = wirksam[i].ms;
  }

  var tage = [];
  var summe = { soll: 0, ist: 0, gutschrift: 0, saldo: 0, korrekturen: 0, gesamt: 0 };
  for (var datum = von; datum <= bis; datum = plusTage(datum, 1)) {
    var s = sollTag(datum, daten.mitarbeiter, daten.modelle, e);
    var bs = proTag[datum] || [];
    var ist = tagesIst(bs, {
      jetztMs: datum === heute ? jetzt : null,
      pausenAutomatisch: e.pausen_automatisch,
    });
    if (datum > heute) ist.hinweise = [];
    var abw = abwesenheitAm(datum, daten.abwesenheiten, "genehmigt");
    var soll = s.soll;
    var gutschrift = 0;
    if (abw && soll > 0) {
      var art = ABWESENHEITSARTEN[abw.art] || ABWESENHEITSARTEN.sonstiges;
      var faktor = abw.halbtag ? 0.5 : 1;
      if (art.sollEntfaellt) soll = Math.round(soll * (1 - faktor));
      else if (art.gutschrift) gutschrift = Math.round(soll * faktor);
    }
    // Zukunft: kein Soll verrechnen (sonst stünde der Monat vorab im Minus)
    var zukunft = datum > heute;
    if (zukunft) {
      soll = 0;
      gutschrift = 0;
    }
    if (bs.length && ist.beginnMs !== null && letztesEnde !== null) {
      var ruhe = (ist.beginnMs - letztesEnde) / 60000;
      if (ruhe < 660) ist.hinweise.push("ruhezeit_unter_11_stunden");
    }
    if (ist.endeMs !== null) letztesEnde = ist.endeMs;
    if (bs.length && soll === 0 && !s.vertragSoll && !abw && !zukunft) ist.hinweise.push("arbeit_an_freiem_tag");

    var saldo = ist.arbeit + gutschrift - soll;
    var zeile = {
      datum: datum,
      wochentag: WOCHENTAG_NAMEN[wochentag(datum)],
      soll: soll,
      vertragSoll: s.vertragSoll,
      ist: ist.arbeit,
      gutschrift: gutschrift,
      saldo: saldo,
      pause: ist.pause,
      pausenabzug: ist.pausenabzug,
      beginn: ist.beginnMs !== null ? uhrzeit(ortszeit(ist.beginnMs).minute) : "",
      ende: ist.endeMs !== null ? uhrzeit(ortszeit(ist.endeMs).minute) : "",
      status: ist.status,
      offen: ist.offen,
      feiertag: s.feiertag,
      freierTag: s.freierTag,
      abwesenheit: abw ? { id: abw.id, art: abw.art, halbtag: !!abw.halbtag } : null,
      buchungen: bs.map(function (b) {
        return {
          id: b.id,
          typ: b.typ,
          uhrzeit: uhrzeit(ortszeit(b.ms).minute),
          quelle: b.quelle,
          im_praxisnetz: b.im_praxisnetz,
          offline: b.offline,
        };
      }),
      offline: bs.some(function (b) {
        return b.offline;
      }),
      hinweise: ist.hinweise,
      zukunft: zukunft,
    };
    tage.push(zeile);
    summe.soll += soll;
    summe.ist += ist.arbeit;
    summe.gutschrift += gutschrift;
    summe.saldo += saldo;
  }
  var sb = daten.saldobuchungen || [];
  for (i = 0; i < sb.length; i++) {
    var sd = nurDatum(sb[i].datum);
    if (sd >= von && sd <= bis) summe.korrekturen += Number(sb[i].minuten) || 0;
  }
  summe.gesamt = summe.saldo + summe.korrekturen;
  return { von: von, bis: bis, tage: tage, summe: summe };
}

/** Gesamtsaldo seit Eintritt bzw. Startdatum bis einschließlich `bis`. */
function gesamtSaldo(bis, daten) {
  var start = daten.mitarbeiter && daten.mitarbeiter.eintritt ? nurDatum(daten.mitarbeiter.eintritt) : null;
  var e = einstellungenMitStandard(daten.einstellungen);
  var stichtag = nurDatum(e.startdatum) || "2027-01-01";
  if (!start || start < stichtag) start = stichtag;
  var fruehestes = start;
  if (bis < fruehestes) return { von: fruehestes, bis: bis, saldo: 0 };
  var z = berechneZeitraum(fruehestes, bis, daten);
  // Saldobuchungen vor dem Start (z.B. Startsaldo mit Datum 31.12.) mitzählen
  var vorher = 0;
  (daten.saldobuchungen || []).forEach(function (s) {
    if (nurDatum(s.datum) < fruehestes) vorher += Number(s.minuten) || 0;
  });
  return { von: fruehestes, bis: bis, saldo: z.summe.gesamt + vorher, zeitraum: z };
}

// ---------------------------------------------------------------------------
// Urlaub
// ---------------------------------------------------------------------------

function vollMonate(start, endeExklusiv) {
  var n = 0;
  while (plusMonate(start, n + 1) <= endeExklusiv) n++;
  return n;
}

function rundeUrlaub(tage) {
  // BUrlG §5 Abs. 2: Bruchteile von mindestens einem halben Tag werden aufgerundet.
  var ganz = Math.floor(tage);
  var rest = tage - ganz;
  if (rest >= 0.5) return ganz + 1;
  return Math.round(tage * 100) / 100;
}

/** Urlaubsanspruch eines Kalenderjahres (anteilig bei Eintritt/Austritt im Jahr). */
function urlaubsanspruch(jahr, ma, modelle) {
  var jStart = jahr + "-01-01";
  var jEndeEx = jahr + 1 + "-01-01";
  var start = ma && ma.eintritt && nurDatum(ma.eintritt) > jStart ? nurDatum(ma.eintritt) : jStart;
  var endeEx = ma && ma.austritt && plusTage(nurDatum(ma.austritt), 1) < jEndeEx ? plusTage(nurDatum(ma.austritt), 1) : jEndeEx;
  if (start >= endeEx) return 0;
  var m = modellFuer(start, modelle);
  if (!m) {
    // erstes Modell im Jahr nehmen
    var sortiert = (modelle || []).slice().sort(function (a, b) {
      return nurDatum(a.gueltig_ab) < nurDatum(b.gueltig_ab) ? -1 : 1;
    });
    for (var i = 0; i < sortiert.length; i++) {
      if (nurDatum(sortiert[i].gueltig_ab) < endeEx) {
        m = sortiert[i];
        break;
      }
    }
  }
  if (!m) return 0;
  var tage = Number(m.urlaubstage_jahr) || 0;
  if (start === jStart && endeEx === jEndeEx) return tage;
  return rundeUrlaub((tage * vollMonate(start, endeEx)) / 12);
}

/** Zählt Urlaubstage (Arbeitstage mit Soll > 0) einer Abwesenheit, optional nur innerhalb eines Jahres. */
function arbeitstage(von, bis, ma, modelle, einstellungen, halbtag, jahr) {
  var n = 0;
  von = nurDatum(von);
  bis = nurDatum(bis || von);
  for (var d = von; d <= bis; d = plusTage(d, 1)) {
    if (jahr && teile(d).y !== jahr) continue;
    if (sollTag(d, ma, modelle, einstellungen).soll > 0) n += halbtag ? 0.5 : 1;
  }
  return n;
}

/**
 * Urlaubskonto eines Jahres.
 * daten = { mitarbeiter, modelle, abwesenheiten, urlaubskorrekturen: [{jahr, tage}], einstellungen }
 */
function urlaubskonto(jahr, daten) {
  var e = einstellungenMitStandard(daten.einstellungen);
  var startjahr = e.startdatum ? teile(nurDatum(e.startdatum)).y : jahr;
  if (daten.mitarbeiter && daten.mitarbeiter.eintritt) {
    startjahr = Math.max(startjahr, teile(nurDatum(daten.mitarbeiter.eintritt)).y);
  }
  var uebertrag = 0;
  var vorjahr = null;
  if (jahr > startjahr) {
    vorjahr = urlaubskonto(jahr - 1, daten);
    uebertrag = vorjahr.rest;
  }
  var anspruch = jahr >= startjahr ? urlaubsanspruch(jahr, daten.mitarbeiter, daten.modelle) : 0;
  var korrekturen = 0;
  (daten.urlaubskorrekturen || []).forEach(function (k) {
    if (Number(k.jahr) === jahr) korrekturen += Number(k.tage) || 0;
  });
  var genommen = 0;
  var beantragt = 0;
  (daten.abwesenheiten || []).forEach(function (a) {
    if (a.art !== "urlaub") return;
    var n = arbeitstage(a.von, a.bis, daten.mitarbeiter, daten.modelle, e, a.halbtag, jahr);
    if (a.status === "genehmigt") genommen += n;
    else if (a.status === "beantragt") beantragt += n;
  });
  var rest = uebertrag + anspruch + korrekturen - genommen;
  return {
    jahr: jahr,
    anspruch: anspruch,
    uebertrag: uebertrag,
    uebertragVerfaelltAm: uebertrag > 0 ? jahr + "-03-31" : null,
    korrekturen: korrekturen,
    genommen: genommen,
    beantragt: beantragt,
    rest: Math.round(rest * 100) / 100,
    restNachAntraegen: Math.round((rest - beantragt) * 100) / 100,
  };
}

// ---------------------------------------------------------------------------
// Netz (Praxis-WLAN)
// ---------------------------------------------------------------------------

function ipZuZahl(ip) {
  var p = String(ip).split(".");
  if (p.length !== 4) return null;
  var n = 0;
  for (var i = 0; i < 4; i++) {
    var x = parseInt(p[i], 10);
    if (isNaN(x) || x < 0 || x > 255) return null;
    n = n * 256 + x;
  }
  return n;
}

/** Prüft, ob eine IPv4-Adresse in einer der Netze ("192.168.178.0/24, 10.0.0.0/8") liegt. */
function ipImNetz(ip, netze) {
  if (!ip) return false;
  ip = String(ip).replace(/^::ffff:/, "");
  if (ip === "127.0.0.1" || ip === "::1") return true;
  var n = ipZuZahl(ip);
  if (n === null) return false;
  var liste = String(netze || "")
    .split(/[,\s;]+/)
    .filter(function (x) {
      return x;
    });
  for (var i = 0; i < liste.length; i++) {
    var teil = liste[i].split("/");
    var basis = ipZuZahl(teil[0]);
    var bits = teil.length > 1 ? parseInt(teil[1], 10) : 32;
    if (basis === null || isNaN(bits)) continue;
    var block = Math.pow(2, 32 - bits);
    if (Math.floor(n / block) === Math.floor(basis / block)) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function csvFeld(v) {
  var s = v === null || v === undefined ? "" : String(v);
  if (/[";\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function dezimalStunden(minuten) {
  return (Math.round((minuten / 60) * 100) / 100).toFixed(2).replace(".", ",");
}

var HINWEIS_TEXTE = {
  doppelt_kommen: "Doppeltes Kommen",
  gehen_ohne_kommen: "Gehen ohne Kommen",
  ausstempeln_vergessen: "Ausstempeln vergessen",
  pause_abgezogen: "Pause automatisch abgezogen",
  ueber_10_stunden: "Über 10 Stunden",
  ruhezeit_unter_11_stunden: "Ruhezeit unter 11 Stunden",
  arbeit_an_freiem_tag: "Arbeit an freiem Tag",
};

// ---------------------------------------------------------------------------
// Mindestbesetzung
// ---------------------------------------------------------------------------

var BESETZUNG_TAGE = ["mo", "di", "mi", "do", "fr", "sa", "so"];

/**
 * Wer ist an welchem Tag eingeplant? Eingeplant ist, wer laut Modell Soll hat
 * und keine genehmigte (oder als zusatz übergebene) ganztägige Abwesenheit.
 * personen: [{ id, name, mitarbeiter, modelle, abwesenheiten }]
 * Ergebnis je Tag: { datum, geplant, min, unter, abwesend: [namen] }
 */
function besetzungsPlan(von, bis, personen, einstellungen, zusatz) {
  var min = (einstellungen && einstellungen.mindestbesetzung) || {};
  var tage = [];
  for (var d = von; d <= bis; d = plusTage(d, 1)) {
    var geplant = 0;
    var mitSoll = 0;
    var abwesend = [];
    for (var i = 0; i < personen.length; i++) {
      var p = personen[i];
      if (sollTag(d, p.mitarbeiter, p.modelle, einstellungen).soll <= 0) continue;
      mitSoll++;
      var abw = abwesenheitAm(d, p.abwesenheiten, "genehmigt");
      if (!abw && zusatz && zusatz.mitarbeiter === p.id && nurDatum(zusatz.von) <= d && d <= nurDatum(zusatz.bis || zusatz.von)) abw = zusatz;
      if (abw && !abw.halbtag) abwesend.push(p.name);
      else geplant++;
    }
    // Hat niemand Soll (Feiertag, Praxis zu), gilt keine Mindestbesetzung
    var m = mitSoll ? Number(min[BESETZUNG_TAGE[wochentag(d)]]) || 0 : 0;
    tage.push({ datum: d, geplant: geplant, min: m, unter: m > 0 && geplant < m, abwesend: abwesend });
  }
  return tage;
}

// ---------------------------------------------------------------------------
// DATEV LODAS (ASCII-Import Bewegungsdaten)
// ---------------------------------------------------------------------------

/**
 * Welche Werte als welche Lohnart übergeben werden. Bearbeitungsschlüssel (BS):
 * 1 = Stunden, 10 = Tage. Lohnart leer = nicht übergeben.
 */
var DATEV_WERTE = [
  { schluessel: "stunden", name: "Arbeitsstunden (Ist)", bs: 1, wert: function (z) { return (z.ist || 0) / 60; } },
  { schluessel: "ueberstunden", name: "Überstunden des Monats", bs: 1, wert: function (z) { return Math.max(0, z.saldoMonat || 0) / 60; } },
  { schluessel: "urlaub", name: "Urlaubstage", bs: 10, wert: function (z) { return z.urlaubstage || 0; } },
  { schluessel: "krank", name: "Krankheitstage", bs: 10, wert: function (z) { return z.kranktage || 0; } },
  { schluessel: "kind_krank", name: "Kind krank (Tage)", bs: 10, wert: function (z) { return z.kindKranktage || 0; } },
];

/** Lohnarten-Einstellung lesen: { stunden: "100" } oder { stunden: { la: "100", bs: 1 } }. */
function datevLohnart(einstellungen, schluessel, standardBs) {
  var la = ((einstellungen && einstellungen.datev_lohnarten) || {})[schluessel];
  if (la && typeof la === "object") return { la: String(la.la || "").trim(), bs: Number(la.bs) || standardBs };
  return { la: String(la || "").trim(), bs: standardBs };
}

/**
 * Erzeugt die LODAS-Importdatei für einen Monat.
 * Ergebnis: { text, ohnePersonalnummer: [namen], zeilen: Anzahl Bewegungsdaten }
 */
function datevLodas(monat, zeilen, einstellungen) {
  var e = einstellungen || {};
  var datum = "01." + monat.substring(5, 7) + "." + monat.substring(0, 4);
  var arten = DATEV_WERTE.map(function (w) {
    var l = datevLohnart(e, w.schluessel, w.bs);
    return { la: l.la, bs: l.bs, wert: w.wert };
  }).filter(function (a) { return a.la; });
  var daten = [];
  var ohne = [];
  zeilen.forEach(function (z) {
    var pnr = String(z.personalnummer || "").trim();
    if (!pnr) {
      ohne.push(z.name);
      return;
    }
    arten.forEach(function (a) {
      var w = Math.round(a.wert(z) * 100) / 100;
      if (!w) return;
      daten.push(["1", datum, String(a.bs), String(w.toFixed(2)).replace(".", ","), a.la, pnr].join(";") + ";");
    });
  });
  var text = [
    "[Allgemein]",
    "Ziel=LODAS",
    "Version_SST=1.0",
    "BeraterNr=" + String(e.datev_beraternummer || "").trim(),
    "MandantenNr=" + String(e.datev_mandantennummer || "").trim(),
    "Feldtrennzeichen=;",
    "Zahlenkomma=,",
    "Datumsformat=TT.MM.JJJJ",
    "Stringbegrenzer=\"",
    "Kommentarzeichen=*",
    "BetrieblichePNrVerwenden=Nein",
    "",
    "* Zeiterfassung, Abrechnungsmonat " + monat,
    "",
    "[Satzbeschreibung]",
    "1;u_lod_bwd_buchung_standard;abrechnung_zeitraum#bwd;bs_nr#bwd;bs_wert_butab#bwd;la_eigene#bwd;pnr#bwd;",
    "",
    "[Bewegungsdaten]",
  ]
    .concat(daten)
    .join("\r\n");
  return { text: text + "\r\n", ohnePersonalnummer: ohne, zeilen: daten.length, lohnarten: arten.length };
}

module.exports = {
  DATEV_WERTE: DATEV_WERTE,
  datevLodas: datevLodas,
  besetzungsPlan: besetzungsPlan,
  pad: pad,
  plusTage: plusTage,
  plusMonate: plusMonate,
  wochentag: wochentag,
  berlinOffset: berlinOffset,
  ortszeit: ortszeit,
  utcAusOrtszeit: utcAusOrtszeit,
  uhrzeit: uhrzeit,
  stunden: stunden,
  zuMs: zuMs,
  nurDatum: nurDatum,
  ostersonntag: ostersonntag,
  feiertageNRW: feiertageNRW,
  feiertag: feiertag,
  STANDARD_EINSTELLUNGEN: STANDARD_EINSTELLUNGEN,
  einstellungenMitStandard: einstellungenMitStandard,
  WOCHENTAG_FELDER: WOCHENTAG_FELDER,
  modellFuer: modellFuer,
  sollTag: sollTag,
  BUCHUNGSTYPEN: BUCHUNGSTYPEN,
  wirksameBuchungen: wirksameBuchungen,
  statusNach: statusNach,
  naechsterTyp: naechsterTyp,
  pausenAbzug: pausenAbzug,
  tagesIst: tagesIst,
  ABWESENHEITSARTEN: ABWESENHEITSARTEN,
  abwesenheitAm: abwesenheitAm,
  berechneZeitraum: berechneZeitraum,
  gesamtSaldo: gesamtSaldo,
  vollMonate: vollMonate,
  urlaubsanspruch: urlaubsanspruch,
  arbeitstage: arbeitstage,
  urlaubskonto: urlaubskonto,
  ipImNetz: ipImNetz,
  csvFeld: csvFeld,
  dezimalStunden: dezimalStunden,
  HINWEIS_TEXTE: HINWEIS_TEXTE,
};

/**
 * Lädt Daten aus PocketBase und bereitet sie für den Rechenkern (zeit.js) auf.
 * Nur im PocketBase-JSVM nutzbar (verwendet $app).
 */
var z = require(__hooks + "/lib/zeit.js");

function istAdmin(e) {
  if (!e.auth) return false;
  if (e.hasSuperuserAuth()) return true;
  return e.auth.getString("rolle") === "admin";
}

function mussAdmin(e) {
  if (!istAdmin(e)) throw new ForbiddenError("Nur für Admins.");
}

function istTerminal(e) {
  return !!e.auth && !e.hasSuperuserAuth() && e.auth.getString("rolle") === "terminal";
}

/** Der Tablet-Zugang darf nur die Terminal-Funktionen nutzen. */
function keinTerminal(e) {
  if (istTerminal(e)) throw new ForbiddenError("Der Tablet-Zugang kann das nicht.");
}

/** PIN wird nur als Hash gespeichert (mit der Mitarbeiter-ID gesalzen). */
function pinHash(maId, pin) {
  return $security.sha256("zeiterfassung-pin:" + maId + ":" + pin);
}

function query(e, name) {
  return e.request.url.query().get(name) || "";
}

/** Mitarbeiter-ID aus der Anfrage. Nicht-Admins dürfen nur sich selbst abfragen. */
function zielMitarbeiter(e) {
  var id = query(e, "mitarbeiter");
  if (!id || id === "ich") return e.auth.id;
  if (id !== e.auth.id) mussAdmin(e);
  return id;
}

function alle(sammlung, filter, sort, params) {
  return $app.findRecordsByFilter(sammlung, filter, sort || "", 0, 0, params || {});
}

function maPlain(rec) {
  return {
    id: rec.id,
    name: rec.getString("name"),
    email: rec.getString("email"),
    rolle: rec.getString("rolle"),
    personalnummer: rec.getString("personalnummer"),
    eintritt: z.nurDatum(rec.getString("eintritt")),
    austritt: z.nurDatum(rec.getString("austritt")),
    aktiv: rec.getBool("aktiv"),
  };
}

/** JSON-Feld eines Datensatzes als normales JS-Objekt. */
function jsonFeld(rec, feld, standard) {
  var roh = rec.getString(feld);
  if (!roh) return standard;
  try {
    return JSON.parse(roh);
  } catch (err) {
    return standard;
  }
}

function einstellungen() {
  var r = {};
  try {
    var rec = $app.findFirstRecordByFilter("einstellungen", "id != ''");
    r = {
      id: rec.id,
      praxisname: rec.getString("praxisname"),
      pausen_automatisch: rec.getBool("pausen_automatisch"),
      praxisnetze: rec.getString("praxisnetze"),
      manuell_nur_im_praxisnetz: rec.getBool("manuell_nur_im_praxisnetz"),
      freie_tage: jsonFeld(rec, "freie_tage", []),
      ueberstunden_warnung_minuten: rec.getInt("ueberstunden_warnung_minuten"),
      startdatum: z.nurDatum(rec.getString("startdatum")),
      offline_max_tage: rec.getInt("offline_max_tage"),
      erinnerung_minuten: rec.getInt("erinnerung_minuten"),
      mindestbesetzung: jsonFeld(rec, "mindestbesetzung", {}),
      backup_mail: rec.getString("backup_mail"),
      backup_mail_modus: rec.getString("backup_mail_modus"),
      datev_beraternummer: rec.getString("datev_beraternummer"),
      datev_mandantennummer: rec.getString("datev_mandantennummer"),
      datev_lohnarten: jsonFeld(rec, "datev_lohnarten", {}),
      // Pfad zum Praxislogo (oder leer), relativ zur Server-Adresse
      logo: rec.getString("logo") ? "/api/files/einstellungen/" + rec.id + "/" + rec.getString("logo") + "?thumb=512x512f" : "",
    };
  } catch (err) {
    // noch keine Einstellungen gespeichert
  }
  return z.einstellungenMitStandard(r);
}

function modelle(maId) {
  return alle("arbeitszeitmodelle", "mitarbeiter = {:id}", "gueltig_ab", { id: maId }).map(function (r) {
    var m = { id: r.id, gueltig_ab: z.nurDatum(r.getString("gueltig_ab")), urlaubstage_jahr: r.getFloat("urlaubstage_jahr") };
    z.WOCHENTAG_FELDER.forEach(function (f) {
      m[f] = r.getInt(f);
    });
    return m;
  });
}

function buchungen(maId) {
  return alle("buchungen", "mitarbeiter = {:id}", "zeitpunkt", { id: maId }).map(function (r) {
    return {
      id: r.id,
      typ: r.getString("typ"),
      zeitpunkt: r.getString("zeitpunkt"),
      quelle: r.getString("quelle"),
      ersetzt: r.getString("ersetzt"),
      im_praxisnetz: r.getBool("im_praxisnetz"),
      offline: r.getBool("offline"),
      created: r.getString("created"),
    };
  });
}

function abwesenheitPlain(r) {
  return {
    id: r.id,
    mitarbeiter: r.getString("mitarbeiter"),
    art: r.getString("art"),
    von: z.nurDatum(r.getString("von")),
    bis: z.nurDatum(r.getString("bis")),
    halbtag: r.getBool("halbtag"),
    status: r.getString("status"),
    kommentar: r.getString("kommentar"),
    vertretung: r.getString("vertretung"),
  };
}

function abwesenheiten(maId) {
  return alle("abwesenheiten", "mitarbeiter = {:id}", "von", { id: maId }).map(abwesenheitPlain);
}

function saldobuchungen(maId) {
  return alle("saldobuchungen", "mitarbeiter = {:id}", "datum", { id: maId }).map(function (r) {
    return { id: r.id, datum: z.nurDatum(r.getString("datum")), minuten: r.getInt("minuten"), art: r.getString("art"), grund: r.getString("grund") };
  });
}

function urlaubskorrekturen(maId) {
  return alle("urlaubskorrekturen", "mitarbeiter = {:id}", "jahr", { id: maId }).map(function (r) {
    return { jahr: r.getInt("jahr"), tage: r.getFloat("tage"), grund: r.getString("grund") };
  });
}

/** Alle Daten eines Mitarbeiters für Berechnungen. */
function mitarbeiterDaten(maId, jetztMs) {
  var rec = $app.findRecordById("users", maId);
  return {
    mitarbeiter: maPlain(rec),
    modelle: modelle(maId),
    buchungen: buchungen(maId),
    abwesenheiten: abwesenheiten(maId),
    saldobuchungen: saldobuchungen(maId),
    urlaubskorrekturen: urlaubskorrekturen(maId),
    einstellungen: einstellungen(),
    jetztMs: jetztMs || Date.now(),
  };
}

function aktiveMitarbeiter() {
  // Das Empfangs-Tablet ist ein Zugang, aber kein Mitarbeiter
  return alle("users", "aktiv = true && rolle != 'terminal'", "name").map(maPlain);
}

/** Alle aktiven Mitarbeiter mit Modellen und Abwesenheiten (für die Besetzungsplanung). */
function teamFuerBesetzung() {
  return aktiveMitarbeiter().map(function (m) {
    return { id: m.id, name: m.name || m.email, mitarbeiter: m, modelle: modelle(m.id), abwesenheiten: abwesenheiten(m.id) };
  });
}

function heute() {
  return z.ortszeit(Date.now()).datum;
}

function monatGrenzen(monat) {
  if (!/^\d{4}-\d{2}$/.test(monat || "")) throw new BadRequestError("Monat im Format JJJJ-MM angeben.");
  var von = monat + "-01";
  var bis = z.plusTage(z.plusMonate(von, 1), -1);
  return { von: von, bis: bis };
}

/** Wirft einen Fehler, wenn der Monat des Datums abgeschlossen ist. */
function pruefeMonatOffen(datum) {
  var monat = String(datum).substring(0, 7);
  try {
    $app.findFirstRecordByFilter("monatsabschluesse", "monat = {:m}", { m: monat });
  } catch (err) {
    return; // nicht gefunden = offen
  }
  throw new BadRequestError("Der Monat " + monat + " ist abgeschlossen. Bitte zuerst im Admin unter Berichte entsperren.");
}

/** Schreibt einen Protokolleintrag. */
function protokolliere(werId, aktion, sammlung, datensatz, alt, neu, grund) {
  try {
    var col = $app.findCollectionByNameOrId("protokoll");
    var r = new Record(col);
    r.set("wer", werId || "");
    r.set("aktion", aktion);
    r.set("sammlung", sammlung);
    r.set("datensatz", datensatz || "");
    r.set("alt", alt || null);
    r.set("neu", neu || null);
    r.set("grund", grund || "");
    $app.save(r);
  } catch (err) {
    $app.logger().error("Protokoll fehlgeschlagen", "error", String(err));
  }
}

/** Monatswerte aller Mitarbeiter (für Bericht, Export und Abschluss). */
function monatsWerte(monat) {
  var d = module.exports;
  var z = d.z;
  var g = d.monatGrenzen(monat);
  var heute = d.heute();
  var zeilen = [];
  d.alle("users", "aktiv = true || austritt >= {:von}", "name", { von: g.von + " 00:00:00.000Z" })
    .map(d.maPlain)
    .forEach((m) => {
      if (m.eintritt && m.eintritt > g.bis) return;
      var daten = d.mitarbeiterDaten(m.id);
      if (!daten.modelle.length && !daten.buchungen.length) return;
      var zr = z.berechneZeitraum(g.von, g.bis, daten);
      var zaehle = (art) =>
        zr.tage.filter((t) => t.abwesenheit && t.abwesenheit.art === art && t.vertragSoll > 0 && !t.feiertag).reduce((s, t) => s + (t.abwesenheit.halbtag ? 0.5 : 1), 0);
      var ende = g.bis < heute ? g.bis : heute;
      zeilen.push({
        mitarbeiter: m.id,
        name: m.name || m.email,
        personalnummer: m.personalnummer,
        soll: zr.summe.soll,
        ist: zr.summe.ist,
        gutschrift: zr.summe.gutschrift,
        saldoMonat: zr.summe.saldo,
        korrekturen: zr.summe.korrekturen,
        saldoGesamt: z.gesamtSaldo(ende, daten).saldo,
        urlaubstage: zaehle("urlaub"),
        kranktage: zaehle("krank"),
        kindKranktage: zaehle("kind_krank"),
        freizeitausgleich: zaehle("freizeitausgleich"),
        sonstige: zaehle("sonstiges") + zaehle("unbezahlt"),
        urlaubRest: z.urlaubskonto(Number(monat.substring(0, 4)), daten).rest,
        hinweise: zr.tage.reduce((s, t) => s + t.hinweise.filter((h) => h !== "pause_abgezogen").length, 0),
      });
    });
  return zeilen;
}

module.exports = {
  jsonFeld: jsonFeld,
  monatsWerte: monatsWerte,
  z: z,
  istAdmin: istAdmin,
  mussAdmin: mussAdmin,
  istTerminal: istTerminal,
  keinTerminal: keinTerminal,
  pinHash: pinHash,
  query: query,
  zielMitarbeiter: zielMitarbeiter,
  alle: alle,
  maPlain: maPlain,
  einstellungen: einstellungen,
  modelle: modelle,
  buchungen: buchungen,
  abwesenheitPlain: abwesenheitPlain,
  abwesenheiten: abwesenheiten,
  saldobuchungen: saldobuchungen,
  urlaubskorrekturen: urlaubskorrekturen,
  mitarbeiterDaten: mitarbeiterDaten,
  aktiveMitarbeiter: aktiveMitarbeiter,
  teamFuerBesetzung: teamFuerBesetzung,
  heute: heute,
  monatGrenzen: monatGrenzen,
  pruefeMonatOffen: pruefeMonatOffen,
  protokolliere: protokolliere,
};

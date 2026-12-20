/// <reference path="../pb_data/types.d.ts" />
/**
 * API-Routen und Regeln der Zeiterfassung.
 *
 * Hinweis zum PocketBase-JSVM: Jeder Handler läuft isoliert, deshalb wird
 * die Bibliothek in jedem Handler per require() geladen.
 */

// ===========================================================================
// Stempeln
// ===========================================================================

/**
 * POST /api/zeit/stempeln
 * Body: { aktion: "auto"|"kommen"|"gehen"|"pause_start"|"pause_ende", tag?: string, geraet_id?: string, kommentar?: string }
 * Die Uhrzeit kommt immer vom Server.
 */
routerAdd(
  "POST",
  "/api/zeit/stempeln",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const body = e.requestInfo().body || {};
    d.keinTerminal(e);
    const user = $app.findRecordById("users", e.auth.id);
    if (!user.getBool("aktiv")) throw new ForbiddenError("Dein Zugang ist deaktiviert.");

    // Ein Handy pro Mitarbeiter: das erste Gerät wird gebunden.
    const geraet = String(body.geraet_id || "").trim();
    if (geraet) {
      const gebunden = user.getString("geraet_id");
      if (!gebunden) {
        user.set("geraet_id", geraet);
        $app.unsafeWithoutHooks().save(user);
      } else if (gebunden !== geraet) {
        throw new ForbiddenError(
          "Dieses Handy ist nicht für dich freigeschaltet. Bitte den Admin, die Gerätebindung zurückzusetzen."
        );
      }
    }

    const einst = d.einstellungen();
    const ip = e.remoteIP();
    const imNetz = z.ipImNetz(ip, einst.praxisnetze);
    const kommentar = String(body.kommentar || "").trim();
    const jetzt = Date.now();

    // Offline erfasst (z.B. Hausbesuch ohne Verbindung): Handy-Uhrzeit wird übernommen und markiert
    const offline = !!body.offline_zeitpunkt;
    const clientId = String(body.client_id || "").substring(0, 64);
    let zeit = jetzt;
    if (offline) {
      const maxTage = Number(einst.offline_max_tage) || 0;
      if (maxTage <= 0) throw new BadRequestError("Offline-Stempeln ist in dieser Praxis ausgeschaltet.");
      zeit = z.zuMs(body.offline_zeitpunkt);
      if (!zeit) throw new BadRequestError("Ungültiger Zeitpunkt der Offline-Buchung.");
      if (zeit > jetzt + 5 * 60000) throw new BadRequestError("Die Offline-Buchung liegt in der Zukunft. Bitte die Uhrzeit des Handys prüfen.");
      if (zeit < jetzt - maxTage * 86400000) {
        throw new BadRequestError("Die Offline-Buchung ist älter als " + maxTage + " Tage. Bitte einen Korrekturantrag stellen.");
      }
      // Schon übertragen? Dann nicht doppelt anlegen (Handy hat die Antwort nicht erhalten)
      if (clientId) {
        try {
          const vorhanden = $app.findFirstRecordByFilter("buchungen", "mitarbeiter = {:ma} && client_id = {:cid}", { ma: e.auth.id, cid: clientId });
          return e.json(200, {
            typ: vorhanden.getString("typ"),
            text: "Bereits übertragen",
            uhrzeit: z.uhrzeit(z.ortszeit(z.zuMs(vorhanden.getString("zeitpunkt"))).minute),
            offline: true,
            doppelt: true,
          });
        } catch (err) {
          // nicht vorhanden: anlegen
        }
      }
    }

    let quelle = "app";
    let tagRec = null;
    const tagUid = String(body.tag || "").trim();
    if (tagUid) {
      try {
        tagRec = $app.findFirstRecordByFilter("nfc_tags", "tag_uid = {:uid} && aktiv = true", { uid: tagUid });
      } catch (err) {
        throw new BadRequestError("Unbekannter oder gesperrter NFC-Tag.");
      }
      quelle = "nfc";
    } else if (!offline && einst.manuell_nur_im_praxisnetz && !imNetz && !kommentar) {
      return e.json(400, {
        code: "kommentar_noetig",
        message: "Du bist nicht im Praxis-WLAN. Manuelles Stempeln ist nur mit Kommentar möglich.",
      });
    }

    const tag = z.ortszeit(zeit).datum;
    d.pruefeMonatOffen(tag);

    const alleBuchungen = d.buchungen(e.auth.id);
    const wirksam = z.wirksameBuchungen(alleBuchungen);
    // Status zum Zeitpunkt der Buchung (bei Offline-Buchungen kann das in der Vergangenheit liegen)
    const tagB = wirksam.filter((b) => z.ortszeit(b.ms).datum === tag && b.ms <= zeit);
    const status = z.statusNach(tagB);

    const wunsch = String(body.aktion || "auto");
    const letzte = tagB.length ? tagB[tagB.length - 1] : null;
    if (!offline && wunsch === "auto" && letzte && jetzt - letzte.ms < 60000) {
      return e.json(409, {
        code: "zu_schnell",
        message: "Du hast gerade erst gestempelt (" + z.uhrzeit(z.ortszeit(letzte.ms).minute) + " Uhr).",
        status: status,
      });
    }

    let typ;
    try {
      typ = z.naechsterTyp(status, wunsch);
    } catch (err) {
      // Offline-Buchungen nie verwerfen: gewünschten Typ übernehmen, der Admin sieht den Hinweis
      if (offline && z.BUCHUNGSTYPEN.indexOf(wunsch) >= 0 && wunsch !== "storno") typ = wunsch;
      else throw new BadRequestError(String(err.message || err));
    }

    const col = $app.findCollectionByNameOrId("buchungen");
    const rec = new Record(col);
    rec.set("mitarbeiter", e.auth.id);
    rec.set("zeitpunkt", new Date(zeit).toISOString());
    rec.set("typ", typ);
    rec.set("quelle", quelle);
    if (tagRec) rec.set("nfc_tag", tagRec.id);
    rec.set("im_praxisnetz", offline ? false : imNetz);
    rec.set("offline", offline);
    rec.set("client_id", clientId);
    rec.set("ip", ip);
    rec.set("grund", kommentar);
    rec.set("erstellt_von", e.auth.id);
    $app.save(rec);

    const texte = {
      kommen: "Eingestempelt",
      gehen: "Ausgestempelt",
      pause_start: "Pause gestartet",
      pause_ende: "Pause beendet",
    };
    return e.json(200, {
      typ: typ,
      text: texte[typ],
      uhrzeit: z.uhrzeit(z.ortszeit(zeit).minute),
      quelle: quelle,
      offline: offline,
      im_praxisnetz: imNetz,
      status: z.statusNach(
        wirksam
          .filter((b) => z.ortszeit(b.ms).datum === z.ortszeit(jetzt).datum)
          .concat(tag === z.ortszeit(jetzt).datum ? [{ typ: typ, ms: zeit }] : [])
          .sort((a, b) => a.ms - b.ms)
      ),
    });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Status für die App-Startseite
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/status",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const jetzt = Date.now();
    const daten = d.mitarbeiterDaten(e.auth.id, jetzt);
    const heute = z.ortszeit(jetzt).datum;
    const wt = z.wochentag(heute);
    const wochenStart = z.plusTage(heute, -wt);
    const monatStart = heute.substring(0, 8) + "01";
    const von = wochenStart < monatStart ? wochenStart : monatStart;
    const zr = z.berechneZeitraum(von, heute, daten);
    const sum = (ab) =>
      zr.tage
        .filter((t) => t.datum >= ab)
        .reduce(
          (s, t) => ({ soll: s.soll + t.soll, ist: s.ist + t.ist + t.gutschrift, saldo: s.saldo + t.saldo }),
          { soll: 0, ist: 0, saldo: 0 }
        );
    // Soll der ganzen Woche (für die Anzeige „von x Stunden“)
    let wochenSoll = 0;
    for (let i = 0; i < 7; i++) wochenSoll += z.sollTag(z.plusTage(wochenStart, i), daten.mitarbeiter, daten.modelle, daten.einstellungen).soll;
    const gesamt = z.gesamtSaldo(heute, daten);
    const einst = daten.einstellungen;
    return e.json(200, {
      name: daten.mitarbeiter.name,
      praxisname: einst.praxisname,
      logo: einst.logo || "",
      jetzt: new Date(jetzt).toISOString(),
      heute: zr.tage[zr.tage.length - 1],
      woche: Object.assign(sum(wochenStart), { sollGanzeWoche: wochenSoll }),
      monat: sum(monatStart),
      saldoGesamt: gesamt.saldo,
      urlaub: z.urlaubskonto(Number(heute.substring(0, 4)), daten),
      im_praxisnetz: z.ipImNetz(e.remoteIP(), einst.praxisnetze),
      manuell_nur_im_praxisnetz: einst.manuell_nur_im_praxisnetz,
      erinnerung_minuten: Number(einst.erinnerung_minuten) || 0,
    });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Stundenkonto (Tageszeilen) für einen Zeitraum
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/konto",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const id = d.zielMitarbeiter(e);
    let von = d.query(e, "von");
    let bis = d.query(e, "bis");
    const monat = d.query(e, "monat");
    if (monat) {
      const g = d.monatGrenzen(monat);
      von = g.von;
      bis = g.bis;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || von > bis) {
      throw new BadRequestError("Zeitraum mit von/bis (JJJJ-MM-TT) oder monat (JJJJ-MM) angeben.");
    }
    if (z.plusMonate(von, 13) < bis) throw new BadRequestError("Zeitraum höchstens 13 Monate.");
    const daten = d.mitarbeiterDaten(id);
    const zr = z.berechneZeitraum(von, bis, daten);
    const heute = d.heute();
    const saldoBis = bis < heute ? bis : heute;
    const vorher = z.gesamtSaldo(z.plusTage(von, -1), daten).saldo;
    return e.json(200, {
      mitarbeiter: daten.mitarbeiter,
      von: von,
      bis: bis,
      tage: zr.tage,
      summe: zr.summe,
      saldoVorher: vorher,
      saldoGesamt: z.gesamtSaldo(saldoBis, daten).saldo,
      saldobuchungen: daten.saldobuchungen.filter((s) => s.datum >= von && s.datum <= bis),
    });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Urlaubskonto
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/urlaub",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const id = d.zielMitarbeiter(e);
    const jahr = Number(d.query(e, "jahr")) || Number(d.heute().substring(0, 4));
    const daten = d.mitarbeiterDaten(id);
    return e.json(200, Object.assign(z.urlaubskonto(jahr, daten), { mitarbeiter: daten.mitarbeiter }));
  },
  $apis.requireAuth("users")
);

/** Arbeitstage in einem Zeitraum (Vorschau beim Urlaubsantrag). */
routerAdd(
  "GET",
  "/api/zeit/arbeitstage",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const id = d.zielMitarbeiter(e);
    const von = d.query(e, "von");
    const bis = d.query(e, "bis") || von;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || von > bis) {
      throw new BadRequestError("von/bis im Format JJJJ-MM-TT angeben.");
    }
    if (z.plusMonate(von, 12) < bis) throw new BadRequestError("Zeitraum höchstens 12 Monate.");
    const daten = d.mitarbeiterDaten(id);
    const halbtag = d.query(e, "halbtag") === "true";
    return e.json(200, {
      tage: z.arbeitstage(von, bis, daten.mitarbeiter, daten.modelle, daten.einstellungen, halbtag),
    });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Team-Kalender: wer ist wann weg (für Mitarbeiter ohne Grund)
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/team",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const von = d.query(e, "von");
    const bis = d.query(e, "bis");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis)) {
      throw new BadRequestError("von/bis im Format JJJJ-MM-TT angeben.");
    }
    const admin = d.istAdmin(e);
    const namen = {};
    d.aktiveMitarbeiter().forEach((m) => (namen[m.id] = m.name || m.email));
    const liste = d
      .alle("abwesenheiten", "status != 'abgelehnt' && von <= {:bis} && bis >= {:von}", "von", {
        von: von + " 00:00:00.000Z",
        bis: bis + " 23:59:59.999Z",
      })
      .map(d.abwesenheitPlain)
      .filter((a) => namen[a.mitarbeiter])
      .filter((a) => admin || a.status === "genehmigt" || a.mitarbeiter === e.auth.id)
      .map((a) => {
        const eigene = a.mitarbeiter === e.auth.id;
        return {
          id: a.id,
          mitarbeiter: a.mitarbeiter,
          name: namen[a.mitarbeiter],
          von: a.von,
          bis: a.bis,
          halbtag: a.halbtag,
          status: a.status,
          art: admin || eigene ? a.art : "abwesend",
          vertretung: a.vertretung ? namen[a.vertretung] || "" : "",
        };
      });
    return e.json(200, { von: von, bis: bis, abwesenheiten: liste });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Feiertage
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/feiertage",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    const jahr = Number(d.query(e, "jahr")) || Number(d.heute().substring(0, 4));
    const f = z.feiertageNRW(jahr);
    const einst = d.einstellungen();
    const freie = einst.freie_tage.map((t) => ({
      datum: t.tag.length === 5 ? jahr + "-" + t.tag : t.tag,
      name: t.name,
      anteil: t.anteil === undefined ? 1 : t.anteil,
    }));
    return e.json(200, {
      jahr: jahr,
      feiertage: Object.keys(f)
        .sort()
        .map((k) => ({ datum: k, name: f[k], wochentag: ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][z.wochentag(k)] })),
      freieTage: freie,
    });
  },
  $apis.requireAuth("users")
);

// ===========================================================================
// Admin: Übersicht
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/uebersicht",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    d.mussAdmin(e);
    const jetzt = Date.now();
    const heute = z.ortszeit(jetzt).datum;
    const jahr = Number(heute.substring(0, 4));
    const vor14 = z.plusTage(heute, -14);
    const einst = d.einstellungen();
    const personen = [];
    const warnungen = [];
    d.aktiveMitarbeiter().forEach((m) => {
      const daten = d.mitarbeiterDaten(m.id, jetzt);
      // Wer kein Arbeitszeitmodell und keine Buchungen hat (z.B. Praxisinhaber), erscheint nicht
      if (!daten.modelle.length && !daten.buchungen.length) return;
      const zr = z.berechneZeitraum(vor14, heute, daten);
      const t = zr.tage[zr.tage.length - 1];
      const abw = z.abwesenheitAm(heute, daten.abwesenheiten, "genehmigt");
      let status = t.status;
      if (status === "aus" && abw) status = abw.art;
      if (status === "aus" && t.buchungen.length) status = "gegangen";
      const saldo = z.gesamtSaldo(heute, daten).saldo;
      personen.push({
        id: m.id,
        name: m.name || m.email,
        status: status,
        beginn: t.beginn,
        ende: t.ende,
        istHeute: t.ist,
        sollHeute: t.soll,
        saldo: saldo,
        urlaubRest: z.urlaubskonto(jahr, daten).rest,
      });
      zr.tage.forEach((tag) => {
        tag.hinweise
          .filter((h) => h !== "pause_abgezogen")
          .forEach((h) => warnungen.push({ mitarbeiter: m.id, name: m.name || m.email, datum: tag.datum, hinweis: h, text: z.HINWEIS_TEXTE[h] || h }));
      });
      if (einst.ueberstunden_warnung_minuten && saldo > einst.ueberstunden_warnung_minuten) {
        warnungen.push({
          mitarbeiter: m.id,
          name: m.name || m.email,
          datum: heute,
          hinweis: "ueberstunden",
          text: "Überstunden über Grenze (" + z.stunden(saldo, true) + " h)",
        });
      }
      // Krank länger als 6 Wochen am Stück (Ende Entgeltfortzahlung)
      daten.abwesenheiten
        .filter((a) => a.art === "krank" && a.status === "genehmigt" && a.bis >= heute)
        .forEach((a) => {
          if (z.plusTage(a.von, 42) <= heute) {
            warnungen.push({
              mitarbeiter: m.id,
              name: m.name || m.email,
              datum: heute,
              hinweis: "krank_6_wochen",
              text: "Seit über 6 Wochen krank (Ende Entgeltfortzahlung prüfen)",
            });
          }
        });
    });
    const namen = {};
    personen.forEach((p) => (namen[p.id] = p.name));
    const antraege = d
      .alle("abwesenheiten", "status = 'beantragt'", "von")
      .map(d.abwesenheitPlain)
      .map((a) => Object.assign(a, { name: namen[a.mitarbeiter] || "?" }));
    const team = d.teamFuerBesetzung();
    const alleNamen = {};
    team.forEach((p) => (alleNamen[p.id] = p.name));
    antraege.forEach((a) => {
      a.vertretungName = a.vertretung ? alleNamen[a.vertretung] || "?" : "";
      // Tage, an denen bei Genehmigung zu wenige Leute da wären
      a.unterbesetzt = z
        .besetzungsPlan(a.von, a.bis, team, einst, a)
        .filter((t) => t.unter)
        .map((t) => ({ datum: t.datum, geplant: t.geplant, min: t.min }));
      const daten = d.mitarbeiterDaten(a.mitarbeiter, jetzt);
      a.arbeitstage = z.arbeitstage(a.von, a.bis, daten.mitarbeiter, daten.modelle, einst, a.halbtag);
      a.ueberschneidungen = d
        .alle("abwesenheiten", "mitarbeiter != {:ma} && status = 'genehmigt' && von <= {:bis} && bis >= {:von}", "von", {
          ma: a.mitarbeiter,
          von: a.von + " 00:00:00.000Z",
          bis: a.bis + " 23:59:59.999Z",
        })
        .map((r) => namen[r.getString("mitarbeiter")] || "?");
    });
    // Unterbesetzung in den nächsten 4 Wochen (nur genehmigte Abwesenheiten)
    z.besetzungsPlan(heute, z.plusTage(heute, 27), team, einst)
      .filter((t) => t.unter)
      .forEach((t) =>
        warnungen.push({
          mitarbeiter: "",
          name: "Team",
          datum: t.datum,
          hinweis: "unterbesetzt",
          text: "Unterbesetzt: " + t.geplant + " von mindestens " + t.min + " da" + (t.abwesend.length ? " (abwesend: " + t.abwesend.join(", ") + ")" : ""),
        })
      );
    const korrekturen = d.alle("korrekturantraege", "status = 'beantragt'", "datum").map((r) => ({
      id: r.id,
      mitarbeiter: r.getString("mitarbeiter"),
      name: namen[r.getString("mitarbeiter")] || "?",
      datum: z.nurDatum(r.getString("datum")),
      uhrzeit: r.getString("uhrzeit"),
      typ: r.getString("typ"),
      grund: r.getString("grund"),
    }));
    // Offline erfasste Buchungen der letzten 14 Tage (Hausbesuche usw.)
    const offlineBuchungen = d
      .alle("buchungen", "offline = true && created >= {:ab}", "-zeitpunkt", { ab: new Date(jetzt - 14 * 86400000).toISOString().replace("T", " ") })
      .map((r) => {
        const ms = z.zuMs(r.getString("zeitpunkt"));
        const uebertragen = z.zuMs(r.getString("created"));
        return {
          id: r.id,
          mitarbeiter: r.getString("mitarbeiter"),
          name: namen[r.getString("mitarbeiter")] || "?",
          datum: z.ortszeit(ms).datum,
          uhrzeit: z.uhrzeit(z.ortszeit(ms).minute),
          typ: r.getString("typ"),
          quelle: r.getString("quelle"),
          grund: r.getString("grund"),
          uebertragenDatum: z.ortszeit(uebertragen).datum,
          uebertragenUhrzeit: z.uhrzeit(z.ortszeit(uebertragen).minute),
          verzoegerungMinuten: Math.round((uebertragen - ms) / 60000),
        };
      });
    return e.json(200, {
      heute: heute,
      personen: personen,
      offlineBuchungen: offlineBuchungen,
      antraege: antraege,
      korrekturantraege: korrekturen,
      warnungen: warnungen.sort((a, b) => (a.datum < b.datum ? 1 : -1)),
    });
  },
  $apis.requireAuth("users", "_superusers")
);

// ===========================================================================
// Admin: Monatsauswertung, CSV-Export, Monatsabschluss
// ===========================================================================

routerAdd(
  "GET",
  "/api/zeit/monat",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.mussAdmin(e);
    const monat = d.query(e, "monat");
    let abschluss = null;
    try {
      const r = $app.findFirstRecordByFilter("monatsabschluesse", "monat = {:m}", { m: monat });
      abschluss = { id: r.id, am: r.getString("created"), von: r.getString("gesperrt_von"), werte: r.get("werte") };
    } catch (err) {}
    const zeilen = abschluss ? JSON.parse(JSON.stringify(abschluss.werte)) : d.monatsWerte(monat);
    return e.json(200, { monat: monat, abschluss: abschluss ? { id: abschluss.id, am: abschluss.am } : null, zeilen: zeilen });
  },
  $apis.requireAuth("users", "_superusers")
);

routerAdd(
  "GET",
  "/api/zeit/export",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    d.mussAdmin(e);
    const monat = d.query(e, "monat");
    const art = d.query(e, "art") || "monat";
    d.monatGrenzen(monat);
    let zeilen;
    try {
      const r = $app.findFirstRecordByFilter("monatsabschluesse", "monat = {:m}", { m: monat });
      zeilen = JSON.parse(JSON.stringify(r.get("werte")));
    } catch (err) {
      zeilen = d.monatsWerte(monat);
    }
    const h = z.dezimalStunden;
    if (art === "datev") {
      const einst = d.einstellungen();
      if (!String(einst.datev_beraternummer || "").trim() || !String(einst.datev_mandantennummer || "").trim()) {
        throw new BadRequestError("Bitte zuerst unter Einstellungen die DATEV-Berater- und Mandantennummer eintragen.");
      }
      const r = z.datevLodas(monat, zeilen, einst);
      if (!r.lohnarten) throw new BadRequestError("Bitte zuerst unter Einstellungen mindestens eine Lohnart eintragen.");
      if (r.ohnePersonalnummer.length) {
        throw new BadRequestError("Ohne Personalnummer: " + r.ohnePersonalnummer.join(", ") + ". Bitte unter Mitarbeiter ergänzen.");
      }
      e.response.header().set("Content-Type", "text/plain; charset=utf-8");
      e.response.header().set("Content-Disposition", 'attachment; filename="lodas-' + monat + '.txt"');
      return e.string(200, r.text);
    }
    let csv;
    if (art === "tage") {
      // Tagesliste aller Mitarbeiter
      const g = d.monatGrenzen(monat);
      const kopf = ["Personalnr", "Name", "Datum", "Wochentag", "Beginn", "Ende", "Pause (Min)", "Soll (h)", "Ist (h)", "Gutschrift (h)", "Saldo (h)", "Abwesenheit", "Feiertag", "Offline erfasst", "Hinweise"];
      const rows = [kopf];
      zeilen.forEach((zl) => {
        const daten = d.mitarbeiterDaten(zl.mitarbeiter);
        z.berechneZeitraum(g.von, g.bis, daten).tage.forEach((t) => {
          rows.push([
            zl.personalnummer,
            zl.name,
            t.datum.split("-").reverse().join("."),
            t.wochentag,
            t.beginn,
            t.ende,
            t.pause,
            h(t.soll),
            h(t.ist),
            h(t.gutschrift),
            h(t.saldo),
            t.abwesenheit ? (z.ABWESENHEITSARTEN[t.abwesenheit.art] || {}).name + (t.abwesenheit.halbtag ? " (halb)" : "") : "",
            t.feiertag || t.freierTag || "",
            t.offline ? "ja" : "",
            t.hinweise.map((x) => z.HINWEIS_TEXTE[x] || x).join(", "),
          ]);
        });
      });
      csv = rows.map((r) => r.map(z.csvFeld).join(";")).join("\r\n");
    } else {
      const kopf = ["Personalnr", "Name", "Monat", "Soll (h)", "Ist (h)", "Gutschrift Abwesenheit (h)", "Saldo Monat (h)", "Korrekturen/Auszahlung (h)", "Überstundenkonto gesamt (h)", "Urlaubstage", "Krankheitstage", "Kind krank (Tage)", "Freizeitausgleich (Tage)", "Sonstige (Tage)", "Resturlaub"];
      const rows = [kopf].concat(
        zeilen.map((zl) => [
          zl.personalnummer,
          zl.name,
          monat,
          h(zl.soll),
          h(zl.ist),
          h(zl.gutschrift),
          h(zl.saldoMonat),
          h(zl.korrekturen),
          h(zl.saldoGesamt),
          String(zl.urlaubstage).replace(".", ","),
          String(zl.kranktage).replace(".", ","),
          String(zl.kindKranktage).replace(".", ","),
          String(zl.freizeitausgleich).replace(".", ","),
          String(zl.sonstige).replace(".", ","),
          String(zl.urlaubRest).replace(".", ","),
        ])
      );
      csv = rows.map((r) => r.map(z.csvFeld).join(";")).join("\r\n");
    }
    // BOM, damit Excel Umlaute richtig anzeigt
    e.response.header().set("Content-Type", "text/csv; charset=utf-8");
    e.response.header().set("Content-Disposition", 'attachment; filename="zeiterfassung-' + monat + (art === "tage" ? "-tage" : "") + '.csv"');
    return e.string(200, "\ufeff" + csv + "\r\n");
  },
  $apis.requireAuth("users", "_superusers")
);

routerAdd(
  "POST",
  "/api/zeit/abschluss",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.mussAdmin(e);
    const body = e.requestInfo().body || {};
    const monat = String(body.monat || "");
    const g = d.monatGrenzen(monat);
    if (g.bis >= d.heute()) throw new BadRequestError("Ein Monat kann erst nach seinem Ende abgeschlossen werden.");
    try {
      $app.findFirstRecordByFilter("monatsabschluesse", "monat = {:m}", { m: monat });
      throw new BadRequestError("Der Monat ist bereits abgeschlossen.");
    } catch (err) {
      if (err instanceof BadRequestError || String(err).indexOf("bereits") >= 0) throw err;
    }
    const werte = d.monatsWerte(monat);
    const rec = new Record($app.findCollectionByNameOrId("monatsabschluesse"));
    rec.set("monat", monat);
    rec.set("gesperrt_von", e.hasSuperuserAuth() ? "" : e.auth.id);
    rec.set("werte", werte);
    $app.save(rec);
    d.protokolliere(e.hasSuperuserAuth() ? "" : e.auth.id, "monat_abgeschlossen", "monatsabschluesse", rec.id, null, { monat: monat }, "");
    return e.json(200, { id: rec.id, monat: monat, zeilen: werte });
  },
  $apis.requireAuth("users", "_superusers")
);

// ===========================================================================
// Besetzung und Kollegenliste (Urlaubsvertretung)
// ===========================================================================

/** GET /api/zeit/besetzung?von=&bis= (Admin): eingeplante Personen je Tag und Mindestbesetzung */
routerAdd(
  "GET",
  "/api/zeit/besetzung",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.mussAdmin(e);
    const von = d.query(e, "von");
    const bis = d.query(e, "bis");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(von) || !/^\d{4}-\d{2}-\d{2}$/.test(bis) || bis < von) throw new BadRequestError("von/bis im Format JJJJ-MM-TT angeben.");
    if (d.z.plusTage(von, 92) < bis) throw new BadRequestError("Höchstens 3 Monate auf einmal.");
    return e.json(200, { tage: d.z.besetzungsPlan(von, bis, d.teamFuerBesetzung(), d.einstellungen()) });
  },
  $apis.requireAuth("users", "_superusers")
);

/** GET /api/zeit/kollegen: Namen der aktiven Kollegen (für die Auswahl der Urlaubsvertretung) */
routerAdd(
  "GET",
  "/api/zeit/kollegen",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.keinTerminal(e);
    return e.json(200, {
      kollegen: d
        .aktiveMitarbeiter()
        .filter((m) => m.id !== e.auth.id)
        .map((m) => ({ id: m.id, name: m.name || m.email })),
    });
  },
  $apis.requireAuth("users", "_superusers")
);

// ===========================================================================
// Empfangs-Tablet: Anwesenheit anzeigen und mit PIN stempeln
// ===========================================================================

/**
 * GET /api/zeit/terminal/anwesenheit
 * Für den Tablet-Zugang (Rolle „terminal“) und Admins. Zeigt bewusst keine
 * Abwesenheitsgründe (Krankheit ist Gesundheitsdatum), nur „nicht da“.
 */
routerAdd(
  "GET",
  "/api/zeit/terminal/anwesenheit",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    if (!d.istTerminal(e) && !d.istAdmin(e)) throw new ForbiddenError("Nur für das Empfangs-Tablet.");
    const jetzt = Date.now();
    const heute = z.ortszeit(jetzt).datum;
    const einst = d.einstellungen();
    const personen = [];
    $app
      .findRecordsByFilter("users", "aktiv = true && rolle != 'terminal'", "name", 0, 0)
      .forEach((rec) => {
        const alleB = d.buchungen(rec.id);
        // Wer kein Arbeitszeitmodell und nie gestempelt hat (z.B. Praxisinhaber), erscheint nicht
        if (!alleB.length && !d.modelle(rec.id).length) return;
        const b = z.wirksameBuchungen(alleB).filter((x) => z.ortszeit(x.ms).datum === heute);
        const status = z.statusNach(b);
        const letzte = b.length ? b[b.length - 1] : null;
        // Feierabend mehr als 1 Stunde vor dem Soll? Dann fragt das Tablet nach (ohne Stunden anzuzeigen)
        let frueh = false;
        if (status !== "aus") {
          const t = z.berechneZeitraum(heute, heute, d.mitarbeiterDaten(rec.id, jetzt)).tage[0];
          frueh = t.soll > 0 && t.ist + 60 < t.soll;
        }
        personen.push({
          frueh: frueh,
          id: rec.id,
          name: rec.getString("name") || rec.getString("email"),
          status: status === "aus" && b.length ? "gegangen" : status,
          seit: letzte ? z.uhrzeit(z.ortszeit(letzte.ms).minute) : "",
          pin: !!rec.getString("pin_hash"),
        });
      });
    return e.json(200, {
      praxisname: einst.praxisname,
      logo: einst.logo || "",
      jetzt: new Date(jetzt).toISOString(),
      personen: personen,
    });
  },
  $apis.requireAuth("users", "_superusers")
);

/**
 * POST /api/zeit/terminal/stempeln
 * Body: { mitarbeiter, pin, aktion: "auto"|"gehen"|"pause_start"|"pause_ende" }
 * Nach 5 falschen PINs ist die Person 5 Minuten gesperrt.
 */
routerAdd(
  "POST",
  "/api/zeit/terminal/stempeln",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    const z = d.z;
    if (!d.istTerminal(e) && !d.istAdmin(e)) throw new ForbiddenError("Nur für das Empfangs-Tablet.");
    const body = e.requestInfo().body || {};
    const maId = String(body.mitarbeiter || "");
    const pin = String(body.pin || "");
    let ma;
    try {
      ma = $app.findRecordById("users", maId);
    } catch (err) {
      throw new BadRequestError("Unbekannte Person.");
    }
    if (!ma.getBool("aktiv") || ma.getString("rolle") === "terminal") throw new BadRequestError("Unbekannte Person.");
    if (!ma.getString("pin_hash")) throw new BadRequestError("Für dich ist noch keine PIN eingerichtet. Bitte beim Admin melden.");

    const store = $app.store();
    const sperrKey = "terminal_fehl_" + maId;
    const fehl = store.get(sperrKey) || { n: 0, bis: 0 };
    const jetzt = Date.now();
    if (fehl.bis > jetzt) {
      return e.json(429, { code: "gesperrt", message: "Zu viele falsche PINs. Bitte in " + Math.ceil((fehl.bis - jetzt) / 60000) + " Minuten erneut versuchen." });
    }
    if (d.pinHash(maId, pin) !== ma.getString("pin_hash")) {
      const n = (fehl.bis && fehl.bis <= jetzt ? 0 : fehl.n) + 1;
      store.set(sperrKey, { n: n, bis: n >= 5 ? jetzt + 5 * 60000 : 0 });
      return e.json(400, { code: "pin_falsch", message: n >= 5 ? "Zu viele falsche PINs. 5 Minuten gesperrt." : "PIN falsch." });
    }
    store.remove(sperrKey);

    const heute = z.ortszeit(jetzt).datum;
    d.pruefeMonatOffen(heute);
    const tagB = z.wirksameBuchungen(d.buchungen(maId)).filter((b) => z.ortszeit(b.ms).datum === heute);
    const status = z.statusNach(tagB);
    const letzte = tagB.length ? tagB[tagB.length - 1] : null;
    const wunsch = String(body.aktion || "auto");
    if (["auto", "gehen", "pause_start", "pause_ende"].indexOf(wunsch) < 0) throw new BadRequestError("Unbekannte Aktion.");
    if (wunsch === "auto" && letzte && jetzt - letzte.ms < 60000) {
      return e.json(409, { code: "zu_schnell", message: "Du hast gerade erst gestempelt (" + z.uhrzeit(z.ortszeit(letzte.ms).minute) + " Uhr)." });
    }
    let typ;
    try {
      typ = z.naechsterTyp(status, wunsch);
    } catch (err) {
      throw new BadRequestError(String(err.message || err));
    }
    const ip = e.remoteIP();
    const rec = new Record($app.findCollectionByNameOrId("buchungen"));
    rec.set("mitarbeiter", maId);
    rec.set("zeitpunkt", new Date(jetzt).toISOString());
    rec.set("typ", typ);
    rec.set("quelle", "terminal");
    rec.set("im_praxisnetz", z.ipImNetz(ip, d.einstellungen().praxisnetze));
    rec.set("offline", false);
    rec.set("ip", ip);
    rec.set("erstellt_von", e.hasSuperuserAuth() ? "" : e.auth.id);
    $app.save(rec);
    const texte = { kommen: "Eingestempelt", gehen: "Ausgestempelt", pause_start: "Pause gestartet", pause_ende: "Pause beendet" };
    return e.json(200, {
      typ: typ,
      text: texte[typ],
      name: ma.getString("name") || ma.getString("email"),
      uhrzeit: z.uhrzeit(z.ortszeit(jetzt).minute),
    });
  },
  $apis.requireAuth("users", "_superusers")
);

/** GET /api/zeit/pin?mitarbeiter=id → { pin: true|false } (ob eine PIN eingerichtet ist) */
routerAdd(
  "GET",
  "/api/zeit/pin",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.keinTerminal(e);
    const maId = d.zielMitarbeiter(e);
    return e.json(200, { pin: !!$app.findRecordById("users", maId).getString("pin_hash") });
  },
  $apis.requireAuth("users", "_superusers")
);

/**
 * POST /api/zeit/pin  Body: { mitarbeiter?: id, pin: "1234" | "" }
 * Admins setzen die PIN für alle, Mitarbeiter nur für sich. Leere PIN löscht sie.
 */
routerAdd(
  "POST",
  "/api/zeit/pin",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.keinTerminal(e);
    const body = e.requestInfo().body || {};
    const maId = String(body.mitarbeiter || "") || e.auth.id;
    if (maId !== e.auth.id) d.mussAdmin(e);
    const pin = String(body.pin || "").trim();
    if (pin && !/^\d{4,6}$/.test(pin)) throw new BadRequestError("Die PIN muss 4 bis 6 Ziffern haben.");
    const ma = $app.findRecordById("users", maId);
    ma.set("pin_hash", pin ? d.pinHash(maId, pin) : "");
    $app.unsafeWithoutHooks().save(ma);
    d.protokolliere(e.hasSuperuserAuth() ? "" : e.auth.id, "geändert", "users", maId, null, { pin: pin ? "neu gesetzt" : "gelöscht" }, "");
    return e.json(200, { ok: true, pin: !!pin });
  },
  $apis.requireAuth("users", "_superusers")
);

// ===========================================================================
// Regeln beim Anlegen/Ändern über die normale API
// ===========================================================================

// Buchungen durch Admin (Nachtrag/Korrektur): Grund ist Pflicht
onRecordCreateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const z = d.z;
  if (!String(e.record.getString("grund")).trim()) throw new BadRequestError("Bitte einen Grund für die Korrektur angeben.");
  const ms = z.zuMs(e.record.getString("zeitpunkt"));
  if (!ms) throw new BadRequestError("Zeitpunkt fehlt.");
  d.pruefeMonatOffen(z.ortszeit(ms).datum);
  const ersetzt = e.record.getString("ersetzt");
  if (ersetzt) {
    const alt = $app.findRecordById("buchungen", ersetzt);
    if (alt.getString("mitarbeiter") !== e.record.getString("mitarbeiter")) throw new BadRequestError("Falscher Mitarbeiter.");
    d.pruefeMonatOffen(z.ortszeit(z.zuMs(alt.getString("zeitpunkt"))).datum);
  }
  if (e.record.getString("typ") === "storno" && !ersetzt) throw new BadRequestError("Storno braucht die ersetzte Buchung.");
  e.record.set("quelle", "admin");
  e.record.set("erstellt_von", e.hasSuperuserAuth() ? "" : e.auth.id);
  e.record.set("ip", e.remoteIP());
  e.next();
}, "buchungen");

// Abwesenheiten: Mitarbeiter beantragen nur für sich; Krankmeldungen gelten sofort
onRecordCreateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const z = d.z;
  d.keinTerminal(e);
  const admin = d.istAdmin(e);
  if (!admin) {
    e.record.set("mitarbeiter", e.auth.id);
    const art = e.record.getString("art");
    e.record.set("status", art === "krank" || art === "kind_krank" ? "genehmigt" : "beantragt");
    e.record.set("antwort", "");
    e.record.set("entschieden_von", "");
    if (["urlaub", "krank", "kind_krank", "freizeitausgleich"].indexOf(art) === -1) {
      throw new BadRequestError("Diese Abwesenheitsart kann nur der Admin eintragen.");
    }
  } else if (!e.record.getString("status")) {
    e.record.set("status", "genehmigt");
  }
  const von = z.nurDatum(e.record.getString("von"));
  let bis = z.nurDatum(e.record.getString("bis"));
  if (!bis) {
    bis = von;
    e.record.set("bis", e.record.getString("von"));
  }
  if (!von || von > bis) throw new BadRequestError("Das Enddatum liegt vor dem Startdatum.");
  if (e.record.getString("vertretung") && e.record.getString("vertretung") === e.record.getString("mitarbeiter")) {
    throw new BadRequestError("Die Vertretung muss eine andere Person sein.");
  }
  if (e.record.getBool("halbtag") && von !== bis) throw new BadRequestError("Halbe Tage nur für einen einzelnen Tag.");
  d.pruefeMonatOffen(von);
  d.pruefeMonatOffen(bis);
  if (e.record.getString("status") !== "beantragt" && admin && !e.hasSuperuserAuth()) {
    e.record.set("entschieden_von", e.auth.id);
    e.record.set("entschieden_am", new Date().toISOString());
  }
  e.next();
}, "abwesenheiten");

onRecordUpdateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const z = d.z;
  const alt = e.record.original();
  d.pruefeMonatOffen(z.nurDatum(alt.getString("von")));
  d.pruefeMonatOffen(z.nurDatum(e.record.getString("von")));
  d.pruefeMonatOffen(z.nurDatum(e.record.getString("bis")));
  if (alt.getString("status") !== e.record.getString("status") && !e.hasSuperuserAuth()) {
    e.record.set("entschieden_von", e.auth.id);
    e.record.set("entschieden_am", new Date().toISOString());
  }
  e.next();
}, "abwesenheiten");

onRecordDeleteRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const z = d.z;
  if (e.record.getString("status") === "genehmigt") d.pruefeMonatOffen(z.nurDatum(e.record.getString("von")));
  e.next();
}, "abwesenheiten");

// Korrekturanträge: Mitarbeiter stellen sie für sich; Genehmigung erzeugt die Buchung
onRecordCreateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  d.keinTerminal(e);
  if (!d.istAdmin(e)) e.record.set("mitarbeiter", e.auth.id);
  e.record.set("status", "beantragt");
  e.record.set("buchung", "");
  e.next();
}, "korrekturantraege");

onRecordUpdateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const z = d.z;
  const alt = e.record.original();
  if (alt.getString("status") !== "beantragt") throw new BadRequestError("Der Antrag wurde bereits entschieden.");
  if (e.record.getString("status") === "genehmigt") {
    const datum = z.nurDatum(e.record.getString("datum"));
    d.pruefeMonatOffen(datum);
    const t = e.record.getString("uhrzeit").split(":");
    const ms = z.utcAusOrtszeit(datum, Number(t[0]) * 60 + Number(t[1]));
    const b = new Record($app.findCollectionByNameOrId("buchungen"));
    b.set("mitarbeiter", e.record.getString("mitarbeiter"));
    b.set("zeitpunkt", new Date(ms).toISOString());
    b.set("typ", e.record.getString("typ"));
    b.set("quelle", "korrektur");
    b.set("grund", "Korrekturantrag: " + e.record.getString("grund"));
    b.set("erstellt_von", e.hasSuperuserAuth() ? "" : e.auth.id);
    $app.save(b);
    e.record.set("buchung", b.id);
  }
  e.record.set("entschieden_von", e.hasSuperuserAuth() ? "" : e.auth.id);
  e.next();
}, "korrekturantraege");

// Saldobuchungen nicht in abgeschlossenen Monaten
onRecordCreateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  d.pruefeMonatOffen(d.z.nurDatum(e.record.getString("datum")));
  e.next();
}, "saldobuchungen");

// Neue Mitarbeiter: sinnvolle Standardwerte
onRecordCreateRequest((e) => {
  if (!e.record.getString("rolle")) e.record.set("rolle", "mitarbeiter");
  if (e.requestInfo().body.aktiv === undefined) e.record.set("aktiv", true);
  e.record.set("emailVisibility", true);
  e.record.set("verified", true);
  e.next();
}, "users");

// Admins können sich nicht selbst die Admin-Rolle entziehen oder sich deaktivieren
onRecordUpdateRequest((e) => {
  if (e.auth && e.auth.id === e.record.id && e.auth.getString("rolle") === "admin") {
    if (e.record.getString("rolle") !== "admin" || !e.record.getBool("aktiv")) {
      throw new BadRequestError("Du kannst dir selbst die Admin-Rolle nicht entziehen.");
    }
  }
  e.next();
}, "users");

// ===========================================================================
// Protokoll: jede Änderung durch Admins über die API
// ===========================================================================

const _PROTOKOLL_SAMMLUNGEN = [
  "users",
  "arbeitszeitmodelle",
  "nfc_tags",
  "buchungen",
  "abwesenheiten",
  "korrekturantraege",
  "saldobuchungen",
  "urlaubskorrekturen",
  "monatsabschluesse",
  "einstellungen",
];

onRecordCreateRequest((e) => {
  e.next();
  const d = require(`${__hooks}/lib/daten.js`);
  if (!e.auth) return;
  const daten = JSON.parse(JSON.stringify(e.record.publicExport()));
  d.protokolliere(e.hasSuperuserAuth() ? "" : e.auth.id, "angelegt", e.collection.name, e.record.id, null, daten, e.record.getString("grund"));
}, ..._PROTOKOLL_SAMMLUNGEN);

onRecordUpdateRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const alt = JSON.parse(JSON.stringify(e.record.original().publicExport()));
  e.next();
  const neu = JSON.parse(JSON.stringify(e.record.publicExport()));
  // nur geänderte Felder speichern
  const a = {};
  const n = {};
  Object.keys(neu).forEach((k) => {
    if (k === "updated") return;
    if (JSON.stringify(alt[k]) !== JSON.stringify(neu[k])) {
      a[k] = alt[k];
      n[k] = neu[k];
    }
  });
  if (!Object.keys(n).length) return;
  d.protokolliere(e.hasSuperuserAuth() ? "" : e.auth.id, "geändert", e.collection.name, e.record.id, a, n, "");
}, ..._PROTOKOLL_SAMMLUNGEN);

onRecordDeleteRequest((e) => {
  const d = require(`${__hooks}/lib/daten.js`);
  const alt = JSON.parse(JSON.stringify(e.record.publicExport()));
  e.next();
  d.protokolliere(e.hasSuperuserAuth() ? "" : e.auth.id, "gelöscht", e.collection.name, e.record.id, alt, null, "");
}, ..._PROTOKOLL_SAMMLUNGEN);

// ===========================================================================
// Datensicherung: Status und tägliche Statusmail
// (PocketBase-Zeitpläne laufen in UTC: 05:30 UTC = 06:30 Uhr Winterzeit / 07:30 Uhr Sommerzeit)
// ===========================================================================

cronAdd("sicherung_statusmail", "30 5 * * *", () => {
  const d = require(`${__hooks}/lib/daten.js`);
  const s = require(`${__hooks}/lib/sicherung.js`);
  try {
    const r = s.mailSenden(d.einstellungen(), false);
    if (r.gesendet) $app.logger().info("Statusmail Datensicherung gesendet", "ok", r.ok);
  } catch (err) {
    $app.logger().error("Statusmail Datensicherung fehlgeschlagen", "fehler", String(err));
  }
});

/** GET /api/zeit/sicherung (Admin): Stand der Sicherungen */
routerAdd(
  "GET",
  "/api/zeit/sicherung",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.mussAdmin(e);
    return e.json(200, require(`${__hooks}/lib/sicherung.js`).status());
  },
  $apis.requireAuth("users", "_superusers")
);

/** POST /api/zeit/sicherung/testmail (Admin): Statusmail sofort senden */
routerAdd(
  "POST",
  "/api/zeit/sicherung/testmail",
  (e) => {
    const d = require(`${__hooks}/lib/daten.js`);
    d.mussAdmin(e);
    let r;
    try {
      r = require(`${__hooks}/lib/sicherung.js`).mailSenden(d.einstellungen(), true);
    } catch (err) {
      throw new BadRequestError("Mail konnte nicht gesendet werden: " + String(err.message || err));
    }
    if (!r.gesendet) throw new BadRequestError(r.grund);
    return e.json(200, r);
  },
  $apis.requireAuth("users", "_superusers")
);

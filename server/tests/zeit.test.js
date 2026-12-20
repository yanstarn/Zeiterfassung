// Tests für den Rechenkern. Ausführen: node --test server/tests
const test = require("node:test");
const assert = require("node:assert/strict");
const z = require("../pb_hooks/lib/zeit.js");

const modell = {
  gueltig_ab: "2027-01-01",
  soll_mo: 480,
  soll_di: 480,
  soll_mi: 240,
  soll_do: 480,
  soll_fr: 0,
  soll_sa: 0,
  soll_so: 0,
  urlaubstage_jahr: 28,
};
const ma = { eintritt: "2020-01-01" };
const einst = { startdatum: "2027-01-01", pausen_automatisch: true };

function b(id, datum, hhmm, typ) {
  const [h, m] = hhmm.split(":").map(Number);
  return { id, typ, zeitpunkt: new Date(z.utcAusOrtszeit(datum, h * 60 + m)).toISOString() };
}

test("Feiertage NRW 2027 stimmen mit dem Konzept überein", () => {
  const f = z.feiertageNRW(2027);
  assert.equal(z.ostersonntag(2027), "2027-03-28");
  assert.equal(f["2027-03-26"], "Karfreitag");
  assert.equal(f["2027-03-29"], "Ostermontag");
  assert.equal(f["2027-05-06"], "Christi Himmelfahrt");
  assert.equal(f["2027-05-17"], "Pfingstmontag");
  assert.equal(f["2027-05-27"], "Fronleichnam");
  assert.equal(f["2027-11-01"], "Allerheiligen");
  assert.equal(z.ostersonntag(2026), "2026-04-05");
  assert.equal(z.ostersonntag(2028), "2028-04-16");
});

test("Zeitzone Berlin inkl. Sommerzeit", () => {
  // 15.07.2027 08:00 Berlin = 06:00 UTC
  assert.equal(new Date(z.utcAusOrtszeit("2027-07-15", 480)).toISOString(), "2027-07-15T06:00:00.000Z");
  // 15.01.2027 08:00 Berlin = 07:00 UTC
  assert.equal(new Date(z.utcAusOrtszeit("2027-01-15", 480)).toISOString(), "2027-01-15T07:00:00.000Z");
  assert.deepEqual(z.ortszeit(Date.parse("2027-03-28T01:30:00Z")), { datum: "2027-03-28", minute: 210 });
  assert.deepEqual(z.ortszeit(Date.parse("2027-12-31T23:30:00Z")), { datum: "2028-01-01", minute: 30 });
});

test("Soll: Wochentag, Feiertag, Heiligabend frei", () => {
  assert.equal(z.sollTag("2027-01-04", ma, [modell], einst).soll, 480); // Montag
  assert.equal(z.sollTag("2027-01-06", ma, [modell], einst).soll, 240); // Mittwoch
  assert.equal(z.sollTag("2027-01-08", ma, [modell], einst).soll, 0); // Freitag
  const karfreitag = z.sollTag("2027-03-26", ma, [modell], einst);
  assert.equal(karfreitag.feiertag, "Karfreitag");
  const ostermontag = z.sollTag("2027-03-29", ma, [modell], einst);
  assert.equal(ostermontag.soll, 0);
  assert.equal(ostermontag.vertragSoll, 480);
  assert.equal(z.sollTag("2026-12-24", ma, [{ ...modell, gueltig_ab: "2026-01-01" }], einst).soll, 0); // Do, Heiligabend
  // halber freier Tag
  const e2 = { ...einst, freie_tage: [{ tag: "12-24", name: "Heiligabend", anteil: 0.5 }] };
  assert.equal(z.sollTag("2026-12-24", ma, [{ ...modell, gueltig_ab: "2026-01-01" }], e2).soll, 240);
});

test("Modellwechsel: altes Modell gilt bis zum Wechsel", () => {
  const neu = { ...modell, gueltig_ab: "2027-02-01", soll_mo: 300 };
  assert.equal(z.sollTag("2027-01-25", ma, [modell, neu], einst).soll, 480);
  assert.equal(z.sollTag("2027-02-01", ma, [modell, neu], einst).soll, 300);
});

test("Ist mit gestempelter Pause", () => {
  const bs = z.wirksameBuchungen([
    b("1", "2027-01-04", "08:00", "kommen"),
    b("2", "2027-01-04", "12:00", "pause_start"),
    b("3", "2027-01-04", "12:30", "pause_ende"),
    b("4", "2027-01-04", "16:30", "gehen"),
  ]);
  const r = z.tagesIst(bs, {});
  assert.equal(r.arbeit, 480);
  assert.equal(r.pause, 30);
  assert.equal(r.pausenabzug, 0);
});

test("Pausenabzug nach ArbZG", () => {
  // 8:00 - 16:30 ohne Pause = 510 min -> 30 min Abzug
  let r = z.tagesIst(z.wirksameBuchungen([b("1", "2027-01-04", "08:00", "kommen"), b("2", "2027-01-04", "16:30", "gehen")]), {});
  assert.equal(r.arbeit, 480);
  assert.equal(r.pausenabzug, 30);
  assert.ok(r.hinweise.includes("pause_abgezogen"));
  // 6:10 h ohne Pause -> nur 10 min Abzug (nicht unter 6 h)
  assert.deepEqual(z.pausenAbzug(370, 0), { arbeit: 360, pause: 10, abzug: 10 });
  // 10 h ohne Pause -> 45 min
  assert.deepEqual(z.pausenAbzug(600, 0), { arbeit: 555, pause: 45, abzug: 45 });
  // 9:10 h mit 30 min Pause -> 10 min (nicht unter 9 h)
  assert.deepEqual(z.pausenAbzug(550, 30), { arbeit: 540, pause: 40, abzug: 10 });
  // abschaltbar
  r = z.tagesIst(z.wirksameBuchungen([b("1", "2027-01-04", "08:00", "kommen"), b("2", "2027-01-04", "16:30", "gehen")]), { pausenAutomatisch: false });
  assert.equal(r.arbeit, 510);
});

test("Lücke zwischen Gehen und Kommen zählt als Pause", () => {
  const r = z.tagesIst(
    z.wirksameBuchungen([
      b("1", "2027-01-04", "08:00", "kommen"),
      b("2", "2027-01-04", "12:00", "gehen"),
      b("3", "2027-01-04", "13:00", "kommen"),
      b("4", "2027-01-04", "17:00", "gehen"),
    ]),
    {}
  );
  assert.equal(r.arbeit, 480);
  assert.equal(r.pause, 60);
  assert.equal(r.pausenabzug, 0);
});

test("Korrektur und Storno ersetzen alte Buchungen", () => {
  const roh = [
    b("1", "2027-01-04", "08:00", "kommen"),
    b("2", "2027-01-04", "16:00", "gehen"),
    { ...b("3", "2027-01-04", "07:30", "kommen"), ersetzt: "1" },
    b("4", "2027-01-04", "16:05", "gehen"),
    { ...b("5", "2027-01-04", "16:05", "storno"), ersetzt: "4" },
  ];
  const w = z.wirksameBuchungen(roh);
  assert.deepEqual(w.map((x) => x.id), ["3", "2"]);
});

test("Stempel-Logik: auto wechselt zwischen Kommen und Gehen", () => {
  assert.equal(z.naechsterTyp("aus", "auto"), "kommen");
  assert.equal(z.naechsterTyp("da", "auto"), "gehen");
  assert.equal(z.naechsterTyp("pause", "auto"), "gehen");
  assert.equal(z.naechsterTyp("da", "pause_start"), "pause_start");
  assert.throws(() => z.naechsterTyp("aus", "gehen"));
  assert.throws(() => z.naechsterTyp("da", "kommen"));
});

test("Ausstempeln vergessen wird markiert und nicht gezählt", () => {
  const r = z.tagesIst(z.wirksameBuchungen([b("1", "2027-01-04", "08:00", "kommen")]), {});
  assert.equal(r.arbeit, 0);
  assert.ok(r.hinweise.includes("ausstempeln_vergessen"));
});

test("Heute offen: rechnet bis jetzt", () => {
  const jetzt = z.utcAusOrtszeit("2027-01-04", 600); // 10:00
  const r = z.tagesIst(z.wirksameBuchungen([b("1", "2027-01-04", "08:00", "kommen")]), { jetztMs: jetzt });
  assert.equal(r.arbeit, 120);
  assert.equal(r.offen, true);
});

test("Monatsrechnung mit Urlaub, Krankheit, Feiertag und Freizeitausgleich", () => {
  const buchungen = [
    b("1", "2027-01-04", "08:00", "kommen"),
    b("2", "2027-01-04", "17:00", "gehen"), // 9h -> 8:30 nach Pausenabzug = +30
    b("3", "2027-01-05", "08:00", "kommen"),
    b("4", "2027-01-05", "16:30", "gehen"), // 8:00 nach Abzug = 0
  ];
  const abwesenheiten = [
    { id: "u", art: "urlaub", von: "2027-01-07", bis: "2027-01-07", status: "genehmigt" }, // Do: Gutschrift 480
    { id: "f", art: "freizeitausgleich", von: "2027-01-06", bis: "2027-01-06", status: "genehmigt" }, // Mi: -240
    { id: "k", art: "krank", von: "2027-01-11", bis: "2027-01-12", status: "genehmigt" },
    { id: "x", art: "urlaub", von: "2027-01-13", bis: "2027-01-13", status: "abgelehnt" }, // zählt nicht -> -240
  ];
  const r = z.berechneZeitraum("2027-01-01", "2027-01-13", {
    mitarbeiter: ma,
    modelle: [modell],
    buchungen,
    abwesenheiten,
    saldobuchungen: [{ datum: "2027-01-10", minuten: 60, art: "korrektur" }],
    einstellungen: einst,
    jetztMs: Date.parse("2027-02-01T12:00:00Z"),
  });
  const tag = (d) => r.tage.find((t) => t.datum === d);
  assert.equal(tag("2027-01-01").feiertag, "Neujahr");
  assert.equal(tag("2027-01-04").saldo, 30);
  assert.equal(tag("2027-01-05").saldo, 0);
  assert.equal(tag("2027-01-06").saldo, -240);
  assert.equal(tag("2027-01-07").saldo, 0);
  assert.equal(tag("2027-01-11").gutschrift, 480);
  assert.equal(tag("2027-01-13").saldo, -240);
  assert.equal(r.summe.saldo, 30 - 240 - 240);
  assert.equal(r.summe.korrekturen, 60);
  assert.equal(r.summe.gesamt, 30 - 240 - 240 + 60);
});

test("Zukünftige Tage verrechnen kein Soll", () => {
  const r = z.berechneZeitraum("2027-01-04", "2027-01-08", {
    mitarbeiter: ma,
    modelle: [modell],
    buchungen: [],
    abwesenheiten: [],
    einstellungen: einst,
    jetztMs: z.utcAusOrtszeit("2027-01-05", 600),
  });
  // Mo -480, Di (heute, noch nichts gestempelt) -480, Rest Zukunft 0
  assert.equal(r.summe.saldo, -960);
});

test("Ruhezeit unter 11 Stunden wird erkannt", () => {
  const r = z.berechneZeitraum("2027-01-04", "2027-01-05", {
    mitarbeiter: ma,
    modelle: [modell],
    buchungen: [
      b("1", "2027-01-04", "12:00", "kommen"),
      b("2", "2027-01-04", "22:00", "gehen"),
      b("3", "2027-01-05", "07:00", "kommen"),
      b("4", "2027-01-05", "15:30", "gehen"),
    ],
    einstellungen: einst,
    jetztMs: Date.parse("2027-02-01T12:00:00Z"),
  });
  assert.ok(r.tage[1].hinweise.includes("ruhezeit_unter_11_stunden"));
});

test("Gesamtsaldo mit Startsaldo vor Systemstart", () => {
  const g = z.gesamtSaldo("2027-01-05", {
    mitarbeiter: ma,
    modelle: [modell],
    buchungen: [
      b("1", "2027-01-04", "08:00", "kommen"),
      b("2", "2027-01-04", "16:30", "gehen"),
      b("3", "2027-01-05", "08:00", "kommen"),
      b("4", "2027-01-05", "16:30", "gehen"),
    ],
    saldobuchungen: [{ datum: "2026-12-31", minuten: 600, art: "startsaldo" }],
    einstellungen: einst,
    jetztMs: Date.parse("2027-02-01T12:00:00Z"),
  });
  assert.equal(g.saldo, 600);
});

test("Urlaubsanspruch anteilig und Resturlaub", () => {
  assert.equal(z.urlaubsanspruch(2027, ma, [modell]), 28);
  // Eintritt 01.04.2027: 9 volle Monate -> 28*9/12 = 21
  assert.equal(z.urlaubsanspruch(2027, { eintritt: "2027-04-01" }, [{ ...modell, gueltig_ab: "2027-04-01" }]), 21);
  // Eintritt 15.03.2027: 9 volle Monate (15.03.-14.12.)
  assert.equal(z.vollMonate("2027-03-15", "2028-01-01"), 9);
  // Austritt 30.06.2027: 6 Monate -> 14
  assert.equal(z.urlaubsanspruch(2027, { eintritt: "2020-01-01", austritt: "2027-06-30" }, [modell]), 14);
  // 25 Tage, 5 Monate -> 10,42 -> 10,42 (kein halber Tag)
  assert.equal(z.urlaubsanspruch(2027, { eintritt: "2027-08-01" }, [{ ...modell, urlaubstage_jahr: 25 }]), 10.42);

  const konto = z.urlaubskonto(2028, {
    mitarbeiter: ma,
    modelle: [modell],
    einstellungen: einst,
    urlaubskorrekturen: [{ jahr: 2027, tage: 3 }], // Resturlaub 2026 übernommen
    abwesenheiten: [
      // Mo 04.01.2027 bis Fr 08.01.2027: Mo, Di, Mi, Do = 4 Tage (Fr ist frei)
      { art: "urlaub", von: "2027-01-04", bis: "2027-01-08", status: "genehmigt" },
      { art: "urlaub", von: "2028-01-03", bis: "2028-01-03", status: "beantragt" },
    ],
  });
  assert.equal(konto.uebertrag, 28 + 3 - 4);
  assert.equal(konto.uebertragVerfaelltAm, "2028-03-31");
  assert.equal(konto.anspruch, 28);
  assert.equal(konto.beantragt, 1);
  assert.equal(konto.rest, 55);
});

test("Urlaubstage über Feiertage und Jahreswechsel", () => {
  // 24.12.2027 (Fr, frei laut Modell) bis 07.01.2028
  const n = z.arbeitstage("2027-12-20", "2027-12-31", ma, [modell], einst, false);
  // Mo20 Di21 Mi22 Do23 = 4, Fr24 0, Mo27 Di28 Mi29 Do30 = 4, Fr31 0 => 8 (25./26. Wochenende)
  assert.equal(n, 8);
  assert.equal(z.arbeitstage("2027-12-27", "2028-01-04", ma, [modell], einst, false, 2028), 2); // Mo03, Di04 (01.01. Feiertag)
});

test("Praxisnetz-Prüfung", () => {
  assert.equal(z.ipImNetz("192.168.178.23", "192.168.178.0/24"), true);
  assert.equal(z.ipImNetz("192.168.179.23", "192.168.178.0/24"), false);
  assert.equal(z.ipImNetz("10.1.2.3", "192.168.178.0/24, 10.0.0.0/8"), true);
  assert.equal(z.ipImNetz("100.101.1.1", "192.168.178.0/24"), false);
  assert.equal(z.ipImNetz("::ffff:192.168.178.5", "192.168.178.0/24"), true);
});

test("Anzeigehelfer", () => {
  assert.equal(z.stunden(-75, true), "-1:15");
  assert.equal(z.stunden(90, true), "+1:30");
  assert.equal(z.dezimalStunden(450), "7,50");
  assert.equal(z.csvFeld('a;"b"'), '"a;""b"""');
});

test("Mindestbesetzung: Abwesenheiten und Anträge senken die Besetzung", () => {
  const p = (id, abw) => ({ id, name: id, mitarbeiter: ma, modelle: [modell], abwesenheiten: abw || [] });
  const leute = [
    p("A", [{ von: "2027-06-07", bis: "2027-06-11", status: "genehmigt", art: "urlaub" }]),
    p("B"),
    p("C", [{ von: "2027-06-08", bis: "2027-06-08", status: "beantragt", art: "urlaub" }]),
  ];
  const e = Object.assign({}, einst, { mindestbesetzung: { mo: 2, di: 2, mi: 1, do: 2, fr: 0 } });
  const tage = z.besetzungsPlan("2027-06-07", "2027-06-11", leute, e);
  assert.deepEqual(tage.map((t) => t.geplant), [2, 2, 2, 2, 0]); // Freitag hat niemand Soll
  assert.ok(!tage.some((t) => t.unter), "beantragt zählt noch nicht");
  const mitAntrag = z.besetzungsPlan("2027-06-07", "2027-06-11", leute, e, { mitarbeiter: "C", von: "2027-06-08", bis: "2027-06-08" });
  assert.equal(mitAntrag[1].geplant, 1);
  assert.equal(mitAntrag[1].unter, true);
  assert.deepEqual(mitAntrag[1].abwesend, ["A", "C"]);
});

test("DATEV LODAS: Kopf, Satzbeschreibung und Bewegungsdaten", () => {
  const zeilen = [
    { name: "Anna", personalnummer: "00012", ist: 9630, saldoMonat: 150, urlaubstage: 2.5, kranktage: 0, kindKranktage: 0 },
    { name: "Ohne Nummer", personalnummer: "", ist: 600 },
  ];
  const e = { datev_beraternummer: "1234567", datev_mandantennummer: "54321", datev_lohnarten: { stunden: "100", ueberstunden: { la: "200", bs: 1 }, urlaub: "300", krank: "" } };
  const r = z.datevLodas("2027-03", zeilen, e);
  const t = r.text.split("\r\n");
  assert.ok(t.includes("BeraterNr=1234567") && t.includes("MandantenNr=54321"));
  assert.ok(t.includes("1;u_lod_bwd_buchung_standard;abrechnung_zeitraum#bwd;bs_nr#bwd;bs_wert_butab#bwd;la_eigene#bwd;pnr#bwd;"));
  assert.ok(t.includes("1;01.03.2027;1;160,50;100;00012;"), "Ist-Stunden");
  assert.ok(t.includes("1;01.03.2027;1;2,50;200;00012;"), "Überstunden");
  assert.ok(t.includes("1;01.03.2027;10;2,50;300;00012;"), "Urlaubstage");
  assert.equal(r.zeilen, 3, "Krank ohne Lohnart und Nullwerte werden nicht übergeben");
  assert.deepEqual(r.ohnePersonalnummer, ["Ohne Nummer"]);
});

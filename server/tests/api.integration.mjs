// Integrationstest gegen einen laufenden, LEEREN PocketBase-Server.
// Aufruf: PB_URL=http://127.0.0.1:8090 PB_SU_EMAIL=... PB_SU_PASS=... node server/tests/api.integration.mjs
import assert from "node:assert/strict";

const URL_ = process.env.PB_URL || "http://127.0.0.1:8090";
const SU = { identity: process.env.PB_SU_EMAIL || "root@example.com", password: process.env.PB_SU_PASS || "Geheim12345" };

async function api(method, path, token, body) {
  const res = await fetch(URL_ + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

function ok(r, msg) {
  if (r.status >= 300) {
    console.error(msg, r.status, JSON.stringify(r.data));
    process.exit(1);
  }
  return r.data;
}

// Datumsangaben relativ zu heute, damit der Test jederzeit läuft
const pad = (n) => String(n).padStart(2, "0");
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const heute = new Date();
const M = iso(heute).substring(0, 7); // laufender Monat
const vorMonat = (m, n = 1) => {
  const [y, mm] = m.split("-").map(Number);
  return iso(new Date(y, mm - 1 - n, 1)).substring(0, 7);
};
const V = vorMonat(M); // Vormonat
const VV = vorMonat(M, 2);
// erster Montag mindestens 30 Tage in der Zukunft (für einen Urlaub Mo-Fr)
const urlaubStart = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() + 30);
while (urlaubStart.getDay() !== 1) urlaubStart.setDate(urlaubStart.getDate() + 1);
const urlaubEnde = new Date(urlaubStart.getFullYear(), urlaubStart.getMonth(), urlaubStart.getDate() + 4);
const UV = iso(urlaubStart);
const UB = iso(urlaubEnde);
// ein Werktag (Mo-Do) im Vormonat für Korrekturen und Krankheit
const werktagImVormonat = (() => {
  const [y, mm] = V.split("-").map(Number);
  const d = new Date(y, mm - 1, 8);
  while (d.getDay() < 1 || d.getDay() > 3) d.setDate(d.getDate() + 1);
  return d;
})();
const KT = iso(werktagImVormonat);
const KT2 = iso(new Date(werktagImVormonat.getFullYear(), werktagImVormonat.getMonth(), werktagImVormonat.getDate() + 1));

let schritt = 0;
function log(t) {
  console.log(`✓ ${++schritt}. ${t}`);
}

const su = ok(await api("POST", "/api/collections/_superusers/auth-with-password", null, SU), "superuser").token;

// Admin anlegen
const adminUser = ok(
  await api("POST", "/api/collections/users/records", su, {
    email: "chef@praxis.test",
    password: "Chef12345!",
    passwordConfirm: "Chef12345!",
    name: "Dr. Chef",
    rolle: "admin",
    aktiv: true,
  }),
  "admin anlegen"
);
const admin = ok(await api("POST", "/api/collections/users/auth-with-password", null, { identity: "chef@praxis.test", password: "Chef12345!" }), "admin login").token;
log("Admin angelegt und angemeldet");

// Mitarbeiterin anlegen
const ma = ok(
  await api("POST", "/api/collections/users/records", admin, {
    email: "anna@praxis.test",
    password: "Anna12345!",
    passwordConfirm: "Anna12345!",
    name: "Anna Muster",
    personalnummer: "1001",
    eintritt: "2025-01-01",
  }),
  "ma anlegen"
);
assert.equal(ma.rolle, "mitarbeiter");
assert.equal(ma.aktiv, true);
ok(
  await api("POST", "/api/collections/arbeitszeitmodelle/records", admin, {
    mitarbeiter: ma.id,
    gueltig_ab: "2026-01-01",
    soll_mo: 480,
    soll_di: 480,
    soll_mi: 480,
    soll_do: 480,
    soll_fr: 480,
    urlaubstage_jahr: 30,
  }),
  "modell"
);
ok(await api("POST", "/api/collections/nfc_tags/records", admin, { tag_uid: "eingang-test1", bezeichnung: "Eingang", aktiv: true }), "tag");
const einst = ok(await api("GET", "/api/collections/einstellungen/records", admin), "einst").items[0];
ok(await api("PATCH", `/api/collections/einstellungen/records/${einst.id}`, admin, { praxisname: "Testpraxis", startdatum: `${VV}-01` }), "einst patch");
ok(await api("POST", "/api/collections/saldobuchungen/records", admin, { mitarbeiter: ma.id, datum: "2025-12-31", minuten: 120, art: "startsaldo", grund: "Übernahme" }), "startsaldo");
log("Mitarbeiterin, Modell, NFC-Tag, Einstellungen, Startsaldo");

const anna = ok(await api("POST", "/api/collections/users/auth-with-password", null, { identity: "anna@praxis.test", password: "Anna12345!" }), "anna login").token;

// Rechte
let r = await api("POST", "/api/collections/buchungen/records", anna, { mitarbeiter: ma.id, zeitpunkt: "2026-12-01 08:00:00Z", typ: "kommen", grund: "x" });
assert.ok(r.status >= 400, "Mitarbeiter darf keine Buchung direkt anlegen");
r = await api("PATCH", `/api/collections/users/records/${ma.id}`, anna, { rolle: "admin" });
assert.ok(r.status >= 400, "Mitarbeiter darf sich nicht zum Admin machen");
r = await api("PATCH", `/api/collections/users/records/${ma.id}`, anna, { name: "Anna M." });
assert.equal(r.status, 200, "eigenen Namen ändern geht");
r = await api("GET", "/api/collections/nfc_tags/records", anna);
assert.equal(r.data.items.length, 0, "Tags nicht sichtbar");
r = await api("GET", `/api/zeit/konto?mitarbeiter=${adminUser.id}&monat=2026-12`, anna);
assert.equal(r.status, 403, "fremdes Konto verboten");
r = await api("GET", "/api/zeit/uebersicht", anna);
assert.equal(r.status, 403);
log("Rechte: Mitarbeiterin kann nichts Fremdes sehen oder ändern");

// Stempeln
r = await api("POST", "/api/zeit/stempeln", anna, { tag: "falsch", geraet_id: "handy-1" });
assert.equal(r.status, 400);
r = ok(await api("POST", "/api/zeit/stempeln", anna, { tag: "eingang-test1", geraet_id: "handy-1" }), "kommen");
assert.equal(r.typ, "kommen");
assert.equal(r.quelle, "nfc");
r = await api("POST", "/api/zeit/stempeln", anna, { tag: "eingang-test1", geraet_id: "handy-1" });
assert.equal(r.status, 409, "Doppel-Tap wird abgefangen");
r = await api("POST", "/api/zeit/stempeln", anna, { aktion: "pause_start", geraet_id: "handy-2" });
assert.equal(r.status, 403, "fremdes Handy gesperrt");
r = ok(await api("POST", "/api/zeit/stempeln", anna, { aktion: "pause_start", geraet_id: "handy-1" }), "pause");
assert.equal(r.typ, "pause_start");
r = await api("POST", "/api/zeit/stempeln", anna, { aktion: "kommen", geraet_id: "handy-1" });
assert.equal(r.status, 400, "Kommen während Pause nicht möglich");
r = ok(await api("POST", "/api/zeit/stempeln", anna, { aktion: "pause_ende", geraet_id: "handy-1" }), "pause ende");
log("Stempeln per NFC, Pause, Gerätebindung, Doppel-Tap-Schutz");

// Offline-Stempeln (Hausbesuch): Handy-Uhrzeit wird übernommen, doppeltes Senden erzeugt keine Doppelbuchung
const vor2 = iso(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - 2));
let off = ok(
  await api("POST", "/api/zeit/stempeln", anna, { aktion: "kommen", offline_zeitpunkt: `${vor2}T06:00:00Z`, client_id: "off-1", geraet_id: "handy-1", kommentar: "Hausbesuch" }),
  "offline kommen"
);
assert.equal(off.offline, true);
assert.equal(off.typ, "kommen");
off = ok(await api("POST", "/api/zeit/stempeln", anna, { aktion: "kommen", offline_zeitpunkt: `${vor2}T06:00:00Z`, client_id: "off-1", geraet_id: "handy-1" }), "offline doppelt");
assert.equal(off.doppelt, true, "zweites Senden wird erkannt");
ok(await api("POST", "/api/zeit/stempeln", anna, { aktion: "gehen", offline_zeitpunkt: `${vor2}T10:00:00Z`, client_id: "off-2", geraet_id: "handy-1" }), "offline gehen");
r = await api("POST", "/api/zeit/stempeln", anna, { aktion: "kommen", offline_zeitpunkt: new Date(Date.now() + 3600000).toISOString(), client_id: "off-3", geraet_id: "handy-1" });
assert.equal(r.status, 400, "Zukunft abgelehnt");
r = await api("POST", "/api/zeit/stempeln", anna, { aktion: "kommen", offline_zeitpunkt: new Date(Date.now() - 10 * 86400000).toISOString(), client_id: "off-4", geraet_id: "handy-1" });
assert.equal(r.status, 400, "zu alt abgelehnt");
const offKonto = ok(await api("GET", `/api/zeit/konto?von=${vor2}&bis=${vor2}`, anna), "offline konto");
assert.equal(offKonto.tage[0].ist, 240);
assert.equal(offKonto.tage[0].offline, true);
assert.equal(offKonto.tage[0].buchungen.length, 2, "keine Doppelbuchung");
log("Offline-Stempeln: Handy-Zeit übernommen, markiert, Doppelsendung erkannt, Zukunft/zu alt abgelehnt");

const status = ok(await api("GET", "/api/zeit/status", anna), "status");
assert.equal(status.heute.status, "da");
assert.equal(status.praxisname, "Testpraxis");
assert.equal(status.logo, "", "noch kein Logo hochgeladen");
assert.equal(typeof status.saldoGesamt, "number");
log(`Status: ${status.heute.status}, Saldo gesamt ${status.saldoGesamt} min, Resturlaub ${status.urlaub.rest}`);

// Abwesenheiten
const urlaub = ok(
  await api("POST", "/api/collections/abwesenheiten/records", anna, { art: "urlaub", von: UV, bis: UB, status: "genehmigt", mitarbeiter: adminUser.id, vertretung: adminUser.id }),
  "urlaub"
);
assert.equal(urlaub.status, "beantragt", "Status wird erzwungen");
assert.equal(urlaub.mitarbeiter, ma.id, "Mitarbeiter wird erzwungen");
const krank = ok(await api("POST", "/api/collections/abwesenheiten/records", anna, { art: "krank", von: KT2, bis: KT2 }), "krank");
assert.equal(krank.status, "genehmigt");
r = await api("PATCH", `/api/collections/abwesenheiten/records/${urlaub.id}`, anna, { status: "genehmigt" });
assert.ok(r.status >= 400, "Mitarbeiter kann nicht selbst genehmigen");
const tage = ok(await api("GET", `/api/zeit/arbeitstage?von=${UV}&bis=${UB}`, anna), "arbeitstage");
assert.equal(tage.tage, 5);
log("Urlaubsantrag (beantragt), Krankmeldung (sofort gültig)");

// Mindestbesetzung: Anna ist die Einzige mit Soll, ihr Urlaub würde die Praxis unterbesetzen
ok(await api("PATCH", `/api/collections/einstellungen/records/${einst.id}`, admin, { mindestbesetzung: { mo: 1, di: 1, mi: 1, do: 1, fr: 1, sa: 0, so: 0 } }), "mindestbesetzung");
const kollegen = ok(await api("GET", "/api/zeit/kollegen", anna), "kollegen").kollegen;
assert.ok(kollegen.some((k) => k.id === adminUser.id) && !kollegen.some((k) => k.id === ma.id));
r = await api("GET", `/api/zeit/besetzung?von=${UV}&bis=${UB}`, anna);
assert.equal(r.status, 403);
const bes = ok(await api("GET", `/api/zeit/besetzung?von=${UV}&bis=${UB}`, admin), "besetzung");
assert.ok(bes.tage.every((t) => !t.unter), "beantragter Urlaub zählt noch nicht");
const ueb = ok(await api("GET", "/api/zeit/uebersicht", admin), "uebersicht");
assert.equal(ueb.antraege.length, 1);
assert.equal(ueb.antraege[0].unterbesetzt.length, 5, "bei Genehmigung 5 Tage unterbesetzt");
assert.ok(ueb.antraege[0].vertretungName, "Vertretung wird angezeigt");
assert.equal(ueb.antraege[0].arbeitstage, 5);
const annaZeile = ueb.personen.find((p) => p.id === ma.id);
assert.equal(annaZeile.status, "da");
assert.equal(ueb.offlineBuchungen.length, 2, "Admin sieht Offline-Buchungen");
assert.equal(ueb.offlineBuchungen[0].name, "Anna M.");
ok(await api("PATCH", `/api/collections/abwesenheiten/records/${urlaub.id}`, admin, { status: "genehmigt" }), "genehmigen");
const u = ok(await api("GET", `/api/zeit/urlaub?mitarbeiter=${ma.id}&jahr=${urlaubStart.getFullYear()}`, admin), "urlaub konto");
assert.equal(u.genommen, 5);
log(`Admin-Übersicht und Genehmigung, Urlaub ${urlaubStart.getFullYear()}: Anspruch ${u.anspruch}, Übertrag ${u.uebertrag}, Rest ${u.rest}`);

// Korrekturantrag
const ka = ok(await api("POST", "/api/collections/korrekturantraege/records", anna, { datum: KT, uhrzeit: "08:00", typ: "kommen", grund: "Handy vergessen" }), "korrekturantrag");
ok(await api("POST", "/api/collections/korrekturantraege/records", anna, { datum: KT, uhrzeit: "16:30", typ: "gehen", grund: "Handy vergessen" }), "korrekturantrag2");
const ka2 = ok(await api("PATCH", `/api/collections/korrekturantraege/records/${ka.id}`, admin, { status: "genehmigt" }), "korrektur genehmigen");
assert.ok(ka2.buchung, "Buchung wurde erzeugt");
const offen = ok(await api("GET", "/api/collections/korrekturantraege/records?filter=" + encodeURIComponent("status='beantragt'"), admin), "offen");
ok(await api("PATCH", `/api/collections/korrekturantraege/records/${offen.items[0].id}`, admin, { status: "genehmigt" }), "korrektur 2");
const konto = ok(await api("GET", `/api/zeit/konto?monat=${V}`, anna), "konto");
const tag10 = konto.tage.find((t) => t.datum === KT);
assert.equal(tag10.ist, 480, "8:00-16:30 minus 30 min Pause");
assert.equal(konto.tage.find((t) => t.datum === KT2).gutschrift, 480);
const dez = ok(await api("GET", "/api/zeit/konto?monat=2026-12", anna), "konto dez");
assert.equal(dez.tage.find((t) => t.datum === "2026-12-24").soll, 0, "Heiligabend frei");
assert.equal(dez.tage.find((t) => t.datum === "2026-12-25").feiertag, "1. Weihnachtstag");
log("Korrekturantrag genehmigt -> Buchung, Konto rechnet Pause, Krankheit, Feiertage");

// Admin-Korrektur einer Buchung: 15 Minuten früher als beantragt
const alteBuchung = ok(await api("GET", `/api/collections/buchungen/records/${ka2.buchung}`, admin), "alte buchung");
r = await api("POST", "/api/collections/buchungen/records", admin, { mitarbeiter: ma.id, zeitpunkt: `${KT}T07:45:00Z`, typ: "kommen" });
assert.equal(r.status, 400, "Grund ist Pflicht");
ok(await api("POST", "/api/collections/buchungen/records", admin, { mitarbeiter: ma.id, zeitpunkt: new Date(Date.parse(alteBuchung.zeitpunkt.replace(" ", "T")) - 15 * 60000).toISOString(), typ: "kommen", ersetzt: ka2.buchung, grund: "Laut Dienstplan" }), "korrektur admin");
const konto2 = ok(await api("GET", `/api/zeit/konto?monat=${V}`, anna), "konto2");
assert.equal(konto2.tage.find((t) => t.datum === KT).ist, 495);
log("Admin korrigiert Buchung mit Grund (alte bleibt erhalten)");

// Export und Abschluss
const monat = ok(await api("GET", `/api/zeit/monat?monat=${V}`, admin), "monat");
assert.ok(monat.zeilen.length >= 1);
const csvRes = await fetch(URL_ + `/api/zeit/export?monat=${V}&art=tage`, { headers: { Authorization: admin } });
const csv = await csvRes.text();
assert.equal(csvRes.status, 200);
assert.ok(csv.includes("Anna M.") && csv.includes("Personalnr"));
let dv = await fetch(URL_ + `/api/zeit/export?monat=${V}&art=datev`, { headers: { Authorization: admin } });
assert.equal(dv.status, 400, "ohne Beraternummer kein DATEV-Export");
ok(await api("PATCH", `/api/collections/einstellungen/records/${einst.id}`, admin, { datev_beraternummer: "1234567", datev_mandantennummer: "54321", datev_lohnarten: { stunden: { la: "100", bs: 1 }, urlaub: { la: "300", bs: 10 } } }), "datev einst");
dv = await fetch(URL_ + `/api/zeit/export?monat=${V}&art=datev`, { headers: { Authorization: admin } });
const lodas = await dv.text();
assert.equal(dv.status, 200, lodas);
assert.ok(lodas.includes("[Bewegungsdaten]") && lodas.includes("MandantenNr=54321") && /\r\n1;01\.\d\d\.\d{4};1;[\d,]+;100;/.test(lodas), lodas);
ok(await api("POST", "/api/zeit/abschluss", admin, { monat: V }), "abschluss");
r = await api("POST", "/api/zeit/abschluss", admin, { monat: V });
assert.equal(r.status, 400);
r = await api("POST", "/api/collections/buchungen/records", admin, { mitarbeiter: ma.id, zeitpunkt: `${KT}T12:00:00Z`, typ: "kommen", grund: "Nachtrag" });
assert.equal(r.status, 400, "abgeschlossener Monat gesperrt");
r = await api("POST", "/api/zeit/abschluss", admin, { monat: M });
assert.equal(r.status, 400, "laufender Monat kann nicht abgeschlossen werden");
log("Monatsbericht, CSV-Export, DATEV LODAS, Monatsabschluss sperrt Änderungen");

const prot = ok(await api("GET", "/api/collections/protokoll/records?perPage=100", admin), "protokoll");
assert.ok(prot.totalItems >= 5);
r = await api("GET", "/api/collections/protokoll/records", anna);
assert.equal(r.data.items.length, 0);
const team = ok(await api("GET", `/api/zeit/team?von=${UV}&bis=${UB}`, anna), "team");
assert.equal(team.abwesenheiten.length, 1);
const feiertage = ok(await api("GET", "/api/zeit/feiertage?jahr=2027", anna), "feiertage");
assert.equal(feiertage.feiertage.length, 13);
log(`Protokoll (${prot.totalItems} Einträge), Team-Kalender, Feiertage`);

// Empfangs-Tablet: Anwesenheit und Stempeln mit PIN
const tom = ok(await api("POST", "/api/collections/users/records", admin, { email: "tom@praxis.test", password: "Tom12345!x", passwordConfirm: "Tom12345!x", name: "Tom T." }), "tom");
const tomTok = ok(await api("POST", "/api/collections/users/auth-with-password", null, { identity: "tom@praxis.test", password: "Tom12345!x" }), "tom login").token;
ok(await api("POST", "/api/zeit/pin", tomTok, { pin: "4711" }), "pin selbst");
r = await api("POST", "/api/zeit/pin", tomTok, { mitarbeiter: ma.id, pin: "1111" });
assert.equal(r.status, 403, "fremde PIN nur Admin");
ok(await api("POST", "/api/collections/users/records", admin, { email: "empfang@praxis.test", password: "Tablet12345!", passwordConfirm: "Tablet12345!", name: "Empfang", rolle: "terminal" }), "terminal");
const term = ok(await api("POST", "/api/collections/users/auth-with-password", null, { identity: "empfang@praxis.test", password: "Tablet12345!" }), "terminal login").token;
r = await api("GET", "/api/zeit/terminal/anwesenheit", anna);
assert.equal(r.status, 403, "Mitarbeiter sehen das Terminal nicht");
r = await api("POST", "/api/zeit/stempeln", term, {});
assert.equal(r.status, 403, "Tablet-Zugang stempelt nicht für sich");
r = await api("POST", "/api/zeit/terminal/stempeln", term, { mitarbeiter: tom.id, pin: "0000" });
assert.equal(r.data.code, "pin_falsch");
const ts = ok(await api("POST", "/api/zeit/terminal/stempeln", term, { mitarbeiter: tom.id, pin: "4711" }), "terminal stempeln");
assert.equal(ts.typ, "kommen");
const anw = ok(await api("GET", "/api/zeit/terminal/anwesenheit", term), "anwesenheit");
const tomAnw = anw.personen.find((p) => p.id === tom.id);
assert.equal(tomAnw.status, "da");
assert.equal(tomAnw.frueh, false, "ohne Soll keine Rückfrage beim Feierabend");
assert.ok(!anw.personen.some((p) => p.name === "Empfang"), "Tablet ist kein Mitarbeiter");
assert.ok(!JSON.stringify(anw).includes("urlaub"), "keine Abwesenheitsgründe am Tablet");
const tomB = ok(await api("GET", `/api/collections/buchungen/records?filter=${encodeURIComponent(`mitarbeiter="${tom.id}"`)}`, admin), "tom buchungen");
assert.equal(tomB.items[0].quelle, "terminal");
log("Empfangs-Tablet: Anwesenheit, PIN-Stempeln, Tablet-Zugang eingeschränkt");

// Datensicherung: Status nur für Admins, Testmail ohne Adresse/SMTP mit verständlichem Fehler
const sich = ok(await api("GET", "/api/zeit/sicherung", admin), "sicherung");
assert.equal(typeof sich.ok, "boolean");
assert.ok(Array.isArray(sich.probleme));
r = await api("GET", "/api/zeit/sicherung", anna);
assert.equal(r.status, 403);
r = await api("POST", "/api/zeit/sicherung/testmail", admin, {});
assert.equal(r.status, 400);
assert.ok(r.data.message);
log("Datensicherung: Status und Testmail-Prüfung");

// Deaktivierte Mitarbeiter können sich nicht anmelden
ok(await api("PATCH", `/api/collections/users/records/${ma.id}`, admin, { aktiv: false }), "deaktivieren");
r = await api("POST", "/api/collections/users/auth-with-password", null, { identity: "anna@praxis.test", password: "Anna12345!" });
assert.ok(r.status >= 400);
log("Deaktivierte Mitarbeiterin kann sich nicht mehr anmelden");

console.log("\nAlle Integrationstests bestanden.");

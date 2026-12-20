/**
 * Prüft die Datensicherungen und verschickt die Statusmail.
 * - PocketBase-Sicherung: nachts in pb_data/backups (eingebaut, 01:00 UTC)
 * - Zweite Kopie: sicherung.sh schreibt das Ergebnis nach sicherung-status.json
 * Nur im PocketBase-JSVM nutzbar.
 */
var MAX_ALTER_STUNDEN = 26;

function pbSicherung() {
  var ordner = $app.dataDir() + "/backups";
  var neueste = null;
  try {
    $os.readDir(ordner).forEach(function (eintrag) {
      var name = eintrag.name();
      if (!/\.zip$/.test(name)) return;
      var info = eintrag.info();
      var ms = info.modTime().unixMilli();
      if (!neueste || ms > neueste.ms) neueste = { name: name, ms: ms, groesse: info.size() };
    });
  } catch (err) {
    // Ordner gibt es erst nach der ersten Sicherung
  }
  return neueste;
}

function zweiteKopie() {
  var datei = $app.dataDir() + "/../sicherung-status.json";
  try {
    var roh = $os.readFile(datei);
    var s = JSON.parse(typeof roh === "string" ? roh : toString(roh));
    s.ms = Date.parse(s.zeit) || 0;
    return s;
  } catch (err) {
    return null; // nicht eingerichtet
  }
}

function status() {
  var jetzt = Date.now();
  var grenze = jetzt - MAX_ALTER_STUNDEN * 3600000;
  var pb = pbSicherung();
  var zweite = zweiteKopie();
  var probleme = [];
  if (!pb) probleme.push("Es gibt noch keine automatische Sicherung auf dem Mac mini.");
  else if (pb.ms < grenze) probleme.push("Die letzte automatische Sicherung ist älter als " + MAX_ALTER_STUNDEN + " Stunden.");
  if (!zweite) probleme.push("Die zweite Sicherungskopie (USB-Platte/NAS) ist nicht eingerichtet.");
  else if (!zweite.ok) probleme.push("Die zweite Sicherungskopie ist fehlgeschlagen: " + (zweite.fehler || "unbekannter Fehler"));
  else if (zweite.ms < grenze) probleme.push("Die letzte zweite Sicherungskopie ist älter als " + MAX_ALTER_STUNDEN + " Stunden (Platte angeschlossen?).");
  return {
    ok: probleme.length === 0,
    probleme: probleme,
    pb: pb ? { datei: pb.name, zeit: new Date(pb.ms).toISOString(), groesse: pb.groesse } : null,
    zweite: zweite ? { ok: !!zweite.ok, zeit: zweite.zeit || "", datei: zweite.datei || "", fehler: zweite.fehler || "" } : null,
    smtp: !!$app.settings().smtp.enabled,
  };
}

function esc(t) {
  return String(t).replace(/[&<>"]/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
  });
}

/** Schickt die Statusmail. erzwingen = auch bei Modus „nur Fehler“ (Testmail). */
function mailSenden(einst, erzwingen) {
  var an = String(einst.backup_mail || "").trim();
  var modus = einst.backup_mail_modus || "fehler";
  if (!an) return { gesendet: false, grund: "Keine E-Mail-Adresse eingetragen." };
  if (!$app.settings().smtp.enabled) return { gesendet: false, grund: "Der Mailversand (SMTP) ist in PocketBase noch nicht eingerichtet." };
  var s = status();
  if (!erzwingen) {
    if (modus === "aus") return { gesendet: false, grund: "Statusmail ist ausgeschaltet." };
    if (modus === "fehler" && s.ok) return { gesendet: false, grund: "Alles in Ordnung, keine Mail nötig." };
  }
  var fmt = function (iso) {
    return iso ? new Date(iso).toLocaleString("de-DE", { timeZone: "Europe/Berlin" }) : "–";
  };
  var html =
    "<p>" + (s.ok ? "Die Datensicherung der Zeiterfassung ist in Ordnung." : "<strong>Bei der Datensicherung der Zeiterfassung gibt es ein Problem:</strong>") + "</p>" +
    (s.probleme.length ? "<ul>" + s.probleme.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>" : "") +
    "<p>Automatische Sicherung auf dem Mac mini: " + (s.pb ? esc(fmt(s.pb.zeit)) + " (" + Math.round(s.pb.groesse / 1024) + " KB)" : "keine") + "<br>" +
    "Zweite Kopie: " + (s.zweite ? (s.zweite.ok ? "erfolgreich am " + esc(fmt(s.zweite.zeit)) : "fehlgeschlagen am " + esc(fmt(s.zweite.zeit))) : "nicht eingerichtet") + "</p>" +
    "<p style=\"color:#666\">" + esc(einst.praxisname || "Zeiterfassung") + " · Einstellungen unter Verwaltung → Einstellungen → Datensicherung</p>";
  var meta = $app.settings().meta;
  var msg = new MailerMessage({
    from: { address: meta.senderAddress, name: meta.senderName || "Zeiterfassung" },
    to: [{ address: an }],
    subject: (s.ok ? "Datensicherung OK" : "ACHTUNG: Datensicherung prüfen") + " – " + (einst.praxisname || "Zeiterfassung"),
    html: html,
  });
  $app.newMailClient().send(msg);
  return { gesendet: true, ok: s.ok };
}

module.exports = { status: status, mailSenden: mailSenden };

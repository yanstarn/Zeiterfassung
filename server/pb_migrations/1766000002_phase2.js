/// <reference path="../pb_data/types.d.ts" />
/**
 * Phase 2: Offline-Stempeln, Empfangs-Terminal, Erinnerungen, Mindestbesetzung,
 * Urlaubsvertretung, DATEV-Export, Backup-Statusmail.
 */
migrate(
  (app) => {
    // ---------------------------------------------------------------- buchungen
    const b = app.findCollectionByNameOrId("buchungen");
    b.fields.getByName("quelle").values = ["nfc", "app", "admin", "korrektur", "terminal"];
    // offline = auf dem Handy ohne Verbindung erfasst und später übertragen.
    // zeitpunkt ist dann die Handy-Uhrzeit, created der Zeitpunkt der Übertragung.
    b.fields.add(new BoolField({ name: "offline" }));
    // Kennung vom Handy, damit eine Offline-Buchung bei erneutem Senden nicht doppelt entsteht
    b.fields.add(new TextField({ name: "client_id", max: 64 }));
    b.indexes.push("CREATE INDEX idx_buchung_client ON buchungen (mitarbeiter, client_id)");
    app.save(b);

    // -------------------------------------------------------------------- users
    const u = app.findCollectionByNameOrId("users");
    u.fields.getByName("rolle").values = ["mitarbeiter", "admin", "terminal"];
    // PIN für das Empfangs-Terminal (gehasht, nie im Klartext gespeichert)
    u.fields.add(new TextField({ name: "pin_hash", max: 200, hidden: true }));
    app.save(u);

    // ------------------------------------------------------------ abwesenheiten
    const a = app.findCollectionByNameOrId("abwesenheiten");
    a.fields.add(new RelationField({ name: "vertretung", collectionId: u.id, maxSelect: 1 }));
    app.save(a);

    // ------------------------------------------------------------ einstellungen
    const e = app.findCollectionByNameOrId("einstellungen");
    e.fields.add(new NumberField({ name: "offline_max_tage", onlyInt: true, min: 0, max: 31 }));
    e.fields.add(new NumberField({ name: "erinnerung_minuten", onlyInt: true, min: 0, max: 600 }));
    e.fields.add(new JSONField({ name: "mindestbesetzung" }));
    e.fields.add(new TextField({ name: "backup_mail", max: 300 }));
    e.fields.add(new SelectField({ name: "backup_mail_modus", values: ["aus", "fehler", "taeglich"], maxSelect: 1 }));
    e.fields.add(new TextField({ name: "datev_beraternummer", max: 20 }));
    e.fields.add(new TextField({ name: "datev_mandantennummer", max: 20 }));
    e.fields.add(new JSONField({ name: "datev_lohnarten" }));
    app.save(e);

    const rec = app.findFirstRecordByFilter("einstellungen", "id != ''");
    rec.set("offline_max_tage", 7);
    rec.set("erinnerung_minuten", 60);
    rec.set("mindestbesetzung", { mo: 0, di: 0, mi: 0, do: 0, fr: 0, sa: 0, so: 0 });
    rec.set("backup_mail_modus", "fehler");
    rec.set("datev_lohnarten", {
      stunden: { la: "", bs: 1 },
      ueberstunden: { la: "", bs: 1 },
      urlaub: { la: "", bs: 10 },
      krank: { la: "", bs: 10 },
      kind_krank: { la: "", bs: 10 },
    });
    app.save(rec);

    // PocketBase-Zeitpläne laufen in UTC: 01:00 UTC = 02:00 Uhr Winterzeit / 03:00 Uhr Sommerzeit
    const settings = app.settings();
    settings.backups.cron = "0 1 * * *";
    app.save(settings);
  },
  (app) => {
    const b = app.findCollectionByNameOrId("buchungen");
    b.fields.removeByName("offline");
    b.fields.removeByName("client_id");
    b.indexes = b.indexes.filter((i) => i.indexOf("idx_buchung_client") === -1);
    app.save(b);
    const u = app.findCollectionByNameOrId("users");
    u.fields.removeByName("pin_hash");
    app.save(u);
    const a = app.findCollectionByNameOrId("abwesenheiten");
    a.fields.removeByName("vertretung");
    app.save(a);
    const e = app.findCollectionByNameOrId("einstellungen");
    for (const f of ["offline_max_tage", "erinnerung_minuten", "mindestbesetzung", "backup_mail", "backup_mail_modus", "datev_beraternummer", "datev_mandantennummer", "datev_lohnarten"]) {
      e.fields.removeByName(f);
    }
    app.save(e);
  }
);

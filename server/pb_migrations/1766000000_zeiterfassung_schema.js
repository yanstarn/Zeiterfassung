/// <reference path="../pb_data/types.d.ts" />
/**
 * Datenmodell der Zeiterfassung (Phase 1).
 * Rollen: users.rolle = "mitarbeiter" | "admin".
 */
migrate(
  (app) => {
    // Grundeinstellungen: Name, tägliche Sicherung um 02:00 (30 Stück behalten), Logs 30 Tage
    const settings = app.settings();
    settings.meta.appName = "Zeiterfassung";
    settings.backups.cron = "0 2 * * *";
    settings.backups.cronMaxKeep = 30;
    settings.logs.maxDays = 30;
    app.save(settings);

    const ADMIN = '@request.auth.rolle = "admin"';
    const EIGEN_ODER_ADMIN = `mitarbeiter = @request.auth.id || ${ADMIN}`;
    const ANGEMELDET = '@request.auth.id != ""';

    const zeitstempel = () => [
      ({ type: "autodate", name: "created", onCreate: true, onUpdate: false }),
      ({ type: "autodate", name: "updated", onCreate: true, onUpdate: true }),
    ];

    // ------------------------------------------------------------------ users
    const users = app.findCollectionByNameOrId("users");
    users.fields.add(new SelectField({ name: "rolle", values: ["mitarbeiter", "admin"], maxSelect: 1, required: true }));
    users.fields.add(new TextField({ name: "personalnummer", max: 50 }));
    users.fields.add(new DateField({ name: "eintritt" }));
    users.fields.add(new DateField({ name: "austritt" }));
    users.fields.add(new BoolField({ name: "aktiv" }));
    users.fields.add(new TextField({ name: "geraet_id", max: 100 }));
    const selbstOhneStammdaten = [
      "rolle",
      "personalnummer",
      "eintritt",
      "austritt",
      "aktiv",
      "geraet_id",
      "email",
      "verified",
    ]
      .map((f) => `@request.body.${f}:isset = false`)
      .join(" && ");
    users.listRule = `id = @request.auth.id || ${ADMIN}`;
    users.viewRule = `id = @request.auth.id || ${ADMIN}`;
    users.createRule = ADMIN;
    users.updateRule = `${ADMIN} || (id = @request.auth.id && ${selbstOhneStammdaten})`;
    users.deleteRule = null; // nicht löschen, sondern deaktivieren (Aufbewahrungspflicht)
    users.manageRule = ADMIN;
    users.authRule = "aktiv = true";
    // In der App angemeldet bleiben: Token 90 Tage gültig (wird bei jedem Start erneuert)
    users.authToken.duration = 90 * 24 * 60 * 60;
    app.save(users);
    const usersId = users.id;

    // ------------------------------------------------------- einstellungen
    const einstellungen = new Collection({
      type: "base",
      name: "einstellungen",
      listRule: ANGEMELDET,
      viewRule: ANGEMELDET,
      createRule: null,
      updateRule: ADMIN,
      deleteRule: null,
      fields: [
        ({ type: "text", name: "praxisname", max: 200 }),
        ({ type: "bool", name: "pausen_automatisch" }),
        ({ type: "text", name: "praxisnetze", max: 500 }),
        ({ type: "bool", name: "manuell_nur_im_praxisnetz" }),
        ({ type: "json", name: "freie_tage" }),
        ({ type: "number", name: "ueberstunden_warnung_minuten", onlyInt: true }),
        ({ type: "date", name: "startdatum" }),
        ...zeitstempel(),
      ],
    });
    app.save(einstellungen);
    const start = new Record(einstellungen);
    start.set("praxisname", "Meine Praxis");
    start.set("pausen_automatisch", true);
    start.set("praxisnetze", "192.168.178.0/24");
    start.set("manuell_nur_im_praxisnetz", true);
    start.set("freie_tage", [
      { tag: "12-24", name: "Heiligabend", anteil: 1 },
      { tag: "12-31", name: "Silvester", anteil: 1 },
    ]);
    start.set("ueberstunden_warnung_minuten", 2400);
    start.set("startdatum", "2027-01-01 00:00:00.000Z");
    app.save(start);

    // --------------------------------------------------- arbeitszeitmodelle
    const modelle = new Collection({
      type: "base",
      name: "arbeitszeitmodelle",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true, cascadeDelete: false }),
        ({ type: "date", name: "gueltig_ab", required: true }),
        ...["mo", "di", "mi", "do", "fr", "sa", "so"].map(
          (t) => ({ type: "number", name: "soll_" + t, onlyInt: true, min: 0, max: 1440 })
        ),
        ({ type: "number", name: "urlaubstage_jahr", min: 0, max: 60 }),
        ...zeitstempel(),
      ],
      indexes: ["CREATE UNIQUE INDEX idx_modell_ma_ab ON arbeitszeitmodelle (mitarbeiter, gueltig_ab)"],
    });
    app.save(modelle);

    // ------------------------------------------------------------ nfc_tags
    const tags = new Collection({
      type: "base",
      name: "nfc_tags",
      listRule: ADMIN,
      viewRule: ADMIN,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        ({ type: "text", name: "tag_uid", required: true, min: 4, max: 100 }),
        ({ type: "text", name: "bezeichnung", max: 100 }),
        ({ type: "bool", name: "aktiv" }),
        ...zeitstempel(),
      ],
      indexes: ["CREATE UNIQUE INDEX idx_nfc_uid ON nfc_tags (tag_uid)"],
    });
    app.save(tags);

    // ------------------------------------------------------------ buchungen
    // Nur einfügen, nie ändern oder löschen. Korrektur = neue Buchung mit "ersetzt".
    const buchungen = new Collection({
      type: "base",
      name: "buchungen",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ADMIN, // Mitarbeiter stempeln über /api/zeit/stempeln
      updateRule: null,
      deleteRule: null,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true }),
        ({ type: "date", name: "zeitpunkt", required: true }),
        ({ type: "select", name: "typ", values: ["kommen", "gehen", "pause_start", "pause_ende", "storno"], maxSelect: 1, required: true }),
        ({ type: "select", name: "quelle", values: ["nfc", "app", "admin", "korrektur"], maxSelect: 1 }),
        ({ type: "relation", name: "nfc_tag", collectionId: tags.id, maxSelect: 1 }),
        ({ type: "bool", name: "im_praxisnetz" }),
        ({ type: "text", name: "ip", max: 64 }),
        ({ type: "text", name: "grund", max: 500 }),
        ({ type: "relation", name: "erstellt_von", collectionId: usersId, maxSelect: 1 }),
        ...zeitstempel(),
      ],
      indexes: ["CREATE INDEX idx_buchung_ma_zeit ON buchungen (mitarbeiter, zeitpunkt)"],
    });
    app.save(buchungen);
    buchungen.fields.add(new RelationField({ name: "ersetzt", collectionId: buchungen.id, maxSelect: 1 }));
    app.save(buchungen);

    // -------------------------------------------------------- abwesenheiten
    const abwesenheiten = new Collection({
      type: "base",
      name: "abwesenheiten",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ANGEMELDET, // Hook setzt mitarbeiter und status für Nicht-Admins
      updateRule: ADMIN,
      deleteRule: `${ADMIN} || (mitarbeiter = @request.auth.id && status = "beantragt")`,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true }),
        ({
          type: "select",
          name: "art",
          values: ["urlaub", "krank", "kind_krank", "freizeitausgleich", "sonstiges", "unbezahlt"],
          maxSelect: 1,
          required: true,
        }),
        ({ type: "date", name: "von", required: true }),
        ({ type: "date", name: "bis", required: true }),
        ({ type: "bool", name: "halbtag" }),
        ({ type: "select", name: "status", values: ["beantragt", "genehmigt", "abgelehnt"], maxSelect: 1, required: true }),
        ({ type: "text", name: "kommentar", max: 500 }),
        ({ type: "text", name: "antwort", max: 500 }),
        ({ type: "relation", name: "entschieden_von", collectionId: usersId, maxSelect: 1 }),
        ({ type: "date", name: "entschieden_am" }),
        ...zeitstempel(),
      ],
      indexes: ["CREATE INDEX idx_abw_ma_von ON abwesenheiten (mitarbeiter, von)"],
    });
    app.save(abwesenheiten);

    // ---------------------------------------------------- korrekturantraege
    const korrektur = new Collection({
      type: "base",
      name: "korrekturantraege",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ANGEMELDET,
      updateRule: ADMIN,
      deleteRule: `${ADMIN} || (mitarbeiter = @request.auth.id && status = "beantragt")`,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true }),
        ({ type: "date", name: "datum", required: true }),
        ({ type: "text", name: "uhrzeit", required: true, pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" }),
        ({ type: "select", name: "typ", values: ["kommen", "gehen", "pause_start", "pause_ende"], maxSelect: 1, required: true }),
        ({ type: "text", name: "grund", required: true, max: 500 }),
        ({ type: "select", name: "status", values: ["beantragt", "genehmigt", "abgelehnt"], maxSelect: 1, required: true }),
        ({ type: "relation", name: "buchung", collectionId: buchungen.id, maxSelect: 1 }),
        ({ type: "relation", name: "entschieden_von", collectionId: usersId, maxSelect: 1 }),
        ...zeitstempel(),
      ],
    });
    app.save(korrektur);

    // ------------------------------------------------------ saldobuchungen
    const saldo = new Collection({
      type: "base",
      name: "saldobuchungen",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true }),
        ({ type: "date", name: "datum", required: true }),
        ({ type: "number", name: "minuten", onlyInt: true }),
        ({ type: "select", name: "art", values: ["startsaldo", "auszahlung", "korrektur"], maxSelect: 1, required: true }),
        ({ type: "text", name: "grund", max: 500 }),
        ...zeitstempel(),
      ],
    });
    app.save(saldo);

    // -------------------------------------------------- urlaubskorrekturen
    const urlaubKorr = new Collection({
      type: "base",
      name: "urlaubskorrekturen",
      listRule: EIGEN_ODER_ADMIN,
      viewRule: EIGEN_ODER_ADMIN,
      createRule: ADMIN,
      updateRule: ADMIN,
      deleteRule: ADMIN,
      fields: [
        ({ type: "relation", name: "mitarbeiter", collectionId: usersId, maxSelect: 1, required: true }),
        ({ type: "number", name: "jahr", onlyInt: true, required: true, min: 2000, max: 2100 }),
        ({ type: "number", name: "tage", required: true }),
        ({ type: "text", name: "grund", max: 500 }),
        ...zeitstempel(),
      ],
    });
    app.save(urlaubKorr);

    // --------------------------------------------------- monatsabschluesse
    const abschluss = new Collection({
      type: "base",
      name: "monatsabschluesse",
      listRule: ANGEMELDET,
      viewRule: ADMIN,
      createRule: null, // über /api/zeit/abschluss
      updateRule: null,
      deleteRule: ADMIN, // = entsperren
      fields: [
        ({ type: "text", name: "monat", required: true, pattern: "^\\d{4}-\\d{2}$" }),
        ({ type: "relation", name: "gesperrt_von", collectionId: usersId, maxSelect: 1 }),
        ({ type: "json", name: "werte" }),
        ...zeitstempel(),
      ],
      indexes: ["CREATE UNIQUE INDEX idx_abschluss_monat ON monatsabschluesse (monat)"],
    });
    app.save(abschluss);

    // ------------------------------------------------------------ protokoll
    const protokoll = new Collection({
      type: "base",
      name: "protokoll",
      listRule: ADMIN,
      viewRule: ADMIN,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        ({ type: "relation", name: "wer", collectionId: usersId, maxSelect: 1 }),
        ({ type: "text", name: "aktion", max: 50 }),
        ({ type: "text", name: "sammlung", max: 50 }),
        ({ type: "text", name: "datensatz", max: 50 }),
        ({ type: "json", name: "alt" }),
        ({ type: "json", name: "neu" }),
        ({ type: "text", name: "grund", max: 500 }),
        ...zeitstempel(),
      ],
    });
    app.save(protokoll);
  },
  (app) => {
    for (const name of [
      "protokoll",
      "monatsabschluesse",
      "urlaubskorrekturen",
      "saldobuchungen",
      "korrekturantraege",
      "abwesenheiten",
      "buchungen",
      "nfc_tags",
      "arbeitszeitmodelle",
      "einstellungen",
    ]) {
      try {
        app.delete(app.findCollectionByNameOrId(name));
      } catch (e) {}
    }
    const users = app.findCollectionByNameOrId("users");
    for (const f of ["rolle", "personalnummer", "eintritt", "austritt", "aktiv", "geraet_id"]) users.fields.removeByName(f);
    app.save(users);
  }
);

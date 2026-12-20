/* Zeiterfassung – Admin-Oberfläche. Reines JavaScript ohne Build-Schritt. */
"use strict";

// ===========================================================================
// Hilfsfunktionen
// ===========================================================================

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(v) {
  return String(v === null || v === undefined ? "" : v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const pad = (n) => String(n).padStart(2, "0");

function std(min, vorzeichen) {
  const m = Math.round(min || 0);
  const vz = m < 0 ? "−" : vorzeichen && m > 0 ? "+" : "";
  const a = Math.abs(m);
  return `${vz}${Math.floor(a / 60)}:${pad(a % 60)}`;
}

function stdKlasse(min) {
  return min > 0 ? "plus" : min < 0 ? "minus" : "";
}

/** "8", "8,5", "8.5", "8:30" -> Minuten */
function parseStunden(s) {
  s = String(s || "").trim();
  if (!s) return 0;
  if (s.includes(":")) {
    const neg = s.startsWith("-");
    const [h, m] = s.replace("-", "").split(":");
    const v = Number(h) * 60 + Number(m || 0);
    return neg ? -v : v;
  }
  return Math.round(Number(s.replace(",", ".")) * 60);
}

function stdEingabe(min) {
  if (!min) return "";
  const h = min / 60;
  return Number.isInteger(h) ? String(h) : String(Math.round(h * 100) / 100).replace(".", ",");
}

function datumDE(d) {
  if (!d) return "";
  const [y, m, t] = String(d).substring(0, 10).split("-");
  return `${t}.${m}.${y}`;
}

function heuteISO() {
  return berlin(Date.now()).datum;
}

function monatISO(d) {
  if (!d) return heuteISO().substring(0, 7);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

function monatPlus(monat, n) {
  const [y, m] = monat.split("-").map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return monatISO(d);
}

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
function monatName(monat) {
  const [y, m] = monat.split("-").map(Number);
  return `${MONATE[m - 1]} ${y}`;
}

// Alle Zeiten werden in deutscher Ortszeit angezeigt, unabhängig von der Zeitzone des PCs.
const TZ = "Europe/Berlin";
const _fmt = new Intl.DateTimeFormat("de-DE", {
  timeZone: TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** ISO/PocketBase-Zeitstempel -> { datum: "YYYY-MM-DD", uhrzeit: "HH:MM" } in Berlin */
function berlin(iso) {
  const d = typeof iso === "number" ? new Date(iso) : new Date(String(iso).replace(" ", "T"));
  const t = Object.fromEntries(_fmt.formatToParts(d).map((x) => [x.type, x.value]));
  return { datum: `${t.year}-${t.month}-${t.day}`, uhrzeit: `${t.hour}:${t.minute}` };
}

function zeitLokal(iso) {
  if (!iso) return "";
  const b = berlin(iso);
  return `${datumDE(b.datum)} ${b.uhrzeit}`;
}

/** Ortszeit Berlin (Datum + HH:MM) -> ISO-UTC */
function lokalZuISO(datum, uhrzeit) {
  const [y, m, d] = datum.split("-").map(Number);
  const [h, mi] = uhrzeit.split(":").map(Number);
  const naiv = Date.UTC(y, m - 1, d, h, mi);
  let ms = naiv - 3600000;
  for (let i = 0; i < 2; i++) {
    const b = berlin(ms);
    const [by, bm, bd] = b.datum.split("-").map(Number);
    const [bh, bmi] = b.uhrzeit.split(":").map(Number);
    const offset = Date.UTC(by, bm - 1, bd, bh, bmi) - ms;
    ms = naiv - offset;
  }
  return new Date(ms).toISOString();
}

const ARTEN = {
  urlaub: "Urlaub",
  krank: "Krank",
  kind_krank: "Kind krank",
  freizeitausgleich: "Freizeitausgleich",
  sonstiges: "Sonstiges (bezahlt)",
  unbezahlt: "Unbezahlt",
};
const TYPEN = { kommen: "Kommen", gehen: "Gehen", pause_start: "Pause Start", pause_ende: "Pause Ende", storno: "Storno" };
const QUELLEN = { nfc: "NFC", app: "App", admin: "Admin", korrektur: "Korrekturantrag", terminal: "Empfangs-Terminal" };
const DATEV_WERTE = [
  ["stunden", "Arbeitsstunden (Ist)", 1],
  ["ueberstunden", "Überstunden des Monats", 1],
  ["urlaub", "Urlaubstage", 10],
  ["krank", "Krankheitstage", 10],
  ["kind_krank", "Kind krank (Tage)", 10],
];

const HINWEISE = {
  doppelt_kommen: "Doppeltes Kommen",
  gehen_ohne_kommen: "Gehen ohne Kommen",
  ausstempeln_vergessen: "Ausstempeln vergessen",
  pause_abgezogen: "Pause abgezogen",
  ueber_10_stunden: "Über 10 Stunden",
  ruhezeit_unter_11_stunden: "Ruhezeit < 11 h",
  arbeit_an_freiem_tag: "Arbeit an freiem Tag",
};
const STATUS = { da: "Anwesend", pause: "Pause", aus: "Nicht da", gegangen: "Gegangen" };

// ===========================================================================
// API
// ===========================================================================

const api = {
  token: localStorage.getItem("zeit_token") || "",
  user: JSON.parse(localStorage.getItem("zeit_user") || "null"),

  async req(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json", ...(this.token ? { Authorization: this.token } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (res.status === 401) {
      this.abmelden();
      throw new Error("Bitte neu anmelden.");
    }
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      let msg = (data && data.message) || `Fehler ${res.status}`;
      if (data && data.data && typeof data.data === "object") {
        const felder = Object.entries(data.data)
          .map(([k, v]) => `${k}: ${v.message || v}`)
          .join(", ");
        if (felder) msg += ` (${felder})`;
      }
      throw new Error(msg);
    }
    return data;
  },
  get(p) {
    return this.req("GET", p);
  },
  /** Datei hochladen (multipart), z.B. das Praxislogo */
  async hochladen(p, formData) {
    const res = await fetch(p, { method: "PATCH", headers: this.token ? { Authorization: this.token } : {}, body: formData });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const feld = data && data.data && Object.values(data.data)[0];
      throw new Error((feld && feld.message) || (data && data.message) || `Fehler ${res.status}`);
    }
    return data;
  },
  post(p, b) {
    return this.req("POST", p, b || {});
  },
  patch(p, b) {
    return this.req("PATCH", p, b);
  },
  del(p) {
    return this.req("DELETE", p);
  },
  async liste(sammlung, params = {}) {
    const q = new URLSearchParams({ perPage: 500, ...params });
    const r = await this.get(`/api/collections/${sammlung}/records?${q}`);
    return r.items;
  },
  async anmelden(email, passwort) {
    const r = await this.post("/api/collections/users/auth-with-password", { identity: email, password: passwort });
    if (r.record.rolle !== "admin") throw new Error("Dieser Zugang hat keine Admin-Rechte. Mitarbeiter nutzen die App.");
    this.token = r.token;
    this.user = r.record;
    localStorage.setItem("zeit_token", r.token);
    localStorage.setItem("zeit_user", JSON.stringify(r.record));
  },
  async erneuern() {
    if (!this.token) return;
    try {
      const r = await this.post("/api/collections/users/auth-refresh");
      this.token = r.token;
      this.user = r.record;
      localStorage.setItem("zeit_token", r.token);
      localStorage.setItem("zeit_user", JSON.stringify(r.record));
    } catch {
      this.abmelden();
    }
  },
  abmelden() {
    this.token = "";
    this.user = null;
    localStorage.removeItem("zeit_token");
    localStorage.removeItem("zeit_user");
    router();
  },
};

// ===========================================================================
// UI-Helfer: Meldung, Dialog
// ===========================================================================

let meldungTimer;
function melde(text, fehler) {
  const el = $("#meldung");
  el.textContent = text;
  el.className = "meldung" + (fehler ? " fehler" : "");
  el.hidden = false;
  clearTimeout(meldungTimer);
  meldungTimer = setTimeout(() => (el.hidden = true), fehler ? 6000 : 3000);
}

/** Öffnet einen Dialog. onSpeichern(form) darf werfen; die Meldung erscheint im Dialog. */
function dialog({ titel, inhalt, speichernText = "Speichern", onSpeichern, breit, ohneSpeichern }) {
  const huelle = $("#dialog-huelle");
  huelle.innerHTML = `
    <form class="dialog ${breit ? "breit" : ""}" novalidate>
      <h2>${esc(titel)}</h2>
      <div class="fehler" hidden></div>
      <div class="inhalt">${inhalt}</div>
      <div class="knoepfe">
        <button type="button" data-schliessen>${ohneSpeichern ? "Schließen" : "Abbrechen"}</button>
        ${ohneSpeichern ? "" : `<button type="submit" class="primaer">${esc(speichernText)}</button>`}
      </div>
    </form>`;
  huelle.hidden = false;
  const form = $("form", huelle);
  const schliessen = () => {
    huelle.hidden = true;
    huelle.innerHTML = "";
  };
  $("[data-schliessen]", form).onclick = schliessen;
  huelle.onclick = (ev) => {
    if (ev.target === huelle) schliessen();
  };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const knopf = $("button[type=submit]", form);
    knopf.disabled = true;
    try {
      await onSpeichern(form);
      schliessen();
    } catch (err) {
      const f = $(".fehler", form);
      f.textContent = err.message;
      f.hidden = false;
    } finally {
      knopf.disabled = false;
    }
  };
  const erstes = $("input, select, textarea", form);
  if (erstes) erstes.focus();
  return form;
}

function bestaetige(text) {
  return window.confirm(text);
}

function formWerte(form) {
  const w = {};
  $$("[name]", form).forEach((el) => {
    if (el.type === "checkbox") w[el.name] = el.checked;
    else w[el.name] = el.value.trim();
  });
  return w;
}

// ===========================================================================
// Daten-Cache
// ===========================================================================

let mitarbeiterCache = null;
// Ohne mitTablet: nur echte Mitarbeiter (der Zugang des Empfangs-Tablets wird ausgeblendet)
async function mitarbeiterListe(neu, mitTablet) {
  if (!mitarbeiterCache || neu) mitarbeiterCache = await api.liste("users", { sort: "name" });
  return mitTablet ? mitarbeiterCache : mitarbeiterCache.filter((m) => m.rolle !== "terminal");
}

const ROLLEN = { mitarbeiter: "Mitarbeiter", admin: "Admin", terminal: "Empfangs-Tablet" };

function maOptionen(liste, gewaehlt, mitLeer) {
  return (
    (mitLeer ? `<option value="">${esc(mitLeer)}</option>` : "") +
    liste.map((m) => `<option value="${m.id}" ${m.id === gewaehlt ? "selected" : ""}>${esc(m.name || m.email)}${m.aktiv ? "" : " (inaktiv)"}</option>`).join("")
  );
}

// ===========================================================================
// Rahmen und Navigation
// ===========================================================================

const SEITEN = [
  ["uebersicht", "Übersicht"],
  ["zeiten", "Zeiten"],
  ["abwesenheiten", "Abwesenheiten"],
  ["mitarbeiter", "Mitarbeiter"],
  ["berichte", "Berichte"],
  ["einstellungen", "Einstellungen"],
  ["protokoll", "Protokoll"],
];

let praxisname = "";
let offeneAntraege = 0;
let antraegeGeprueft = false;

function zeigeOffeneAntraege() {
  const nav = $$("nav.seite a")[0];
  if (nav) nav.innerHTML = `Übersicht${offeneAntraege ? `<span class="zahl">${offeneAntraege}</span>` : ""}`;
  document.title = (offeneAntraege ? `(${offeneAntraege}) ` : "") + "Zeiterfassung – Verwaltung";
}

// Alle 2 Minuten nach neuen Anträgen schauen (Zahl im Menü und im Browser-Tab)
async function antraegePruefen() {
  if (!api.token) return;
  try {
    const [a, k] = await Promise.all([
      api.get(`/api/collections/abwesenheiten/records?perPage=1&fields=id&filter=${encodeURIComponent("status = 'beantragt'")}`),
      api.get(`/api/collections/korrekturantraege/records?perPage=1&fields=id&filter=${encodeURIComponent("status = 'beantragt'")}`),
    ]);
    const n = a.totalItems + k.totalItems;
    if (antraegeGeprueft && n > offeneAntraege) melde(n - offeneAntraege === 1 ? "Ein neuer Antrag ist eingegangen." : `${n - offeneAntraege} neue Anträge sind eingegangen.`);
    offeneAntraege = n;
    antraegeGeprueft = true;
    zeigeOffeneAntraege();
  } catch {
    /* nächster Versuch in 2 Minuten */
  }
}

function rahmen(aktiv) {
  return `
    <div class="layout">
      <nav class="seite">
        <div class="marke">Zeiterfassung<small>${esc(praxisname)}</small></div>
        ${SEITEN.map(
          ([id, name]) =>
            `<a href="#/${id}" class="${id === aktiv ? "aktiv" : ""}">${name}${id === "uebersicht" && offeneAntraege ? `<span class="zahl">${offeneAntraege}</span>` : ""}</a>`
        ).join("")}
        <div class="unten">${esc(api.user ? api.user.name || api.user.email : "")}<br /><button class="klein" id="abmelden">Abmelden</button></div>
      </nav>
      <main id="inhalt"><div class="laden">Lädt …</div></main>
    </div>`;
}

async function router() {
  const app = $("#app");
  if (!api.token) return seiteAnmeldung(app);
  const [seite, ...rest] = (location.hash.replace(/^#\/?/, "") || "uebersicht").split("/");
  const bekannt = SEITEN.find(([id]) => id === seite);
  const id = bekannt ? seite : "uebersicht";
  app.innerHTML = rahmen(id);
  $("#abmelden").onclick = () => api.abmelden();
  const main = $("#inhalt");
  try {
    await { uebersicht, zeiten, abwesenheiten, mitarbeiter, berichte, einstellungen, protokoll }[id](main, rest);
  } catch (err) {
    main.innerHTML = `<div class="fehler">${esc(err.message)}</div>`;
  }
}

window.addEventListener("hashchange", router);

// ===========================================================================
// Anmeldung
// ===========================================================================

function seiteAnmeldung(app) {
  app.innerHTML = `
    <div class="anmeldung">
      <div class="karte">
        <h1>Zeiterfassung</h1>
        <p class="leise">Verwaltung – bitte mit dem Admin-Zugang anmelden.</p>
        <form id="login">
          <div class="fehler" hidden></div>
          <label class="feld">E-Mail<input name="email" type="email" autocomplete="username" required /></label>
          <label class="feld">Passwort<input name="passwort" type="password" autocomplete="current-password" required /></label>
          <button class="primaer" type="submit" style="width:100%">Anmelden</button>
        </form>
      </div>
    </div>`;
  $("#login").onsubmit = async (ev) => {
    ev.preventDefault();
    const w = formWerte(ev.target);
    try {
      await api.anmelden(w.email, w.passwort);
      await start();
    } catch (err) {
      const f = $(".fehler", ev.target);
      f.textContent = err.message;
      f.hidden = false;
    }
  };
}

// ===========================================================================
// Übersicht
// ===========================================================================

async function uebersicht(main) {
  const d = await api.get("/api/zeit/uebersicht");
  offeneAntraege = d.antraege.length + d.korrekturantraege.length;
  zeigeOffeneAntraege();

  const anwesend = d.personen.filter((p) => p.status === "da").length;
  main.innerHTML = `
    <div class="zeile zwischen"><h1>Übersicht</h1><span class="leise">Stand ${berlin(Date.now()).uhrzeit} Uhr · <a href="#/uebersicht" id="neu-laden">aktualisieren</a></span></div>
    <div class="leise" style="margin-bottom:10px">${anwesend} von ${d.personen.length} anwesend</div>
    <div class="raster">
      ${d.personen
        .map(
          (p) => `
        <div class="karte person">
          <div class="zeile zwischen"><span class="name">${esc(p.name)}</span><span class="pille ${esc(p.status)}">${esc(STATUS[p.status] || ARTEN[p.status] || p.status)}</span></div>
          <div class="leise">${p.beginn ? `seit ${esc(p.beginn)} Uhr${p.ende && p.status !== "da" && p.status !== "pause" ? ` bis ${esc(p.ende)} Uhr` : ""} · heute ${std(p.istHeute)} h` : p.sollHeute ? `Soll heute ${std(p.sollHeute)} h` : "heute frei"}</div>
          <div class="zeile zwischen"><span class="leise">Stundenkonto</span><strong class="${stdKlasse(p.saldo)}">${std(p.saldo, true)} h</strong></div>
          <div class="zeile zwischen"><span class="leise">Resturlaub</span><strong>${esc(String(p.urlaubRest).replace(".", ","))} Tage</strong></div>
          <div><a href="#/zeiten/${p.id}">Zeiten ansehen</a></div>
        </div>`
        )
        .join("") || `<div class="leer">Noch keine Mitarbeiter angelegt. <a href="#/mitarbeiter">Jetzt anlegen</a></div>`}
    </div>

    <h2>Offene Anträge</h2>
    ${
      d.antraege.length
        ? `<div class="tabelle"><table>
        <tr><th>Mitarbeiter</th><th>Art</th><th>Zeitraum</th><th class="zahl">Arbeitstage</th><th>Kommentar</th><th>Vertretung</th><th>Überschneidung</th><th></th></tr>
        ${d.antraege
          .map(
            (a) => `<tr>
            <td>${esc(a.name)}</td><td><span class="pille ${a.art}">${esc(ARTEN[a.art])}</span></td>
            <td>${datumDE(a.von)}${a.bis !== a.von ? ` – ${datumDE(a.bis)}` : ""}${a.halbtag ? " (halber Tag)" : ""}</td>
            <td class="zahl">${String(a.arbeitstage).replace(".", ",")}</td>
            <td>${esc(a.kommentar)}</td>
            <td>${a.vertretungName ? esc(a.vertretungName) : `<span class="leise">–</span>`}</td>
            <td>${a.ueberschneidungen.length ? `<span class="pille warn">${esc(a.ueberschneidungen.join(", "))}</span>` : `<span class="leise">keine</span>`}
              ${a.unterbesetzt.length ? `<div class="pille rot" title="${esc(a.unterbesetzt.map((t) => `${datumDE(t.datum)}: ${t.geplant} von ${t.min}`).join("\n"))}">unterbesetzt an ${a.unterbesetzt.length} Tag${a.unterbesetzt.length === 1 ? "" : "en"} (z.B. ${datumDE(a.unterbesetzt[0].datum)}: ${a.unterbesetzt[0].geplant} von ${a.unterbesetzt[0].min})</div>` : ""}</td>
            <td style="white-space:nowrap"><button class="klein primaer" data-genehmigen="${a.id}">Genehmigen</button> <button class="klein" data-ablehnen="${a.id}">Ablehnen</button></td>
          </tr>`
          )
          .join("")}
      </table></div>`
        : `<div class="leer">Keine offenen Urlaubsanträge.</div>`
    }

    ${
      d.korrekturantraege.length
        ? `<h2>Korrekturanträge (vergessenes Stempeln)</h2><div class="tabelle"><table>
        <tr><th>Mitarbeiter</th><th>Datum</th><th>Uhrzeit</th><th>Buchung</th><th>Begründung</th><th></th></tr>
        ${d.korrekturantraege
          .map(
            (k) => `<tr><td>${esc(k.name)}</td><td>${datumDE(k.datum)}</td><td>${esc(k.uhrzeit)}</td><td>${esc(TYPEN[k.typ])}</td><td>${esc(k.grund)}</td>
            <td style="white-space:nowrap"><button class="klein primaer" data-k-genehmigen="${k.id}">Übernehmen</button> <button class="klein" data-k-ablehnen="${k.id}">Ablehnen</button></td></tr>`
          )
          .join("")}
      </table></div>`
        : ""
    }

    <h2>Offline erfasste Buchungen (letzte 14 Tage)</h2>
    <p class="leise">Ohne Verbindung zum Server gestempelt (z.B. Hausbesuch) und später übertragen. Die Uhrzeit stammt vom Handy.</p>
    ${
      d.offlineBuchungen.length
        ? `<div class="tabelle"><table><tr><th>Mitarbeiter</th><th>Gestempelt</th><th>Art</th><th>Übertragen</th><th>Kommentar</th><th></th></tr>
        ${d.offlineBuchungen
          .map(
            (o) => `<tr><td>${esc(o.name)}</td><td>${datumDE(o.datum)} ${esc(o.uhrzeit)}</td><td><span class="pille offline">${esc(TYPEN[o.typ])}</span> <span class="leise">${esc(QUELLEN[o.quelle] || o.quelle)}</span></td>
            <td>${datumDE(o.uebertragenDatum)} ${esc(o.uebertragenUhrzeit)}${o.verzoegerungMinuten > 24 * 60 ? ` <span class="pille warn">${Math.round(o.verzoegerungMinuten / 1440)} Tage später</span>` : ""}</td>
            <td>${esc(o.grund)}</td><td><a href="#/zeiten/${o.mitarbeiter}/${o.datum.substring(0, 7)}">ansehen</a></td></tr>`
          )
          .join("")}</table></div>`
        : `<div class="leer">Keine.</div>`
    }

    <h2>Hinweise (letzte 14 Tage und Besetzung der nächsten 4 Wochen)</h2>
    ${
      d.warnungen.length
        ? `<div class="tabelle"><table><tr><th>Datum</th><th>Mitarbeiter</th><th>Hinweis</th><th></th></tr>
        ${d.warnungen
          .map(
            (w) => `<tr><td>${datumDE(w.datum)}</td><td>${esc(w.name)}</td><td><span class="pille warn">${esc(w.text)}</span></td>
            <td>${w.mitarbeiter ? `<a href="#/zeiten/${w.mitarbeiter}/${w.datum.substring(0, 7)}">ansehen</a>` : `<a href="#/abwesenheiten/${w.datum.substring(0, 7)}">Kalender</a>`}</td></tr>`
          )
          .join("")}</table></div>`
        : `<div class="leer">Alles in Ordnung.</div>`
    }`;

  $("#neu-laden").onclick = (ev) => {
    ev.preventDefault();
    router();
  };
  $$("[data-genehmigen]").forEach((b) => (b.onclick = () => entscheide(b.dataset.genehmigen, "genehmigt")));
  $$("[data-ablehnen]").forEach((b) => (b.onclick = () => entscheide(b.dataset.ablehnen, "abgelehnt")));
  $$("[data-k-genehmigen]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          await api.patch(`/api/collections/korrekturantraege/records/${b.dataset.kGenehmigen}`, { status: "genehmigt" });
          melde("Buchung übernommen.");
          router();
        } catch (err) {
          melde(err.message, true);
        }
      })
  );
  $$("[data-k-ablehnen]").forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          await api.patch(`/api/collections/korrekturantraege/records/${b.dataset.kAblehnen}`, { status: "abgelehnt" });
          melde("Antrag abgelehnt.");
          router();
        } catch (err) {
          melde(err.message, true);
        }
      })
  );
}

function entscheide(id, status) {
  dialog({
    titel: status === "genehmigt" ? "Antrag genehmigen" : "Antrag ablehnen",
    inhalt: `<label class="feld">Nachricht an den Mitarbeiter (optional)<textarea name="antwort"></textarea></label>`,
    speichernText: status === "genehmigt" ? "Genehmigen" : "Ablehnen",
    onSpeichern: async (form) => {
      await api.patch(`/api/collections/abwesenheiten/records/${id}`, { status, antwort: formWerte(form).antwort });
      melde(status === "genehmigt" ? "Genehmigt." : "Abgelehnt.");
      router();
    },
  });
}

// ===========================================================================
// Zeiten (Monatsliste pro Mitarbeiter)
// ===========================================================================

async function zeiten(main, [maId, monat]) {
  const liste = (await mitarbeiterListe()).filter((m) => m.aktiv || m.id === maId);
  if (!liste.length) {
    main.innerHTML = `<h1>Zeiten</h1><div class="leer">Noch keine Mitarbeiter. <a href="#/mitarbeiter">Jetzt anlegen</a></div>`;
    return;
  }
  maId = maId || liste[0].id;
  monat = monat || monatISO();
  const [k, roh] = await Promise.all([
    api.get(`/api/zeit/konto?mitarbeiter=${maId}&monat=${monat}`),
    api.liste("buchungen", {
      filter: `mitarbeiter = "${maId}" && zeitpunkt >= "${monat}-01 00:00:00" && zeitpunkt <= "${monatPlus(monat, 1)}-01 23:59:59"`,
      sort: "zeitpunkt",
      expand: "erstellt_von",
    }),
  ]);
  const rohNachId = Object.fromEntries(roh.map((b) => [b.id, b]));
  const ersetzteIds = new Set(roh.map((b) => b.ersetzt).filter(Boolean));
  const heute = heuteISO();
  const m = liste.find((x) => x.id === maId) || k.mitarbeiter;

  main.innerHTML = `
    <div class="zeile zwischen nicht-drucken">
      <h1>Zeiten</h1>
      <div class="zeile">
        <select id="ma-wahl">${maOptionen(liste, maId)}</select>
        <button id="vor">‹</button><strong style="min-width:130px;text-align:center">${monatName(monat)}</strong><button id="nach">›</button>
      </div>
    </div>
    <div class="nur-druck"><h1>Stundenzettel ${esc(m.name || m.email)} – ${monatName(monat)}</h1><p>${esc(praxisname)}${m.personalnummer ? ` · Personalnummer ${esc(m.personalnummer)}` : ""}</p></div>
    <div class="kennzahlen">
      <div class="karte"><div class="leise">Soll</div><div class="gross">${std(k.summe.soll)}</div></div>
      <div class="karte"><div class="leise">Ist + Abwesenheit</div><div class="gross">${std(k.summe.ist + k.summe.gutschrift)}</div></div>
      <div class="karte"><div class="leise">Saldo Monat</div><div class="gross ${stdKlasse(k.summe.gesamt)}">${std(k.summe.gesamt, true)}</div></div>
      <div class="karte"><div class="leise">Übertrag Vormonat</div><div class="gross ${stdKlasse(k.saldoVorher)}">${std(k.saldoVorher, true)}</div></div>
      <div class="karte"><div class="leise">Stundenkonto gesamt</div><div class="gross ${stdKlasse(k.saldoGesamt)}">${std(k.saldoGesamt, true)}</div></div>
    </div>
    <div class="zeile nicht-drucken" style="margin-bottom:12px">
      <button id="neue-buchung" class="primaer">Buchung nachtragen</button>
      <button id="saldo-buchung">Stunden gutschreiben / auszahlen</button>
      <button id="drucken">Stundenzettel drucken</button>
      <span class="leise">Zeile anklicken für Einzelbuchungen und Korrekturen.</span>
    </div>
    <div class="tabelle">
      <table>
        <thead><tr><th>Tag</th><th>Kommen</th><th>Gehen</th><th class="zahl">Pause</th><th class="zahl">Soll</th><th class="zahl">Ist</th><th class="zahl">Saldo</th><th>Bemerkung</th></tr></thead>
        <tbody>
        ${k.tage
          .map((t) => {
            const kl = [t.feiertag ? "feiertag" : "", ["Sa", "So"].includes(t.wochentag) ? "wochenende" : "", t.datum === heute ? "heute" : "", "klickbar"].join(" ");
            const bem = [
              t.feiertag ? esc(t.feiertag) : "",
              t.freierTag ? esc(t.freierTag) : "",
              t.abwesenheit ? `<span class="pille ${t.abwesenheit.art}">${esc(ARTEN[t.abwesenheit.art])}${t.abwesenheit.halbtag ? " ½" : ""}</span>` : "",
              ...t.hinweise.map((h) => `<span class="pille warn">${esc(HINWEISE[h] || h)}</span>`),
              t.offen ? `<span class="pille da">läuft</span>` : "",
              t.offline ? `<span class="pille offline">offline erfasst</span>` : "",
              t.buchungen.some((b) => b.quelle === "app" && !b.im_praxisnetz) ? `<span class="pille warn">außerhalb Praxis-WLAN</span>` : "",
            ]
              .filter(Boolean)
              .join(" ");
            return `<tr class="${kl}" data-tag="${t.datum}">
              <td style="white-space:nowrap">${t.wochentag} ${datumDE(t.datum).substring(0, 6)}</td>
              <td>${esc(t.beginn)}</td><td>${esc(t.ende)}</td>
              <td class="zahl">${t.pause ? std(t.pause) : ""}</td>
              <td class="zahl">${t.soll ? std(t.soll) : ""}</td>
              <td class="zahl">${t.ist || t.gutschrift ? std(t.ist + t.gutschrift) : ""}</td>
              <td class="zahl ${stdKlasse(t.saldo)}">${t.saldo ? std(t.saldo, true) : ""}</td>
              <td>${bem}</td></tr>
              <tr class="details" data-details="${t.datum}" hidden><td colspan="8"></td></tr>`;
          })
          .join("")}
        </tbody>
        <tfoot><tr><td colspan="4">Summe ${monatName(monat)}</td><td class="zahl">${std(k.summe.soll)}</td><td class="zahl">${std(k.summe.ist + k.summe.gutschrift)}</td><td class="zahl ${stdKlasse(k.summe.saldo)}">${std(k.summe.saldo, true)}</td><td></td></tr></tfoot>
      </table>
    </div>
    ${
      k.saldobuchungen.length
        ? `<h3>Kontobewegungen im Monat</h3><div class="tabelle"><table><tr><th>Datum</th><th>Art</th><th class="zahl">Stunden</th><th>Grund</th><th class="nicht-drucken"></th></tr>
      ${k.saldobuchungen
        .map((s) => `<tr><td>${datumDE(s.datum)}</td><td>${esc({ startsaldo: "Startsaldo", auszahlung: "Auszahlung", korrektur: "Korrektur" }[s.art])}</td><td class="zahl ${stdKlasse(s.minuten)}">${std(s.minuten, true)}</td><td>${esc(s.grund)}</td><td class="nicht-drucken"><button class="klein gefahr" data-saldo-loeschen="${s.id}">Löschen</button></td></tr>`)
        .join("")}</table></div>`
        : ""
    }
    <div class="nur-druck unterschrift"><div>Datum, Unterschrift Mitarbeiter/in</div><div>Datum, Unterschrift Praxis</div></div>`;

  $("#ma-wahl").onchange = (ev) => (location.hash = `#/zeiten/${ev.target.value}/${monat}`);
  $("#vor").onclick = () => (location.hash = `#/zeiten/${maId}/${monatPlus(monat, -1)}`);
  $("#nach").onclick = () => (location.hash = `#/zeiten/${maId}/${monatPlus(monat, 1)}`);
  $("#drucken").onclick = () => window.print();
  $("#neue-buchung").onclick = () => buchungDialog({ maId, datum: monat === monatISO() ? heute : `${monat}-01` });
  $("#saldo-buchung").onclick = () => saldoDialog(maId);
  $$("[data-saldo-loeschen]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (!bestaetige("Kontobewegung wirklich löschen?")) return;
        try {
          await api.del(`/api/collections/saldobuchungen/records/${b.dataset.saldoLoeschen}`);
          router();
        } catch (err) {
          melde(err.message, true);
        }
      })
  );

  $$("tr[data-tag]").forEach((tr) => {
    tr.onclick = () => {
      const datum = tr.dataset.tag;
      const det = $(`tr[data-details="${datum}"]`);
      if (!det.hidden) {
        det.hidden = true;
        return;
      }
      const tagRoh = roh.filter((b) => berlin(b.zeitpunkt).datum === datum);
      det.firstElementChild.innerHTML = `
        ${
          tagRoh.length
            ? `<table><tr><th>Uhrzeit</th><th>Art</th><th>Quelle</th><th>Grund / Kommentar</th><th>Erfasst</th><th></th></tr>
          ${tagRoh
            .map((b) => {
              const ungueltig = ersetzteIds.has(b.id);
              const von = b.expand && b.expand.erstellt_von ? b.expand.erstellt_von.name : "";
              return `<tr style="${ungueltig || b.typ === "storno" ? "text-decoration:line-through;color:#999" : ""}">
                <td>${berlin(b.zeitpunkt).uhrzeit}</td>
                <td>${esc(TYPEN[b.typ])}${b.ersetzt && rohNachId[b.ersetzt] ? ` <span class="leise">(ersetzt ${esc(TYPEN[rohNachId[b.ersetzt].typ])} ${berlin(rohNachId[b.ersetzt].zeitpunkt).uhrzeit})</span>` : ""}</td>
                <td>${esc(QUELLEN[b.quelle] || b.quelle)}${
                  b.offline
                    ? ` <span class="pille offline" title="Uhrzeit vom Handy">offline · übertragen ${zeitLokal(b.created)}</span>`
                    : b.quelle === "app" && !b.im_praxisnetz
                    ? ` <span class="pille warn">nicht im WLAN</span>`
                    : ""
                }</td>
                <td>${esc(b.grund)}</td>
                <td class="leise">${zeitLokal(b.created)}${von ? ` · ${esc(von)}` : ""}</td>
                <td style="white-space:nowrap">${
                  ungueltig || b.typ === "storno"
                    ? ""
                    : `<button class="klein" data-korr="${b.id}">Ändern</button> <button class="klein gefahr" data-storno="${b.id}">Stornieren</button>`
                }</td></tr>`;
            })
            .join("")}</table>`
            : `<div class="leer">Keine Buchungen an diesem Tag.</div>`
        }
        <div class="zeile" style="margin-top:8px"><button class="klein" data-neu="${datum}">Buchung an diesem Tag nachtragen</button>
        <button class="klein" data-abw="${datum}">Abwesenheit eintragen</button>
        <span class="leise">Buchungen werden nie gelöscht: Änderungen erzeugen eine neue Buchung, die alte bleibt durchgestrichen sichtbar.</span></div>`;
      det.hidden = false;
      $$("[data-korr]", det).forEach((b) => (b.onclick = () => buchungDialog({ maId, ersetzt: rohNachId[b.dataset.korr] })));
      $$("[data-storno]", det).forEach((b) => (b.onclick = () => stornoDialog(maId, rohNachId[b.dataset.storno])));
      $$("[data-neu]", det).forEach((b) => (b.onclick = () => buchungDialog({ maId, datum: b.dataset.neu })));
      $$("[data-abw]", det).forEach((b) => (b.onclick = () => abwesenheitDialog({ mitarbeiter: maId, von: b.dataset.abw, bis: b.dataset.abw })));
    };
  });
}

function buchungDialog({ maId, datum, ersetzt }) {
  let uhr = "08:00";
  let typ = "kommen";
  if (ersetzt) {
    const b = berlin(ersetzt.zeitpunkt);
    datum = b.datum;
    uhr = b.uhrzeit;
    typ = ersetzt.typ;
  }
  dialog({
    titel: ersetzt ? "Buchung ändern" : "Buchung nachtragen",
    inhalt: `
      ${ersetzt ? `<div class="hinweisbox">Die bisherige Buchung (${esc(TYPEN[ersetzt.typ])} ${uhr} Uhr) bleibt im Protokoll erhalten.</div>` : ""}
      <div class="formular-raster">
        <label class="feld">Datum<input type="date" name="datum" value="${esc(datum)}" required /></label>
        <label class="feld">Uhrzeit<input type="time" name="uhrzeit" value="${uhr}" required /></label>
        <label class="feld">Art<select name="typ">${["kommen", "gehen", "pause_start", "pause_ende"].map((t) => `<option value="${t}" ${t === typ ? "selected" : ""}>${TYPEN[t]}</option>`).join("")}</select></label>
      </div>
      <label class="feld">Grund (Pflicht)<input name="grund" required placeholder="z.B. Stempeln vergessen, laut Dienstplan" /></label>`,
    onSpeichern: async (form) => {
      const w = formWerte(form);
      if (!w.grund) throw new Error("Bitte einen Grund angeben.");
      await api.post("/api/collections/buchungen/records", {
        mitarbeiter: maId,
        zeitpunkt: lokalZuISO(w.datum, w.uhrzeit),
        typ: w.typ,
        grund: w.grund,
        ersetzt: ersetzt ? ersetzt.id : "",
      });
      melde("Gespeichert.");
      router();
    },
  });
}

function stornoDialog(maId, b) {
  dialog({
    titel: "Buchung stornieren",
    inhalt: `<p>Die Buchung „${esc(TYPEN[b.typ])}“ wird nicht mehr berücksichtigt, bleibt aber im Protokoll sichtbar.</p>
      <label class="feld">Grund (Pflicht)<input name="grund" required /></label>`,
    speichernText: "Stornieren",
    onSpeichern: async (form) => {
      const w = formWerte(form);
      if (!w.grund) throw new Error("Bitte einen Grund angeben.");
      await api.post("/api/collections/buchungen/records", { mitarbeiter: maId, zeitpunkt: b.zeitpunkt, typ: "storno", ersetzt: b.id, grund: w.grund });
      melde("Storniert.");
      router();
    },
  });
}

function saldoDialog(maId) {
  dialog({
    titel: "Stundenkonto buchen",
    inhalt: `
      <div class="formular-raster">
        <label class="feld">Art<select name="art"><option value="auszahlung">Auszahlung (zieht Stunden ab)</option><option value="korrektur">Korrektur (+/−)</option><option value="startsaldo">Startsaldo</option></select></label>
        <label class="feld">Datum<input type="date" name="datum" value="${heuteISO()}" /></label>
        <label class="feld">Stunden (z.B. 5 oder 2:30)<input name="stunden" required /></label>
      </div>
      <label class="feld">Grund<input name="grund" /></label>
      <p class="leise">Bei Auszahlung die Stunden positiv eingeben, sie werden abgezogen. Bei Korrektur mit Minus für Abzug.</p>`,
    onSpeichern: async (form) => {
      const w = formWerte(form);
      let min = parseStunden(w.stunden);
      if (!min) throw new Error("Bitte Stunden angeben.");
      if (w.art === "auszahlung") min = -Math.abs(min);
      await api.post("/api/collections/saldobuchungen/records", { mitarbeiter: maId, datum: w.datum, minuten: min, art: w.art, grund: w.grund });
      melde("Gebucht.");
      router();
    },
  });
}

// ===========================================================================
// Abwesenheiten (Kalender)
// ===========================================================================

async function abwesenheiten(main, [monat]) {
  monat = monat || monatISO();
  const [y, m] = monat.split("-").map(Number);
  const tageImMonat = new Date(y, m, 0).getDate();
  const von = `${monat}-01`;
  const bis = `${monat}-${pad(tageImMonat)}`;
  const [liste, team, ft, bes] = await Promise.all([
    mitarbeiterListe(),
    api.get(`/api/zeit/team?von=${von}&bis=${bis}`),
    api.get(`/api/zeit/feiertage?jahr=${y}`),
    api.get(`/api/zeit/besetzung?von=${von}&bis=${bis}`),
  ]);
  const besetzung = Object.fromEntries(bes.tage.map((t) => [t.datum, t]));
  const mitMindest = bes.tage.some((t) => t.min > 0);
  const aktive = liste.filter((p) => p.aktiv);
  const feiertage = Object.fromEntries(ft.feiertage.map((f) => [f.datum, f.name]));
  const tage = Array.from({ length: tageImMonat }, (_, i) => `${monat}-${pad(i + 1)}`);
  const wt = (d) => (new Date(d + "T12:00:00").getDay() + 6) % 7;
  const WT = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];

  main.innerHTML = `
    <div class="zeile zwischen">
      <h1>Abwesenheiten</h1>
      <div class="zeile"><button id="vor">‹</button><strong style="min-width:130px;text-align:center">${monatName(monat)}</strong><button id="nach">›</button>
      <button class="primaer" id="neu">Abwesenheit eintragen</button></div>
    </div>
    <div class="legende">
      <span style="--farbe:#8fb0dc">Urlaub</span><span style="--farbe:#e49a92">Krank / Kind krank</span><span style="--farbe:#b9a3d9">Freizeitausgleich / Sonstiges</span>
      <span style="--farbe:#e3ebf6">Feiertag</span><span>gestrichelt = beantragt</span>
    </div>
    <div class="kalender"><table>
      <tr><th class="name">Mitarbeiter</th>${tage.map((d) => `<th title="${esc(feiertage[d] || "")}">${WT[wt(d)]}<br />${Number(d.substring(8))}</th>`).join("")}</tr>
      ${aktive
        .map(
          (p) => `<tr><td class="name">${esc(p.name || p.email)}</td>${tage
            .map((d) => {
              const a = team.abwesenheiten.find((x) => x.mitarbeiter === p.id && x.von <= d && x.bis >= d);
              const kl = feiertage[d] ? "ft" : wt(d) >= 5 ? "we" : "";
              return `<td class="${kl}" data-ma="${p.id}" data-tag="${d}">${
                a ? `<span class="zelle ${a.art} ${a.status} ${a.halbtag ? "halb" : ""}" data-id="${a.id}" title="${esc(ARTEN[a.art] || a.art)} ${a.status}"></span>` : ""
              }</td>`;
            })
            .join("")}</tr>`
        )
        .join("")}
      <tr class="besetzung"><td class="name">Besetzung${mitMindest ? " / mind." : ""}</td>${tage
        .map((d) => {
          const t = besetzung[d] || { geplant: 0, min: 0 };
          if (!t.geplant && !t.min) return `<td></td>`;
          return `<td class="${t.unter ? "unter" : ""}" title="${t.geplant} eingeplant${t.min ? `, mindestens ${t.min}` : ""}${t.abwesend && t.abwesend.length ? `\nabwesend: ${esc(t.abwesend.join(", "))}` : ""}">${t.geplant}${t.min ? `<small>/${t.min}</small>` : ""}</td>`;
        })
        .join("")}</tr>
    </table></div>
    ${mitMindest ? "" : `<p class="leise">Tipp: Unter Einstellungen eine Mindestbesetzung je Wochentag festlegen, dann werden zu dünn besetzte Tage rot markiert.</p>`}
    <p class="leise">Auf einen leeren Tag klicken, um eine Abwesenheit einzutragen; auf einen farbigen Balken, um sie zu bearbeiten.</p>
    <h2>Einträge im ${monatName(monat)}</h2>
    ${
      team.abwesenheiten.length
        ? `<div class="tabelle"><table><tr><th>Mitarbeiter</th><th>Art</th><th>Zeitraum</th><th>Vertretung</th><th>Status</th><th></th></tr>
      ${team.abwesenheiten
        .map(
          (a) => `<tr><td>${esc(a.name)}</td><td><span class="pille ${a.art}">${esc(ARTEN[a.art])}</span></td><td>${datumDE(a.von)}${a.bis !== a.von ? ` – ${datumDE(a.bis)}` : ""}${a.halbtag ? " (½)" : ""}</td>
        <td>${esc(a.vertretung) || `<span class="leise">–</span>`}</td><td><span class="pille ${a.status}">${esc(a.status)}</span></td><td><button class="klein" data-bearbeiten="${a.id}">Bearbeiten</button></td></tr>`
        )
        .join("")}</table></div>`
        : `<div class="leer">Keine Abwesenheiten in diesem Monat.</div>`
    }`;

  $("#vor").onclick = () => (location.hash = `#/abwesenheiten/${monatPlus(monat, -1)}`);
  $("#nach").onclick = () => (location.hash = `#/abwesenheiten/${monatPlus(monat, 1)}`);
  $("#neu").onclick = () => abwesenheitDialog({});
  $$(".kalender td[data-tag]").forEach(
    (td) =>
      (td.onclick = async (ev) => {
        const zelle = ev.target.closest(".zelle");
        if (zelle) {
          const rec = await api.get(`/api/collections/abwesenheiten/records/${zelle.dataset.id}`);
          abwesenheitDialog(rec);
        } else abwesenheitDialog({ mitarbeiter: td.dataset.ma, von: td.dataset.tag, bis: td.dataset.tag });
      })
  );
  $$("[data-bearbeiten]").forEach(
    (b) =>
      (b.onclick = async () => {
        const rec = await api.get(`/api/collections/abwesenheiten/records/${b.dataset.bearbeiten}`);
        abwesenheitDialog(rec);
      })
  );
}

async function abwesenheitDialog(a) {
  const liste = (await mitarbeiterListe()).filter((m) => m.aktiv);
  const neu = !a.id;
  const form = dialog({
    titel: neu ? "Abwesenheit eintragen" : "Abwesenheit bearbeiten",
    inhalt: `
      <label class="feld">Mitarbeiter<select name="mitarbeiter" ${neu ? "" : "disabled"}>${neu ? `<option value="*">Alle (z.B. Betriebsferien)</option>` : ""}${maOptionen(liste, a.mitarbeiter)}</select></label>
      <div class="formular-raster">
        <label class="feld">Art<select name="art">${Object.entries(ARTEN)
          .map(([k, v]) => `<option value="${k}" ${k === (a.art || "urlaub") ? "selected" : ""}>${v}</option>`)
          .join("")}</select></label>
        <label class="feld">Von<input type="date" name="von" value="${esc((a.von || heuteISO()).substring(0, 10))}" required /></label>
        <label class="feld">Bis<input type="date" name="bis" value="${esc((a.bis || a.von || heuteISO()).substring(0, 10))}" required /></label>
        <label class="feld">Status<select name="status">${["genehmigt", "beantragt", "abgelehnt"].map((s) => `<option ${s === (a.status || "genehmigt") ? "selected" : ""}>${s}</option>`).join("")}</select></label>
      </div>
      <label class="haken"><input type="checkbox" name="halbtag" ${a.halbtag ? "checked" : ""} /> halber Tag</label>
      <label class="feld">Vertretung (optional)<select name="vertretung">${maOptionen(liste, a.vertretung, "keine")}</select></label>
      <label class="feld">Kommentar<input name="kommentar" value="${esc(a.kommentar)}" /></label>
      ${a.art === "krank" || neu ? `<p class="leise">Bei Krankheit nur Zeitraum eintragen, keine Diagnose. Urlaubstage, die in eine Krankheit fallen: Urlaub kürzen und Krankheit eintragen.</p>` : ""}
      <div class="leise" id="tage-info"></div>
      ${neu ? "" : `<div style="margin-top:10px"><button type="button" class="gefahr" id="loeschen">Eintrag löschen</button></div>`}`,
    onSpeichern: async (f) => {
      const w = formWerte(f);
      const daten = { art: w.art, von: w.von, bis: w.bis || w.von, halbtag: w.halbtag, status: w.status, kommentar: w.kommentar, vertretung: w.vertretung || "" };
      if (neu) {
        const ziele = w.mitarbeiter === "*" ? liste.map((m) => m.id) : [w.mitarbeiter];
        for (const id of ziele) await api.post("/api/collections/abwesenheiten/records", { ...daten, mitarbeiter: id, vertretung: id === daten.vertretung ? "" : daten.vertretung });
      } else {
        await api.patch(`/api/collections/abwesenheiten/records/${a.id}`, daten);
      }
      melde("Gespeichert.");
      router();
    },
  });
  const info = async () => {
    const w = formWerte(form);
    const ma = w.mitarbeiter === "*" || !w.mitarbeiter ? a.mitarbeiter || (liste[0] && liste[0].id) : w.mitarbeiter;
    if (!ma || !w.von) return;
    try {
      const r = await api.get(`/api/zeit/arbeitstage?mitarbeiter=${ma}&von=${w.von}&bis=${w.bis || w.von}&halbtag=${w.halbtag}`);
      $("#tage-info", form).textContent = `${String(r.tage).replace(".", ",")} Arbeitstage laut Arbeitszeitmodell (ohne Feiertage).`;
    } catch {
      /* egal */
    }
  };
  $$("input, select", form).forEach((el) => el.addEventListener("change", info));
  info();
  const l = $("#loeschen", form);
  if (l)
    l.onclick = async () => {
      if (!bestaetige("Eintrag wirklich löschen?")) return;
      try {
        await api.del(`/api/collections/abwesenheiten/records/${a.id}`);
        $("#dialog-huelle").hidden = true;
        melde("Gelöscht.");
        router();
      } catch (err) {
        melde(err.message, true);
      }
    };
}

// ===========================================================================
// Mitarbeiter
// ===========================================================================

async function mitarbeiter(main, [maId]) {
  const liste = await mitarbeiterListe(true, true);
  if (maId) return mitarbeiterDetail(main, maId);
  main.innerHTML = `
    <div class="zeile zwischen"><h1>Mitarbeiter</h1><button class="primaer" id="neu">Mitarbeiter anlegen</button></div>
    <div class="tabelle"><table>
      <tr><th>Name</th><th>E-Mail</th><th>Pers.-Nr.</th><th>Rolle</th><th>Eintritt</th><th>Handy</th><th>Status</th></tr>
      ${liste
        .map(
          (m) => `<tr class="klickbar" data-id="${m.id}"><td><strong>${esc(m.name)}</strong></td><td>${esc(m.email)}</td><td>${esc(m.personalnummer)}</td>
          <td>${ROLLEN[m.rolle] || "Mitarbeiter"}</td><td>${datumDE(m.eintritt)}</td><td>${m.geraet_id ? "gebunden" : `<span class="leise">noch nicht</span>`}</td>
          <td>${m.aktiv ? `<span class="pille genehmigt">aktiv</span>` : `<span class="pille">inaktiv</span>`}</td></tr>`
        )
        .join("")}
    </table></div>
    <p class="leise">Mitarbeiter werden nie gelöscht (Aufbewahrungspflicht), sondern deaktiviert.</p>
    <p class="leise">Empfangs-Tablet: einen Zugang mit der Rolle „Empfangs-Tablet“ anlegen und auf dem Tablet <a href="/terminal.html" target="_blank">/terminal.html</a> öffnen. Dort stempeln Mitarbeiter mit ihrer PIN.</p>`;
  $("#neu").onclick = () => mitarbeiterDialog({ aktiv: true, rolle: "mitarbeiter" });
  $$("tr[data-id]").forEach((tr) => (tr.onclick = () => (location.hash = `#/mitarbeiter/${tr.dataset.id}`)));
}

function mitarbeiterDialog(m) {
  const neu = !m.id;
  dialog({
    titel: neu ? "Mitarbeiter anlegen" : "Stammdaten bearbeiten",
    inhalt: `
      <div class="formular-raster">
        <label class="feld">Name<input name="name" value="${esc(m.name)}" required /></label>
        <label class="feld">E-Mail (Anmeldename)<input name="email" type="email" value="${esc(m.email)}" required /></label>
        <label class="feld">Personalnummer<input name="personalnummer" value="${esc(m.personalnummer)}" /></label>
        <label class="feld">Rolle<select name="rolle">${Object.entries(ROLLEN).map(([k, t]) => `<option value="${k}" ${m.rolle === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label class="feld">Eintritt<input type="date" name="eintritt" value="${esc((m.eintritt || "").substring(0, 10))}" /></label>
        <label class="feld">Austritt<input type="date" name="austritt" value="${esc((m.austritt || "").substring(0, 10))}" /></label>
      </div>
      <label class="haken"><input type="checkbox" name="aktiv" ${m.aktiv ? "checked" : ""} /> aktiv (kann sich anmelden)</label>
      <label class="feld">${neu ? "Start-Passwort (mind. 8 Zeichen)" : "Neues Passwort (leer lassen = unverändert)"}<input name="passwort" type="text" autocomplete="off" ${neu ? "required" : ""} /></label>
      ${neu ? `<p class="leise">Danach Arbeitszeitmodell und Urlaubsanspruch hinterlegen.</p>` : ""}`,
    onSpeichern: async (form) => {
      const w = formWerte(form);
      const daten = { name: w.name, email: w.email, personalnummer: w.personalnummer, rolle: w.rolle, eintritt: w.eintritt, austritt: w.austritt, aktiv: w.aktiv };
      if (w.passwort) {
        if (w.passwort.length < 8) throw new Error("Das Passwort braucht mindestens 8 Zeichen.");
        daten.password = w.passwort;
        daten.passwordConfirm = w.passwort;
      }
      let rec;
      if (neu) {
        rec = await api.post("/api/collections/users/records", daten);
      } else {
        rec = await api.patch(`/api/collections/users/records/${m.id}`, daten);
      }
      await mitarbeiterListe(true);
      melde("Gespeichert.");
      location.hash = `#/mitarbeiter/${rec.id}`;
      router();
    },
  });
}

async function mitarbeiterDetail(main, id) {
  const jahr = new Date().getFullYear();
  const [m, modelle, urlaub, urlaubNaechstes, korr, pin] = await Promise.all([
    api.get(`/api/collections/users/records/${id}`),
    api.liste("arbeitszeitmodelle", { filter: `mitarbeiter = "${id}"`, sort: "-gueltig_ab" }),
    api.get(`/api/zeit/urlaub?mitarbeiter=${id}&jahr=${jahr}`),
    api.get(`/api/zeit/urlaub?mitarbeiter=${id}&jahr=${jahr + 1}`),
    api.liste("urlaubskorrekturen", { filter: `mitarbeiter = "${id}"`, sort: "-jahr" }),
    api.get(`/api/zeit/pin?mitarbeiter=${id}`),
  ]);
  const tageStr = (x) => String(x).replace(".", ",");
  main.innerHTML = `
    <div class="zeile zwischen"><h1><a href="#/mitarbeiter" style="text-decoration:none">Mitarbeiter</a> › ${esc(m.name || m.email)}</h1>
      <div class="zeile"><a class="knopf" href="#/zeiten/${id}">Zeiten</a><button id="bearbeiten">Stammdaten bearbeiten</button></div></div>
    <div class="kennzahlen">
      <div class="karte"><div class="leise">E-Mail</div><div>${esc(m.email)}</div></div>
      <div class="karte"><div class="leise">Eintritt / Austritt</div><div>${datumDE(m.eintritt) || "–"} / ${datumDE(m.austritt) || "–"}</div></div>
      <div class="karte"><div class="leise">Rolle</div><div>${ROLLEN[m.rolle] || "Mitarbeiter"} · ${m.aktiv ? "aktiv" : "inaktiv"}</div></div>
      <div class="karte"><div class="leise">Handy</div><div>${m.geraet_id ? `gebunden <button class="klein" id="geraet-reset">zurücksetzen</button>` : "noch nicht gebunden"}</div></div>
      ${m.rolle === "terminal" ? "" : `<div class="karte"><div class="leise">PIN fürs Empfangs-Tablet</div><div>${pin.pin ? "eingerichtet" : "keine"} <button class="klein" id="pin-setzen">${pin.pin ? "ändern" : "festlegen"}</button></div></div>`}
    </div>

    <div class="zeile zwischen"><h2>Arbeitszeitmodelle</h2><button id="modell-neu">Neues Modell</button></div>
    <p class="leise">Ändert sich der Vertrag, ein neues Modell mit „gültig ab“ anlegen. Alte Monate bleiben dann richtig berechnet.</p>
    ${
      modelle.length
        ? `<div class="tabelle"><table><tr><th>Gültig ab</th>${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((t) => `<th class="zahl">${t}</th>`).join("")}<th class="zahl">Woche</th><th class="zahl">Urlaub/Jahr</th><th></th></tr>
      ${modelle
        .map((md) => {
          const f = ["mo", "di", "mi", "do", "fr", "sa", "so"].map((t) => md["soll_" + t] || 0);
          return `<tr><td>${datumDE(md.gueltig_ab)}</td>${f.map((x) => `<td class="zahl">${x ? std(x) : "–"}</td>`).join("")}<td class="zahl"><strong>${std(f.reduce((a, b) => a + b, 0))}</strong></td>
          <td class="zahl">${tageStr(md.urlaubstage_jahr)}</td><td style="white-space:nowrap"><button class="klein" data-modell="${md.id}">Bearbeiten</button></td></tr>`;
        })
        .join("")}</table></div>`
        : `<div class="hinweisbox">Noch kein Arbeitszeitmodell. Ohne Modell ist das Soll 0 und es gibt keinen Urlaubsanspruch.</div>`
    }

    <h2>Urlaub</h2>
    <div class="tabelle"><table>
      <tr><th>Jahr</th><th class="zahl">Übertrag Vorjahr</th><th class="zahl">Anspruch</th><th class="zahl">Korrekturen</th><th class="zahl">Genommen</th><th class="zahl">Beantragt</th><th class="zahl">Rest</th></tr>
      ${[urlaub, urlaubNaechstes]
        .map(
          (u) => `<tr><td>${u.jahr}</td><td class="zahl">${tageStr(u.uebertrag)}${u.uebertragVerfaelltAm ? `<br /><span class="leise">verfällt ${datumDE(u.uebertragVerfaelltAm)}*</span>` : ""}</td><td class="zahl">${tageStr(u.anspruch)}</td>
        <td class="zahl">${tageStr(u.korrekturen)}</td><td class="zahl">${tageStr(u.genommen)}</td><td class="zahl">${tageStr(u.beantragt)}</td><td class="zahl"><strong>${tageStr(u.rest)}</strong></td></tr>`
        )
        .join("")}
    </table></div>
    <p class="leise">* Resturlaub verfällt nur, wenn der Mitarbeiter rechtzeitig schriftlich darauf hingewiesen wurde. Verfall oder Übernahme als Korrektur buchen.</p>
    <div class="zeile zwischen"><h3>Urlaubskorrekturen</h3><button id="korr-neu">Korrektur buchen</button></div>
    ${
      korr.length
        ? `<div class="tabelle"><table><tr><th>Jahr</th><th class="zahl">Tage</th><th>Grund</th><th></th></tr>${korr
            .map((k) => `<tr><td>${k.jahr}</td><td class="zahl">${tageStr(k.tage)}</td><td>${esc(k.grund)}</td><td><button class="klein gefahr" data-korr-del="${k.id}">Löschen</button></td></tr>`)
            .join("")}</table></div>`
        : `<div class="leer">Keine. Beispiel: Resturlaub aus dem Vorjahr übernehmen (+5) oder Verfall (−2).</div>`
    }`;

  $("#bearbeiten").onclick = () => mitarbeiterDialog(m);
  const ps = $("#pin-setzen");
  if (ps)
    ps.onclick = () =>
      dialog({
        titel: "PIN fürs Empfangs-Tablet",
        inhalt: `<label class="feld">Neue PIN (4 bis 6 Ziffern, leer = PIN löschen)<input name="pin" inputmode="numeric" autocomplete="off" pattern="\\d{4,6}" /></label>
          <p class="leise">Die PIN wird nur verschlüsselt gespeichert. Mitarbeiter können sie auch selbst in der App unter „Profil“ ändern.</p>`,
        onSpeichern: async (form) => {
          await api.post("/api/zeit/pin", { mitarbeiter: id, pin: formWerte(form).pin });
          melde("PIN gespeichert.");
          router();
        },
      });
  $("#modell-neu").onclick = () => modellDialog(id, modelle[0] ? { ...modelle[0], id: undefined, gueltig_ab: "" } : {});
  $$("[data-modell]").forEach((b) => (b.onclick = () => modellDialog(id, modelle.find((x) => x.id === b.dataset.modell))));
  const r = $("#geraet-reset");
  if (r)
    r.onclick = async () => {
      if (!bestaetige("Gerätebindung zurücksetzen? Das nächste Handy, mit dem gestempelt wird, wird gebunden.")) return;
      await api.patch(`/api/collections/users/records/${id}`, { geraet_id: "" });
      melde("Zurückgesetzt.");
      router();
    };
  $("#korr-neu").onclick = () =>
    dialog({
      titel: "Urlaubskorrektur",
      inhalt: `<div class="formular-raster"><label class="feld">Jahr<input name="jahr" type="number" value="${jahr}" /></label>
        <label class="feld">Tage (+/−, halbe Tage mit ,5)<input name="tage" required /></label></div>
        <label class="feld">Grund<input name="grund" placeholder="z.B. Resturlaub ${jahr - 1} übernommen" /></label>`,
      onSpeichern: async (form) => {
        const w = formWerte(form);
        const tage = Number(String(w.tage).replace(",", "."));
        if (!tage) throw new Error("Bitte Tage angeben.");
        await api.post("/api/collections/urlaubskorrekturen/records", { mitarbeiter: id, jahr: Number(w.jahr), tage, grund: w.grund });
        router();
      },
    });
  $$("[data-korr-del]").forEach(
    (b) =>
      (b.onclick = async () => {
        if (!bestaetige("Korrektur löschen?")) return;
        await api.del(`/api/collections/urlaubskorrekturen/records/${b.dataset.korrDel}`);
        router();
      })
  );
}

function modellDialog(maId, md) {
  const neu = !md.id;
  const tage = ["mo", "di", "mi", "do", "fr", "sa", "so"];
  const namen = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
  const form = dialog({
    titel: neu ? "Neues Arbeitszeitmodell" : "Arbeitszeitmodell bearbeiten",
    inhalt: `
      <label class="feld">Gültig ab<input type="date" name="gueltig_ab" value="${esc((md.gueltig_ab || "").substring(0, 10))}" required /></label>
      <p class="leise">Soll-Stunden je Wochentag, z.B. 8 oder 7,5 oder 7:45.</p>
      <div class="formular-raster">${tage.map((t, i) => `<label class="feld">${namen[i]}<input name="soll_${t}" value="${stdEingabe(md["soll_" + t])}" placeholder="0" /></label>`).join("")}</div>
      <div class="leise" id="summe"></div>
      <label class="feld">Urlaubstage pro Jahr (laut Vertrag)<input name="urlaubstage_jahr" value="${esc(md.urlaubstage_jahr === undefined ? "" : String(md.urlaubstage_jahr).replace(".", ","))}" required /></label>
      <p class="leise">Gesetzliches Minimum: 20 Tage bei 5 Arbeitstagen pro Woche, bei weniger Tagen anteilig (Tage pro Woche × 4).</p>
      ${neu ? "" : `<button type="button" class="gefahr" id="modell-loeschen">Modell löschen</button>`}`,
    onSpeichern: async (f) => {
      const w = formWerte(f);
      if (!w.gueltig_ab) throw new Error("Bitte „gültig ab“ angeben.");
      const daten = { mitarbeiter: maId, gueltig_ab: w.gueltig_ab, urlaubstage_jahr: Number(String(w.urlaubstage_jahr).replace(",", ".")) || 0 };
      tage.forEach((t) => (daten["soll_" + t] = parseStunden(w["soll_" + t])));
      if (neu) await api.post("/api/collections/arbeitszeitmodelle/records", daten);
      else await api.patch(`/api/collections/arbeitszeitmodelle/records/${md.id}`, daten);
      melde("Gespeichert.");
      router();
    },
  });
  const summe = () => {
    const w = formWerte(form);
    const s = tage.reduce((a, t) => a + parseStunden(w["soll_" + t]), 0);
    const n = tage.filter((t) => parseStunden(w["soll_" + t]) > 0).length;
    $("#summe", form).textContent = `Wochenstunden: ${std(s)} an ${n} Tagen`;
  };
  $$("input", form).forEach((el) => el.addEventListener("input", summe));
  summe();
  const l = $("#modell-loeschen", form);
  if (l)
    l.onclick = async () => {
      if (!bestaetige("Modell löschen? Die Monate ab diesem Datum werden dann mit dem vorherigen Modell gerechnet.")) return;
      await api.del(`/api/collections/arbeitszeitmodelle/records/${md.id}`);
      $("#dialog-huelle").hidden = true;
      router();
    };
}

// ===========================================================================
// Berichte
// ===========================================================================

/** Kompakter Stundenzettel für den Sammeldruck (eine Seite pro Person). */
function stundenzettelDruck(z, monat, k) {
  const zeilen = k.tage
    .map((t) => {
      const bem = [t.feiertag, t.freierTag, t.abwesenheit ? ARTEN[t.abwesenheit.art] + (t.abwesenheit.halbtag ? " ½" : "") : "", t.offline ? "offline erfasst" : "", ...t.hinweise.filter((h) => h !== "pause_abgezogen").map((h) => HINWEISE[h] || h)]
        .filter(Boolean)
        .join(", ");
      return `<tr><td>${t.wochentag} ${datumDE(t.datum).substring(0, 6)}</td><td>${esc(t.beginn)}</td><td>${esc(t.ende)}</td><td class="zahl">${t.pause ? std(t.pause) : ""}</td>
        <td class="zahl">${t.soll ? std(t.soll) : ""}</td><td class="zahl">${t.ist || t.gutschrift ? std(t.ist + t.gutschrift) : ""}</td><td class="zahl">${t.saldo ? std(t.saldo, true) : ""}</td><td>${esc(bem)}</td></tr>`;
    })
    .join("");
  return `<section class="zettel">
    <h2>Stundenzettel ${esc(z.name)} – ${monatName(monat)}</h2>
    <p>${esc(praxisname)}${z.personalnummer ? ` · Personalnummer ${esc(z.personalnummer)}` : ""}</p>
    <table><thead><tr><th>Tag</th><th>Kommen</th><th>Gehen</th><th class="zahl">Pause</th><th class="zahl">Soll</th><th class="zahl">Ist</th><th class="zahl">Saldo</th><th>Bemerkung</th></tr></thead>
    <tbody>${zeilen}</tbody>
    <tfoot><tr><td colspan="4">Summe</td><td class="zahl">${std(k.summe.soll)}</td><td class="zahl">${std(k.summe.ist + k.summe.gutschrift)}</td><td class="zahl">${std(k.summe.saldo, true)}</td><td></td></tr></tfoot></table>
    <p>Übertrag Vormonat ${std(k.saldoVorher, true)} · Stundenkonto gesamt ${std(k.saldoGesamt, true)} · Urlaub genommen ${String(z.urlaubstage).replace(".", ",")} Tage · Resturlaub ${String(z.urlaubRest).replace(".", ",")} Tage</p>
    <div class="unterschrift"><div>Datum, Unterschrift Mitarbeiter/in</div><div>Datum, Unterschrift Praxis</div></div>
  </section>`;
}

async function berichte(main, [monat]) {
  monat = monat || monatPlus(monatISO(), -1);
  const d = await api.get(`/api/zeit/monat?monat=${monat}`);
  const t = (x) => String(x).replace(".", ",");
  const vorbei = monat < monatISO();
  main.innerHTML = `
    <div class="zeile zwischen"><h1>Berichte</h1>
      <div class="zeile"><button id="vor">‹</button><strong style="min-width:130px;text-align:center">${monatName(monat)}</strong><button id="nach">›</button></div></div>
    <div class="karte" style="margin-bottom:16px">
      <div class="zeile zwischen">
        <div>${
          d.abschluss
            ? `<span class="pille genehmigt">abgeschlossen am ${zeitLokal(d.abschluss.am)}</span> <span class="leise">Die Werte sind eingefroren. Änderungen im Monat sind gesperrt.</span>`
            : `<span class="pille">offen</span> <span class="leise">${vorbei ? "Prüfen, dann abschließen. Danach sind keine Änderungen mehr möglich." : "Der Monat läuft noch."}</span>`
        }</div>
        <div class="zeile">
          <button id="csv">CSV fürs Lohnbüro</button>
          <button id="csv-tage">CSV Tagesliste</button>
          <button id="datev">DATEV LODAS</button>
          <button id="alle-drucken">Alle Stundenzettel drucken / PDF</button>
          ${d.abschluss ? `<button id="entsperren" class="gefahr">Entsperren</button>` : `<button id="abschliessen" class="primaer" ${vorbei ? "" : "disabled"}>Monat abschließen</button>`}
        </div>
      </div>
    </div>
    <div class="tabelle"><table>
      <tr><th>Mitarbeiter</th><th class="zahl">Soll</th><th class="zahl">Ist</th><th class="zahl">Abwesenheit</th><th class="zahl">Saldo Monat</th><th class="zahl">Korr./Ausz.</th><th class="zahl">Konto gesamt</th>
      <th class="zahl">Urlaub</th><th class="zahl">Krank</th><th class="zahl">Kind krank</th><th class="zahl">FZA</th><th class="zahl">Rest­urlaub</th><th>Hinweise</th><th></th></tr>
      ${d.zeilen
        .map(
          (z) => `<tr><td>${esc(z.name)}${z.personalnummer ? ` <span class="leise">${esc(z.personalnummer)}</span>` : ""}</td>
          <td class="zahl">${std(z.soll)}</td><td class="zahl">${std(z.ist)}</td><td class="zahl">${std(z.gutschrift)}</td>
          <td class="zahl ${stdKlasse(z.saldoMonat)}">${std(z.saldoMonat, true)}</td><td class="zahl">${z.korrekturen ? std(z.korrekturen, true) : ""}</td>
          <td class="zahl ${stdKlasse(z.saldoGesamt)}"><strong>${std(z.saldoGesamt, true)}</strong></td>
          <td class="zahl">${t(z.urlaubstage) || ""}</td><td class="zahl">${t(z.kranktage)}</td><td class="zahl">${t(z.kindKranktage)}</td><td class="zahl">${t(z.freizeitausgleich)}</td><td class="zahl">${t(z.urlaubRest)}</td>
          <td>${z.hinweise ? `<span class="pille warn">${z.hinweise}</span>` : ""}</td>
          <td><a href="#/zeiten/${z.mitarbeiter}/${monat}">Details</a></td></tr>`
        )
        .join("")}
    </table></div>
    <p class="leise">Alle Stunden in h:mm. Die CSV-Datei nutzt Dezimalstunden (7,50) und Semikolon und öffnet sich direkt in Excel.
      „Alle Stundenzettel“ öffnet den Druckdialog: dort „Als PDF sichern“ wählen, um eine PDF-Datei zu erhalten.
      DATEV LODAS: Import-Datei für das Lohnbüro (Berater-/Mandantennummer und Lohnarten unter Einstellungen; bitte einmal mit dem Lohnbüro abstimmen).</p>
    <div class="druck-alle" id="druck-alle"></div>`;

  $("#vor").onclick = () => (location.hash = `#/berichte/${monatPlus(monat, -1)}`);
  $("#nach").onclick = () => (location.hash = `#/berichte/${monatPlus(monat, 1)}`);
  const lade = async (art) => {
    const res = await fetch(`/api/zeit/export?monat=${monat}&art=${art}`, { headers: { Authorization: api.token } });
    if (!res.ok) {
      let text = "Export fehlgeschlagen.";
      try {
        text = (await res.json()).message || text;
      } catch {
        /* egal */
      }
      return melde(text, true);
    }
    const blob = await res.blob();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = art === "datev" ? `lodas-${monat}.txt` : `zeiterfassung-${monat}${art === "tage" ? "-tage" : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $("#csv").onclick = () => lade("monat");
  $("#csv-tage").onclick = () => lade("tage");
  $("#datev").onclick = () => lade("datev");
  $("#alle-drucken").onclick = async () => {
    const ziel = $("#druck-alle");
    ziel.innerHTML = "";
    try {
      const konten = await Promise.all(d.zeilen.map((z) => api.get(`/api/zeit/konto?mitarbeiter=${z.mitarbeiter}&monat=${monat}`)));
      ziel.innerHTML = d.zeilen.map((z, i) => stundenzettelDruck(z, monat, konten[i])).join("");
      document.body.classList.add("alle-drucken");
      window.addEventListener("afterprint", () => document.body.classList.remove("alle-drucken"), { once: true });
      window.print();
    } catch (err) {
      melde(err.message, true);
    }
  };
  const ab = $("#abschliessen");
  if (ab)
    ab.onclick = async () => {
      if (!bestaetige(`${monatName(monat)} abschließen? Danach können Buchungen und Abwesenheiten in diesem Monat nicht mehr geändert werden.`)) return;
      try {
        await api.post("/api/zeit/abschluss", { monat });
        melde("Monat abgeschlossen.");
        router();
      } catch (err) {
        melde(err.message, true);
      }
    };
  const en = $("#entsperren");
  if (en)
    en.onclick = async () => {
      if (!bestaetige("Monat wieder entsperren? Das wird im Protokoll vermerkt.")) return;
      try {
        await api.del(`/api/collections/monatsabschluesse/records/${d.abschluss.id}`);
        melde("Entsperrt.");
        router();
      } catch (err) {
        melde(err.message, true);
      }
    };
}

// ===========================================================================
// Einstellungen
// ===========================================================================

function zufallsCode() {
  const z = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => z[b % z.length]).join("");
}

async function einstellungen(main) {
  const jahr = new Date().getFullYear();
  const [liste, tags, ft, sich] = await Promise.all([
    api.liste("einstellungen"),
    api.liste("nfc_tags", { sort: "created" }),
    api.get(`/api/zeit/feiertage?jahr=${jahr}`),
    api.get("/api/zeit/sicherung").catch(() => null),
  ]);
  const e = liste[0] || {};
  const freie = Array.isArray(e.freie_tage) ? e.freie_tage : [];
  main.innerHTML = `
    <h1>Einstellungen</h1>
    <form id="einst" class="karte">
      <div class="formular-raster">
        <label class="feld">Praxisname<input name="praxisname" value="${esc(e.praxisname)}" /></label>
        <label class="feld">Stundenkonto führen ab<input type="date" name="startdatum" value="${esc((e.startdatum || "").substring(0, 10))}" /></label>
        <label class="feld">Warnung ab Überstunden (h)<input name="ueberstunden" value="${stdEingabe(e.ueberstunden_warnung_minuten)}" /></label>
      </div>
      <label class="haken"><input type="checkbox" name="pausen_automatisch" ${e.pausen_automatisch ? "checked" : ""} /> Fehlende Pausen automatisch abziehen (ArbZG: ab 6 h 30 min, ab 9 h 45 min)</label>
      <label class="feld">Praxis-Netz (IP-Bereich des WLANs, mehrere mit Komma)<input name="praxisnetze" value="${esc(e.praxisnetze)}" placeholder="192.168.178.0/24" /></label>
      <label class="haken"><input type="checkbox" name="manuell_nur_im_praxisnetz" ${e.manuell_nur_im_praxisnetz ? "checked" : ""} /> Stempeln ohne NFC außerhalb des Praxis-WLANs nur mit Kommentar</label>
      <label class="feld" style="max-width:420px">Offline-Stempeln (z.B. Hausbesuche): Buchungen bis zu so vielen Tagen nachträglich annehmen (0 = aus)<input name="offline_max_tage" type="number" min="0" max="31" value="${esc(e.offline_max_tage ?? 7)}" /></label>
      <label class="feld" style="max-width:420px">Erinnerung „Noch eingestempelt?“ aufs Handy: so viele Minuten nach dem erwarteten Feierabend (0 = aus)<input name="erinnerung_minuten" type="number" min="0" max="600" value="${esc(e.erinnerung_minuten ?? 60)}" /></label>
      <h3>Praxislogo</h3>
      <p class="leise">Erscheint in der App als großer runder Stempel-Knopf. Am besten ein quadratisches Bild (PNG oder JPG, max. 2 MB) mit dem Logo in der Mitte.</p>
      <div class="zeile" style="margin-bottom:14px">
        <div style="width:96px;height:96px;border-radius:50%;border:1px solid var(--linie);background:#fff;display:flex;align-items:center;justify-content:center;overflow:hidden">
          ${e.logo ? `<img src="/api/files/einstellungen/${e.id}/${esc(e.logo)}?thumb=512x512f" alt="Praxislogo" style="width:80%;height:80%;object-fit:contain" />` : `<span class="leise">kein Logo</span>`}
        </div>
        <label class="knopf" style="cursor:pointer">Logo hochladen<input type="file" id="logo-datei" accept="image/png,image/jpeg,image/webp" hidden /></label>
        ${e.logo ? `<button type="button" class="gefahr" id="logo-weg">Logo entfernen</button>` : ""}
      </div>
      <h3>Mindestbesetzung</h3>
      <p class="leise">So viele Personen sollen mindestens da sein. Bei Urlaubsanträgen und im Kalender erscheint eine Warnung, wenn es weniger wären (0 = keine Prüfung).</p>
      <div class="zeile" style="margin-bottom:14px">${["mo", "di", "mi", "do", "fr", "sa", "so"]
        .map((t, i) => `<label class="feld" style="width:64px">${["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"][i]}<input name="mb_${t}" type="number" min="0" max="50" value="${esc((e.mindestbesetzung || {})[t] || 0)}" /></label>`)
        .join("")}</div>
      <h3>Lohnbüro (DATEV LODAS)</h3>
      <p class="leise">Für den Export unter Berichte → „DATEV LODAS“. Nummern und Lohnarten bekommst du vom Lohnbüro. Lohnart leer = Wert wird nicht übergeben. Bearbeitungsschlüssel: 1 = Stunden, 10 = Tage.</p>
      <div class="formular-raster">
        <label class="feld">Beraternummer<input name="datev_beraternummer" value="${esc(e.datev_beraternummer)}" inputmode="numeric" /></label>
        <label class="feld">Mandantennummer<input name="datev_mandantennummer" value="${esc(e.datev_mandantennummer)}" inputmode="numeric" /></label>
      </div>
      <div class="tabelle" style="max-width:560px;margin-bottom:14px"><table><tr><th>Wert</th><th>Lohnart</th><th>BS</th></tr>
        ${DATEV_WERTE.map(([k, name, bs]) => {
          const v = (e.datev_lohnarten || {})[k];
          const la = v && typeof v === "object" ? v.la : v || "";
          const b = v && typeof v === "object" && v.bs ? v.bs : bs;
          return `<tr><td>${name}</td><td><input name="la_${k}" value="${esc(la)}" style="width:90px" inputmode="numeric" /></td><td><input name="bs_${k}" value="${esc(b)}" style="width:60px" inputmode="numeric" /></td></tr>`;
        }).join("")}
      </table></div>
      <h3>Zusätzliche freie Tage der Praxis</h3>
      <p class="leise">Gelten jedes Jahr (Format TT.MM.) oder einmalig (TT.MM.JJJJ). Anteil 1 = ganzer Tag frei, 0,5 = halber Tag.</p>
      <div id="freie">${freie.map((f) => freierTagZeile(f)).join("")}</div>
      <button type="button" class="klein" id="frei-neu">+ freien Tag hinzufügen</button>
      <h3>Datensicherung</h3>
      ${
        sich
          ? `<div class="${sich.ok ? "hinweisbox ok" : "hinweisbox"}" style="margin-bottom:10px">
          ${sich.ok ? "Alles in Ordnung." : sich.probleme.map((p) => esc(p)).join("<br />")}<br />
          <span class="leise">Automatische Sicherung auf dem Mac mini (nachts gegen 2–3 Uhr): ${sich.pb ? zeitLokal(sich.pb.zeit) : "noch keine"} ·
          Zweite Kopie (USB/NAS, täglich 02:30): ${sich.zweite ? `${sich.zweite.ok ? "erfolgreich" : "fehlgeschlagen"} am ${zeitLokal(sich.zweite.zeit)}` : "nicht eingerichtet"}</span></div>`
          : ""
      }
      <div class="formular-raster">
        <label class="feld">E-Mail für die Statusmail<input name="backup_mail" type="email" value="${esc(e.backup_mail)}" placeholder="praxis@example.de" /></label>
        <label class="feld">Statusmail senden (morgens gegen 6:30)<select name="backup_mail_modus">${[
          ["fehler", "nur bei Problemen"],
          ["taeglich", "jeden Tag"],
          ["aus", "nie"],
        ]
          .map(([k, t]) => `<option value="${k}" ${(e.backup_mail_modus || "fehler") === k ? "selected" : ""}>${t}</option>`)
          .join("")}</select></label>
      </div>
      <div class="zeile" style="margin-bottom:6px"><button type="button" id="testmail">Testmail senden</button>
        <span class="leise">${sich && !sich.smtp ? "Zuerst den Mailversand einrichten: Server-Verwaltung (/_/) → Settings → Mail settings (siehe Anleitung)." : ""}</span></div>
      <div style="margin-top:16px"><button class="primaer" type="submit">Einstellungen speichern</button></div>
    </form>

    <div class="zeile zwischen"><h2>NFC-Tags</h2><button id="tag-neu">Tag anlernen</button></div>
    <p class="leise">Jeder Tag bekommt einen geheimen Code. Diesen als Web-Adresse (URI) mit einer NFC-App (z.B. „NFC Tools“) auf den Aufkleber schreiben. Die Anleitung steht in der Installationsanleitung.</p>
    ${
      tags.length
        ? `<div class="tabelle"><table><tr><th>Bezeichnung</th><th>Auf den Tag schreiben</th><th>Status</th><th></th></tr>
      ${tags
        .map(
          (t) => `<tr><td>${esc(t.bezeichnung)}</td><td><code>zeiterfassung://stempeln?tag=${esc(t.tag_uid)}</code></td>
        <td>${t.aktiv ? `<span class="pille genehmigt">aktiv</span>` : `<span class="pille">gesperrt</span>`}</td>
        <td><button class="klein" data-tag-umschalten="${t.id}" data-aktiv="${t.aktiv}">${t.aktiv ? "Sperren" : "Freigeben"}</button></td></tr>`
        )
        .join("")}</table></div>`
        : `<div class="leer">Noch kein Tag angelernt.</div>`
    }

    <h2>Gesetzliche Feiertage NRW ${jahr}</h2>
    <div class="tabelle"><table>${ft.feiertage.map((f) => `<tr><td style="width:140px">${f.wochentag} ${datumDE(f.datum)}</td><td>${esc(f.name)}</td></tr>`).join("")}</table></div>
    <p class="leise">Werden automatisch jedes Jahr berechnet.</p>`;

  $("#logo-datei").onchange = async (ev) => {
    const datei = ev.target.files[0];
    if (!datei) return;
    const fd = new FormData();
    fd.append("logo", datei);
    try {
      await api.hochladen(`/api/collections/einstellungen/records/${e.id}`, fd);
      melde("Logo gespeichert. Die App zeigt es beim nächsten Öffnen.");
      router();
    } catch (err) {
      melde(err.message, true);
    }
  };
  $("#testmail").onclick = async () => {
    try {
      const w = formWerte($("#einst"));
      if (w.backup_mail.trim() !== (e.backup_mail || "")) await api.patch(`/api/collections/einstellungen/records/${e.id}`, { backup_mail: w.backup_mail.trim() });
      await api.post("/api/zeit/sicherung/testmail", {});
      melde("Testmail gesendet. Bitte Posteingang prüfen.");
    } catch (err) {
      melde(err.message, true);
    }
  };
  const logoWeg = $("#logo-weg");
  if (logoWeg)
    logoWeg.onclick = async () => {
      if (!bestaetige("Logo entfernen?")) return;
      await api.patch(`/api/collections/einstellungen/records/${e.id}`, { logo: null });
      router();
    };
  $("#frei-neu").onclick = () => $("#freie").insertAdjacentHTML("beforeend", freierTagZeile({ tag: "", name: "", anteil: 1 }));
  $("#freie").onclick = (ev) => {
    if (ev.target.matches("[data-entfernen]")) ev.target.closest(".zeile").remove();
  };
  $("#einst").onsubmit = async (ev) => {
    ev.preventDefault();
    const f = ev.target;
    const w = formWerte(f);
    const freieTage = $$("#freie .zeile", f)
      .map((z) => {
        const t = $("[data-f=tag]", z).value.trim();
        const m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/);
        if (!m) return null;
        const tag = m[3] ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : `${pad(m[2])}-${pad(m[1])}`;
        return { tag, name: $("[data-f=name]", z).value.trim(), anteil: Number($("[data-f=anteil]", z).value.replace(",", ".")) || 1 };
      })
      .filter(Boolean);
    try {
      await api.patch(`/api/collections/einstellungen/records/${e.id}`, {
        praxisname: w.praxisname,
        startdatum: w.startdatum,
        ueberstunden_warnung_minuten: parseStunden(w.ueberstunden),
        pausen_automatisch: w.pausen_automatisch,
        praxisnetze: w.praxisnetze,
        manuell_nur_im_praxisnetz: w.manuell_nur_im_praxisnetz,
        offline_max_tage: Number(w.offline_max_tage) || 0,
        erinnerung_minuten: Number(w.erinnerung_minuten) || 0,
        backup_mail: w.backup_mail.trim(),
        backup_mail_modus: w.backup_mail_modus,
        datev_beraternummer: w.datev_beraternummer.trim(),
        datev_mandantennummer: w.datev_mandantennummer.trim(),
        datev_lohnarten: Object.fromEntries(DATEV_WERTE.map(([k, , bs]) => [k, { la: String(w["la_" + k] || "").trim(), bs: Number(w["bs_" + k]) || bs }])),
        mindestbesetzung: Object.fromEntries(["mo", "di", "mi", "do", "fr", "sa", "so"].map((t) => [t, Number(w["mb_" + t]) || 0])),
        freie_tage: freieTage,
      });
      praxisname = w.praxisname;
      melde("Einstellungen gespeichert.");
      router();
    } catch (err) {
      melde(err.message, true);
    }
  };
  $("#tag-neu").onclick = () =>
    dialog({
      titel: "NFC-Tag anlernen",
      inhalt: `<label class="feld">Bezeichnung<input name="bezeichnung" value="Eingang" /></label>
        <label class="feld">Code (zufällig erzeugt)<input name="tag_uid" value="${zufallsCode()}" /></label>`,
      onSpeichern: async (form) => {
        const w = formWerte(form);
        await api.post("/api/collections/nfc_tags/records", { ...w, aktiv: true });
        melde("Tag angelegt. Jetzt den angezeigten Text auf den Aufkleber schreiben.");
        router();
      },
    });
  $$("[data-tag-umschalten]").forEach(
    (b) =>
      (b.onclick = async () => {
        await api.patch(`/api/collections/nfc_tags/records/${b.dataset.tagUmschalten}`, { aktiv: b.dataset.aktiv !== "true" });
        router();
      })
  );
}

function freierTagZeile(f) {
  let anzeige = "";
  if (f.tag) {
    const p = f.tag.split("-");
    anzeige = p.length === 3 ? `${p[2]}.${p[1]}.${p[0]}` : `${p[1]}.${p[0]}.`;
  }
  return `<div class="zeile" style="margin-bottom:6px">
    <input data-f="tag" value="${esc(anzeige)}" placeholder="24.12." style="width:120px" />
    <input data-f="name" value="${esc(f.name)}" placeholder="Bezeichnung" />
    <input data-f="anteil" value="${esc(String(f.anteil === undefined ? 1 : f.anteil).replace(".", ","))}" style="width:70px" title="Anteil frei" />
    <button type="button" class="klein" data-entfernen>Entfernen</button></div>`;
}

// ===========================================================================
// Protokoll
// ===========================================================================

async function protokoll(main, [seite]) {
  const s = Number(seite) || 1;
  const r = await api.get(`/api/collections/protokoll/records?perPage=50&page=${s}&sort=-created&expand=wer`);
  const namen = Object.fromEntries((await mitarbeiterListe()).map((m) => [m.id, m.name || m.email]));
  const kurz = (o) => {
    if (!o) return "";
    const ausblenden = new Set(["id", "collectionId", "collectionName", "created", "updated", "expand"]);
    return Object.entries(o)
      .filter(([k]) => !ausblenden.has(k))
      .map(([k, v]) => `${k}: ${namen[v] || (typeof v === "object" ? JSON.stringify(v) : v)}`)
      .join(", ");
  };
  main.innerHTML = `
    <h1>Protokoll</h1>
    <p class="leise">Jede Änderung durch Admins wird hier unveränderbar festgehalten.</p>
    <div class="tabelle"><table><tr><th>Zeit</th><th>Wer</th><th>Aktion</th><th>Bereich</th><th>Vorher</th><th>Nachher</th></tr>
    ${r.items
      .map(
        (p) => `<tr><td style="white-space:nowrap">${zeitLokal(p.created)}</td><td>${esc(p.expand && p.expand.wer ? p.expand.wer.name : "System")}</td><td>${esc(p.aktion)}</td><td>${esc(p.sammlung)}</td>
      <td class="leise" style="max-width:320px">${esc(kurz(p.alt))}</td><td style="max-width:320px">${esc(kurz(p.neu))}</td></tr>`
      )
      .join("")}</table></div>
    <div class="zeile" style="margin-top:12px">${s > 1 ? `<a class="knopf" href="#/protokoll/${s - 1}">‹ neuere</a>` : ""} <span class="leise">Seite ${s} von ${r.totalPages || 1}</span> ${
    s < r.totalPages ? `<a class="knopf" href="#/protokoll/${s + 1}">ältere ›</a>` : ""
  }</div>`;
}

// ===========================================================================
// Start
// ===========================================================================

async function start() {
  if (api.token) {
    await api.erneuern();
    if (api.user && api.user.rolle !== "admin") api.abmelden();
    if (api.token) {
      try {
        const e = await api.liste("einstellungen");
        praxisname = (e[0] && e[0].praxisname) || "";
      } catch {
        /* egal */
      }
    }
  }
  router();
  antraegePruefen();
}

setInterval(antraegePruefen, 120000);
start();

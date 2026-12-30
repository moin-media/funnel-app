// Einrichten in einzelnen Fragen, jede mit eigener Adresse: Einladung annehmen? Wo schaltest du Werbung? Welche Werbekonten? Welche KI?
// Die Startseite führt zur nächsten offenen Frage. Ist alles verbunden, zeigt sie die Übersicht.
import { kopfzeile, kopierfeld, zeileAuf, zeileLink } from "../bausteine.ts";
import { D, gehen, laden, NETZ, neu, offen, S } from "../stand.ts";
import { type Anbieter, Fehler, type Fertig, type Konto, type Seite, type Verbindung } from "../typen.ts";
import { $$, formular, h, icon, klick, melden, tag, tun, wenn } from "../werkzeug.ts";
import { CLAUDE_LINK, nachfragenOffen, PROBE } from "./hilfe.ts";

const ANBIETER: Anbieter[] = ["meta", "google"];
const KIS = [
  { name: "Claude", weg: "claude", erkennt: /claude/i, frage: "https://claude.ai/new?q=" },
  { name: "ChatGPT", weg: "chatgpt", erkennt: /chatgpt|openai/i, frage: "https://chatgpt.com/?q=" },
  { name: "innoGPT", weg: "innogpt", erkennt: /innogpt/i, frage: "" },
];
const kiName = (name: string) => KIS.find((k) => k.erkennt.test(name))?.name ?? name;

const ERLAUBEN = "Anzeigen erlauben";
type Lage = { text: string; art: "gut" | "wartet" | "schlecht"; knopf?: string };
function lage(v: Verbindung): Lage {
  const tage = v.laeuft_ab ? Math.ceil((Date.parse(v.laeuft_ab) - Date.now()) / 864e5) : 99;
  if (v.status === "erneuern" || tage <= 0) return { text: "Abgelaufen", art: "schlecht", knopf: "Neu verbinden" };
  // Meta verlangt alle 60 Tage eine neue Bestätigung
  if (tage <= 10) return { text: `Läuft am ${tag(v.laeuft_ab!)} ab`, art: "wartet", knopf: "Verlängern" };
  if (S.abo.laeuft && !v.schreiben) return { text: "Darf nur lesen", art: "wartet", knopf: ERLAUBEN };
  return { text: "Verbunden", art: "gut" };
}

/** Was der Knopf zur Lage anfragt. Nur mit Schreibrechten fragt Facebook nach Seiten, nie nach Werbekonten. */
const knopfZu = (v: Verbindung, l: Lage, klasse = "knopf") => h`<button class="${klasse}" data-verbinden="${v.anbieter}" ${wenn(l.knopf === ERLAUBEN, "data-schreiben")}>${l.knopf}</button>`;
const seitenHinweis = (v: Verbindung, l: Lage) => v.anbieter === "meta" && l.knopf === ERLAUBEN
  && "Beim Klick fragt Facebook nach deinen Seiten. Wähl die aus, in deren Namen deine Anzeigen laufen sollen. An deinen Werbekonten ändert das nichts.";

// ---------------------------------------------------------------- Auswahl

const wahlKonto = (a: Anbieter) => S.stand[a]
  ? h`<li><button class="wahl" data-verbinden="${a}"><b>${NETZ[a]}</b>${S.verbindungen.some((v) => v.anbieter === a) && h`<small>Neu verbinden</small>`}${icon("pfeil")}</button></li>`
  : h`<li><div class="wahl aus"><b>${NETZ[a]}</b><small>Kommt bald</small></div></li>`;
/** Claude öffnet sich fertig ausgefüllt in einem neuen Fenster, hier erscheint gleichzeitig, wie es dort weitergeht. */
const wahlKi = (k: typeof KIS[number]) => h`<li><a class="wahl" href="/hilfe/${k.weg}" ${wenn(k.weg === "claude", `data-dazu="${CLAUDE_LINK}"`)}><b>${k.name}</b>${icon("pfeil")}</a></li>`;
const kontenWahl = (liste: Konto[], knopf: string) => h`<form class="auswahl" data-konten="${liste.map((k) => k.id).join(" ")}">${liste.map((k) => h`<label><input type="checkbox" name="konto" value="${k.id}" ${wenn(k.aktiv, "checked")}><span>${k.name}</span></label>`)}<button class="knopf">${knopf}</button></form>`;

const frage = (schritt: string, titel: string, inhalt: Fertig, klein?: unknown, zurueck?: [string, string]): Seite => ({ titel, html: h`${zurueck && h`<a class="zurueck" href="${zurueck[0]}">${icon("zurueck")}${zurueck[1]}</a>`}${schritt && h`<p class="schritt">${schritt}</p>`}${kopfzeile(titel)}${inhalt}${klein && h`<p class="klein">${klein}</p>`}`, nach: binden });

// ---------------------------------------------------------------- Einrichten, Schritt für Schritt

const geht = () => ANBIETER.some((a) => S.stand[a]);
const gewaehlt = () => S.konten.some((k) => k.aktiv);
const eingerichtet = () => S.kis.length > 0 && gewaehlt();
const START: [string, string] = ["/", "Start"];

export function seiteEinladung(): Seite | string {
  const e = S.einladungenAnMich[0];
  if (!e) return "/";
  return frage("", `Ins Team von „${e.betrieb}“?`, h`<p class="ein">${e.von} lädt dich ein. Ihr nutzt dann dieselben Werbekonten.</p><div class="entscheiden"><button class="knopf knopf--gross" data-einladung="${e.id}" data-ja="1">Beitreten</button><button class="knopf knopf--rand knopf--gross" data-einladung="${e.id}">Ablehnen</button></div>`, "Nimm nur an, wenn du die Person kennst.");
}

export const seitePlattform = (): Seite => frage(S.kis.length || !geht() ? "" : "Schritt 1 von 2", "Wo schaltest du Werbung?",
  h`<ul class="wahlen">${ANBIETER.map(wahlKonto)}</ul>${S.verbindungen.length > 0 && h`<p class="ende"><a class="knopf" href="/werbekonten">Weiter zu deinen Werbekonten</a></p>`}`,
  h`Du meldest dich direkt dort an, dein Passwort sehen wir nie. <a href="/hilfe/werbekonto">Noch kein Werbekonto?</a>${S.verbindungen.map((v) => h`<br><button class="textknopf" data-trennen="${v.id}">${NETZ[v.anbieter]} trennen</button>`)}`, eingerichtet() ? START : undefined);

export function seiteKonten(): Seite | string {
  if (!S.verbindungen.length) return "/verbinden";
  return frage(S.kis.length ? "" : "Schritt 1 von 2", S.betriebe.length > 1 ? `Welche Werbekonten gehören zu „${S.betrieb.name}“?` : "Welche Werbekonten soll deine KI sehen?",
    S.konten.length ? kontenWahl(S.konten, eingerichtet() ? "Speichern" : "Weiter") : h`<p class="ein">Wir haben noch kein Werbekonto gefunden.</p>`,
    h`Ein Werbekonto fehlt? Prüf, ob du dort Zugriff darauf hast, und <a href="/verbinden">verbinde dich noch einmal</a>.`, eingerichtet() ? START : ["/verbinden", "Zurück"]);
}

export const seiteKi = (): Seite => frage(S.kis.length || !geht() ? "" : "Schritt 2 von 2", "Welche KI nutzt du?", h`<ul class="wahlen">${KIS.map(wahlKi)}</ul>`,
  gewaehlt() ? h`Du willst erst selbst nachsehen? <a href="/zahlen">Zahlen ansehen</a>` : geht() ? undefined : "Facebook und Google schalten wir gerade frei. Deine KI kannst du schon verbinden.", S.kis.length ? START : S.verbindungen.length ? ["/werbekonten", "Zurück"] : undefined);

/** Adresse der nächsten offenen Frage */
function naechsterSchritt(): string | undefined {
  if (S.einladungenAnMich.length) return "/einladung";
  if (!S.verbindungen.length && geht()) return "/verbinden";
  if (S.verbindungen.length && !gewaehlt() && !S.verbindungen.some((v) => lage(v).art === "schlecht")) return "/werbekonten";
  if (!S.kis.length) return "/ki";
}

// ---------------------------------------------------------------- Alles verbunden

const kontoZeile = (v: Verbindung) => {
  const l = lage(v), k = S.konten.filter((x) => x.verbindung_id === v.id);
  return zeileAuf(NETZ[v.anbieter], h`<small class="lage ${l.art}">${l.text}</small>`, h`${l.knopf && h`${seitenHinweis(v, l) && h`<p>${seitenHinweis(v, l)}</p>`}${knopfZu(v, l)}`}
${k.length > 0 && h`<p>Diese Werbekonten sieht deine KI:</p>${kontenWahl(k, "Speichern")}`}${v.anbieter === "meta" && v.schreiben && S.abo.laeuft && !l.knopf && h`<p>Fehlt eine Facebook-Seite für deine Anzeigen? Klick bei Facebook auf „Einstellungen bearbeiten“. <button class="textknopf" data-verbinden="meta">Seiten ändern</button></p>`}<button class="textknopf" data-trennen="${v.id}">Verbindung trennen</button>`, l.art === "schlecht");
};
const kiZeile = (k: { id: string; name: string }) => zeileAuf(kiName(k.name), h`<small class="lage gut">Verbunden</small>`, h`<p>${kiName(k.name)} liest die ausgewählten Werbekonten aus all deinen Workspaces.</p>${kiName(k.name) === "Claude" && h`<p><a href="/hilfe/nachfragen">Wie oft soll Claude nachfragen?</a></p>`}<button class="textknopf" data-ki="${k.id}">Verbindung trennen</button>`);

function verbindungen() {
  const fehlen = ANBIETER.filter((a) => !S.verbindungen.some((v) => v.anbieter === a)), kiFehlt = KIS.filter((k) => !S.kis.some((x) => k.erkennt.test(x.name)));
  return h`<ul class="liste">${S.konten.some((k) => k.aktiv) && zeileLink("/zahlen", "Zahlen", "Letzte 7 Tage")}${S.verbindungen.map(kontoZeile)}${S.kis.map(kiZeile)}
${fehlen.length + kiFehlt.length > 0 && zeileAuf("Mehr verbinden", "", h`<ul class="wahlen">${fehlen.map(wahlKonto)}${kiFehlt.map(wahlKi)}</ul>`)}</ul>`;
}

export function seiteStart(): Seite | string {
  const schritt = naechsterSchritt();
  if (schritt) return schritt;
  const konto = gewaehlt(), ki = S.kis[0]!;
  const wartet = S.freigaben.filter(offen), problem = S.verbindungen.find((v) => lage(v).art !== "gut"), k = KIS.find((x) => x.erkennt.test(ki.name));
  if (!konto && !S.verbindungen.length) return { titel: "Fast fertig", html: h`${kopfzeile("Deine KI ist verbunden")}<p class="ein">Facebook und Google schalten wir gerade frei. Sobald es losgeht, verbindest du hier dein Werbekonto.</p>${verbindungen()}`, nach: binden };
  return {
    titel: "Verbunden",
    html: h`${kopfzeile(problem ? (lage(problem).art === "schlecht" ? "Bitte einmal neu verbinden" : "Fast alles bereit") : "Alles verbunden")}
${problem ? h`<p class="ein">${NETZ[problem.anbieter]}: ${lage(problem).text}. ${seitenHinweis(problem, lage(problem))}</p>${knopfZu(problem, lage(problem), "knopf knopf--gross")}` : h`<p class="ein">Frag deine KI zum Beispiel: „${PROBE}“</p>${k?.frage ? h`<a class="knopf knopf--gross" href="${k.frage}${encodeURIComponent(PROBE)}" target="_blank" rel="noopener">${k.name} fragen</a>` : kopierfeld(PROBE)}`}
${wartet.length > 0 && h`<ul class="liste wartet">${wartet.map((f) => h`<li><a href="/freigabe/${f.id}"><b>${f.titel}</b><small class="lage wartet">Wartet auf dich</small>${icon("pfeil")}</a></li>`)}</ul>`}
${!problem && S.kis.some((x) => kiName(x.name) === "Claude") && nachfragenOffen() && h`<ul class="liste">${zeileLink("/hilfe/nachfragen", "Wie oft soll Claude nachfragen?", "Freiwillig")}</ul>`}
${verbindungen()}
${!S.abo.laeuft && h`<p class="klein">Lesen ist kostenlos. Soll deine KI auch Anzeigen für dich vorbereiten? <a href="/preise">Das geht im Abo</a>.</p>`}`,
    nach: binden,
  };
}

/** Klicks, die in den Schritten und in der Übersicht gleich sind */
function binden() {
  for (const f of $$<HTMLFormElement>("[data-konten]")) f.addEventListener("submit", (e) => {
    e.preventDefault();
    void tun(f.querySelector(".knopf"), async () => {
      const an = new FormData(f).getAll("konto");
      if (!an.length) return melden("Wähl mindestens ein Werbekonto aus.", true);
      await Promise.all(f.dataset.konten!.split(" ").map((id) => D.kontoWaehlen(id, an.includes(id))));
      if (location.pathname === "/") await neu(); else { await laden(); gehen("/"); }
      melden("Gespeichert.");
    });
  });
  klick("[data-trennen]", async (b) => {
    if (!confirm("Verbindung trennen? Wir löschen den Zugang sofort. Laufende Anzeigen laufen beim Anbieter weiter.")) return;
    await D.api("trennen", { verbindung: b.dataset.trennen! }); await neu(); melden("Getrennt.");
  });
  klick("[data-ki]", async (b) => { await D.kiTrennen(b.dataset.ki!); await neu(); melden("Getrennt."); });
}

/** Neuer Workspace: nur der Name, alles Weitere fragt danach die Startseite */
export const seiteNeu = (): Seite => ({
  titel: "Neuer Workspace",
  html: h`${kopfzeile("Neuer Workspace")}<p class="ein">Für jede Firma einer, mit eigenen Werbekonten und eigenem Team. Kostenlos.</p>
<form id="neu" class="formular"><label for="n">Name der Firma</label><input id="n" name="name" maxlength="80" required autocomplete="off"><button class="knopf knopf--gross">Anlegen</button></form>`,
  nach() {
    formular("#neu", async (feld) => { if (!feld("name")) throw new Fehler("Bitte gib den Namen der Firma ein."); await D.betriebAnlegen(feld("name")); await laden(); gehen("/"); });
  },
});

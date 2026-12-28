// Die Startseite zeigt nur zwei Dinge: Sind die Werbekonten verbunden, und welche KI darf sie nutzen?
import { kopfzeile, kopierfeld } from "../bausteine.ts";
import { D, NETZ, neu, S } from "../stand.ts";
import type { Anbieter, Konto, Seite, Verbindung } from "../typen.ts";
import { $$, h, icon, klick, melden, tun, wenn } from "../werkzeug.ts";
import { CLAUDE_LINK, PROBE } from "./hilfe.ts";

type Lage = { text: string; art: "gut" | "wartet" | "schlecht" | ""; knopf: string; trennen?: string };

function lage(a: Anbieter, v?: Verbindung): Lage {
  if (!v) return { text: "Nicht verbunden", art: "", knopf: a === "meta" ? "Mit Facebook verbinden" : "Mit Google verbinden" };
  const tage = v.laeuft_ab ? Math.ceil((Date.parse(v.laeuft_ab) - Date.now()) / 864e5) : 99;
  if (v.status === "erneuern" || tage <= 0) return { text: "Verbindung abgelaufen", art: "schlecht", knopf: "Neu verbinden", trennen: v.id };
  // Meta verlangt alle 60 Tage eine neue Bestätigung
  if (tage <= 10) return { text: `Aktiv, aber nur noch ${tage === 1 ? "einen Tag" : `${tage} Tage`}`, art: "wartet", knopf: "Erneuern", trennen: v.id };
  if (S.abo.laeuft && !v.schreiben) return { text: "Aktiv, darf bisher nur lesen", art: "wartet", knopf: "Anzeigen erlauben", trennen: v.id };
  return { text: "Verbindung aktiv", art: "gut", knopf: "", trennen: v.id };
}

const konten = (liste: Konto[]) => h`<fieldset class="auswahl"><legend>${liste.some((k) => k.aktiv) ? "Das sieht deine KI:" : "Welche Werbekonten darf deine KI sehen?"}</legend>${liste.map((k) => h`<label><input type="checkbox" data-konto-an="${k.id}" ${wenn(k.aktiv, "checked")}><span>${k.name}</span></label>`)}</fieldset>`;

function werbekonto(a: Anbieter) {
  const v = S.verbindungen.find((x) => x.anbieter === a), meine = S.konten.filter((k) => k.anbieter === a);
  if (!v && !S.stand[a]) return h`<li class="aus"><div><b>${NETZ[a]}</b><small>Folgt später</small></div></li>`;
  const l = lage(a, v);
  return h`<li><div><b>${NETZ[a]}</b><small class="lage ${l.art}">${l.text}</small></div>
<div class="paar">${l.knopf && h`<button class="knopf knopf--klein" data-verbinden="${a}">${l.knopf}</button>`}${l.trennen && h`<button class="textknopf" data-trennen="${l.trennen}">Trennen</button>`}</div>${meine.length > 0 && konten(meine)}</li>`;
}

const KIS = [
  { name: "Claude", erkennt: /claude/i, knopf: h`<a class="knopf knopf--klein" href="${CLAUDE_LINK}" target="_blank" rel="noopener">Zu Claude hinzufügen</a><a href="/hilfe/claude">Anleitung</a>` },
  { name: "ChatGPT", erkennt: /chatgpt|openai/i, knopf: h`<a class="knopf knopf--klein" href="/hilfe/chatgpt">Zu ChatGPT hinzufügen</a>` },
  { name: "innoGPT", erkennt: /innogpt/i, knopf: h`<a class="knopf knopf--klein" href="/hilfe/innogpt">Zu innoGPT hinzufügen</a>` },
];
const verbundeneKi = (name: string, id: string) => h`<li><div><b>${name}</b><small class="lage gut">Verbindung aktiv</small></div><div class="paar"><button class="textknopf" data-ki="${id}">Trennen</button></div></li>`;
const kiZeilen = () => [
  ...KIS.map((k) => {
    const da = S.kis.find((x) => k.erkennt.test(x.name));
    return da ? verbundeneKi(k.name, da.id) : h`<li><div><b>${k.name}</b><small class="lage">Nicht verbunden</small></div><div class="paar">${k.knopf}</div></li>`;
  }),
  ...S.kis.filter((x) => !KIS.some((k) => k.erkennt.test(x.name))).map((x) => verbundeneKi(x.name, x.id)),
];

const einladungen = () => S.einladungenAnMich.map((e) => h`<div class="hinweis"><span><b>${e.von} lädt dich in das Team „${e.betrieb}“ ein.</b> Dann nutzt ihr dieselben Werbekonten. Nimm nur an, wenn du die Person kennst.</span><span class="paar"><button class="knopf knopf--klein" data-einladung="${e.id}" data-ja="1">Beitreten</button><button class="knopf knopf--klein knopf--rand" data-einladung="${e.id}">Ablehnen</button></span></div>`);

export function seiteStart(): Seite {
  const konto = S.konten.some((k) => k.aktiv), fertig = konto && S.kis.length > 0;
  return {
    titel: "Verbindungen",
    html: h`${kopfzeile(fertig ? "Alles verbunden" : "Verbinde dein Werbekonto mit deiner KI")}${einladungen()}
<section class="block"><h2>Dein Werbekonto</h2><ul class="verbindungen">${werbekonto("meta")}${werbekonto("google")}</ul>
${!S.verbindungen.length && h`<p class="klein">Du meldest dich direkt beim Anbieter an, wir sehen dein Passwort nie. Noch kein Werbekonto? <a href="/hilfe/werbekonto">So legst du eins an</a>.</p>`}</section>
<section class="block"><h2>Deine KI</h2><ul class="verbindungen">${kiZeilen()}</ul>
${!S.kis.length && h`<p class="klein">Schon hinzugefügt? <button class="textknopf" id="pruefen">Noch einmal prüfen</button></p>`}</section>
${fertig && h`<section class="block"><h2>Jetzt einfach losfragen</h2>${kopierfeld(PROBE)}</section>`}
<p class="grundsatz">${icon("haken")}<span>${S.abo.laeuft ? "Deine KI liest Berichte und schlägt Anzeigen vor. Übertragen wird erst, wenn du freigibst." : h`Berichte lesen ist kostenlos. Damit deine KI auch Anzeigen ins Werbekonto übertragen kann, brauchst du das <a href="/preise">Abo für 15 € im Monat</a>.`}</span></p>`,
    nach() {
      for (const x of $$<HTMLInputElement>("[data-konto-an]")) x.onchange = () => void tun(x, async () => { await D.kontoWaehlen(x.dataset.kontoAn!, x.checked); await neu(); });
      klick("[data-trennen]", async (b) => {
        if (!confirm("Verbindung trennen? Wir löschen den Zugang sofort. Laufende Anzeigen laufen beim Anbieter weiter.")) return;
        await D.api("trennen", { verbindung: b.dataset.trennen! }); await neu(); melden("Getrennt.");
      });
      klick("[data-ki]", async (b) => { await D.kiTrennen(b.dataset.ki!); await neu(); melden("Getrennt."); });
      klick("#pruefen", async () => { await neu(); if (!S.kis.length) melden("Noch keine KI verbunden."); });
    },
  };
}

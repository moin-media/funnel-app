// Zwei Stationen beim Verbinden: der Rückweg vom Werbekonto und die Erlaubnis für eine KI
import { schmal } from "../bausteine.ts";
import { D, gehen, laden, NETZ, S } from "../stand.ts";
import { type Anbieter, Fehler, type Seite } from "../typen.ts";
import { $, h, icon, klick, melden, wert } from "../werkzeug.ts";

const BEKANNT: [RegExp, string][] = [[/^(.+\.)?claude\.(ai|com)$/, "Claude"], [/^(.+\.)?chatgpt\.com$/, "ChatGPT"], [/^(.+\.)?innogpt\.de$/, "innoGPT"], [/^(localhost|127\.0\.0\.1)$/, "ein Programm auf deinem Computer"]];
/** Hierher schickt die KI die Person beim Verbinden */
export function seiteErlauben(): Seite {
  const id = new URLSearchParams(location.search).get("authorization_id") ?? "";
  return {
    titel: "KI verbinden", ganz: true, html: schmal(h`<div class="laedt"></div>`),
    async nach() {
      const a = await D.kiAnfrage(id).catch((f: Error) => f);
      if (a instanceof Error) { $(".schmal main").innerHTML = wert(h`<h1 tabindex="-1">Das hat nicht geklappt</h1><p class="ein">${a.message}</p>`); return; }
      if (a.redirect_url && !a.client) { location.href = a.redirect_url; return; }
      const adresse = a.redirect_uri ?? "", ziel = URL.canParse(adresse) ? new URL(adresse) : null, host = ziel ? ziel.hostname || ziel.protocol : "unbekannt";
      const sicher = ziel && (ziel.protocol === "https:" || (ziel.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(host))), bekannt = sicher && BEKANNT.find(([r]) => r.test(host))?.[1];
      const name = bekannt && !/Programm/.test(bekannt) ? bekannt : (a.client?.name || "Diese KI").slice(0, 60);
      $(".schmal main").innerHTML = wert(h`<h1 tabindex="-1">${name} mit funnel verbinden?</h1>
${!bekannt && h`<p class="ergebnis schlecht"><b>Achtung</b>Diese Anfrage kommt von <b>${sicher ? host : adresse}</b>. Die Adresse kennen wir nicht. Erlaube das nur, wenn du die Verbindung gerade selbst gestartet hast.</p>`}
<ul class="darf"><li>${icon("haken")}Zahlen und Namen deiner ausgewählten Werbekonten, Kampagnen, Seiten und Bilder lesen, aus allen deinen Workspaces. Dafür gehen diese Daten an ${name}.</li><li>${icon("haken")}Vorschläge für Anzeigen machen, wenn du das Abo hast.</li><li class="nein">${icon("weg")}Nichts starten und kein Geld ausgeben. Das kannst nur du hier in der App.</li></ul>
<div class="entscheiden entscheiden--stapel"><button class="knopf ${bekannt ? "" : "knopf--rand"} knopf--gross" id="ja">${bekannt ? "Erlauben" : "Trotzdem erlauben"}</button><button class="knopf knopf--rand knopf--gross" id="nein">Abbrechen</button></div>
<p class="klein">Angemeldet als ${(await D.angemeldet())?.email}. Du kannst die Verbindung jederzeit trennen. Weiterleitung zu ${host}.</p>`);
      klick("#ja", async () => { location.href = await D.kiAntwort(id, true, name); });
      klick("#nein", async () => { location.href = await D.kiAntwort(id, false, name); });
    },
  };
}

/** Rückweg von Meta oder Google */
export function seiteVerbunden(anbieter: Anbieter): Seite {
  const q = new URLSearchParams(location.search);
  return {
    titel: "Verbinden", ganz: true, html: schmal(h`<h1 tabindex="-1">Einen Moment</h1><p class="ein">Wir holen deine Werbekonten bei ${NETZ[anbieter]}.</p><div class="laedt"></div>`),
    async nach() {
      try {
        const code = q.get("code"), zustand = q.get("state");
        if (q.get("error") || !code || !zustand) throw new Fehler("Du hast die Anmeldung abgebrochen. Kein Problem, es wurde nichts verbunden.");
        D.betriebWechseln((await D.api("verbinden/abschliessen", { anbieter, code, zustand })).betrieb);
        await laden();
        // Sind Konten dabei, die noch nicht ausgewählt sind, kommt zuerst die Auswahl
        gehen(S.konten.some((k) => k.anbieter === anbieter && !k.aktiv) ? "/werbekonten" : "/", true); melden("Verbunden.");
      } catch (f) { $(".schmal main").innerHTML = wert(h`<h1 tabindex="-1">Noch nicht verbunden</h1><p class="ein">${f instanceof Fehler ? f.message : "Da ist etwas schiefgegangen."}</p><a class="knopf" href="/">Zurück</a>`); }
    },
  };
}

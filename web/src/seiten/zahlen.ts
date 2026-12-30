// Dieselben Zahlen, die auch die KI liest. Sie kommen bei jedem Aufruf frisch vom Anbieter.
import { kopfzeile } from "../bausteine.ts";
import { D, NETZ, S } from "../stand.ts";
import { ANBIETER, type Bericht, Fehler, type Seite, type Zahlen } from "../typen.ts";
import { $, geld, h, tag, wenn, wert, zahl } from "../werkzeug.ts";

const ZEIT = { letzte_7_tage: "Letzte 7 Tage", letzte_30_tage: "Letzte 30 Tage", dieser_monat: "Dieser Monat", letzter_monat: "Letzter Monat" };

function tabelle(b: Bericht, w: string) {
  const feld = (name: string, zeig: (z: Zahlen) => string) => h`<div><dt>${name}</dt><dd>${zeig(b.summe)}<small>davor ${zeig(b.vorher)}</small></dd></div>`;
  // Käufe nur zeigen, wenn es welche gibt: Die meisten Betriebe sammeln Anfragen
  const kauf = !!(b.summe.kaeufe || b.vorher.kaeufe);
  return h`<p class="unterzeile">${tag(b.zeit.von)} bis ${tag(b.zeit.bis)}</p>
<dl class="summen">${feld("Ausgaben", (z) => geld(z.ausgaben_cent, w))}${feld("Gezeigt", (z) => zahl(z.gezeigt))}${feld("Klicks", (z) => zahl(z.klicks))}${feld("Anfragen", (z) => zahl(z.anfragen))}${kauf ? feld("Käufe", (z) => zahl(z.kaeufe ?? 0)) : ""}</dl>
${b.zeilen.length ? h`<div class="tabelle" tabindex="0" role="region" aria-label="Zahlen je Kampagne"><table><thead><tr><th scope="col">Kampagne</th><th scope="col">Ausgaben</th><th scope="col">Gezeigt</th><th scope="col">Klicks</th><th scope="col">Anfragen</th>${kauf ? h`<th scope="col">Käufe</th>` : ""}</tr></thead>
<tbody>${b.zeilen.map((z) => h`<tr><th scope="row">${z.name}</th><td>${geld(z.ausgaben_cent, w)}</td><td>${zahl(z.gezeigt)}</td><td>${zahl(z.klicks)}</td><td>${zahl(z.anfragen)}</td>${kauf ? h`<td>${zahl(z.kaeufe ?? 0)}</td>` : ""}</tr>`)}</tbody></table></div>` : h`<p class="leer">In diesem Zeitraum wurde nichts gezeigt.</p>`}`;
}

export function seiteZahlen(): Seite {
  const konten = S.konten.filter((k) => k.aktiv);
  if (!konten.length) return { titel: "Zahlen", html: h`${kopfzeile("Zahlen", ["/", "Start"])}<p class="ein">Verbinde zuerst ein Werbekonto und wähle es aus.</p><a class="knopf" href="/">Zum Start</a>` };
  return {
    titel: "Zahlen", breit: true,
    html: h`${kopfzeile("Zahlen", ["/", "Start"])}<form id="wahl" class="wahlzeile">
<label>Werbekonto<select name="konto">${ANBIETER.map((a) => [a, konten.filter((k) => k.anbieter === a)] as const).map(([a, liste]) => liste.length > 0 && h`<optgroup label="${NETZ[a]}">${liste.map((k) => h`<option value="${k.id}">${k.name || k.externe_id}</option>`)}</optgroup>`)}</select></label>
<label>Zeitraum<select name="zeitraum">${Object.entries(ZEIT).map(([k, n]) => h`<option value="${k}" ${wenn(k === "letzte_7_tage", "selected")}>${n}</option>`)}</select></label></form>
<div id="zahlen" aria-live="polite"></div>`,
    async nach() {
      const form = $<HTMLFormElement>("#wahl"), ziel = $("#zahlen");
      let lauf = 0;
      const holen = async () => {
        const meiner = ++lauf, d = new FormData(form), konto = String(d.get("konto"));
        ziel.innerHTML = '<div class="laedt"></div>';
        const fertig = await D.api("zahlen", { konto, zeitraum: String(d.get("zeitraum")) }).then(
          (b) => tabelle(b, konten.find((k) => k.id === konto)!.waehrung),
          (f) => h`<p class="ergebnis schlecht"><b>Das hat nicht geklappt</b>${f instanceof Fehler ? f.message : "Bitte versuch es gleich noch einmal."}</p>`);
        // Wurde inzwischen etwas anderes gewählt, zählt nur die neueste Antwort
        if (meiner === lauf) ziel.innerHTML = wert(fertig);
      };
      form.addEventListener("change", () => void holen());
      await holen();
    },
  };
}

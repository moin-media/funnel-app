// Auswahl der Werbekonten: je Kanal ein Block mit Logo, Ausgewählte zuerst, lange Listen eingeklappt und durchsuchbar
import { kanal } from "./bausteine.ts";
import { D, gehen, laden, NETZ, S } from "./stand.ts";
import { type Anbieter, ANBIETER, type Konto } from "./typen.ts";
import { $, $$, h, melden, tun, wenn } from "./werkzeug.ts";

/** So viele Konten zeigt ein Block, bevor man ihn aufklappt. Ausgewählte sind immer zu sehen. */
const KURZ = 5;
const SUCHE_AB = 10;

const nummer = (k: Konto) => k.anbieter === "google" ? k.externe_id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3") : k.externe_id.replace(/^act_/, "");

function block(a: Anbieter, alle: Konto[]) {
  const konten = alle.filter((k) => k.anbieter === a).sort((x, y) => Number(y.aktiv) - Number(x.aktiv) || Number(!x.name) - Number(!y.name) || x.name.localeCompare(y.name, "de"));
  if (!konten.length) return "";
  // Die Nummer hilft nur, wenn der Name fehlt oder mehrfach vorkommt
  const zeile = (k: Konto) => {
    const nr = !k.name || konten.some((x) => x !== k && x.name === k.name);
    return h`<label data-suche="${`${k.name} ${k.externe_id} ${nummer(k)}`.toLowerCase()}"><input type="checkbox" name="konto" value="${k.id}" ${wenn(k.aktiv, "checked")}><span>${k.name || "Ohne Namen"}${nr && h`<small>${nummer(k)}</small>`}</span></label>`;
  };
  return h`<fieldset class="kontenblock"><legend class="nur-vorlesen">${NETZ[a]}</legend><div class="kontenblock__kopf"><b>${kanal(a)}</b><small data-anzahl></small></div>
<div>${konten.map(zeile)}</div><button type="button" class="textknopf" data-mehr aria-expanded="false" hidden></button></fieldset>`;
}

export const kontenWahl = (konten: Konto[], knopf: string) => h`<form class="auswahl auswahl--konten" id="konten">
${konten.length > SUCHE_AB && h`<input type="search" class="suche" aria-label="Werbekonto suchen" placeholder="Werbekonto suchen" autocomplete="off">`}
${ANBIETER.map((a) => block(a, konten))}<p class="leer" hidden>Kein Werbekonto gefunden.</p><div class="auswahl__fuss"><button class="knopf">${knopf}</button></div></form>`;

export function kontenBinden() {
  const f = document.querySelector<HTMLFormElement>("#konten");
  if (!f) return;
  const suche = f.querySelector<HTMLInputElement>(".suche"), bloecke = $$(".kontenblock", f);

  const zeigen = () => {
    const wort = suche?.value.trim().toLowerCase() ?? "";
    for (const b of bloecke) {
      const zeilen = $$<HTMLLabelElement>("label", b), mehr = $<HTMLButtonElement>("[data-mehr]", b), auf = mehr.getAttribute("aria-expanded") === "true";
      const an = (z: Element) => $<HTMLInputElement>("input", z).checked;
      $("[data-anzahl]", b).textContent = `${zeilen.filter(an).length} von ${zeilen.length} ausgewählt`;
      // Für zwei weitere Zeilen lohnt kein Aufklappen
      const lang = zeilen.length > KURZ + 2;
      zeilen.forEach((z, i) => { z.hidden = wort ? !z.dataset.suche!.includes(wort) : lang && !auf && i >= KURZ && !an(z); });
      mehr.hidden = !!wort || !lang || (!auf && zeilen.every((z) => !z.hidden));
      mehr.textContent = auf ? "Weniger anzeigen" : `Alle ${zeilen.length} anzeigen`;
      b.hidden = zeilen.every((z) => z.hidden);
    }
    $(".leer", f).hidden = bloecke.some((b) => !b.hidden);
  };
  zeigen();
  f.addEventListener("change", zeigen);
  suche?.addEventListener("input", zeigen);
  // Die Eingabetaste in der Suche soll nicht speichern
  suche?.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  for (const m of $$("[data-mehr]", f)) m.addEventListener("click", () => { m.setAttribute("aria-expanded", String(m.getAttribute("aria-expanded") !== "true")); zeigen(); });

  f.addEventListener("submit", (e) => {
    e.preventDefault();
    void tun(f.querySelector(".knopf"), async () => {
      const an = new Set<unknown>(new FormData(f).getAll("konto"));
      if (!an.size) return melden("Wähl mindestens ein Werbekonto aus.", true);
      await Promise.all(S.konten.filter((k) => k.aktiv !== an.has(k.id)).map((k) => D.kontoWaehlen(k.id, an.has(k.id))));
      await laden(); gehen("/"); melden("Gespeichert.");
    });
  });
}

// Auswahl der Werbekonten: je Kanal ein Reiter mit Logo, Ausgewählte zuerst, lange Listen durchsuchbar
import { kanal } from "./bausteine.ts";
import { D, gehen, laden, NETZ, S } from "./stand.ts";
import { type Anbieter, ANBIETER, type Konto } from "./typen.ts";
import { $, $$, h, melden, tun, wenn } from "./werkzeug.ts";

const SUCHE_AB = 10;

const nummer = (k: Konto) => k.anbieter === "google" ? k.externe_id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3") : k.externe_id.replace(/^act_/, "");

function block(a: Anbieter, alle: Konto[]) {
  const konten = alle.filter((k) => k.anbieter === a).sort((x, y) => Number(y.aktiv) - Number(x.aktiv) || Number(!x.name) - Number(!y.name) || x.name.localeCompare(y.name, "de"));
  // Die Nummer hilft nur, wenn der Name fehlt oder mehrfach vorkommt
  const zeile = (k: Konto) => {
    const nr = !k.name || konten.some((x) => x !== k && x.name === k.name);
    return h`<label data-suche="${`${k.name} ${k.externe_id} ${nummer(k)}`.toLowerCase()}"><input type="checkbox" name="konto" value="${k.id}" ${wenn(k.aktiv, "checked")}><span>${k.name || "Ohne Namen"}${nr && h`<small>${nummer(k)}</small>`}</span></label>`;
  };
  return h`<fieldset class="kontenblock" data-kanal="${a}"><legend class="nur-vorlesen">${NETZ[a]}</legend><div class="kontenblock__kopf"><b>${kanal(a)}</b><small data-anzahl="${a}"></small></div>
<div>${konten.map(zeile)}</div></fieldset>`;
}

export function kontenWahl(konten: Konto[], knopf: string) {
  const da = ANBIETER.filter((a) => konten.some((k) => k.anbieter === a));
  return h`<form class="auswahl auswahl--konten" id="konten">
${da.length > 1 && h`<div class="reiter" role="group" aria-label="Kanal">${da.map((a) => h`<button type="button" data-reiter="${a}" aria-pressed="false">${kanal(a)}<small data-anzahl="${a}"></small></button>`)}</div>`}
${konten.length > SUCHE_AB && h`<input type="search" class="suche" aria-label="Werbekonto suchen" placeholder="Werbekonto suchen" autocomplete="off">`}
${da.map((a) => block(a, konten))}<p class="leer" hidden>Kein Werbekonto gefunden.</p><div class="auswahl__fuss"><button class="knopf">${knopf}</button></div></form>`;
}

export function kontenBinden() {
  const f = document.querySelector<HTMLFormElement>("#konten");
  if (!f) return;
  const suche = f.querySelector<HTMLInputElement>(".suche"), bloecke = $$(".kontenblock", f);

  const reiter = $$<HTMLButtonElement>("[data-reiter]", f);
  // Zuerst der Kanal, in dem noch nichts ausgewählt ist: Dort fehlt etwas
  let offen = (bloecke.find((b) => !b.querySelector("input:checked")) ?? bloecke[0])?.dataset.kanal;

  const zeigen = () => {
    const wort = suche?.value.trim().toLowerCase() ?? "", geteilt = reiter.length > 0 && !wort;
    for (const b of bloecke) {
      const zeilen = $$<HTMLLabelElement>("label", b), anzahl = `${zeilen.filter((z) => $<HTMLInputElement>("input", z).checked).length} von ${zeilen.length} ausgewählt`;
      for (const z of zeilen) z.hidden = !z.dataset.suche!.includes(wort);
      // Die Suche geht über alle Kanäle, sonst zeigt der Reiter genau einen
      b.hidden = geteilt ? b.dataset.kanal !== offen : zeilen.every((z) => z.hidden);
      $(".kontenblock__kopf", b).hidden = geteilt;
      for (const x of $$(`[data-anzahl="${b.dataset.kanal}"]`, f)) x.textContent = anzahl;
    }
    for (const r of reiter) r.setAttribute("aria-pressed", String(geteilt && r.dataset.reiter === offen));
    $(".leer", f).hidden = bloecke.some((b) => !b.hidden);
  };
  zeigen();
  f.addEventListener("change", zeigen);
  suche?.addEventListener("input", zeigen);
  // Die Eingabetaste in der Suche soll nicht speichern
  suche?.addEventListener("keydown", (e) => { if (e.key === "Enter") e.preventDefault(); });
  for (const r of reiter) r.addEventListener("click", () => { offen = r.dataset.reiter; if (suche) suche.value = ""; zeigen(); });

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

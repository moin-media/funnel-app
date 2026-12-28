// Einstieg: Wege, gemeinsame Klicks und Start
import { rahmen, schmal } from "./bausteine.ts";
import { D, gehen, laden, malenSetzen, neu, S, zugriffSetzen } from "./stand.ts";
import type { Anbieter, Seite } from "./typen.ts";
import { seiteBilder } from "./seiten/bilder.ts";
import { seiteEinstellungen, seiteLoeschen, seitePreise, seiteTeam, seiteVerlauf } from "./seiten/einstellungen.ts";
import { seiteFreigabe } from "./seiten/freigabe.ts";
import { seiteHilfe } from "./seiten/hilfe.ts";
import { seite404, seiteAnmelden, seiteBald, seiteLoeschung } from "./seiten/ohne-anmeldung.ts";
import { seiteStart } from "./seiten/start.ts";
import { seiteErlauben, seiteVerbunden } from "./seiten/verbinden.ts";
import { $, $$, h, kopieren, melden, tun, wert } from "./werkzeug.ts";

const WEGE: [RegExp, (teil?: string) => Seite][] = [
  [/^$/, seiteStart], [/^freigabe\/([\w-]+)$/, seiteFreigabe], [/^bilder$/, seiteBilder],
  [/^einstellungen$/, seiteEinstellungen], [/^team$/, seiteTeam], [/^preise$/, seitePreise],
  [/^verlauf$/, seiteVerlauf], [/^loeschen$/, seiteLoeschen], [/^hilfe\/(\w+)$/, seiteHilfe], [/^erlauben$/, seiteErlauben],
];
const pfad = () => location.pathname.replace(/^\/|\/$/g, "");

function zeigen(s: Seite) {
  const app = $("#app");
  document.title = `${s.titel} · funnel`;
  $("#meldung").className = "";
  app.innerHTML = wert(s.ganz ? s.html : rahmen(s.html)); app.removeAttribute("aria-busy");
  for (const w of $$<HTMLSelectElement>("#wechsel")) w.onchange = () => { D.betriebWechseln(w.value); void neu(); };
  void s.nach?.();
}
function malen() {
  const p = pfad();
  for (const [r, seite] of WEGE) { const m = r.exec(p); if (m) return zeigen(seite(m[1])); }
  zeigen(seite404());
}
malenSetzen(malen);

document.addEventListener("click", (e) => {
  const ziel = e.target as Element;
  const k = ziel.closest<HTMLElement>("[data-kopieren]");
  if (k) return void tun(k, () => kopieren(k, k.dataset.kopieren!));

  const v = ziel.closest<HTMLElement>("[data-verbinden]");
  if (v) return void tun(v, async () => {
    // Im Team soll jeder wissen, wem er sein Konto gibt
    if (S.mitglieder.length > 1 && !confirm(`Dein Konto wird mit „${S.betrieb.name}“ verbunden. Alle ${S.mitglieder.length} Personen im Team sehen dann die Zahlen und können Anzeigen freigeben. Weiter?`)) return;
    location.href = (await D.api("verbinden", { betrieb: S.betrieb.id, anbieter: v.dataset.verbinden!, schreiben: S.abo.laeuft })).url;
  });

  const l = ziel.closest<HTMLElement>("[data-einladung]");
  if (l) return void tun(l, async () => { await D.einladungBeantworten(l.dataset.einladung!, !!l.dataset.ja); await neu(); if (l.dataset.ja) melden("Willkommen im Team."); });

  // Links innerhalb der App ohne Neuladen
  const a = ziel.closest<HTMLAnchorElement>("a[href]");
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button || !S || a.origin !== location.origin) return;
  e.preventDefault(); gehen(a.pathname + a.search);
});
addEventListener("popstate", () => { if (S) malen(); });

export async function starten() {
  if (!D) {
    const d = await (await import("./daten.ts")).verbinden();
    if (!d) return zeigen(seiteBald());
    zugriffSetzen(d);
  }
  const p = pfad(), loeschung = /^loeschung\/([\w-]+)$/.exec(p);
  if (loeschung) return zeigen(seiteLoeschung(loeschung[1]!));
  if (!(await D.angemeldet())) return zeigen(seiteAnmelden(p === "erlauben" ? "Dann verbinden wir deine KI mit funnel. Wir schicken dir einen Code per E-Mail, ohne Passwort." : undefined));
  const v = /^verbunden\/(meta|google)$/.exec(p);
  if (v) return zeigen(seiteVerbunden(v[1] as Anbieter));
  await laden(); malen();
}
starten().catch((f) => {
  console.error(f);
  zeigen({ titel: "Fehler", ganz: true, html: schmal(h`<h1 tabindex="-1">Gerade nicht erreichbar</h1><p class="ein">Bitte lade die Seite gleich noch einmal.</p><a class="knopf" href="">Neu laden</a>`) });
});

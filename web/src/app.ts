// Einstieg: Wege, gemeinsame Klicks und Start
import { rahmen, schmal } from "./bausteine.ts";
import { D, gehen, laden, malenSetzen, neu, S, zugriffSetzen } from "./stand.ts";
import type { Anbieter, Seite } from "./typen.ts";
import { seiteBilder } from "./seiten/bilder.ts";
import { seiteEinstellungen, seiteLoeschen, seitePreise, seiteTeam, seiteVerlauf } from "./seiten/einstellungen.ts";
import { seiteFreigabe } from "./seiten/freigabe.ts";
import { seiteHilfe } from "./seiten/hilfe.ts";
import { seite404, seiteAnmelden, seiteBald, seiteLoeschung } from "./seiten/ohne-anmeldung.ts";
import { seiteEinladung, seiteKi, seiteKonten, seiteNeu, seitePlattform, seiteStart } from "./seiten/start.ts";
import { seiteUnternehmer } from "./seiten/unternehmer.ts";
import { seiteErlauben, seiteVerbunden } from "./seiten/verbinden.ts";
import { seiteZahlen } from "./seiten/zahlen.ts";
import { $, $$, h, kopieren, melden, tun, wert } from "./werkzeug.ts";

/** Eine Seite oder die Adresse, unter der es stattdessen weitergeht */
const WEGE: [RegExp, (teil?: string) => Seite | string][] = [
  // Jeder Schritt beim Einrichten hat seine eigene Adresse: Neuladen bleibt dort, Zurück geht einen Schritt zurück
  [/^verbinden$/, seitePlattform], [/^werbekonten$/, seiteKonten], [/^ki$/, seiteKi], [/^einladung$/, seiteEinladung],
  [/^$/, seiteStart], [/^neu$/, seiteNeu], [/^freigabe\/([\w-]+)$/, seiteFreigabe], [/^bilder$/, seiteBilder], [/^zahlen$/, seiteZahlen],
  [/^einstellungen$/, seiteEinstellungen], [/^team$/, seiteTeam], [/^preise$/, seitePreise],
  [/^verlauf$/, seiteVerlauf], [/^loeschen$/, seiteLoeschen], [/^hilfe\/(\w+)$/, seiteHilfe], [/^erlauben$/, seiteErlauben],
];
const pfad = () => location.pathname.replace(/^\/|\/$/g, "");

function zeigen(s: Seite) {
  const app = $("#app");
  document.title = `${s.titel} · funnel`;
  $("#meldung").className = "";
  app.innerHTML = wert(s.ganz ? s.html : rahmen(s.html, s.breit)); app.removeAttribute("aria-busy");
  void s.nach?.();
}
function malen(): void {
  const p = pfad();
  // Erst bestätigen, dann geht es dort weiter, wo die Person hinwollte. Löschen geht immer.
  if (S.stand.unternehmer === false && p !== "loeschen") return zeigen(seiteUnternehmer());
  for (const [r, seite] of WEGE) {
    const m = r.exec(p);
    if (!m) continue;
    const s = seite(m[1]);
    if (typeof s !== "string") return zeigen(s);
    history.replaceState(null, "", s);
    return malen();
  }
  zeigen(seite404());
}
malenSetzen(malen);

document.addEventListener("click", (e) => {
  const ziel = e.target as Element;
  const k = ziel.closest<HTMLElement>("[data-kopieren]");
  if (k) return void tun(k, () => kopieren(k, k.dataset.kopieren!));

  for (const m of $$<HTMLDetailsElement>(".menue[open]")) if (!m.contains(ziel)) m.open = false;
  const w = ziel.closest<HTMLElement>("[data-workspace]");
  if (w) return void tun(w, async () => { D.betriebWechseln(w.dataset.workspace!); await laden(); gehen("/"); });
  const ab = ziel.closest<HTMLElement>("[data-abmelden]");
  if (ab) return void tun(ab, async () => { await D.abmelden(); location.href = "/"; });

  const v = ziel.closest<HTMLElement>("[data-verbinden]");
  if (v) return void tun(v, async () => {
    // Im Team soll jeder wissen, wem er sein Konto gibt
    if (S.mitglieder.length > 1 && !confirm(`Dein Konto wird mit „${S.betrieb.name}“ verbunden. Alle ${S.mitglieder.length} Personen im Team sehen dann die Zahlen und können Anzeigen freigeben. Weiter?`)) return;
    // Erst einmal nur lesen: So fragt Facebook keine Auswahl ab, die Werbekonten wählt man allein hier. Seiten kommen mit „Anzeigen erlauben“ dazu.
    const anbieter = v.dataset.verbinden!, schreiben = S.abo.laeuft && ("schreiben" in v.dataset || S.verbindungen.some((x) => x.anbieter === anbieter && x.schreiben));
    location.href = (await D.api("verbinden", { betrieb: S.betrieb.id, anbieter, schreiben })).url;
  });

  const l = ziel.closest<HTMLElement>("[data-einladung]");
  if (l) return void tun(l, async () => { await D.einladungBeantworten(l.dataset.einladung!, !!l.dataset.ja); await neu(); if (l.dataset.ja) melden(`Willkommen bei „${S.betrieb.name}“.`); });

  // Links innerhalb der App ohne Neuladen
  const a = ziel.closest<HTMLAnchorElement>("a[href]");
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button || !S || a.origin !== location.origin) return;
  if (a.dataset.dazu) window.open(a.dataset.dazu, "_blank", "noopener");
  e.preventDefault(); gehen(a.pathname + a.search);
});
addEventListener("popstate", () => { if (S) malen(); });
addEventListener("keydown", (e) => { if (e.key === "Escape") for (const m of $$<HTMLDetailsElement>(".menue[open]")) { m.open = false; $("summary", m).focus(); } });

// Die KI wird in einem anderen Fenster verbunden. Kommt die Person zurück, steht hier schon das Ergebnis.
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !S || !/^(|ki|hilfe\/(claude|chatgpt|innogpt))$/.test(pfad())) return;
  const vorher = new Set(S.kis.map((k) => k.id));
  await laden().catch(() => {});
  const neue = S.kis.find((k) => !vorher.has(k.id));
  if (neue) { gehen("/"); melden(`${neue.name} ist verbunden.`); }
});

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
  // Links aus der KI nennen den Workspace (?w=…) oder einen Vorschlag. Dann gleich dorthin wechseln.
  const q = new URLSearchParams(location.search), freigabe = /^freigabe\/([\w-]+)$/.exec(p)?.[1];
  const ziel = q.get("w") ?? (freigabe && await D.betriebDerFreigabe(freigabe).catch(() => null));
  if (ziel) D.betriebWechseln(ziel);
  if (q.has("w")) { q.delete("w"); history.replaceState(null, "", location.pathname + (q.size ? `?${q}` : "")); }
  await laden(); malen();
}
starten().catch((f) => {
  console.error(f);
  zeigen({ titel: "Fehler", ganz: true, html: schmal(h`<h1 tabindex="-1">Gerade nicht erreichbar</h1><p class="ein">Bitte lade die Seite gleich noch einmal.</p><a class="knopf" href="">Neu laden</a>`) });
});

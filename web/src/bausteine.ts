// Teile, aus denen mehrere Seiten bestehen
import { S, WEBSITE } from "./stand.ts";
import type { Fertig } from "./typen.ts";
import { h, icon, wenn } from "./werkzeug.ts";

const logo = h`<img src="/dateien/bilder/d-logo-v2.svg" alt="funnel.de" width="140" height="32">`;

export const kopfzeile = (titel: string, zurueck?: [string, string] | null, zusatz?: Fertig) => h`${zurueck && h`<a class="zurueck" href="${zurueck[0]}">${icon("zurueck")}${zurueck[1]}</a>`}<header class="seitenkopf"><h1 tabindex="-1">${titel}</h1>${zusatz}</header>`;
export const kopierfeld = (text: string) => h`<div class="kopierfeld"><code>${text}</code><button class="knopf knopf--klein knopf--rand" data-kopieren="${text}">${icon("kopie")}Kopieren</button></div>`;
export const zeileLink = (ort: string, titel: string, stand: string) => h`<li><a href="${ort}"><b>${titel}</b><small>${stand}</small>${icon("pfeil")}</a></li>`;
/** Zeile, die beim Antippen aufgeht */
export const zeileAuf = (titel: string, stand: unknown, inhalt: unknown, offen = false) => h`<li><details ${wenn(offen, "open")}><summary><b>${titel}</b>${stand}${icon("auf")}</summary><div class="drin">${inhalt}</div></details></li>`;

/** Das einzige Menü der App: Workspace wechseln, Einstellungen, Abmelden */
const menue = () => h`<details class="menue"><summary aria-label="Menü, Workspace ${S.betrieb.name}"><span>${S.betrieb.name}</span>${icon("auf")}</summary><div class="menue__blatt">
${S.betriebe.map((b) => h`<button data-workspace="${b.id}" ${wenn(b.id === S.betrieb.id, 'aria-current="true"')}><span>${b.name}</span>${b.id === S.betrieb.id && icon("haken")}</button>`)}
<a href="/neu">${icon("plus")}Neuer Workspace</a><hr>
<a href="/werbekonten">Werbekonten</a><a href="/einstellungen">Einstellungen</a><button data-abmelden>Abmelden<small>${S.nutzer.email}</small></button></div></details>`;

/** Seite mit Kopf und Fuß */
export const rahmen = (inhalt: Fertig, breit = false) => h`<header class="oben"><a class="marke" href="/" aria-label="funnel, Start">${logo}</a>${menue()}</header>
<main class="${breit ? "breit" : ""}">${inhalt}</main>
<footer class="unten"><a href="mailto:hi@funnel.de">Hilfe</a><a href="${WEBSITE}/datenschutz" target="_blank" rel="noopener">Datenschutz</a><a href="${WEBSITE}/nutzungsbedingungen" target="_blank" rel="noopener">Nutzungsbedingungen</a><a href="${WEBSITE}/impressum" target="_blank" rel="noopener">Impressum</a></footer>`;
/** Seite ohne Menü */
export const schmal = (inhalt: Fertig) => h`<div class="schmal"><a class="marke" href="${WEBSITE}">${logo}</a><main>${inhalt}</main></div>`;

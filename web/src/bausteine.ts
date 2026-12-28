// Teile, aus denen mehrere Seiten bestehen
import { S, WEBSITE } from "./stand.ts";
import type { Fertig } from "./typen.ts";
import { h, icon, wenn } from "./werkzeug.ts";

const logo = h`<img src="/dateien/bilder/d-logo-v2.svg" alt="funnel.de" width="140" height="32">`;

export const kopfzeile = (titel: string, zurueck?: [string, string] | null, zusatz?: Fertig) => h`${zurueck && h`<a class="zurueck" href="${zurueck[0]}">${icon("zurueck")}${zurueck[1]}</a>`}<header class="seitenkopf"><h1 tabindex="-1">${titel}</h1>${zusatz}</header>`;
export const kopierfeld = (text: string) => h`<div class="kopierfeld"><code>${text}</code><button class="knopf knopf--klein" data-kopieren="${text}">${icon("kopie")}Kopieren</button></div>`;
export const zeileLink = (ort: string, titel: string, stand: string) => h`<li><a href="${ort}"><span><b>${titel}</b><small>${stand}</small></span>${icon("pfeil")}</a></li>`;

/** Seite mit Kopf und Fuß */
export const rahmen = (inhalt: Fertig) => h`<header class="oben"><a class="marke" href="/" aria-label="funnel, Start">${logo}</a>
${S.betriebe.length > 1 && h`<label class="wechsel"><span class="nur-vorlesen">Betrieb</span><select id="wechsel">${S.betriebe.map((b) => h`<option value="${b.id}" ${wenn(b.id === S.betrieb.id, "selected")}>${b.name}</option>`)}</select></label>`}
<a class="oben__link" href="/einstellungen">${icon("rad")}Einstellungen</a></header>
<main>${inhalt}</main>
<footer class="unten"><a href="mailto:hi@funnel.de">Hilfe: hi@funnel.de</a><a href="${WEBSITE}/datenschutz" target="_blank" rel="noopener">Datenschutz</a><a href="${WEBSITE}/impressum" target="_blank" rel="noopener">Impressum</a></footer>`;
/** Seite ohne Menü */
export const schmal = (inhalt: Fertig) => h`<div class="schmal"><a class="marke" href="${WEBSITE}">${logo}</a><main>${inhalt}</main></div>`;

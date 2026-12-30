// Teile, aus denen mehrere Seiten bestehen
import { NETZ, S, WEBSITE } from "./stand.ts";
import type { Anbieter, Fertig } from "./typen.ts";
import { h, icon, wenn } from "./werkzeug.ts";

const logo = h`<img src="/dateien/bilder/d-logo-v2.svg" alt="funnel.de" width="140" height="32">`;

const LOGOS: Record<Anbieter, Fertig> = {
  meta: h`<svg viewBox="0 0 24 24" fill="#0081fb" aria-hidden="true"><path d="M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a6.624 6.624 0 0 0 .265.86 5.297 5.297 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927 1.497 0 2.633-.671 3.965-2.444.76-1.012 1.144-1.626 2.663-4.32l.756-1.339.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314 1.046.987 1.992 1.22 3.06 1.22 1.075 0 1.876-.355 2.455-.843a3.743 3.743 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745 0-2.72-.681-5.357-2.084-7.45-1.282-1.912-2.957-2.93-4.716-2.93-1.047 0-2.088.467-3.053 1.308-.652.57-1.257 1.29-1.82 2.05-.69-.875-1.335-1.547-1.958-2.056-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999 1.132 1.748 1.647 4.195 1.647 6.4 0 1.548-.368 2.9-1.839 2.9-.58 0-1.027-.23-1.664-1.004-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a44.908 44.908 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327 1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338-1.191 1.649-1.81 1.817-2.486 1.817-.524 0-1.038-.237-1.383-.794-.263-.426-.464-1.13-.464-2.046 0-2.221.63-4.535 1.66-6.088.454-.687.964-1.226 1.533-1.533a2.264 2.264 0 0 1 1.088-.285z"/></svg>`,
  google: h`<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#ea4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285f4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#fbbc05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34a853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>`,
};
/** Name eines Kanals mit seinem Logo */
export const kanal = (a: Anbieter) => h`<span class="kanal">${LOGOS[a]}<span>${NETZ[a]}</span></span>`;

export const kopfzeile = (titel: string, zurueck?: [string, string] | null, zusatz?: Fertig) => h`${zurueck && h`<a class="zurueck" href="${zurueck[0]}">${icon("zurueck")}${zurueck[1]}</a>`}<header class="seitenkopf"><h1 tabindex="-1">${titel}</h1>${zusatz}</header>`;
export const kopierfeld = (text: string) => h`<div class="kopierfeld"><code>${text}</code><button class="knopf knopf--klein knopf--rand" data-kopieren="${text}">${icon("kopie")}Kopieren</button></div>`;
export const zeileLink = (ort: string, titel: string, stand: string) => h`<li><a href="${ort}"><b>${titel}</b><small>${stand}</small>${icon("pfeil")}</a></li>`;
/** Zeile, die beim Antippen aufgeht */
export const zeileAuf = (titel: unknown, stand: unknown, inhalt: unknown, offen = false) => h`<li><details ${wenn(offen, "open")}><summary><b>${titel}</b>${stand}${icon("auf")}</summary><div class="drin">${inhalt}</div></details></li>`;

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

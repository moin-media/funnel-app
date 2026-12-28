// Der gemeinsame Zustand: was geladen ist und wie man die Seite wechselt
import type { Daten } from "./daten.ts";
import type { Anbieter, Freigabe, Stand } from "./typen.ts";
import { $ } from "./werkzeug.ts";

export const WEBSITE = "https://www.funnel.de";
/** Diese Adresse trägt man in Claude, ChatGPT oder innoGPT ein */
export const MCP = `${location.origin}/mcp`;
export const NETZ: Record<Anbieter, string> = { meta: "Facebook und Instagram", google: "Google Ads" };

/** Zuletzt geladener Stand. Wird bei jedem Laden ganz ersetzt. */
export let S: Stand;
/** Zugriff auf die Daten */
export let D: Daten;
export const zugriffSetzen = (d: Daten) => { D = d; };
export const laden = async () => { S = await D.laden(); };

export const offen = (f: Freigabe) => f.status === "offen" && Date.parse(f.laeuft_ab) > Date.now();

let malen = () => {};
export const malenSetzen = (f: () => void) => { malen = f; };
/** Neu laden und die Seite neu zeichnen */
export async function neu() { await laden(); malen(); }
/** Zu einer Seite der App wechseln, zum Beispiel gehen("/preise") */
export function gehen(ort: string, ersetzen = false) {
  history[ersetzen ? "replaceState" : "pushState"](null, "", ort);
  malen(); scrollTo(0, 0); $("h1").focus({ preventScroll: true });
}

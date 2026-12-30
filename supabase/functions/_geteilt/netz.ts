// Gemeinsame Sprache für Meta und Google. App und MCP-Server kennen nur diese Schnittstelle.
import { Hinweis } from "./antwort.ts";
import type { Konto, Zugang } from "./db.ts";

export type Ebene = "konto" | "kampagne" | "anzeige";
export interface Zeitraum { von: string; bis: string }
export interface Zeile { id: string; name: string; ausgaben_cent: number; gezeigt: number; klicks: number; anfragen: number; kaeufe: number }
export interface Kampagne { id: string; name: string; status: "laeuft" | "pausiert" | "beendet" | "in_pruefung" | "problem"; tagesbudget_cent: number | null; /** Für das Tageslimit: Tagesbudget oder umgelegtes Gesamtbudget. null = unbekannt */ pro_tag_cent: number | null; ende: string | null }
export interface GefundenesKonto { externe_id: string; name: string; waehrung: string; verwaltung_id?: string }
export interface GefundeneSeite { externe_id: string; name: string; instagram_id?: string }
export interface Anmeldung { externe_id: string; name: string; schreiben: boolean; zugang: Zugang; laeuft_ab?: string }

export interface MetaEntwurf {
  seite_id: string; seite_name: string; ziel_url: string; ort: { name: string; schluessel: string; umkreis_km: number };
  alter_ab: number; alter_bis: number; knopf: string; auftraggeber: string;
  anzeigen: { bild_id: string; text: string; ueberschrift: string }[];
}
export interface GoogleEntwurf {
  ziel_url: string; ort: { name: string; umkreis_km: number };
  titel: string[]; beschreibungen: string[]; suchbegriffe: string[]; hoechstgebot_cent: number;
}
export interface Auftrag { titel: string; tagesbudget_cent: number; ende: string }

export interface Netz {
  name: string;
  anmeldeUrl(o: { zustand: string; pruefwort: string; schreiben: boolean; rueckruf: string }): Promise<string>;
  einloesen(o: { code: string; pruefwort: string; rueckruf: string }): Promise<Anmeldung>;
  auffrischen(z: Zugang): Promise<Zugang>;
  widerrufen(z: Zugang): Promise<void>;
  konten(z: Zugang): Promise<{ konten: GefundenesKonto[]; seiten: GefundeneSeite[] }>;
  /** Seiten, in deren Namen dieses Werbekonto werben kann, frisch vom Anbieter */
  seiten?(k: Konto, z: Zugang): Promise<GefundeneSeite[]>;
  bericht(k: Konto, z: Zugang, ebene: Ebene, zeit: Zeitraum): Promise<Zeile[]>;
  kampagnen(k: Konto, z: Zugang): Promise<Kampagne[]>;
  starten(k: Konto, z: Zugang, kampagne: string): Promise<void>;
  pausieren(k: Konto, z: Zugang, kampagne: string): Promise<void>;
  budget(k: Konto, z: Zugang, kampagne: string, cent: number): Promise<void>;
}

export class NeuVerbinden extends Hinweis {
  constructor(anbieter: string) { super(`Die Verbindung zu ${anbieter} ist abgelaufen oder wurde getrennt. Bitte in funnel neu verbinden.`, 409); }
}

/** fetch mit Zeitlimit. Nur Lesezugriffe werden bei Überlastung einmal wiederholt, damit nichts doppelt angelegt wird. */
export async function holen(url: string, o: RequestInit = {}, wiederholen = !o.method || o.method === "GET"): Promise<Response> {
  for (let versuch = 0; ; versuch++) {
    const r = await fetch(url, { ...o, signal: AbortSignal.timeout(25_000) }).catch((f) => {
      if (wiederholen && versuch === 0) return null;
      throw f;
    });
    if (r && !(wiederholen && versuch === 0 && [429, 500, 502, 503, 504].includes(r.status))) return r;
    await r?.body?.cancel();
    await new Promise((f) => setTimeout(f, 800));
  }
}

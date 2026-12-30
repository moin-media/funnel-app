// Was die Datenbank liefert (supabase/migrations) und was die Schnittstelle /api antwortet
export type Anbieter = "meta" | "google";
/** In dieser Reihenfolge erscheinen die Kanäle überall */
export const ANBIETER: Anbieter[] = ["meta", "google"];

export interface Nutzer { id: string; email?: string }
/** Ein Workspace: eine Firma mit eigenen Werbekonten, eigenem Team und eigenem Abo */
export interface Betrieb { id: string; name: string; warnung_ab_cent: number | null }
export interface Mitglied { user_id: string; email: string; rolle: "inhaber" | "mitglied" }
export interface Einladung { id: string; email: string }
export interface EinladungAnMich { id: string; betrieb: string; von: string }
export interface Verbindung { id: string; anbieter: Anbieter; name: string; status: "aktiv" | "erneuern"; schreiben: boolean; verbunden_am: string; laeuft_ab: string | null }
export interface Konto { id: string; verbindung_id: string; anbieter: Anbieter; externe_id: string; name: string; waehrung: string; aktiv: boolean }
export interface Bild { id: string; name: string; breite: number; hoehe: number; pfad: string }
export interface Protokoll { erstellt_am: string; quelle: "ki" | "app" | "system"; user_id?: string | null; ki_name?: string | null; text: string; ok: boolean }
export interface Ki { id: string; name: string; seit?: string }
export interface Abo { laeuft: boolean; bis?: string | null; endet?: string | null; kunde: boolean; /** Eine Abbuchung ist fehlgeschlagen, Stripe versucht es weiter */ rueckstand: boolean }

/** Inhalt eines Vorschlags. Felder für Meta und Google, je nach Anbieter sind andere gefüllt. */
export interface Entwurf {
  ziel_url?: string;
  ort?: { name: string; umkreis_km?: number };
  alter_ab?: number;
  alter_bis?: number;
  auftraggeber?: string;
  seite_name?: string;
  knopf?: keyof typeof KNOPF;
  anzeigen?: { bild_id: string; ueberschrift: string; text: string }[];
  titel?: string[];
  beschreibungen?: string[];
  suchbegriffe?: string[];
  hoechstgebot_cent?: number;
}
export interface Freigabe {
  id: string; werbekonto_id: string; art: "anlegen" | "starten" | "pausieren" | "budget"; titel: string; entwurf: Entwurf | null;
  tagesbudget_cent: number | null; budget_vorher_cent?: number | null; ende: string | null; ki_name: string | null;
  status: "offen" | "laeuft" | "erledigt" | "abgelehnt" | "fehler"; meldung: string; erstellt_am: string; laeuft_ab: string;
}

export interface KiAnfrage { client?: { name?: string }; redirect_uri?: string; redirect_url?: string }

/** Alles, was die Seiten über den gewählten Betrieb wissen */
export interface Stand {
  nutzer: Nutzer; betriebe: Betrieb[]; betrieb: Betrieb; mitglieder: Mitglied[]; einladungen: Einladung[]; einladungenAnMich: EinladungAnMich[];
  verbindungen: Verbindung[]; konten: Konto[]; freigaben: Freigabe[]; bilder: Bild[]; abo: Abo; kis: Ki[]; inhaber: boolean;
  /** Was auf diesem Server eingerichtet ist */
  stand: { meta: boolean; google: boolean; abo: boolean; unternehmer?: boolean };
}

export interface Zahlen { ausgaben_cent: number; gezeigt: number; klicks: number; anfragen: number; kaeufe?: number }
export interface Bericht { zeit: { von: string; bis: string }; zeilen: (Zahlen & { id: string; name: string })[]; summe: Zahlen; vorher: Zahlen }

/** Antworten der Schnittstelle: Weg -> [Eingabe, Antwort] */
export interface Schnittstelle {
  "stand": [Record<string, never>, Stand["stand"]];
  "unternehmer": [{ ja: boolean; bedingungen: boolean }, unknown];
  "freigabe": [{ id: string; ja: boolean; trotzdem?: boolean }, { status: string; meldung: string }];
  "zahlen": [{ konto: string; zeitraum: string }, Bericht];
  "seite": [{ freigabe: string }, { name: string; follower: number | null; bild: string | null }];
  "verbinden": [{ betrieb: string; anbieter: string; schreiben: boolean }, { url: string }];
  "verbinden/abschliessen": [{ anbieter: string; code: string; zustand: string }, { betrieb: string }];
  "trennen": [{ verbindung: string }, unknown];
  "einladen": [{ betrieb: string; email: string }, unknown];
  "team/entfernen": [{ betrieb: string; user: string }, unknown];
  "abo/bezahlen": [{ betrieb: string; unternehmer: boolean }, { url: string }];
  "abo/verwalten": [{ betrieb: string }, { url: string }];
  "ki/erlaubt": [{ name: string }, unknown];
  "betrieb/loeschen": [{ betrieb: string; sicher: string }, { abgemeldet?: boolean }];
  "loeschung": [{ code: string }, { erledigt_am: string }];
}

/** Beschriftung des Knopfs unter einer Meta-Anzeige */
export const KNOPF = { mehr_dazu: "Mehr dazu", kontakt: "Kontakt aufnehmen", angebot_einholen: "Angebot einholen", jetzt_buchen: "Jetzt buchen", registrieren: "Registrieren", bewerben: "Jetzt bewerben" };

/** Eine Seite der App. `ganz` heißt: ohne Menü, `breit`: mehr Platz als eine schmale Spalte. */
export interface Seite { titel: string; ganz?: boolean; breit?: boolean; html: Fertig; nach?: () => void | Promise<void> }

/** Fehler, dessen Text die Person sehen darf */
export class Fehler extends Error {}

/** Fertiges HTML. Alles, was in eine h`…`-Vorlage eingesetzt wird und kein Fertig ist, wird entschärft. */
export class Fertig {
  readonly s: string;
  constructor(s: string) { this.s = s; }
}

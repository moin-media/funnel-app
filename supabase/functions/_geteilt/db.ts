import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";
import { SCHLUESSEL_OFFEN, SCHLUESSEL_SERVER, SUPABASE_URL } from "./umgebung.ts";
import { Hinweis } from "./antwort.ts";
import { entschluesseln, verschluesseln } from "./krypto.ts";

const ohneSpeicher = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Voller Zugriff. Nur benutzen, nachdem geprüft ist, dass die Person zum Betrieb gehört. */
export const server: SupabaseClient = createClient(SUPABASE_URL, SCHLUESSEL_SERVER, ohneSpeicher);

/** `unternehmer`: wann die Person bestätigt hat, dass sie funnel für ein Unternehmen nutzt. `bedingungen`: welcher Fassung der Nutzungsbedingungen sie wann zugestimmt hat */
export interface Person { id: string; email: string; unternehmer?: string; bedingungen?: { fassung: string; am: string }; client?: string; token: string; db: SupabaseClient }

/** Prüft das Token bei Supabase (auch ob die Sitzung noch gilt). `db` sieht nur, was RLS dieser Person erlaubt. */
export async function person(req: Request): Promise<Person | null> {
  const token = /^Bearer\s+([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!token) return null;
  const { data, error } = await server.auth.getUser(token);
  if (error || !data.user?.email) return null;
  const inhalt = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
  const db = createClient(SUPABASE_URL, SCHLUESSEL_OFFEN, { ...ohneSpeicher, global: { headers: { Authorization: `Bearer ${token}` } } });
  return { id: data.user.id, email: data.user.email, unternehmer: data.user.app_metadata?.unternehmer, bedingungen: data.user.app_metadata?.bedingungen, client: inhalt.client_id || undefined, token, db };
}

// deno-lint-ignore no-explicit-any
export async function lesen<T = any>(anfrage: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await anfrage;
  if (error) throw new Error("Datenbank: " + error.message);
  return data as T;
}

export interface Konto {
  id: string; betrieb_id: string; verbindung_id: string; anbieter: "meta" | "google"; externe_id: string;
  verwaltung_id: string | null; name: string; waehrung: string; aktiv: boolean;
}

export async function hatAbo(betrieb: string): Promise<boolean> {
  return await lesen<boolean>(server.rpc("hat_abo", { b: betrieb }));
}

export async function istInhaber(p: Person, betrieb: string): Promise<boolean> {
  return (await lesen<unknown[]>(server.from("mitglieder").select("rolle").eq("betrieb_id", betrieb).eq("user_id", p.id).eq("rolle", "inhaber"))).length === 1;
}
export async function istMitglied(p: Person, betrieb: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(betrieb)) return false;
  return (await lesen<unknown[]>(server.from("mitglieder").select("rolle").eq("betrieb_id", betrieb).eq("user_id", p.id))).length === 1;
}

export interface Zugang { access: string; refresh?: string; bis?: number }

export async function zugangSpeichern(verbindung: string, z: Zugang) {
  await lesen(server.from("zugangsdaten").upsert({ verbindung_id: verbindung, geheim: await verschluesseln(JSON.stringify(z), verbindung), geaendert_am: new Date().toISOString() }));
}
export async function zugangLesen(verbindung: string): Promise<Zugang> {
  const z = await lesen<{ geheim: string } | null>(server.from("zugangsdaten").select("geheim").eq("verbindung_id", verbindung).maybeSingle());
  if (!z) throw new Hinweis("Die Verbindung zu diesem Werbekonto fehlt. Bitte in funnel neu verbinden.");
  return JSON.parse(await entschluesseln(z.geheim, verbindung));
}

export async function protokoll(e: { betrieb_id: string; user_id?: string; quelle: "ki" | "app" | "system"; ki_name?: string; aktion: string; text: string; ok?: boolean }) {
  await lesen(server.from("protokoll").insert({ ...e, text: e.text.slice(0, 500) }));
}

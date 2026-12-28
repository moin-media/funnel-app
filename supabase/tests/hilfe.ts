// Gemeinsame Helfer für die Tests. Laufen nur gegen das lokale Supabase (supabase start).
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.121.0";

export const URL_ = "http://127.0.0.1:54321";
export const OEFFENTLICH = "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH"; // feste Schlüssel jeder lokalen Installation
/** Schlüssel des lokalen Supabase: aus der Umgebung (SECRET_KEY, siehe "supabase status -o env") oder aus dem laufenden Container */
export const GEHEIM = Deno.env.get("SECRET_KEY") ?? await (async () => {
  const { stdout } = await new Deno.Command("docker", { args: ["exec", "supabase_edge_runtime_funnel", "printenv", "SUPABASE_INTERNAL_SECRET_KEY"] }).output();
  return new TextDecoder().decode(stdout).trim();
})();
export const APP = "http://127.0.0.1:8095";

const ohneSpeicher = { auth: { persistSession: false, autoRefreshToken: false } };
export const admin = createClient(URL_, GEHEIM, ohneSpeicher);

export interface Nutzer { id: string; email: string; token: string; db: SupabaseClient }

export function mitToken(token: string): SupabaseClient {
  return createClient(URL_, OEFFENTLICH, { ...ohneSpeicher, global: { headers: { Authorization: `Bearer ${token}` } } });
}

export async function neuerNutzer(name: string, email = `${name}-${crypto.randomUUID().slice(0, 8)}@beispiel.test`): Promise<Nutzer> {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  const db = createClient(URL_, OEFFENTLICH, ohneSpeicher);
  const { data: d, error: e } = await db.auth.verifyOtp({ email, token: data.properties.email_otp, type: "email" });
  if (e || !d.session) throw e ?? new Error("keine Anmeldung");
  return { id: d.user!.id, email, token: d.session.access_token, db };
}

export async function betriebVon(n: Nutzer): Promise<string> {
  const { data, error } = await n.db.from("mitglieder").select("betrieb_id").eq("user_id", n.id).eq("rolle", "inhaber").single();
  if (error) throw error;
  return data.betrieb_id;
}

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Meldet eine KI so an, wie Claude es macht: Registrierung, Zustimmung des Nutzers, PKCE, Token. */
export async function kiAnmelden(n: Nutzer, name = "Claude"): Promise<{ token: string; client: string }> {
  const zurueck = "https://claude.ai/api/mcp/auth_callback";
  const reg = await (await fetch(`${URL_}/auth/v1/oauth/clients/register`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_name: name, redirect_uris: [zurueck], grant_types: ["authorization_code", "refresh_token"], token_endpoint_auth_method: "none" }),
  })).json();
  if (!reg.client_id) throw new Error("Registrierung: " + JSON.stringify(reg));
  const pruef = b64(crypto.getRandomValues(new Uint8Array(32)));
  const abdruck = b64(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(pruef))));
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: zurueck, state: "x", code_challenge: abdruck, code_challenge_method: "S256", scope: "email" });
  const hin = await fetch(`${URL_}/auth/v1/oauth/authorize?${q}`, { redirect: "manual" });
  await hin.body?.cancel();
  const ziel = new URL(hin.headers.get("location")!);
  const id = ziel.searchParams.get("authorization_id");
  if (!id) throw new Error("Zustimmungsseite fehlt: " + ziel);
  await n.db.auth.oauth.getAuthorizationDetails(id);
  const { data, error } = await n.db.auth.oauth.approveAuthorization(id);
  if (error) throw error;
  const code = new URL(data.redirect_url).searchParams.get("code")!;
  const tok = await (await fetch(`${URL_}/auth/v1/oauth/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: zurueck, client_id: reg.client_id, code_verifier: pruef }),
  })).json();
  if (!tok.access_token) throw new Error("Token: " + JSON.stringify(tok));
  return { token: tok.access_token, client: reg.client_id };
}

export function gleich(a: unknown, b: unknown, was: string) {
  const x = JSON.stringify(a), y = JSON.stringify(b);
  if (x !== y) throw new Error(`${was}: erwartet ${y}, bekommen ${x}`);
}
export function wahr(x: unknown, was: string) { if (!x) throw new Error(was); }

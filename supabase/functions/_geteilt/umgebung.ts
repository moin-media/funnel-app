// Einstellungen aus der Umgebung (Supabase: Edge Functions > Secrets). Alle Namen stehen in ../.env.beispiel
export function env(name: string, standard?: string): string {
  const wert = Deno.env.get(name) || standard;
  if (wert === undefined) throw new Error(`Einstellung ${name} fehlt`);
  return wert;
}

function schluessel(liste: string, einzeln: string): string {
  const roh = Deno.env.get(liste);
  if (roh) {
    const alle = JSON.parse(roh) as Record<string, string>;
    const wert = alle.default ?? Object.values(alle)[0];
    if (wert) return wert;
  }
  return env(einzeln);
}

export const SUPABASE_URL = env("SUPABASE_URL");
export const SCHLUESSEL_SERVER = schluessel("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
export const SCHLUESSEL_OFFEN = schluessel("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");

/** Adresse, unter der App und MCP-Server erreichbar sind (ohne Schrägstrich am Ende) */
export const APP_URL = env("APP_URL", "https://app.funnel.de").replace(/\/$/, "");
/** Von außen erreichbare Adresse von Supabase. Lokal unterscheidet sie sich von SUPABASE_URL. */
export const SUPABASE_AUSSEN = env("AUTH_ADRESSE", SUPABASE_URL).replace(/\/$/, "");

export const eingerichtet = {
  meta: () => !!(Deno.env.get("META_APP_ID") && Deno.env.get("META_APP_GEHEIMNIS")),
  google: () => !!(Deno.env.get("GOOGLE_CLIENT_ID") && Deno.env.get("GOOGLE_CLIENT_GEHEIMNIS")),
  stripe: () => !!(Deno.env.get("STRIPE_SCHLUESSEL") && Deno.env.get("STRIPE_PREIS")),
};

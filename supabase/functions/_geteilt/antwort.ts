/** Fehler, dessen Text die Person (oder ihre KI) sehen darf. Alles andere wird nur protokolliert. */
export class Hinweis extends Error {
  constructor(text: string, readonly status = 400) { super(text); }
}

const KOPF = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
};
export const json = (daten: unknown, status = 200, kopf: Record<string, string> = {}) =>
  new Response(JSON.stringify(daten), { status, headers: { ...KOPF, ...kopf } });
export const weiter = (url: string) => new Response(null, { status: 303, headers: { location: url, "cache-control": "no-store", "referrer-policy": "no-referrer" } });

/** Schreibt Fehler ins Log, ohne Tokens mitzuschreiben */
export function melden(wo: string, fehler: unknown) {
  const t = fehler instanceof Error ? `${fehler.name}: ${fehler.message}` : String(fehler);
  console.error(`[${wo}] ${t.replace(/(access_token|refresh_token|client_secret|code|appsecret_proof)=[^&\s"]+/g, "$1=…").replace(/EAA[\w-]{20,}|ya29\.[\w-]+/g, "…").slice(0, 600)}`);
}

export const euro = (cent: number, waehrung = "EUR") =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: waehrung, minimumFractionDigits: cent % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(cent / 100).replace(/\u00a0/g, " ");
export const zahl = (n: number) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 }).format(n);
export const datum = (iso: string) => iso.split("-").reverse().map((t, i) => (i < 2 ? String(Number(t)) : t)).join(".");

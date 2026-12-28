// Prüft unseren Google-Auftrag Feld für Feld gegen Googles öffentliches Schema (Discovery), ohne etwas zu senden.
import { gleich, wahr } from "./hilfe.ts";
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:54321"); Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "x"); Deno.env.set("SUPABASE_ANON_KEY", "x");
const { google, googleAnlegen } = await import("../functions/_geteilt/google.ts");

// deno-lint-ignore no-explicit-any
const schema: any = await (await fetch("https://googleads.googleapis.com/$discovery/rest?version=v26")).json();
// deno-lint-ignore no-explicit-any
function pruefen(wert: any, name: string, pfad: string) {
  const s = schema.schemas[name];
  if (!s) throw new Error(`Schema ${name} fehlt`);
  for (const [k, v] of Object.entries(wert)) {
    const f = s.properties?.[k];
    wahr(f, `${pfad}.${k} kennt Google nicht (${name})`);
    // deno-lint-ignore no-explicit-any
    const eins = (x: any, d: any, p: string) => {
      if (d.$ref) return pruefen(x, d.$ref, p);
      if (d.enum) wahr(d.enum.includes(x), `${p}: ${x} ist kein gültiger Wert`);
      if (d.type === "string") gleich(typeof x, "string", p);
      if (d.type === "boolean") gleich(typeof x, "boolean", p);
      if (d.type === "number" || d.type === "integer") gleich(typeof x, "number", p);
    };
    if (f.type === "array") { wahr(Array.isArray(v), `${pfad}.${k} muss eine Liste sein`); (v as unknown[]).forEach((x, i) => eins(x, f.items, `${pfad}.${k}[${i}]`)); } else eins(v, f, `${pfad}.${k}`);
  }
}

const echt = globalThis.fetch;
const abgefangen: { url: string; body: any }[] = [];
const konto = { id: "k", betrieb_id: "b", verbindung_id: "v", anbieter: "google" as const, externe_id: "123", verwaltung_id: null, name: "Konto", waehrung: "EUR", aktiv: true };
function mit(antwort: unknown) {
  // deno-lint-ignore require-await
  globalThis.fetch = (async (url: string, o: RequestInit) => { abgefangen.push({ url, body: JSON.parse(String(o.body)) }); return new Response(JSON.stringify(antwort)); }) as typeof fetch;
}

Deno.test("Kampagne anlegen passt zum Schema", async () => {
  mit({ mutateOperationResponses: [{}, { campaignResult: { resourceName: "customers/123/campaigns/77" } }] });
  const id = await googleAnlegen(konto, { access: "a" }, { titel: "Welpenkurs", tagesbudget_cent: 1000, ende: "2027-02-10" }, {
    ziel_url: "https://www.beispiel.de/kurs", ort: { name: "Hamburg", umkreis_km: 15 }, titel: ["Eins", "Zwei", "Drei"], beschreibungen: ["Eins", "Zwei"], suchbegriffe: ["hundeschule harburg"], hoechstgebot_cent: 200,
  });
  globalThis.fetch = echt;
  gleich(id, "77", "Kampagnen-ID");
  pruefen(abgefangen.at(-1)!.body, schema.resources.customers.resources.googleAds.methods.mutate.request.$ref, "body");
});

Deno.test("Status und Budget ändern passen zum Schema", async () => {
  mit({ results: [{ campaignBudget: { resourceName: "customers/123/campaignBudgets/5", explicitlyShared: false } }] });
  await google.pausieren(konto, { access: "a" }, "77");
  pruefen(abgefangen.at(-1)!.body, schema.resources.customers.resources.campaigns.methods.mutate.request.$ref, "body");
  await google.budget(konto, { access: "a" }, "77", 1500);
  globalThis.fetch = echt;
  pruefen(abgefangen.at(-1)!.body, schema.resources.customers.resources.campaignBudgets.methods.mutate.request.$ref, "body");
  gleich(abgefangen.at(-1)!.body.operations[0].update.amountMicros, "15000000", "15 € in micros");
});

Deno.test("Abgefragte Felder gibt es wirklich", async () => {
  const start = abgefangen.length;
  mit({ results: [] });
  await google.kampagnen(konto, { access: "a" });
  for (const e of ["konto", "kampagne", "anzeige"] as const) await google.bericht(konto, { access: "a" }, e, { von: "2026-12-01", bis: "2026-12-07" });
  globalThis.fetch = echt;
  const wurzel = schema.schemas.GoogleAdsGoogleadsV26Services__GoogleAdsRow;
  for (const { body } of abgefangen.slice(start)) {
    const felder = /SELECT (.*?) FROM/.exec(body.query)![1].split(", ");
    for (const f of felder) {
      let s = wurzel;
      for (const t of f.split(".")) {
        const k = t.replace(/_(\w)/g, (_: string, c: string) => c.toUpperCase());
        wahr(s.properties?.[k], `${f} gibt es nicht`);
        s = s.properties[k].$ref ? schema.schemas[s.properties[k].$ref] : {};
      }
    }
  }
});

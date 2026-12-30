// Abo über Stripe, ohne eigene Zahlungsdaten: Bezahlen, Rechnungen, Kündigen passieren auf den Seiten von Stripe.
import { Hinweis } from "./antwort.ts";
import { lesen, type Person, protokoll, server } from "./db.ts";
import { gleich, hmacHex } from "./krypto.ts";
import { APP_URL, eingerichtet, env } from "./umgebung.ts";

// Feste Version der Schnittstelle, damit eine Umstellung im Stripe-Konto hier nichts verändert
const VERSION = "2026-12-16.endive";

// deno-lint-ignore no-explicit-any
async function stripe(methode: "GET" | "POST" | "DELETE", pfad: string, felder?: Record<string, string>): Promise<any> {
  const r = await fetch(`${env("STRIPE_API", "https://api.stripe.com")}/v1/${pfad}`, {
    method: methode, signal: AbortSignal.timeout(20_000),
    headers: { authorization: `Bearer ${env("STRIPE_SCHLUESSEL")}`, "content-type": "application/x-www-form-urlencoded", "stripe-version": VERSION },
    body: felder ? new URLSearchParams(felder) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`Stripe ${r.status}: ${d.error?.code ?? d.error?.type}`);
  return d;
}

/** Schließt offene Bezahlseiten für diesen Workspace */
async function bezahlseitenSchliessen(betrieb: string) {
  const offen = await stripe("GET", "checkout/sessions?status=open&limit=100");
  for (const o of offen.data) if (o.client_reference_id === betrieb) await stripe("POST", `checkout/sessions/${o.id}/expire`);
}

export async function bezahlen(p: Person, betrieb: string): Promise<string> {
  if (!eingerichtet.stripe()) throw new Hinweis("Das Abo startet bald. Bis dahin kannst du alle Berichte kostenlos lesen.", 503);
  const abo = await lesen<{ status: string; stripe_kunde: string | null } | null>(server.from("abos").select("status, stripe_kunde").eq("betrieb_id", betrieb).maybeSingle());
  if (abo && ["active", "trialing", "past_due"].includes(abo.status)) throw new Hinweis("Für diesen Workspace läuft schon ein Abo.");
  const { name } = await lesen<{ name: string }>(server.from("betriebe").select("name").eq("id", betrieb).single());
  await bezahlseitenSchliessen(betrieb); // Sonst entstehen aus zwei Tabs zwei Abos
  const s = await stripe("POST", "checkout/sessions", {
    mode: "subscription", locale: "de", "adaptive_pricing[enabled]": "false", // Immer in Euro
    expires_at: String(Math.floor(Date.now() / 1000) + 3600), client_reference_id: betrieb,
    "line_items[0][price]": env("STRIPE_PREIS"), "line_items[0][quantity]": "1",
    ...(abo?.stripe_kunde ? { customer: abo.stripe_kunde, "customer_update[address]": "auto", "customer_update[name]": "auto" } : { customer_email: p.email }),
    // Der Name steht auch auf der Rechnung. Wer mehrere Workspaces hat, erkennt so, wofür sie ist.
    "subscription_data[metadata][betrieb_id]": betrieb, "subscription_data[description]": `Workspace „${name}“`,
    billing_address_collection: "required", "tax_id_collection[enabled]": "true", "automatic_tax[enabled]": "true",
    // Nur für Firmen, deshalb Nettopreise. Die USt-IdNr. bleibt freiwillig, viele Selbstständige haben keine.
    "name_collection[business][enabled]": "true", "name_collection[business][optional]": "false",
    "custom_text[submit][message]": "Mit dem Kauf bestätigst du, dass du als Unternehmen oder Selbstständiger mit Sitz in Deutschland handelst. Es gelten unsere [Nutzungsbedingungen](https://www.funnel.de/nutzungsbedingungen).",
    success_url: `${APP_URL}/preise?bezahlt=1&w=${betrieb}`, cancel_url: `${APP_URL}/preise?w=${betrieb}`,
  });
  return s.url;
}

export async function verwalten(betrieb: string): Promise<string> {
  const abo = await lesen<{ stripe_kunde: string | null } | null>(server.from("abos").select("stripe_kunde").eq("betrieb_id", betrieb).maybeSingle());
  if (!abo?.stripe_kunde) throw new Hinweis("Für diesen Workspace gibt es noch kein Abo.");
  return (await stripe("POST", "billing_portal/sessions", { customer: abo.stripe_kunde, locale: "de", return_url: `${APP_URL}/preise?w=${betrieb}` })).url;
}

export async function sofortBeenden(betrieb: string) {
  // Wer in einem anderen Tab noch bezahlt, hätte sonst ein Abo ohne Workspace, das niemand kündigen kann
  if (eingerichtet.stripe()) await bezahlseitenSchliessen(betrieb);
  const abo = await lesen<{ stripe_abo: string | null; status: string } | null>(server.from("abos").select("stripe_abo, status").eq("betrieb_id", betrieb).maybeSingle());
  if (abo?.stripe_abo && !["canceled", "incomplete_expired"].includes(abo.status)) await stripe("DELETE", `subscriptions/${abo.stripe_abo}`);
}

/** Prüft die Unterschrift von Stripe (höchstens 5 Minuten alt) */
export async function echt(roh: string, kopf: string | null): Promise<boolean> {
  const teile = (kopf ?? "").split(",").map((t) => t.split("="));
  const t = teile.find(([k]) => k === "t")?.[1];
  if (!t || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const soll = await hmacHex(env("STRIPE_WEBHOOK_GEHEIMNIS"), `${t}.${roh}`);
  return teile.some(([k, v]) => k === "v1" && gleich(v ?? "", soll));
}

export async function ereignis(e: { type: string; data: { object: Record<string, unknown> } }) {
  const o = e.data.object;
  const abo = e.type === "checkout.session.completed" ? o.subscription as string | null : e.type.startsWith("customer.subscription.") ? o.id as string : null;
  if (!abo) return;
  // Den aktuellen Stand immer bei Stripe holen: Ereignisse können doppelt oder verdreht ankommen.
  const s = await stripe("GET", `subscriptions/${encodeURIComponent(abo)}`);
  const betrieb = s.metadata?.betrieb_id;
  if (!betrieb || !(await lesen<unknown[]>(server.from("betriebe").select("id").eq("id", betrieb))).length) return;
  const vorher = await lesen<{ status: string; stripe_abo: string | null; rueckstand_seit: string | null } | null>(server.from("abos").select("status, stripe_abo, rueckstand_seit").eq("betrieb_id", betrieb).maybeSingle());
  // Ein altes, beendetes Abo darf ein neues nicht überschreiben
  if (vorher?.stripe_abo && vorher.stripe_abo !== s.id && ["active", "trialing", "past_due"].includes(vorher.status) && !["active", "trialing"].includes(s.status)) return;
  const bis = s.items?.data?.[0]?.current_period_end ?? s.current_period_end;
  await lesen(server.from("abos").upsert({
    betrieb_id: betrieb, status: s.status, stripe_kunde: s.customer, stripe_abo: s.id, geaendert_am: new Date().toISOString(),
    rueckstand_seit: s.status === "past_due" ? vorher?.rueckstand_seit ?? new Date().toISOString() : null,
    bezahlt_bis: bis ? new Date(bis * 1000).toISOString() : null, endet_am: s.cancel_at ? new Date(s.cancel_at * 1000).toISOString() : null,
  }));
  if (vorher?.status !== s.status) await protokoll({ betrieb_id: betrieb, quelle: "system", aktion: "abo", text: s.status === "active" ? "Abo läuft, Schreiben ist freigeschaltet" : s.status === "canceled" ? "Abo beendet, Lesen bleibt kostenlos" : `Abo: ${s.status}` });
}

// Übungsserver für die Tests: Meta, Google Ads, Stripe und Resend in klein. Prüft, was wir senden, und merkt sich alles.
// Start: deno run -A supabase/tests/nachbau.ts   (Port 9099)
import { createHmac } from "node:crypto";
export const GEHEIM = "meta-app-geheimnis";

interface Kampagne { id: string; name: string; status: string; daily_budget?: string; adsets: { id: string; daily_budget: string; effective_status: string; end_time?: string }[]; ads: number }
// deno-lint-ignore no-explicit-any
const z: any = { meta: new Map<string, Kampagne>(), zusatz: [] as any[], google: [{ id: "501", name: "Notdienst", status: "PAUSED", mikro: 20_000_000 }], aufrufe: [] as any[], mails: [] as any[], widerrufen: [] as string[], fehlerBei: "", abo: { status: "active" } as any, offeneBezahlseiten: [] as any[], n: 1000, googleRefresh: 0, googleGeprueft: 0, googleGesperrt: false };
z.meta.set("701", { id: "701", name: "Rückenkurs", status: "PAUSED", adsets: [{ id: "801", daily_budget: "800", effective_status: "ACTIVE" }], ads: 1 });
z.meta.set("702", { id: "702", name: "Sommerfest", status: "ACTIVE", adsets: [{ id: "802", daily_budget: "500", effective_status: "ACTIVE" }], ads: 1 });
const j = (d: unknown, status = 200) => Response.json(d as object, { status });
const metaFehler = (code: number, text: string, extra = {}) => j({ error: { message: text, type: "OAuthException", code, ...extra } }, 400);

Deno.serve({ port: 9099, hostname: "0.0.0.0", onListen: () => console.log("Übungsserver auf 9099") }, async (req) => {
  const u = new URL(req.url), roh = req.method === "GET" ? "" : await req.text();
  const typ = req.headers.get("content-type") ?? "";
  // deno-lint-ignore no-explicit-any
  const f: any = typ.includes("json") && roh ? JSON.parse(roh) : Object.fromEntries(new URLSearchParams(roh || u.search));
  const [, dienst, ...rest] = u.pathname.split("/"), pfad = rest.join("/");
  if (dienst === "stand") return j({ ...z, meta: [...z.meta.values()] });
  if (dienst === "meta-dialog") return Response.redirect(`${f.redirect_uri}?${new URLSearchParams({ code: `code-${f.config_id === "cfg-schreiben" ? "schreiben" : "lesen"}-4711`, state: f.state })}`);
  if (dienst === "stellen") { Object.assign(z, f); if (f.budget701) z.meta.get("701")!.adsets[0].daily_budget = f.budget701; return j({}); }
  if (dienst === "seitenbild") return new Response(Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0)), { headers: { "content-type": "image/png" } });
  z.aufrufe.push({ dienst, methode: req.method, pfad, f: { ...f, bytes: f.bytes?.length } });

  if (dienst === "meta") {
    const p = pfad.replace(/^v27\.0\//, "");
    if (!pfad.startsWith("v27.0/")) return metaFehler(2635, "Version");
    if (p === "oauth/access_token") {
      if (f.client_secret !== GEHEIM) return metaFehler(1, "secret");
      if (f.grant_type === "fb_exchange_token") return j({ access_token: f.fb_exchange_token.replace("kurz", "lang"), expires_in: 5184000 });
      if (!f.redirect_uri?.endsWith("/verbunden/meta")) return metaFehler(191, "redirect");
      return f.code?.startsWith("code-") ? j({ access_token: f.code.replace("code-", "kurz-") }) : metaFehler(100, "code");
    }
    if (p === "debug_token") {
      const voll = f.input_token.includes("schreiben");
      return j({ data: { app_id: "app1", is_valid: true, user_id: f.input_token.split("-")[2] ?? "4711", expires_at: Math.floor(Date.now() / 1000) + 5184000, scopes: voll ? ["ads_read", "ads_management", "pages_show_list", "pages_read_engagement", "pages_manage_ads"] : ["ads_read"] } });
    }
    if (f.access_token?.includes("tot")) return metaFehler(190, "abgelaufen", { error_subcode: 463 });
    if (f.appsecret_proof !== createHmac("sha256", GEHEIM).update(f.access_token ?? "").digest("hex")) return metaFehler(100, "appsecret_proof");
    if (z.fehlerBei && p.endsWith(z.fehlerBei) && req.method === "POST") return metaFehler(100, "x", { error_user_title: "Bild zu klein", error_user_msg: "Nimm ein größeres Bild." });
    const schreibt = f.access_token.includes("schreiben");
    if (req.method !== "GET" && !schreibt && p !== "me/permissions") return metaFehler(200, "Recht fehlt");
    if (p === "me/adaccounts") return j({ data: [{ account_id: "111", name: "Pfotenglück", account_status: 1, currency: "EUR" }, { account_id: "112", name: "Zweitkonto", account_status: 1, currency: "EUR" }].slice(0, f.access_token.includes("eins") ? 1 : 2) });
    if (p.endsWith("/promote_pages")) return schreibt ? j({ data: z.ohneSeiten === "alle" ? [] : [{ id: "900", name: "Hundeschule Pfotenglück" }, { id: "901", name: "Nur lesen" }] }) : metaFehler(200, "Seiten");
    if (p === "me/accounts" && z.ohneSeiten) return j({ data: [] });
    if (p === "me/accounts") return schreibt ? j({ data: [{ id: "900", name: "Hundeschule Pfotenglück", access_token: "SEITEN-TOKEN-GEHEIM", tasks: ["ADVERTISE"] }, { id: "901", name: "Nur lesen", tasks: ["ANALYZE"] }] }) : metaFehler(200, "Seiten");
    if (p === "900" && req.method === "GET") return schreibt ? j({ id: "900", name: "Hundeschule Pfotenglück", followers_count: 1240, picture: { data: { url: "http://host.docker.internal:9099/seitenbild" } } }) : metaFehler(10, "pages_read_engagement");
    if (p === "me/permissions" && req.method === "DELETE") { z.widerrufen.push("meta"); return j({ success: true }); }
    if (p === "search") return j({ data: [{ key: "1", name: "Hamburg", region: "Pennsylvania", country_code: "US" }, { key: "2418779", name: "Hamburg", region: "Hamburg", country_code: "DE" }] });
    if (p.endsWith("/insights")) {
      const t = JSON.parse(f.time_range);
      const neu = Date.parse(t.until) > Date.now() - 6 * 86400e3;
      const zeile = { spend: neu ? "70.00" : "60.00", impressions: "5200", inline_link_clicks: "140", actions: [{ action_type: "lead", value: neu ? "5" : "3" }, { action_type: "onsite_conversion.lead_grouped", value: "2" }, ...(neu ? ["omni_purchase", "purchase", "offsite_conversion.fb_pixel_purchase"].map((action_type) => ({ action_type, value: "2" })) : [])] };
      return j({ data: [f.level === "account" ? { account_id: "111", account_name: "Pfotenglück", ...zeile } : { campaign_id: "702", campaign_name: "Sommerfest", ad_id: "1", ad_name: "A", ...zeile }] });
    }
    if (p.endsWith("/campaigns") && req.method === "GET") return j({ data: [...z.meta.values(), ...(z.zusatz ?? [])].map((c) => ({ ...c, effective_status: c.status, adsets: { data: c.adsets } })) });
    const id = String(++z.n);
    if (p.endsWith("/adimages")) return Number(f.bytes?.length) > 100 ? j({ images: { bytes: { hash: "h" + id } } }) : metaFehler(100, "Bild");
    if (p.endsWith("/campaigns")) {
      if (f.status !== "PAUSED" || f.special_ad_categories !== "[]" || f.is_adset_budget_sharing_enabled !== "false" || !req.headers.get("x-client-idempotent-key")) return metaFehler(100, "Kampagne");
      z.meta.set(id, { id, name: f.name, status: "PAUSED", adsets: [], ads: 0 });
      return j({ id });
    }
    if (p.endsWith("/adsets")) {
      const t = JSON.parse(f.targeting);
      if (!f.dsa_payor || !f.dsa_beneficiary || !f.end_time || !/^\d+$/.test(f.daily_budget) || t.targeting_automation?.advantage_audience === undefined || t.geo_locations.cities[0].distance_unit !== (t.geo_locations.cities[0].radius ? "kilometer" : undefined)) return metaFehler(100, "Anzeigengruppe");
      z.meta.get(f.campaign_id)!.adsets.push({ id, daily_budget: f.daily_budget, effective_status: "ACTIVE", end_time: f.end_time });
      return j({ id });
    }
    if (p.endsWith("/adcreatives")) { const o = JSON.parse(f.object_story_spec); return o.page_id === "900" && o.link_data.image_hash && o.link_data.call_to_action.type ? j({ id }) : metaFehler(100, "Creative"); }
    if (p.endsWith("/ads")) { [...z.meta.values()].find((c) => c.adsets.some((a) => a.id === f.adset_id))!.ads++; return j({ id }); }
    const c = z.meta.get(p), g = [...z.meta.values()].flatMap((x) => x.adsets).find((a) => a.id === p);
    if (c && req.method === "GET") return j({ id: c.id, adsets: { data: c.adsets } });
    if (c && req.method === "DELETE") { z.meta.delete(p); return j({ success: true }); }
    if (c) { if (f.status) c.status = f.status; return j({ success: true }); }
    if (g) { g.daily_budget = f.daily_budget; return j({ success: true }); }
    return metaFehler(100, "unbekannt " + p);
  }

  if (dienst === "google-token") {
    if (pfad === "revoke") { z.widerrufen.push("google"); return new Response(null, { status: 200 }); }
    if (f.client_secret !== "google-geheim") return j({ error: "invalid_client" }, 401);
    if (f.grant_type === "refresh_token") { z.googleRefresh++; return j({ access_token: "g-frisch", expires_in: 3600 }); }
    return f.code_verifier?.length > 40 ? j({ access_token: "g-alt", refresh_token: "r1", expires_in: 1, scope: "https://www.googleapis.com/auth/adwords" }) : j({ error: "invalid_request" }, 400);
  }
  if (dienst === "google") {
    const p = pfad.replace(/^v26\//, "");
    if (!/^Bearer g-(alt|frisch)$/.test(req.headers.get("authorization") ?? "")) return j({ error: { code: 401 } }, 401);
    if (p === "customers:listAccessibleCustomers") return j({ resourceNames: ["customers/222", "customers/333"] });
    const nein = (art: string, code: string) => j({ error: { code: 403, details: [{ errors: [{ errorCode: { [art]: code }, message: code }] }] } }, 403);
    if (z.googleGesperrt) return nein("authorizationError", "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION");
    if (p.endsWith("googleAds:search")) {
      const q: string = f.query, c = p.split("/")[1];
      if (q.includes("FROM customer_client")) return j({ results: [{ customerClient: { id: "444", descriptiveName: "Unterkonto", manager: false, currencyCode: "EUR" } }] });
      if (q.includes("conversion_action_category")) return j({ results: [["SUBMIT_LEAD_FORM", 3], ["PHONE_CALL_LEAD", 1], ["PURCHASE", 2]].map(([a, n]) => ({ campaign: { id: "501", name: "Notdienst" }, customer: { id: c }, segments: { conversionActionCategory: a }, metrics: { conversions: n } })) });
      if (q.includes("metrics.")) return j({ results: [{ campaign: { id: "501", name: "Notdienst" }, customer: { id: c }, metrics: { costMicros: "35000000", impressions: "900", clicks: "30" } }] });
      if (q.includes("campaign_budget.resource_name")) return j({ results: [{ campaign: { id: "501" }, campaignBudget: { resourceName: `customers/${c}/campaignBudgets/5`, explicitlyShared: false } }] });
      if (q.includes("FROM campaign")) return j({ results: z.google.map((k) => ({ campaign: { id: k.id, name: k.name, status: k.status, primaryStatus: "ELIGIBLE" }, campaignBudget: { amountMicros: String(k.mikro) } })) });
      return j({ results: [{ customer: { id: c, descriptiveName: c === "333" ? "Agentur" : "Malerbetrieb", manager: c === "333", status: "ENABLED", currencyCode: "EUR" } }] });
    }
    if (p.endsWith("campaigns:mutate")) { z.google.find((k) => f.operations[0].update.resourceName.endsWith("/" + k.id))!.status = f.operations[0].update.status; return j({ results: [{}] }); }
    if (p.endsWith("campaignBudgets:mutate")) { z.google[0].mikro = Number(f.operations[0].update.amountMicros); return j({ results: [{}] }); }
    if (p.endsWith("googleAds:mutate") && JSON.stringify(f).includes("Wunderheilung")) return nein("policyFindingError", "POLICY_FINDING");
    if (p.endsWith("googleAds:mutate") && f.validateOnly) { z.googleGeprueft++; return j({}); }
    if (p.endsWith("googleAds:mutate")) { const c = f.mutateOperations[1].campaignOperation.create; z.google.push({ id: "555", name: c.name, status: c.status, mikro: Number(f.mutateOperations[0].campaignBudgetOperation.create.amountMicros) }); return j({ mutateOperationResponses: [{}, { campaignResult: { resourceName: "customers/222/campaigns/555" } }] }); }
  }

  if (dienst === "stripe") {
    if (req.headers.get("authorization") !== "Bearer sk_test") return j({ error: { type: "auth" } }, 401);
    const p = pfad.replace(/^v1\//, "");
    if (p === "checkout/sessions" && req.method === "GET") return j({ data: z.offeneBezahlseiten });
    if (/^checkout\/sessions\/[^/]+\/expire$/.test(p)) return j({ id: p.split("/")[2], status: "expired" });
    if (p === "checkout/sessions") return j({ url: "https://checkout.stripe.test/" + f.client_reference_id });
    if (p === "billing_portal/sessions") return j({ url: "https://billing.stripe.test/" + f.customer });
    if (p.startsWith("subscriptions/")) { if (req.method === "DELETE") z.abo.status = "canceled"; return j({ id: p.split("/")[1], customer: "cus_" + z.abo.betrieb_id, status: z.abo.status, metadata: { betrieb_id: z.abo.betrieb_id }, items: { data: [{ current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 }] } }); }
  }
  if (dienst === "resend") { z.mails.push(f); return j({ id: "m1" }); }
  return j({ fehler: "unbekannt", pfad: u.pathname }, 404);
});

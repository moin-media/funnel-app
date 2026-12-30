// Google Ads API v26 (REST). Der Zugriff hängt am Google-Cloud-Projekt der OAuth-Client-ID, ein Developer Token
// gibt es seit September 2026 nicht mehr. Google kennt keinen reinen Lese-Zugriff: die Sperre sitzt bei uns.
//
// WICHTIG: Seit dem 31.08.2026 verbietet Google MCP-Server und ähnliche Dienste, die Google Ads für andere Firmen durchreichen.
// Ausnahme ist eine eigene Prüfung ("Developer Secondary Interface Review", support.google.com/adspolicy/answer/6169371).
// Eigene Konten sind erlaubt. Deshalb ist Google nur für die Adressen in GOOGLE_NUR_FUER offen, siehe verfuegbar() in arbeit.ts.
import { Hinweis } from "./antwort.ts";
import type { Konto, Zugang } from "./db.ts";
import { env } from "./umgebung.ts";
import { abdruck } from "./krypto.ts";
import { type Auftrag, type Ebene, type GoogleEntwurf, holen, type Kampagne, type Netz, NeuVerbinden, type Zeile } from "./netz.ts";

const API = () => env("GOOGLE_ADS_API", "https://googleads.googleapis.com") + "/v26";
const TOKEN = () => env("GOOGLE_TOKEN_API", "https://oauth2.googleapis.com");
const DIALOG = () => env("GOOGLE_DIALOG", "https://accounts.google.com/o/oauth2/v2/auth");
const MIKRO = 10_000; // 1 Cent = 10.000 micros

async function token(felder: Record<string, string>) {
  const r = await holen(`${TOKEN()}/token`, {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env("GOOGLE_CLIENT_ID"), client_secret: env("GOOGLE_CLIENT_GEHEIMNIS"), ...felder }),
  });
  const d = await r.json();
  if (d.error === "invalid_grant") throw new NeuVerbinden("Google Ads");
  if (!r.ok || !d.access_token) throw new Error(`Google-Anmeldung: ${r.status} ${d.error ?? ""}`);
  return d as { access_token: string; refresh_token?: string; expires_in: number; scope?: string };
}

const TEXTE: Record<string, string> = {
  NOT_ADS_USER: "Zu diesem Google-Konto gehört kein Google-Ads-Konto. Lege zuerst eins auf ads.google.com an.",
  CUSTOMER_NOT_ENABLED: "Dieses Google-Ads-Konto ist noch nicht aktiv oder wurde geschlossen.",
  USER_PERMISSION_DENIED: "Dein Google-Konto hat auf dieses Werbekonto keinen Zugriff.",
  CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION: "Google hat funnel für echte Konten noch nicht freigeschaltet.",
  TWO_STEP_VERIFICATION_NOT_ENROLLED: "Google verlangt für dein Konto die Bestätigung in zwei Schritten. Schalte sie in deinem Google-Konto ein und verbinde dich dann neu.",
  BUDGET_BELOW_PER_DAY_MINIMUM: "Das Tagesbudget ist für Google zu niedrig.",
  POLICY_FINDING: "Google lehnt einen Text wegen seiner Werberichtlinien ab. Bitte neutraler formulieren.",
  DUPLICATE_CAMPAIGN_NAME: "Eine Kampagne mit diesem Namen gibt es schon.",
};

// deno-lint-ignore no-explicit-any
async function ads(z: Zugang, k: { externe_id?: string; verwaltung_id?: string | null }, pfad: string, body?: unknown): Promise<any> {
  const r = await holen(`${API()}/${pfad}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${z.access}`, "content-type": "application/json", ...(k.verwaltung_id ? { "login-customer-id": k.verwaltung_id } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }, !body || pfad.endsWith(":search"));
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  if (r.status === 401) throw new NeuVerbinden("Google Ads");
  // deno-lint-ignore no-explicit-any
  const fehler = (d.error?.details ?? []).flatMap((x: any) => x.errors ?? []);
  const codes: string[] = fehler.flatMap((f: { errorCode?: Record<string, string> }) => Object.values(f.errorCode ?? {}));
  if (codes.includes("OAUTH_TOKEN_REVOKED")) throw new NeuVerbinden("Google Ads");
  const bekannt = codes.find((c) => TEXTE[c]);
  if (bekannt) throw new Hinweis(TEXTE[bekannt]);
  if (r.status === 429) throw new Hinweis("Google hat gerade zu viele Anfragen von uns. Bitte in ein paar Minuten noch einmal.", 429);
  if (fehler[0]?.message && r.status === 400) throw new Hinweis(`Google meldet: ${String(fehler[0].message).slice(0, 300)}`);
  throw new Error(`Google Ads ${r.status}: ${codes.join(",") || d.error?.message || ""}`);
}

// deno-lint-ignore no-explicit-any
async function suchen(k: { externe_id: string; verwaltung_id?: string | null }, z: Zugang, query: string): Promise<any[]> {
  const alle = [];
  let pageToken: string | undefined;
  do {
    const d = await ads(z, k, `customers/${k.externe_id}/googleAds:search`, { query, ...(pageToken ? { pageToken } : {}) });
    alle.push(...(d.results ?? []));
    pageToken = d.nextPageToken || undefined;
  } while (pageToken && alle.length < 20_000);
  return alle;
}

const nummer = (s: string) => {
  if (!/^\d{1,20}$/.test(s)) throw new Hinweis("Diese Kampagne gibt es nicht.");
  return s;
};

/** Arten von Conversions, die ein Kauf sind. Alles andere zählt als Anfrage. */
const KAUF = new Set(["PURCHASE", "STORE_SALE"]);

export const google: Netz = {
  name: "Google Ads",

  async anmeldeUrl({ zustand, pruefwort, rueckruf }) {
    return `${DIALOG()}?${new URLSearchParams({
      client_id: env("GOOGLE_CLIENT_ID"), redirect_uri: rueckruf, response_type: "code",
      scope: "https://www.googleapis.com/auth/adwords", access_type: "offline", prompt: "consent", state: zustand,
      code_challenge: await abdruck(pruefwort), code_challenge_method: "S256",
    })}`;
  },

  async einloesen({ code, pruefwort, rueckruf }) {
    const t = await token({ grant_type: "authorization_code", code, code_verifier: pruefwort, redirect_uri: rueckruf });
    if (!t.refresh_token || !(t.scope ?? "").includes("adwords")) throw new Hinweis("Bitte setze bei Google das Häkchen für Google Ads und versuche es noch einmal.");
    // Google liefert mit diesem Scope keine Nutzerkennung. Eine Verbindung je Betrieb genügt: neu verbinden ersetzt die alte.
    return { externe_id: "google-ads", name: "Google Ads", schreiben: true, zugang: { access: t.access_token, refresh: t.refresh_token, bis: Date.now() + t.expires_in * 1000 } };
  },

  async auffrischen(z) {
    if (z.bis && z.bis > Date.now() + 120_000) return z;
    const t = await token({ grant_type: "refresh_token", refresh_token: z.refresh! });
    return { ...z, access: t.access_token, bis: Date.now() + t.expires_in * 1000 };
  },

  async widerrufen(z) {
    const r = await holen(`${TOKEN()}/revoke`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: z.refresh ?? z.access }) });
    await r.body?.cancel();
  },

  async konten(z) {
    const d = await ads(z, {}, "customers:listAccessibleCustomers");
    const gefunden = new Map<string, { externe_id: string; name: string; waehrung: string; verwaltung_id?: string }>();
    let grund: Hinweis | undefined;
    for (const rn of (d.resourceNames ?? []).slice(0, 30) as string[]) {
      const id = rn.split("/")[1];
      try {
        const [c] = await suchen({ externe_id: id }, z, "SELECT customer.id, customer.descriptive_name, customer.manager, customer.status, customer.currency_code FROM customer");
        if (c?.customer.status !== "ENABLED") continue;
        if (!c.customer.manager) {
          gefunden.set(id, { externe_id: id, name: c.customer.descriptiveName || `Konto ${id}`, waehrung: c.customer.currencyCode });
          continue;
        }
        const unter = await suchen({ externe_id: id, verwaltung_id: id }, z,
          "SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.currency_code FROM customer_client WHERE customer_client.level <= 1 AND customer_client.status = 'ENABLED'");
        for (const { customerClient: u } of unter) {
          if (!u.manager && !gefunden.has(u.id)) gefunden.set(u.id, { externe_id: u.id, name: u.descriptiveName || `Konto ${u.id}`, waehrung: u.currencyCode, verwaltung_id: id });
        }
      } catch (f) {
        if (f instanceof NeuVerbinden) throw f; // einzelne gesperrte Konten überspringen
        if (f instanceof Hinweis) grund ??= f;
      }
    }
    // Kein einziges Konto lesbar? Dann den Grund von Google nennen statt "nichts gefunden".
    if (!gefunden.size && grund) throw grund;
    return { konten: [...gefunden.values()], seiten: [] };
  },

  async bericht(k, z, ebene, zeit) {
    const quelle: Record<Ebene, [string, string]> = {
      konto: ["customer", "customer.id, customer.descriptive_name"],
      kampagne: ["campaign", "campaign.id, campaign.name"],
      anzeige: ["ad_group_ad", "ad_group_ad.ad.id, ad_group.name, campaign.name"],
    };
    const [von, felder] = quelle[ebene];
    const wann = `segments.date BETWEEN '${zeit.von}' AND '${zeit.bis}'`;
    // Kosten lassen sich nicht nach Art der Conversion aufteilen, deshalb zwei Abfragen
    const [zeilen, arten] = await Promise.all([
      suchen(k, z, `SELECT ${felder}, metrics.cost_micros, metrics.impressions, metrics.clicks FROM ${von} WHERE ${wann}`),
      suchen(k, z, `SELECT ${felder}, segments.conversion_action_category, metrics.conversions FROM ${von} WHERE ${wann} AND metrics.conversions > 0`),
    ]);
    // deno-lint-ignore no-explicit-any
    const nr = (r: any) => String(r.adGroupAd?.ad?.id ?? r.campaign?.id ?? r.customer?.id ?? k.externe_id);
    const gezaehlt = (id: string, kauf: boolean) => Math.round(arten.reduce((s, r) => nr(r) === id && KAUF.has(r.segments?.conversionActionCategory) === kauf ? s + Number(r.metrics?.conversions ?? 0) : s, 0) * 100) / 100;
    return zeilen.map((r): Zeile => ({
      id: nr(r),
      name: ebene === "konto" ? k.name : ebene === "kampagne" ? r.campaign.name : `${r.campaign?.name ?? ""}, Anzeige ${r.adGroupAd?.ad?.id}`,
      ausgaben_cent: Math.round(Number(r.metrics?.costMicros ?? 0) / MIKRO), gezeigt: Number(r.metrics?.impressions ?? 0),
      klicks: Number(r.metrics?.clicks ?? 0), anfragen: gezaehlt(nr(r), false), kaeufe: gezaehlt(nr(r), true),
    })).filter((r) => r.gezeigt || r.ausgaben_cent).sort((a, b) => b.ausgaben_cent - a.ausgaben_cent);
  },

  async kampagnen(k, z) {
    const zeilen = await suchen(k, z, "SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.end_date_time, campaign_budget.amount_micros FROM campaign WHERE campaign.status != 'REMOVED' ORDER BY campaign.id DESC");
    return zeilen.map((r): Kampagne => ({
      id: String(r.campaign.id), name: r.campaign.name,
      status: r.campaign.status === "PAUSED" ? "pausiert" : r.campaign.primaryStatus === "ENDED" ? "beendet" : r.campaign.primaryStatus === "PENDING" ? "in_pruefung" : r.campaign.primaryStatus === "NOT_ELIGIBLE" ? "problem" : "laeuft",
      tagesbudget_cent: r.campaignBudget?.amountMicros ? Math.round(Number(r.campaignBudget.amountMicros) / MIKRO) : null,
      pro_tag_cent: r.campaignBudget?.amountMicros ? Math.round(Number(r.campaignBudget.amountMicros) / MIKRO) : null,
      ende: r.campaign.endDateTime && !r.campaign.endDateTime.startsWith("2037") ? r.campaign.endDateTime.slice(0, 10) : null,
    }));
  },

  async starten(k, z, id) {
    await ads(z, k, `customers/${k.externe_id}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${k.externe_id}/campaigns/${nummer(id)}`, status: "ENABLED" }, updateMask: "status" }] });
  },
  async pausieren(k, z, id) {
    await ads(z, k, `customers/${k.externe_id}/campaigns:mutate`, { operations: [{ update: { resourceName: `customers/${k.externe_id}/campaigns/${nummer(id)}`, status: "PAUSED" }, updateMask: "status" }] });
  },
  async budget(k, z, id, cent) {
    const [r] = await suchen(k, z, `SELECT campaign.id, campaign_budget.resource_name, campaign_budget.explicitly_shared FROM campaign WHERE campaign.id = ${nummer(id)}`);
    if (!r) throw new Hinweis("Diese Kampagne gibt es nicht.");
    if (r.campaignBudget.explicitlyShared) throw new Hinweis("Dieses Budget teilen sich mehrere Kampagnen. Bitte ändere es direkt in Google Ads.");
    await ads(z, k, `customers/${k.externe_id}/campaignBudgets:mutate`, { operations: [{ update: { resourceName: r.campaignBudget.resourceName, amountMicros: String(cent * MIKRO) }, updateMask: "amount_micros" }] });
  },
};

/** Legt Budget, Kampagne, Umkreis, Suchbegriffe und Anzeige in einem Zug an (ganz oder gar nicht) und schaltet sie ein. */
export async function googleAnlegen(k: Konto, z: Zugang, a: Auftrag, e: GoogleEntwurf, nurPruefen = false): Promise<string> {
  const c = `customers/${k.externe_id}`;
  const stempel = new Date().toISOString().slice(0, 16).replace("T", " ");
  const name = `${a.titel} (funnel ${stempel})`;
  const d = await ads(z, k, `${c}/googleAds:mutate`, {
    ...(nurPruefen ? { validateOnly: true } : {}),
    mutateOperations: [
      { campaignBudgetOperation: { create: { resourceName: `${c}/campaignBudgets/-1`, name, deliveryMethod: "STANDARD", amountMicros: String(a.tagesbudget_cent * MIKRO), explicitlyShared: false } } },
      {
        campaignOperation: {
          create: {
            resourceName: `${c}/campaigns/-2`, name, status: "ENABLED", advertisingChannelType: "SEARCH", campaignBudget: `${c}/campaignBudgets/-1`,
            targetSpend: { cpcBidCeilingMicros: String(e.hoechstgebot_cent * MIKRO) },
            containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
            networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false },
            geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE", negativeGeoTargetType: "PRESENCE" },
            endDateTime: `${a.ende} 23:59:59`,
          },
        },
      },
      { campaignCriterionOperation: { create: { campaign: `${c}/campaigns/-2`, proximity: { address: { cityName: e.ort.name, countryCode: "DE" }, radius: e.ort.umkreis_km, radiusUnits: "KILOMETERS" } } } },
      { adGroupOperation: { create: { resourceName: `${c}/adGroups/-3`, campaign: `${c}/campaigns/-2`, name: "Anzeigengruppe 1", type: "SEARCH_STANDARD", status: "ENABLED" } } },
      ...e.suchbegriffe.map((text) => ({ adGroupCriterionOperation: { create: { adGroup: `${c}/adGroups/-3`, status: "ENABLED", keyword: { text, matchType: "PHRASE" } } } })),
      {
        adGroupAdOperation: {
          create: {
            adGroup: `${c}/adGroups/-3`, status: "ENABLED",
            ad: { finalUrls: [e.ziel_url], responsiveSearchAd: { headlines: e.titel.map((text) => ({ text })), descriptions: e.beschreibungen.map((text) => ({ text })) } },
          },
        },
      },
    ],
  });
  if (nurPruefen) return "";
  // deno-lint-ignore no-explicit-any
  const rn = (d.mutateOperationResponses ?? []).map((x: any) => x.campaignResult?.resourceName).find(Boolean);
  if (!rn) throw new Error("Google Ads: keine Kampagne zurückbekommen");
  return rn.split("/").pop()!;
}

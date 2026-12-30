// Meta Marketing API v27.0 (Facebook und Instagram). Anmeldung über "Facebook Login for Business":
// META_CONFIG_LESEN fragt nur ads_read an, META_CONFIG_SCHREIBEN zusätzlich ads_management und die Seiten-Rechte.
import { Hinweis, melden } from "./antwort.ts";
import type { Konto, Zugang } from "./db.ts";
import { env } from "./umgebung.ts";
import { gleich, hmacB64Url, hmacHex, vonB64Url, zuB64 } from "./krypto.ts";
import { type Auftrag, type GefundeneSeite, holen, type Kampagne, type MetaEntwurf, type Netz, NeuVerbinden, type Zeile } from "./netz.ts";

const V = "v27.0";
const API = () => `${env("META_GRAPH", "https://graph.facebook.com")}/${V}`;
const RECHTE = { lesen: ["ads_read"], schreiben: ["ads_read", "ads_management", "pages_show_list", "pages_read_engagement", "pages_manage_ads"] };
export const KNOEPFE = { mehr_dazu: "LEARN_MORE", kontakt: "CONTACT_US", angebot_einholen: "GET_QUOTE", jetzt_buchen: "BOOK_NOW", registrieren: "SIGN_UP", bewerben: "APPLY_NOW" } as const;

// deno-lint-ignore no-explicit-any
async function graph(methode: "GET" | "POST" | "DELETE", pfad: string, z: Zugang | null, felder: Record<string, unknown> = {}, einmalig?: string): Promise<any> {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(felder)) if (v !== undefined) p.set(k, typeof v === "string" ? v : JSON.stringify(v));
  if (z) {
    p.set("access_token", z.access);
    p.set("appsecret_proof", await hmacHex(env("META_APP_GEHEIMNIS"), z.access));
  }
  const post = methode === "POST";
  const r = await holen(`${API()}/${pfad}${post ? "" : `?${p}`}`, {
    method: methode, headers: { "user-agent": "funnel/1.0", ...(post ? { "content-type": "application/x-www-form-urlencoded" } : {}), ...(einmalig ? { "X-Client-Idempotent-Key": einmalig } : {}) },
    body: post ? p : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (r.ok && !d.error) return d;
  const f = d.error ?? {};
  if (f.code === 190) throw new NeuVerbinden("Meta");
  if (f.code === 10 || (f.code >= 200 && f.code <= 299)) throw new Hinweis("Für diesen Schritt fehlt eine Berechtigung bei Meta. Verbinde Meta in funnel noch einmal und lass alle Häkchen gesetzt.", 403);
  if ([4, 17, 613, 80000, 80003, 80004, 80014].includes(f.code)) throw new Hinweis("Meta bremst gerade, weil in kurzer Zeit viel geändert oder abgefragt wurde. Bitte in ein paar Minuten noch einmal.", 429);
  if (f.error_user_msg) throw new Hinweis(`Meta meldet: ${[f.error_user_title, f.error_user_msg].filter(Boolean).join(". ").slice(0, 400)}`);
  throw new Error(`Meta ${r.status} ${f.code ?? ""}/${f.error_subcode ?? ""}: ${f.message ?? ""}`);
}

// deno-lint-ignore no-explicit-any
async function alle(pfad: string, z: Zugang, felder: Record<string, unknown>, hoechstens = 1000): Promise<any[]> {
  const liste = [];
  let after: string | undefined;
  do {
    const d = await graph("GET", pfad, z, { ...felder, after });
    liste.push(...(d.data ?? []));
    after = d.paging?.next ? d.paging.cursors?.after : undefined;
  } while (after && liste.length < hoechstens);
  return liste;
}

const nummer = (s: string) => {
  if (!/^\d{1,30}$/.test(s)) throw new Hinweis("Diese Kampagne gibt es nicht.");
  return s;
};
const cent = (s: unknown) => Math.round(Number(s ?? 0) * 100);
/** Ende des Tages in Deutschland, mit richtiger Zeitverschiebung (Sommer/Winter) */
export function tagesende(tag: string): string {
  const versatz = new Intl.DateTimeFormat("en", { timeZone: "Europe/Berlin", timeZoneName: "longOffset" }).formatToParts(new Date(`${tag}T22:00:00Z`)).find((t) => t.type === "timeZoneName")!.value.replace("GMT", "") || "+00:00";
  return `${tag}T23:59:59${versatz.replace(":", "")}`;
}

interface Budget { daily_budget?: string; lifetime_budget?: string; start_time?: string; end_time?: string; effective_status: string }
/** Meta schreibt Zeitzonen ohne Doppelpunkt (+0100) */
const zeitpunkt = (t: string) => Date.parse(t.replace(/([+-]\d\d)(\d\d)$/, "$1:$2"));

/** Leere Liste statt Fehler, der Grund steht im Log. Nur eine abgelaufene Anmeldung bricht ab. */
// deno-lint-ignore no-explicit-any
const oderLeer = (wo: string) => (f: unknown): any[] => { if (f instanceof NeuVerbinden) throw f; melden(wo, f); return []; };
const meineSeiten = (z: Zugang) => alle("me/accounts", z, { fields: "id,name,tasks", limit: "100" }).catch(oderLeer("meta/seiten"));
// deno-lint-ignore no-explicit-any
const darfWerben = (s: any) => !s.tasks || s.tasks.includes("ADVERTISE");
// deno-lint-ignore no-explicit-any
const alsSeite = (s: any): GefundeneSeite => ({ externe_id: s.id, name: s.name });

export const meta: Netz = {
  name: "Meta",

  // deno-lint-ignore require-await
  async anmeldeUrl({ zustand, schreiben, rueckruf }) {
    const config = Deno.env.get(schreiben ? "META_CONFIG_SCHREIBEN" : "META_CONFIG_LESEN");
    return `${env("META_DIALOG", "https://www.facebook.com")}/${V}/dialog/oauth?${new URLSearchParams({
      client_id: env("META_APP_ID"), redirect_uri: rueckruf, state: zustand, response_type: "code",
      ...(config ? { config_id: config } : { scope: RECHTE[schreiben ? "schreiben" : "lesen"].join(",") }),
    })}`;
  },

  async einloesen({ code, rueckruf }) {
    const app = { client_id: env("META_APP_ID"), client_secret: env("META_APP_GEHEIMNIS") };
    const kurz = await graph("GET", "oauth/access_token", null, { ...app, redirect_uri: rueckruf, code });
    const lang = await graph("GET", "oauth/access_token", null, { ...app, grant_type: "fb_exchange_token", fb_exchange_token: kurz.access_token });
    const { data: i } = await graph("GET", "debug_token", null, { input_token: lang.access_token, access_token: `${app.client_id}|${app.client_secret}` });
    if (!i?.is_valid || String(i.app_id) !== app.client_id) throw new Hinweis("Meta hat die Anmeldung nicht bestätigt. Bitte noch einmal versuchen.");
    const rechte: string[] = i.scopes ?? [];
    if (!rechte.includes("ads_read") && !rechte.includes("ads_management")) throw new Hinweis("Meta hat uns keinen Zugriff auf deine Werbekonten gegeben. Bitte noch einmal versuchen und alle Häkchen gesetzt lassen.");
    const bis = i.expires_at ? i.expires_at * 1000 : undefined;
    return {
      externe_id: String(i.user_id), name: "Meta", schreiben: RECHTE.schreiben.every((r) => r === "ads_read" || rechte.includes(r)),
      zugang: { access: lang.access_token, bis }, laeuft_ab: bis ? new Date(bis).toISOString() : undefined,
    };
  },

  // Meta kennt kein Auffrischen: nach rund 60 Tagen meldet sich die Person neu an. Die App erinnert vorher daran.
  // deno-lint-ignore require-await
  async auffrischen(z) {
    if (z.bis && z.bis < Date.now()) throw new NeuVerbinden("Meta");
    return z;
  },

  async widerrufen(z) {
    await graph("DELETE", "me/permissions", z);
  },

  async konten(z) {
    const konten = await alle("me/adaccounts", z, { fields: "account_id,name,account_status,currency", limit: "100" });
    // Ohne Schreibrechte gibt Meta keine Seiten heraus, das ist in Ordnung
    const seiten = await meineSeiten(z);
    return {
      konten: konten.filter((k) => k.account_status !== 101).map((k) => ({ externe_id: `act_${k.account_id}`, name: k.name || `Konto ${k.account_id}`, waehrung: k.currency })),
      seiten: seiten.filter(darfWerben).map(alsSeite),
    };
  },

  // me/accounts lässt Seiten weg, auf die man nur über ein Unternehmensportfolio Zugriff hat. Das Werbekonto kennt sie trotzdem.
  async seiten(k, z) {
    const [eigene, konto] = await Promise.all([meineSeiten(z), alle(`${k.externe_id}/promote_pages`, z, { fields: "id,name", limit: "100" }).catch(oderLeer("meta/promote_pages"))]);
    const bekannt = new Set(eigene.map((s) => s.id));
    const gefunden = [...eigene.filter(darfWerben), ...konto.filter((s) => !bekannt.has(s.id))].map(alsSeite);
    if (!gefunden.length) melden("meta/seiten", `keine Seite: me/accounts ${eigene.length}, promote_pages ${konto.length}`);
    return gefunden;
  },

  async bericht(k, z, ebene, zeit) {
    const [level, id, name] = { konto: ["account", "account_id", "account_name"], kampagne: ["campaign", "campaign_id", "campaign_name"], anzeige: ["ad", "ad_id", "ad_name"] }[ebene];
    const zeilen = await alle(`${k.externe_id}/insights`, z, {
      level, fields: `${id},${name},spend,impressions,inline_link_clicks,actions`, time_range: { since: zeit.von, until: zeit.bis }, use_unified_attribution_setting: "true", limit: "200",
    });
    return zeilen.map((r): Zeile => {
      const a = (t: string) => Number(r.actions?.find((x: { action_type: string }) => x.action_type === t)?.value ?? 0);
      return {
        id: r[id], name: r[name] ?? k.name, ausgaben_cent: cent(r.spend), gezeigt: Number(r.impressions ?? 0), klicks: Number(r.inline_link_clicks ?? 0),
        // "lead" enthält Formulare auf Facebook und auf der eigenen Seite, dazu begonnene Nachrichten
        anfragen: (a("lead") || a("onsite_conversion.lead_grouped") + a("offsite_conversion.fb_pixel_lead")) + a("onsite_conversion.messaging_conversation_started_7d"),
        // Dieselben Käufe stehen bei Meta unter mehreren Namen, deshalb nie zusammenzählen
        kaeufe: a("omni_purchase") || a("purchase") || a("offsite_conversion.fb_pixel_purchase"),
      };
    }).sort((x, y) => y.ausgaben_cent - x.ausgaben_cent);
  },

  async kampagnen(k, z) {
    const zeilen = await alle(`${k.externe_id}/campaigns`, z, { fields: "id,name,effective_status,daily_budget,lifetime_budget,start_time,stop_time,adsets.limit(50){daily_budget,lifetime_budget,start_time,effective_status,end_time}", limit: "50" });
    return zeilen.map((c): Kampagne => {
      const gruppen = (c.adsets?.data ?? []).filter((a: { effective_status: string }) => !["DELETED", "ARCHIVED"].includes(a.effective_status));
      const einzeln = gruppen.reduce((s: number, a: { daily_budget?: string }) => s + Number(a.daily_budget ?? 0), 0);
      const enden: string[] = gruppen.map((a: { end_time?: string }) => a.end_time ?? "");
      const ende = c.stop_time ?? (enden.length && enden.every(Boolean) ? enden.sort().at(-1) : null);
      const proTag = (x: Budget, bis?: string): number | null => {
        if (Number(x.daily_budget ?? 0)) return Number(x.daily_budget);
        const tage = x.start_time && bis ? (zeitpunkt(bis) - zeitpunkt(x.start_time)) / 86_400_000 : 0;
        return Number(x.lifetime_budget ?? 0) && tage > 0 ? Math.ceil(Number(x.lifetime_budget) / Math.max(1, tage)) : null;
      };
      const teile = Number(c.daily_budget ?? 0) || Number(c.lifetime_budget ?? 0) ? [proTag(c, c.stop_time ?? ende ?? undefined)] : gruppen.map((a: Budget) => proTag(a, a.end_time));
      return {
        id: c.id, name: c.name, pro_tag_cent: teile.length && teile.every((x: number | null) => x !== null) ? teile.reduce((s: number, x: number) => s + x, 0) : gruppen.length ? null : 0, tagesbudget_cent: Number(c.daily_budget ?? 0) || einzeln || null, ende: ende ? ende.slice(0, 10) : null,
        status: ende && zeitpunkt(ende) < Date.now() ? "beendet" : ({ ACTIVE: "laeuft", PAUSED: "pausiert", IN_PROCESS: "in_pruefung" } as const)[c.effective_status as "ACTIVE"] ?? "problem",
      };
    });
  },

  async starten(_k, z, id) { await graph("POST", nummer(id), z, { status: "ACTIVE" }); },
  async pausieren(_k, z, id) { await graph("POST", nummer(id), z, { status: "PAUSED" }); },
  async budget(_k, z, id, neu) {
    const c = await graph("GET", nummer(id), z, { fields: "daily_budget,adsets.limit(50){id,daily_budget,effective_status}" });
    if (Number(c.daily_budget ?? 0)) return void await graph("POST", id, z, { daily_budget: String(neu) });
    const gruppen = (c.adsets?.data ?? []).filter((a: { daily_budget?: string; effective_status: string }) => Number(a.daily_budget ?? 0) && !["DELETED", "ARCHIVED"].includes(a.effective_status));
    if (gruppen.length !== 1) throw new Hinweis("Diese Kampagne verteilt ihr Budget auf mehrere Anzeigengruppen. Bitte ändere es direkt im Werbeanzeigenmanager.");
    await graph("POST", nummer(gruppen[0].id), z, { daily_budget: String(neu) });
  },
};

/** Name, Bild und Follower der Facebook-Seite, frisch von Meta. Das Bild kommt als Daten mit, damit der Browser nichts von Facebook laden muss. */
export async function seitenprofil(z: Zugang, id: string): Promise<{ name: string; follower: number | null; bild: string | null }> {
  if (!/^\d{1,30}$/.test(id)) throw new Hinweis("Diese Seite gibt es nicht.");
  const d = await graph("GET", id, z, { fields: "name,followers_count,picture.type(large){url}" });
  return { name: String(d.name ?? ""), follower: typeof d.followers_count === "number" ? d.followers_count : null, bild: await bildHolen(d.picture?.data?.url).catch(() => null) };
}
async function bildHolen(url: unknown): Promise<string | null> {
  if (typeof url !== "string") return null;
  const r = await holen(url), typ = r.headers.get("content-type")?.split(";")[0] ?? "";
  if (!r.ok || !["image/jpeg", "image/png", "image/webp"].includes(typ) || Number(r.headers.get("content-length") ?? 0) > 300_000) { await r.body?.cancel(); return null; }
  const daten = new Uint8Array(await r.arrayBuffer());
  return daten.length <= 300_000 ? `data:${typ};base64,${zuB64(daten)}` : null;
}

export async function ortSuchen(z: Zugang, name: string): Promise<{ name: string; schluessel: string }> {
  const d = await graph("GET", "search", z, { type: "adgeolocation", location_types: ["city"], q: name, limit: "15" });
  // deno-lint-ignore no-explicit-any
  const treffer = (d.data ?? []).filter((o: any) => ["DE", "AT", "CH"].includes(o.country_code));
  // deno-lint-ignore no-explicit-any
  const o = treffer.find((x: any) => x.name.toLowerCase() === name.trim().toLowerCase()) ?? treffer[0];
  if (!o) throw new Hinweis(`Den Ort „${name}“ findet Meta nicht. Nimm bitte die nächste größere Stadt.`);
  return { name: o.region && o.region !== o.name ? `${o.name} (${o.region})` : o.name, schluessel: String(o.key) };
}

// Meta verändert Bilder und Texte sonst von selbst. Freigegeben ist aber genau das, was die Person gesehen hat.
const UNVERAENDERT = Object.fromEntries(["adapt_to_placement", "image_touchups", "image_templates", "image_uncrop", "image_background_gen", "image_animation", "text_optimizations", "product_extensions"]
  .map((f) => [f, { enroll_status: "OPT_OUT", action_metadata: { type: "MANUAL" } }]));

/** Legt alles an, solange die Kampagne pausiert ist, und schaltet sie erst ganz zum Schluss ein. Geht etwas schief, wird aufgeräumt. */
export async function metaAnlegen(k: Konto, z: Zugang, a: Auftrag, e: MetaEntwurf, bild: (id: string, betrieb: string) => Promise<{ daten: Uint8Array; name: string }>): Promise<string> {
  const hashes: string[] = [];
  for (const x of e.anzeigen) {
    const { daten } = await bild(x.bild_id, k.betrieb_id);
    const d = await graph("POST", `${k.externe_id}/adimages`, z, { bytes: zuB64(daten) });
    // deno-lint-ignore no-explicit-any
    const hash = (Object.values(d.images ?? {})[0] as any)?.hash;
    if (!hash) throw new Error("Meta: kein Bild zurückbekommen");
    hashes.push(hash);
  }
  const { id: kampagne } = await graph("POST", `${k.externe_id}/campaigns`, z, {
    name: a.titel, objective: "OUTCOME_TRAFFIC", status: "PAUSED", special_ad_categories: [], buying_type: "AUCTION", is_adset_budget_sharing_enabled: "false",
  }, crypto.randomUUID());
  try {
    const offen = e.alter_ab <= 25 && e.alter_bis >= 65;
    const { id: gruppe } = await graph("POST", `${k.externe_id}/adsets`, z, {
      name: `${e.ort.name}${e.ort.umkreis_km ? ` + ${e.ort.umkreis_km} km` : ""}`, campaign_id: kampagne, status: "ACTIVE", daily_budget: String(a.tagesbudget_cent),
      billing_event: "IMPRESSIONS", optimization_goal: "LANDING_PAGE_VIEWS", bid_strategy: "LOWEST_COST_WITHOUT_CAP", end_time: tagesende(a.ende),
      dsa_payor: e.auftraggeber, dsa_beneficiary: e.auftraggeber,
      targeting: {
        geo_locations: { cities: [{ key: e.ort.schluessel, ...(e.ort.umkreis_km ? { radius: e.ort.umkreis_km, distance_unit: "kilometer" } : {}) }] },
        age_min: e.alter_ab, age_max: e.alter_bis, targeting_automation: { advantage_audience: offen ? 1 : 0 },
      },
    }, crypto.randomUUID());
    for (const [i, x] of e.anzeigen.entries()) {
      const { id: creative } = await graph("POST", `${k.externe_id}/adcreatives`, z, {
        name: `${a.titel}, Anzeige ${i + 1}`,
        object_story_spec: { page_id: e.seite_id, link_data: { image_hash: hashes[i], link: e.ziel_url, message: x.text, name: x.ueberschrift, call_to_action: { type: KNOEPFE[e.knopf as keyof typeof KNOEPFE], value: { link: e.ziel_url } } } },
        degrees_of_freedom_spec: { creative_features_spec: UNVERAENDERT },
      }, crypto.randomUUID());
      await graph("POST", `${k.externe_id}/ads`, z, { name: `Anzeige ${i + 1}: ${x.ueberschrift}`.slice(0, 200), adset_id: gruppe, creative: { creative_id: creative }, status: "ACTIVE" }, crypto.randomUUID());
    }
    await graph("POST", kampagne, z, { status: "ACTIVE" });
    return kampagne;
  } catch (f) {
    await graph("DELETE", kampagne, z).catch(() => graph("POST", kampagne, z, { status: "PAUSED" }).catch(() => null));
    throw f;
  }
}

/** Liest die unterschriebenen Nachrichten von Meta (Datenlöschung, App entfernt) */
export async function unterschrieben(anfrage: string | null): Promise<{ user_id: string } | null> {
  const [sig, inhalt] = (anfrage ?? "").split(".");
  if (!sig || !inhalt || !gleich(sig.replace(/=+$/, ""), await hmacB64Url(env("META_APP_GEHEIMNIS"), inhalt))) return null;
  const d = JSON.parse(new TextDecoder().decode(vonB64Url(inhalt)));
  return d.user_id ? { user_id: String(d.user_id) } : null;
}

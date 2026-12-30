// Der ganze Weg über nginx, echte Anmeldung und die Übungsserver: verbinden, KI anschließen, vorschlagen, freigeben, bezahlen, löschen.
import { createHmac } from "node:crypto";
import { Client } from "npm:@modelcontextprotocol/sdk@1.32.3/client/index.js";
import { StreamableHTTPClientTransport } from "npm:@modelcontextprotocol/sdk@1.32.3/client/streamableHttp.js";
import { admin, APP, betriebVon, gleich, kiAnmelden, type Nutzer, neuerNutzer, URL_, wahr } from "./hilfe.ts";

const NACHBAU = "http://127.0.0.1:9099";
const stand = async () => await (await fetch(`${NACHBAU}/stand`)).json();
const stellen = async (d: unknown) => { await (await fetch(`${NACHBAU}/stellen`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(d) })).text(); };
// deno-lint-ignore no-explicit-any
async function api(n: Nutzer | string | null, weg: string, e: unknown = {}): Promise<{ status: number; d: any }> {
  const token = typeof n === "string" ? n : n?.token;
  const r = await fetch(`${APP}/api/${weg}`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(e) });
  return { status: r.status, d: await r.json() };
}
const neuesUnternehmen = async (name: string) => { const n = await neuerNutzer(name); await api(n, "unternehmer", { ja: true, bedingungen: true }); return n; };
async function mcp(token: string) {
  const c = new Client({ name: "test", version: "1" });
  await c.connect(new StreamableHTTPClientTransport(new URL(`${APP}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const ruf = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await c.callTool({ name, arguments: args }) as { content: { text: string }[]; isError?: boolean };
    return { text: r.content[0].text, fehler: !!r.isError };
  };
  return { c, ruf };
}
async function verbinden(n: Nutzer, betrieb: string, code: string, anbieter = "meta", schreiben = false) {
  const { status, d } = await api(n, "verbinden", { betrieb, anbieter, schreiben });
  gleich(status, 200, "verbinden: " + JSON.stringify(d));
  const u = new URL(d.url);
  return { u, fertig: await api(n, "verbinden/abschliessen", { anbieter, code, zustand: u.searchParams.get("state") }) };
}
async function abo(betrieb: string, status = "active") {
  await stellen({ abo: { status, betrieb_id: betrieb } });
  const roh = JSON.stringify({ type: "checkout.session.completed", data: { object: { subscription: "sub_" + betrieb } } });
  const t = Math.floor(Date.now() / 1000), sig = createHmac("sha256", "whsec_test").update(`${t}.${roh}`).digest("hex");
  const r = await fetch(`${APP}/api/stripe`, { method: "POST", headers: { "stripe-signature": `t=${t},v1=${sig}` }, body: roh });
  gleich(r.status, 200, "Stripe-Ereignis"); await r.text();
}

const [anna, ben] = await Promise.all([neuerNutzer("anna"), neuerNutzer("ben")]);
await Promise.all([anna, ben].map((n) => api(n, "unternehmer", { ja: true, bedingungen: true })));
const [A, B] = await Promise.all([betriebVon(anna), betriebVon(ben)]);
let ki: { token: string }, m: Awaited<ReturnType<typeof mcp>>, konto = "", bild = "";
const inTagen = (n: number) => new Date(Date.now() + n * 86400e3).toISOString().slice(0, 10);

Deno.test("Ohne Anmeldung: 401 mit Wegweiser, wie Claude ihn braucht", async () => {
  const r = await fetch(`${APP}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  await r.text();
  gleich(r.status, 401, "Status");
  const weg = /resource_metadata="([^"]+)"/.exec(r.headers.get("www-authenticate") ?? "")?.[1];
  gleich(weg, `${APP}/.well-known/oauth-protected-resource/mcp`, "Wegweiser");
  const a = await (await fetch(weg!)).json();
  gleich(a.resource, `${APP}/mcp`, "resource"); gleich(a.authorization_servers, [`${URL_}/auth/v1`], "Anmeldeserver");
  gleich((await api(null, "stand")).status, 401, "App ohne Anmeldung");
  gleich((await api("eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.x", "stand")).status, 401, "gefälschtes Token");
});

Deno.test("Nur für Unternehmen: ohne Bestätigung geht es nicht weiter", async () => {
  const pia = await neuerNutzer("pia"), P = await betriebVon(pia);
  gleich((await api(pia, "stand")).d.unternehmer, false, "noch nicht bestätigt");
  gleich((await api(pia, "verbinden", { betrieb: P, anbieter: "meta" })).status, 403, "Werbekonto verbinden");
  gleich((await api(pia, "ki/erlaubt", { name: "Claude" })).status, 403, "KI verbinden");
  await pia.db.auth.updateUser({ data: { unternehmer: "2020-01-01" } });
  gleich((await api(pia, "stand")).d.unternehmer, false, "selbst eintragen zählt nicht");
  gleich((await api(pia, "unternehmer", {})).status, 400, "Häkchen fehlt");
  gleich((await api(pia, "unternehmer", { ja: true })).status, 400, "Zustimmung zu den Nutzungsbedingungen fehlt");
  gleich((await api(pia, "unternehmer", { ja: true, bedingungen: true })).status, 200, "bestätigen");
  gleich((await api(pia, "stand")).d.unternehmer, true, "gemerkt");
  const erst = (await admin.auth.admin.getUserById(pia.id)).data.user!.app_metadata;
  wahr(Date.now() - Date.parse(erst.unternehmer) < 60_000 && erst.provider === "email", "Zeitpunkt gespeichert, Rest bleibt");
  wahr(/^\d{4}-\d\d-\d\d$/.test(erst.bedingungen.fassung) && Date.now() - Date.parse(erst.bedingungen.am) < 60_000, "Fassung und Zeitpunkt der Zustimmung gespeichert");
  await api(pia, "unternehmer", { ja: true, bedingungen: true });
  gleich((await admin.auth.admin.getUserById(pia.id)).data.user!.app_metadata.unternehmer, erst.unternehmer, "der erste Zeitpunkt bleibt");
  await admin.auth.admin.updateUserById(pia.id, { app_metadata: { bedingungen: null } });
  gleich([(await api(pia, "stand")).d.unternehmer, (await api(pia, "verbinden", { betrieb: P, anbieter: "meta" })).status], [false, 403], "wer vor den Nutzungsbedingungen bestätigt hat, wird noch einmal gefragt");
  await api(pia, "unternehmer", { ja: true, bedingungen: true });
  gleich((await admin.auth.admin.getUserById(pia.id)).data.user!.app_metadata.unternehmer, erst.unternehmer, "die alte Bestätigung bleibt dabei stehen");
  gleich((await api(pia, "verbinden", { betrieb: P, anbieter: "meta" })).status, 200, "jetzt geht es");
});

Deno.test("Meta verbinden: nur lesen, Zustand geschützt, Token verschlüsselt", async () => {
  const start = await api(anna, "verbinden", { betrieb: A, anbieter: "meta" });
  const u = new URL(start.d.url), zustand = u.searchParams.get("state");
  gleich([u.searchParams.get("config_id"), u.searchParams.get("redirect_uri")], ["cfg-lesen", `${APP}/verbunden/meta`], "Anmeldeseite");
  gleich((await api(ben, "verbinden/abschliessen", { anbieter: "meta", code: "code-lesen-1", zustand })).status, 400, "Ben kann Annas Anmeldung nicht abschließen");
  gleich((await api(anna, "verbinden", { betrieb: B, anbieter: "meta" })).status, 403, "fremder Betrieb");
  gleich((await api(anna, "verbinden", { betrieb: A, anbieter: "meta", schreiben: true })).status, 402, "Schreiben braucht Abo");
  gleich((await api(anna, "verbinden/abschliessen", { anbieter: "meta", code: "code-lesen-4711", zustand })).status, 200, "abschließen");
  gleich((await api(anna, "verbinden/abschliessen", { anbieter: "meta", code: "code-lesen-4711", zustand })).status, 400, "nur einmal gültig");
  const { data: k } = await anna.db.from("werbekonten").select("*").order("name");
  gleich(k!.map((x) => [x.name, x.aktiv]), [["Pfotenglück", false], ["Zweitkonto", false]], "Konten");
  konto = k![0].id;
  const { data: z } = await admin.from("zugangsdaten").select("geheim, verbindung_id").eq("verbindung_id", k![0].verbindung_id).single();
  wahr(z!.geheim.startsWith("v1.") && !z!.geheim.includes("lang"), "Token ist verschlüsselt");
  await anna.db.from("werbekonten").update({ aktiv: true }).eq("id", konto);
});

Deno.test("KI verbinden und kostenlos lesen", async () => {
  ki = await kiAnmelden(anna); m = await mcp(ki.token);
  const { tools } = await m.c.listTools();
  gleich(tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name), ["ueberblick", "anleitung", "bericht", "kampagnen", "bilder", "freigaben"], "Lesewerkzeuge");
  gleich(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name), ["bild_gestalten", "bild_holen", "meta_anzeige_vorschlagen", "google_anzeige_vorschlagen", "aenderung_vorschlagen"], "Schreibwerkzeuge");
  wahr(tools.every((t) => t.annotations?.title && t.description), "Titel und Beschreibung");
  wahr(m.c.getInstructions()?.includes("Rede einfach"), "Grundregeln kommen an");
  gleich((await m.c.listPrompts()).prompts.length, 2, "Vorlagen");
  const u = await m.ruf("ueberblick");
  wahr(u.text.includes("Pfotenglück") && u.text.includes("Kostenlos") && !u.text.includes("Zweitkonto"), u.text);
  const b = await m.ruf("bericht");
  wahr(b.text.includes("70 € ausgegeben") && b.text.includes("5 Anfragen (14 € je Anfrage)") && b.text.includes("3 Anfragen (20 € je Anfrage)"), b.text);
  // Meta meldet dieselben Käufe unter drei Namen: 2 bleiben 2
  wahr(b.text.includes("2 Käufe (35 € je Kauf)") && !b.text.includes("0 Käufe"), b.text);
  wahr((await m.ruf("kampagnen")).text.includes("Sommerfest [702]: läuft, 5 € am Tag"), "Kampagnen");
  wahr((await m.ruf("anleitung", { thema: "wochencheck" })).text.includes("Wochencheck"), "Anleitung");
  wahr((await m.ruf("anleitung", { thema: "nachfragen" })).text.includes("Immer erlauben"), "Anleitung zu Rückfragen");
  const v = await m.ruf("aenderung_vorschlagen", { kampagne: "702", aenderung: "pausieren" });
  wahr(v.fehler && v.text.includes("gehört zum Abo") && v.text.includes("/preise"), v.text);
});

Deno.test("Zahlen in der App: dieselben wie in der KI, nur für eigene und ausgewählte Konten", async () => {
  const r = await api(anna, "zahlen", { konto, zeitraum: "letzte_7_tage" });
  gleich([r.status, r.d.summe.ausgaben_cent, r.d.summe.anfragen, r.d.summe.kaeufe, r.d.vorher.ausgaben_cent, r.d.zeilen[0].name], [200, 7000, 5, 2, 6000, "Sommerfest"], JSON.stringify(r.d));
  gleich((await api(anna, "zahlen", { konto, zeitraum: "immer" })).status, 400, "unbekannter Zeitraum");
  gleich((await api(ben, "zahlen", { konto, zeitraum: "letzte_7_tage" })).status, 404, "Ben sieht Annas Zahlen nicht");
  gleich((await api(ki.token, "zahlen", { konto, zeitraum: "letzte_7_tage" })).status, 403, "nicht für die KI");
  const aus = (await anna.db.from("werbekonten").select("id").eq("aktiv", false)).data![0].id;
  gleich((await api(anna, "zahlen", { konto: aus, zeitraum: "letzte_7_tage" })).status, 404, "nicht ausgewähltes Konto");
});

Deno.test("Die KI kommt nicht an die App-Schnittstelle, die App nicht als KI durch", async () => {
  for (const w of ["stand", "freigabe", "verbinden", "trennen", "betrieb/loeschen", "abo/bezahlen", "unternehmer"]) gleich((await api(ki.token, w, { id: konto, ja: true, betrieb: A })).status, 403, w);
  const r = await fetch(`${APP}/mcp`, { method: "POST", headers: { authorization: `Bearer ${anna.token}`, "content-type": "application/json" }, body: "{}" });
  gleich(r.status, 401, "App-Token am MCP-Server"); await r.text();
});

Deno.test("Abo: bezahlen, freischalten, Schreibrechte holen", async () => {
  await stellen({ offeneBezahlseiten: [{ id: "cs_alt", client_reference_id: A }, { id: "cs_fremd", client_reference_id: B }] });
  gleich((await api(anna, "abo/bezahlen", { betrieb: A })).status, 400, "ohne Häkchen keine Kasse");
  gleich((await api(anna, "abo/bezahlen", { betrieb: A, unternehmer: true })).d.url, `https://checkout.stripe.test/${A}`, "Bezahlseite");
  const zuStripe = (await stand()).aufrufe.filter((a: { dienst: string; methode: string }) => a.dienst === "stripe" && a.methode === "POST");
  gleich(zuStripe.map((a: { pfad: string }) => a.pfad), ["v1/checkout/sessions/cs_alt/expire", "v1/checkout/sessions"], "nur die eigene offene Bezahlseite wird geschlossen");
  gleich(zuStripe.at(-1).f["adaptive_pricing[enabled]"], "false", "immer in Euro");
  gleich(zuStripe.at(-1).f["name_collection[business][optional]"], "false", "Firmenname ist Pflicht");
  const falsch = await fetch(`${APP}/api/stripe`, { method: "POST", headers: { "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=00` }, body: "{}" });
  gleich(falsch.status, 400, "gefälschtes Stripe-Ereignis"); await falsch.text();
  await abo(A);
  gleich((await anna.db.from("abos").select("status")).data, [{ status: "active" }], "Abo läuft");
  const v = await m.ruf("aenderung_vorschlagen", { kampagne: "702", aenderung: "pausieren" });
  wahr(v.fehler && v.text.includes("nur lesen"), v.text);
  const { u, fertig } = await verbinden(anna, A, "code-schreiben-4711", "meta", true);
  gleich([u.searchParams.get("config_id"), fertig.status], ["cfg-schreiben", 200], "Schreibrechte");
  gleich((await anna.db.from("verbindungen").select("schreiben")).data, [{ schreiben: true }], "eine Verbindung, jetzt mit Schreibrechten");
  gleich((await anna.db.from("werbekonten").select("aktiv").eq("id", konto).single()).data!.aktiv, true, "Auswahl bleibt erhalten");
  gleich((await anna.db.from("seiten").select("name")).data, [{ name: "Hundeschule Pfotenglück" }], "nur Seiten mit Werberecht");
});

const entwurf = () => ({ titel: "Welpenkurs Februar", ziel_url: "https://www.beispiel.de/kurs", tagesbudget_euro: 10, ende: inTagen(14), sonderthema: false, ort: "Hamburg", umkreis_km: 20, auftraggeber: "Pfotenglück", anzeigen: [{ bild, text: "Sechs Samstage in kleiner Gruppe.", ueberschrift: "Welpenkurs in Harburg" }] });

Deno.test("Die KI gestaltet ein Bild und schlägt damit eine Anzeige vor, niemand lädt etwas hoch", async () => {
  const svg = '<svg viewBox="0 0 1080 1350"><rect width="1080" height="1350" fill="#ffb938"/><text x="80" y="300" data-breite="900" font-family="Anton" font-size="150">Welpenkurs in Harburg</text></svg>';
  const zahl = async () => (await anna.db.from("bilder").select("id")).data!.length, vorher = await zahl();
  const ruf = async (e: Record<string, unknown>) => await m.c.callTool({ name: "bild_gestalten", arguments: { name: "Welpenkurs gelb", svg, ...e } }) as { content: { type: string; text: string; data: string; mimeType: string }[]; isError?: boolean };
  const probe = await ruf({ nur_ansehen: true });
  gleich([probe.isError ?? false, probe.content[1]?.type, probe.content[1]?.mimeType, probe.content[1]?.data.startsWith("/9j/")], [false, "image", "image/jpeg", true], "Probe: " + probe.content[0].text);
  gleich(await zahl(), vorher, "Probe speichert nichts");
  const id = (await ruf({})).content[0].text.match(/ID ([0-9a-f-]{36})/)![1];
  const b = (await anna.db.from("bilder").select("*").eq("id", id).single()).data!;
  gleich([b.betrieb_id, b.name, b.breite, b.hoehe, b.erstellt_von], [A, "Welpenkurs gelb", 1080, 1350, anna.id], "abgelegt");
  const datei = new Uint8Array(await (await anna.db.storage.from("bilder").download(b.pfad)).data!.arrayBuffer());
  gleich([datei[0], datei[1], datei.length > 10_000], [0xff, 0xd8, true], "echtes JPEG im Speicher");
  wahr((await m.ruf("bilder")).text.includes(id), "in der Liste");
  gleich((await anna.db.from("protokoll").select("text").eq("aktion", "bild")).data, [{ text: "Bild hinzugefügt: „Welpenkurs gelb“" }], "Verlauf");
  // Foto wieder einsetzen: das eigene geht, ein fremdes nicht
  const mitFoto = (f: string) => m.ruf("bild_gestalten", { name: "Mit Foto", nur_ansehen: true, svg: `<svg viewBox="0 0 1080 1350"><image href="foto:${f}" width="1080" height="1350"/></svg>` });
  gleich((await mitFoto(id)).fehler, false, "eigenes Foto");
  const fremd = (await admin.from("bilder").insert({ betrieb_id: B, pfad: `${B}/fremd.jpg`, name: "Bens Bild", breite: 1, hoehe: 1 }).select("id").single()).data!.id;
  wahr((await mitFoto(fremd)).text.includes("gibt es in diesem Workspace nicht"), "fremdes Foto");
  await admin.from("bilder").delete().eq("id", fremd);
  for (const [e, wort] of [[{}, "kein Bild an"], [{ adresse: "https://127.0.0.1/a.png" }, "nicht öffentlich"], [{ datei: { download_url: "http://10.0.0.1/a", file_id: "f" } }, "https://"]] as const) {
    const r = await m.ruf("bild_holen", { name: "Fremd", ...e }); wahr(r.fehler && r.text.includes(wort), r.text);
  }
  const holen = (await m.c.listTools()).tools.find((t) => t.name === "bild_holen")!;
  gleich([holen._meta?.["openai/fileParams"], (holen.inputSchema.properties!.datei as { required: string[] }).required], [["datei"], ["download_url", "file_id"]], "ChatGPT übergibt Dateien");
  const v = await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), titel: "Mit KI-Bild", anzeigen: [{ ...entwurf().anzeigen[0], bild: id }] });
  wahr(!v.fehler && v.text.includes("noch nichts gestartet"), v.text);
  await api(anna, "freigabe", { id: v.text.match(/freigabe\/([0-9a-f-]{36})/)![1], ja: false });
  gleich((await stand()).meta.some((c: { name: string }) => c.name === "Mit KI-Bild"), false, "nichts im Werbekonto");
});

Deno.test("Anzeige vorschlagen: nichts passiert, bis ein Mensch freigibt", async () => {
  const datei = new Uint8Array(2000).fill(7), pfad = `${A}/kurs.jpg`;
  gleich((await anna.db.storage.from("bilder").upload(pfad, new Blob([datei], { type: "image/jpeg" }))).error, null, "hochladen");
  bild = (await anna.db.from("bilder").insert({ betrieb_id: A, pfad, name: "Welpen", breite: 1080, hoehe: 1350 }).select("id").single()).data!.id;
  const vorher = (await stand()).meta.length;
  for (const [aendern, wort] of [[{ sonderthema: true }, "Stellenanzeigen"], [{ ziel_url: "http://x.de" }, "https://"], [{ ende: "2020-01-01" }, "Zukunft"], [{ ort: "Hamburg", anzeigen: [{ ...entwurf().anzeigen[0], bild: crypto.randomUUID() }] }, "gibt es nicht"]] as const) {
    const r = await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), ...aendern });
    wahr(r.fehler && r.text.includes(wort), `${wort}: ${r.text}`);
  }
  const r = await m.ruf("meta_anzeige_vorschlagen", entwurf());
  wahr(!r.fehler && r.text.includes("noch nichts gestartet") && r.text.includes("zusammen etwa 150 €"), r.text);
  gleich((await stand()).meta.length, vorher, "im Werbekonto ist nichts passiert");
  const id = r.text.match(/freigabe\/([0-9a-f-]{36})/)![1];
  gleich((await api(ben, "freigabe", { id, ja: true })).status, 404, "Ben kann nicht freigeben");
  const s1 = await api(anna, "seite", { freigabe: id });
  gleich([s1.status, s1.d.name, s1.d.follower, s1.d.bild?.startsWith("data:image/png;base64,")], [200, "Hundeschule Pfotenglück", 1240, true], "Seitenprofil: " + JSON.stringify(s1.d));
  gleich((await api(ben, "seite", { freigabe: id })).status, 404, "Ben sieht die Seite nicht");
  // zehnmal gleichzeitig geklickt: genau eine Kampagne
  const klicks = await Promise.all(Array.from({ length: 10 }, () => api(anna, "freigabe", { id, ja: true })));
  gleich(klicks.filter((k) => k.d.status === "erledigt").length, 1, "nur ein Klick zählt: " + JSON.stringify(klicks[0].d));
  const s = await stand(), neu = s.meta.filter((c: { name: string }) => c.name === "Welpenkurs Februar");
  gleich([neu.length, neu[0].status, neu[0].ads, neu[0].adsets[0].daily_budget], [1, "ACTIVE", 1, "1000"], "Kampagne läuft");
  const gruppe = s.aufrufe.findLast((a: { pfad: string }) => a.pfad.endsWith("/adsets")).f, t = JSON.parse(gruppe.targeting);
  gleich([t.geo_locations.cities[0].key, t.geo_locations.cities[0].radius], ["2418779", 20], "Hamburg in Deutschland");
  wahr(/T23:59:59\+0[12]00$/.test(gruppe.end_time), gruppe.end_time);
  wahr((await m.ruf("freigaben")).text.includes("freigegeben und ausgeführt"), "KI sieht das Ergebnis");
  wahr(!JSON.stringify((await anna.db.from("freigaben").select("*")).data).includes("SEITEN-TOKEN"), "kein Token in den Daten");
});

const ID = (t: string) => t.match(/freigabe\/([0-9a-f-]{36})/)![1];
const warnen = async (cent: number | null) => gleich((await anna.db.from("betriebe").update({ warnung_ab_cent: cent }).eq("id", A).select("id")).data?.length, 1, "Budget-Warnung setzen");

Deno.test("Budget-Warnung: fragt nach, sperrt aber nichts", async () => {
  // es laufen 5 + 10 = 15 €
  wahr(!(await m.ruf("aenderung_vorschlagen", { kampagne: "701", aenderung: "starten" })).text.includes("Budget-Warnung"), "ohne Marke keine Warnung");
  await warnen(2000);
  const r = await m.ruf("aenderung_vorschlagen", { kampagne: "701", aenderung: "starten" });
  wahr(!r.fehler && r.text.includes("wären es 23 € am Tag") && r.text.includes("steht auf 20 €"), "die KI bekommt die Warnung, der Vorschlag gilt trotzdem: " + r.text);
  const f = await api(anna, "freigabe", { id: ID(r.text), ja: true });
  gleich([f.d.status, f.d.meldung.includes("23 €")], ["warnung", true], "erst nachfragen");
  gleich((await stand()).meta.find((c: { id: string }) => c.id === "701").status, "PAUSED", "noch nichts passiert");
  gleich((await anna.db.from("freigaben").select("status, entschieden_von").eq("id", ID(r.text)).single()).data, { status: "offen", entschieden_von: null }, "Vorschlag wartet weiter");
  gleich((await api(anna, "freigabe", { id: ID(r.text), ja: true, trotzdem: true })).d.status, "erledigt", "zweiter Klick geht durch");
  gleich((await stand()).meta.find((c: { id: string }) => c.id === "701").status, "ACTIVE", "läuft");
  wahr(!(await m.ruf("aenderung_vorschlagen", { kampagne: "702", aenderung: "budget", tagesbudget_euro: 4 })).text.includes("Budget-Warnung"), "weniger ausgeben braucht keine Warnung");
  gleich((await api(anna, "freigabe", { id: ID((await m.ruf("aenderung_vorschlagen", { kampagne: "701", aenderung: "pausieren" })).text), ja: true })).d.status, "erledigt", "Pausieren nie");
  await warnen(null);
});

Deno.test("Budget, Pause, Ablehnen", async () => {
  const id = async (a: Record<string, unknown>) => (await m.ruf("aenderung_vorschlagen", a)).text.match(/freigabe\/([0-9a-f-]{36})/)![1];
  gleich((await api(anna, "freigabe", { id: await id({ kampagne: "702", aenderung: "budget", tagesbudget_euro: 9 }), ja: true })).d.status, "erledigt", "Budget");
  gleich((await api(anna, "freigabe", { id: await id({ kampagne: "702", aenderung: "pausieren" }), ja: true })).d.status, "erledigt", "Pause");
  const k = (await stand()).meta.find((c: { id: string }) => c.id === "702");
  gleich([k.status, k.adsets[0].daily_budget], ["PAUSED", "900"], "Stand bei Meta");
  gleich((await api(anna, "freigabe", { id: await id({ kampagne: "701", aenderung: "starten" }), ja: false })).d.status, "abgelehnt", "Ablehnen");
  gleich((await stand()).meta.find((c: { id: string }) => c.id === "701").status, "PAUSED", "abgelehnt heißt: nichts passiert");
});

Deno.test("Seiten aus einem Unternehmensportfolio: Kennt me/accounts keine, fragt funnel das Werbekonto", async () => {
  const alt = (await anna.db.from("verbindungen").select("id").single()).data!.id;
  await admin.from("seiten").delete().eq("verbindung_id", alt);
  await stellen({ ohneSeiten: "alle" });
  const ohne = await m.ruf("meta_anzeige_vorschlagen", entwurf());
  wahr(ohne.fehler && ohne.text.includes("keine Facebook-Seite"), ohne.text);
  await stellen({ ohneSeiten: "eigene" });
  const mit = await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), seite: "Hundeschule Pfotenglück" });
  wahr(!mit.fehler, mit.text);
  gleich((await anna.db.from("freigaben").select("entwurf").eq("id", ID(mit.text)).single()).data!.entwurf.seite_id, "900", "Seite vom Werbekonto");
  await stellen({ ohneSeiten: "" });
  gleich((await verbinden(anna, A, "code-schreiben-4711", "meta", true)).fertig.status, 200, "neu verbinden holt die Seiten");
});

Deno.test("Nur die Stadt selbst, 1 € am Tag: geht bis zum Start durch", async () => {
  const r = await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), titel: "Nur Hamburg", umkreis_km: 0, tagesbudget_euro: 1 });
  wahr(!r.fehler && !r.text.includes("drumherum"), r.text);
  const f = await api(anna, "freigabe", { id: ID(r.text), ja: true });
  gleich(f.d.status, "erledigt", JSON.stringify(f.d));
  const s = await stand(), t = JSON.parse(s.aufrufe.findLast((a: { pfad: string }) => a.pfad.endsWith("/adsets")).f.targeting);
  gleich(t.geo_locations.cities, [{ key: "2418779" }], "ohne Umkreis");
  const k = s.meta.find((c: { name: string }) => c.name === "Nur Hamburg");
  gleich((await api(anna, "freigabe", { id: ID((await m.ruf("aenderung_vorschlagen", { kampagne: k.id, aenderung: "pausieren" })).text), ja: true })).d.status, "erledigt", "wieder pausiert");
});

Deno.test("Drei Freigaben gleichzeitig: Nur was unter der Marke liegt, geht ohne Rückfrage durch", async () => {
  // Bisher läuft nur der Welpenkurs mit 10 €. Unter 25 € ist noch Platz für genau eine weitere Anzeige.
  await warnen(2500);
  const ids: string[] = [];
  for (const n of [1, 2, 3]) ids.push(ID((await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), titel: `Parallel ${n}` })).text));
  const r = await Promise.all(ids.map((id) => api(anna, "freigabe", { id, ja: true })));
  gleich(r.filter((x) => x.d.status === "erledigt").length, 1, JSON.stringify(r));
  for (const [i, id] of ids.entries()) if (r[i].d.status !== "erledigt") gleich((await api(anna, "freigabe", { id, ja: true })).d.status, "warnung", "auch danach erst fragen");
  gleich((await stand()).meta.filter((c: { name: string; status: string }) => c.name.startsWith("Parallel") && c.status === "ACTIVE").length, 1, "eine läuft");
  await warnen(null);
});

Deno.test("Im Zweifel nachfragen: Kampagnen mit Problemen und ohne Tagesbudget zählen mit", async () => {
  const vorschlag = async () => await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), titel: "Zweifel" });
  const gruppe = (x: Record<string, unknown>) => ({ id: "g", effective_status: "ACTIVE", ...x });
  await warnen(5000);
  await stellen({ zusatz: [{ id: "900", name: "Teuer", status: "WITH_ISSUES", adsets: [gruppe({ daily_budget: "50000" })] }] });
  wahr((await vorschlag()).text.includes("Budget-Warnung"), "Kampagne mit Problem zählt");
  await stellen({ zusatz: [{ id: "900", name: "Gesamtbudget", status: "ACTIVE", adsets: [gruppe({ lifetime_budget: "100000", start_time: "2026-12-01T00:00:00+0100", end_time: "2099-12-11T00:00:00+0100" })] }] });
  wahr(!(await vorschlag()).text.includes("Budget-Warnung"), "langes Gesamtbudget wird auf Tage umgelegt");
  await stellen({ zusatz: [{ id: "900", name: "Rätsel", status: "ACTIVE", adsets: [gruppe({})] }] });
  const r = await vorschlag(); wahr(!r.fehler && r.text.includes("„Rätsel“ läuft ohne Tagesbudget"), r.text);
  // Lange Liste: Laufendes steht vorn und fällt nie heraus, der Rest wird genannt
  await stellen({ zusatz: [...Array.from({ length: 70 }, (_, i) => ({ id: String(1000 + i), name: `Alt ${i}`, status: "PAUSED", adsets: [] })), { id: "900", name: "Ganz hinten", status: "ACTIVE", adsets: [gruppe({ daily_budget: "700" })] }] });
  const lang = (await m.ruf("kampagnen")).text;
  wahr(lang.includes("Ganz hinten [900]: läuft") && lang.indexOf("Ganz hinten") < lang.indexOf("Alt 0 ") && /Dazu \d+ weitere/.test(lang), lang);
  await stellen({ zusatz: [] }); await warnen(null);
  // Budget nach dem Vorschlag beim Anbieter geändert: Freigegeben wird nur, was der Mensch gesehen hat
  const id = (await m.ruf("aenderung_vorschlagen", { kampagne: "701", aenderung: "starten" })).text.match(/freigabe\/([0-9a-f-]{36})/)![1];
  await stellen({ budget701: "4000" });
  const f = await api(anna, "freigabe", { id, ja: true });
  gleich([f.d.status, f.d.meldung.includes("seit dem Vorschlag geändert")], ["fehler", true], "geändertes Budget");
  await stellen({ budget701: "800" });
});

Deno.test("Geht beim Anlegen etwas schief, bleibt nichts zurück", async () => {
  const vorher = (await stand()).meta.length;
  await stellen({ fehlerBei: "/ads" });
  const r = await m.ruf("meta_anzeige_vorschlagen", { ...entwurf(), titel: "Kaputt" });
  const f = await api(anna, "freigabe", { id: r.text.match(/freigabe\/([0-9a-f-]{36})/)![1], ja: true });
  await stellen({ fehlerBei: "" });
  gleich([f.d.status, f.d.meldung], ["fehler", "Meta meldet: Bild zu klein. Nimm ein größeres Bild."], "verständliche Meldung");
  gleich((await stand()).meta.length, vorher, "aufgeräumt");
});

Deno.test("Google: verbinden, Unterkonto, lesen, Suchanzeige", async () => {
  await stellen({ googleGesperrt: true });
  const zu = await verbinden(anna, A, "gcode", "google");
  await stellen({ googleGesperrt: false });
  wahr(JSON.stringify(zu.fertig.d).includes("noch nicht freigeschaltet"), "Grund von Google statt „kein Werbekonto“: " + JSON.stringify(zu.fertig.d));
  const { fertig } = await verbinden(anna, A, "gcode", "google");
  gleich(fertig.status, 200, JSON.stringify(fertig.d));
  const { data } = await anna.db.from("werbekonten").select("id, name, verwaltung_id").eq("anbieter", "google").order("name");
  gleich(data!.map((k) => [k.name, k.verwaltung_id]), [["Malerbetrieb", null], ["Unterkonto", "333"]], "Konten");
  const g = data![0].id; await anna.db.from("werbekonten").update({ aktiv: true }).eq("id", g);
  wahr((await m.ruf("bericht")).text.startsWith("Welches Konto?"), "bei zwei Konten nachfragen");
  const b = await m.ruf("bericht", { konto: g });
  wahr(b.text.includes("35 € ausgegeben") && b.text.includes("4 Anfragen") && b.text.includes("2 Käufe (17,50 € je Kauf)"), b.text);
  wahr((await stand()).googleRefresh > 0, "abgelaufener Zugang wurde erneuert");
  const anzeige = { titel: "Notdienst Januar", ziel_url: "https://www.beispiel.de", tagesbudget_euro: 12, ende: inTagen(10), sonderthema: false, ort: "Köln", umkreis_km: 25, ueberschriften: ["Maler in Köln", "Festpreis vorab", "Termin anfragen"], beschreibungen: ["Innen und außen.", "Angebot anfragen."], suchbegriffe: ["Maler Köln"] };
  const schlecht = await m.ruf("google_anzeige_vorschlagen", { ...anzeige, beschreibungen: ["Wunderheilung garantiert.", "Angebot anfragen."] });
  wahr(schlecht.text.includes("Werberichtlinien") && !schlecht.text.includes("freigabe/"), "Google prüft schon beim Vorschlag: " + schlecht.text);
  const v = await m.ruf("google_anzeige_vorschlagen", anzeige);
  const s = await stand(); wahr(s.googleGeprueft === 1 && !s.google.some((k: { id: string }) => k.id === "555"), "geprüft, aber nichts angelegt");
  const id = v.text.match(/freigabe\/([0-9a-f-]{36})/)?.[1]; wahr(id, v.text);
  gleich((await api(anna, "freigabe", { id, ja: true })).d.status, "erledigt", "Freigabe");
  gleich((await stand()).google.find((k: { id: string }) => k.id === "555").status, "ENABLED", "läuft");
});

Deno.test("Abo endet: Lesen bleibt, Schreiben nicht", async () => {
  const r = await m.ruf("aenderung_vorschlagen", { konto, kampagne: "701", aenderung: "starten" });
  await abo(A, "canceled");
  gleich((await api(anna, "freigabe", { id: r.text.match(/freigabe\/([0-9a-f-]{36})/)![1], ja: true })).status, 402, "alte Vorschläge gehen nicht mehr durch");
  wahr((await m.ruf("aenderung_vorschlagen", { konto, kampagne: "701", aenderung: "starten" })).text.includes("gehört zum Abo"), "kein neuer Vorschlag");
  wahr(!(await m.ruf("bericht", { konto })).fehler, "Lesen geht weiter");
});

Deno.test("Abgelaufener Zugang wird erkannt", async () => {
  const eva = await neuesUnternehmen("eva"), E = await betriebVon(eva);
  await verbinden(eva, E, "code-lesen-77-eins");
  gleich((await eva.db.from("werbekonten").select("name, aktiv")).data, [{ name: "Pfotenglück", aktiv: true }], "ein Konto ist gleich ausgewählt");
  await verbinden(eva, E, "code-lesen-77-eins-tot").catch(() => null);
  gleich((await eva.db.from("verbindungen").select("status")).data![0].status, "aktiv", "fehlgeschlagener Versuch zerstört nichts");
  // Ein einziges verändertes Zeichen in der Mitte genügt, dann öffnet sich der Eintrag nicht mehr
  const vid = (await eva.db.from("verbindungen").select("id")).data![0].id, geheim: string = (await admin.from("zugangsdaten").select("geheim").eq("verbindung_id", vid).single()).data!.geheim, mitte = geheim.length >> 1;
  await admin.from("zugangsdaten").update({ geheim: geheim.slice(0, mitte) + (geheim[mitte] === "A" ? "B" : "A") + geheim.slice(mitte + 1) }).eq("verbindung_id", vid);
  const r = await (await mcp((await kiAnmelden(eva)).token)).ruf("bericht");
  wahr(r.fehler && !r.text.includes("ausgegeben"), "manipulierter Eintrag lässt sich nicht öffnen: " + r.text);
});

Deno.test("Meta-Löschanfrage: nur mit echter Unterschrift, löscht Zugangsdaten", async () => {
  const dora = await neuesUnternehmen("dora"), D = await betriebVon(dora);
  await verbinden(dora, D, "code-lesen-555");
  const inhalt = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "555" })).toString("base64url");
  const senden = (sig: string) => fetch(`${APP}/api/meta/daten-loeschen`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ signed_request: `${sig}.${inhalt}` }) });
  const f = await senden("falsch"); gleich(f.status, 400, "falsche Unterschrift"); await f.text();
  const r = await (await senden(createHmac("sha256", "meta-app-geheimnis").update(inhalt).digest("base64url"))).json();
  gleich(r.url, `${APP}/loeschung/${r.confirmation_code}`, "Statusseite");
  gleich((await dora.db.from("verbindungen").select("id")).data, [], "Verbindung weg");
  gleich((await api(null, "loeschung", { code: r.confirmation_code })).status, 200, "Code gilt");
});

Deno.test("Mehrere Workspaces: getrennte Konten, eigenes Abo, eigenes Team, eine KI", async () => {
  const mo = await neuesUnternehmen("mo"), M1 = await betriebVon(mo);
  const neu = await mo.db.rpc("betrieb_anlegen", { name: "  Malerbetrieb Nord " }), M2 = neu.data as string;
  gleich([neu.error, (await mo.db.from("betriebe").select("name").eq("id", M2).single()).data], [null, { name: "Malerbetrieb Nord" }], "angelegt");
  // Dieselbe Meta-Anmeldung in beiden Workspaces, je Firma ein anderes Konto ausgewählt
  await verbinden(mo, M1, "code-lesen-99"); await verbinden(mo, M2, "code-lesen-99");
  const { data: k } = await mo.db.from("werbekonten").select("id, betrieb_id, name");
  gleich(k!.length, 4, "beide Konten in beiden Workspaces");
  const von = (b: string, n: string) => k!.find((x) => x.betrieb_id === b && x.name === n)!.id;
  await mo.db.from("werbekonten").update({ aktiv: true }).in("id", [von(M1, "Pfotenglück"), von(M2, "Zweitkonto")]);
  const kiMo = await kiAnmelden(mo), x = await mcp(kiMo.token), u = (await x.ruf("ueberblick")).text;
  wahr(u.includes("Es gibt 2 Workspaces") && u.indexOf("Mein Betrieb") < u.indexOf("Pfotenglück") && u.indexOf("Pfotenglück") < u.indexOf("Malerbetrieb Nord") && u.indexOf("Malerbetrieb Nord") < u.indexOf("Zweitkonto"), u);
  wahr((await x.ruf("bericht")).text.includes("Malerbetrieb Nord: Zweitkonto"), "Nachfrage nennt den Workspace");
  const b = (await x.ruf("bilder")).text; wahr(b.includes(`/bilder?w=${M1}`) && b.includes(`/bilder?w=${M2}`), b);
  const nur = (await x.ruf("bilder", { konto: von(M2, "Zweitkonto") })).text; wahr(!nur.includes(M1) && nur.includes(M2), nur);
  // Das Abo gilt nur für den Workspace, für den bezahlt wurde
  await abo(M2);
  wahr((await x.ruf("aenderung_vorschlagen", { konto: von(M1, "Pfotenglück"), kampagne: "702", aenderung: "pausieren" })).text.includes(`/preise?w=${M1}`), "erster Workspace ohne Abo");
  wahr((await x.ruf("aenderung_vorschlagen", { konto: von(M2, "Zweitkonto"), kampagne: "702", aenderung: "pausieren" })).text.includes("nur lesen"), "zweiter mit Abo");
  // Team nur im zweiten Workspace
  const lea = await neuerNutzer("lea");
  await api(mo, "einladen", { betrieb: M2, email: lea.email });
  gleich((await lea.db.rpc("einladung_beantworten", { einladung: (await lea.db.rpc("meine_einladungen")).data[0].id, ja: true })).data, M2, "Lea tritt bei");
  gleich((await lea.db.from("betriebe").select("name")).data, [{ name: "Malerbetrieb Nord" }], "Lea sieht nur diesen Workspace");
  await abo(M2, "canceled");
  gleich([(await api(lea, "abo/bezahlen", { betrieb: M2, unternehmer: true })).status, (await api(lea, "abo/verwalten", { betrieb: M2 })).status], [403, 403], "Abo starten und kündigen kann nur der Inhaber");
  gleich((await api(mo, "abo/bezahlen", { betrieb: M2, unternehmer: true })).status, 200, "der Inhaber schon");
  // In einem Workspace trennen lässt den anderen verbunden. Erst beim letzten melden wir uns bei Meta ab.
  const vid = async (w: string) => (await mo.db.from("verbindungen").select("id").eq("betrieb_id", w).single()).data!.id, vorher = (await stand()).widerrufen.length;
  await api(mo, "trennen", { verbindung: await vid(M1) });
  gleich((await stand()).widerrufen.length, vorher, "Meta bleibt für den zweiten Workspace erlaubt");
  wahr((await x.ruf("bericht")).text.includes("Zweitkonto"), "der andere liest weiter");
  await api(mo, "trennen", { verbindung: await vid(M2) });
  gleich((await stand()).widerrufen.length, vorher + 1, "jetzt abgemeldet");
  // Einen löschen, der andere und die Anmeldung bleiben
  gleich((await api(mo, "betrieb/loeschen", { betrieb: M2, sicher: "löschen" })).d, { abgemeldet: false }, "zweiten löschen");
  gleich((await mo.db.from("betriebe").select("id")).data, [{ id: M1 }], "erster bleibt");
});

Deno.test("Einladen, trennen, alles löschen", async () => {
  gleich((await api(anna, "einladen", { betrieb: A, email: "Team@Beispiel.test" })).status, 200, "einladen");
  gleich((await api(anna, "einladen", { betrieb: A, email: "team@beispiel.test" })).status, 400, "nicht doppelt");
  gleich((await api(ben, "einladen", { betrieb: A, email: "x@beispiel.test" })).status, 403, "fremder Betrieb");
  // Entfernte Mitglieder nehmen ihren Zugang mit, auch bei Meta
  await api(anna, "einladen", { betrieb: A, email: ben.email });
  await ben.db.rpc("einladung_beantworten", { einladung: (await ben.db.rpc("meine_einladungen")).data[0].id, ja: true });
  await verbinden(ben, A, "code-lesen-88");
  gleich((await api(ben, "team/entfernen", { betrieb: A, user: anna.id })).status, 403, "Mitglied entfernt niemanden");
  gleich((await api(anna, "team/entfernen", { betrieb: A, user: anna.id })).status, 400, "Inhaber bleibt");
  const abgemeldet = (await stand()).widerrufen.length;
  gleich((await api(anna, "team/entfernen", { betrieb: A, user: ben.id })).status, 200, "Ben entfernen");
  gleich((await stand()).widerrufen.length, abgemeldet + 1, "bei Meta abgemeldet");
  gleich((await admin.from("verbindungen").select("id").eq("betrieb_id", A).eq("verbunden_von", ben.id)).data, [], "Bens Verbindung ist weg");
  wahr((await stand()).mails.some((x: { to: string[] }) => x.to[0] === "team@beispiel.test"), "Mail ist raus");
  gleich((await api(ben, "betrieb/loeschen", { betrieb: A, sicher: "löschen" })).status, 403, "Ben löscht nichts");
  gleich((await api(anna, "betrieb/loeschen", { betrieb: A })).status, 400, "erst bestätigen");
  gleich((await api(anna, "betrieb/loeschen", { betrieb: A, sicher: "löschen" })).d, { abgemeldet: true }, "gelöscht");
  for (const t of ["betriebe"]) gleich((await admin.from(t).select("id").eq("id", A)).data, [], t);
  for (const t of ["mitglieder", "verbindungen", "werbekonten", "freigaben", "protokoll", "bilder", "abos"]) gleich((await admin.from(t).select("*").eq("betrieb_id", A)).data, [], t);
  const s = await stand(); wahr(s.widerrufen.includes("meta") && s.widerrufen.includes("google"), "bei Meta und Google abgemeldet");
  const r = await fetch(`${APP}/mcp`, { method: "POST", headers: { authorization: `Bearer ${ki.token}`, "content-type": "application/json" }, body: "{}" });
  gleich(r.status, 401, "KI-Zugang ist sofort tot"); await r.text();
});

Deno.test("Abmelden in der App lässt die KI verbunden", async () => {
  const uli = await neuesUnternehmen("uli"), kiUli = await kiAnmelden(uli), x = await mcp(kiUli.token);
  gleich((await uli.db.auth.signOut({ scope: "local" })).error, null, "abmelden"); // so macht es web/src/daten.ts
  gleich((await api(uli, "stand")).status, 401, "die App ist abgemeldet");
  wahr(!(await x.ruf("ueberblick")).fehler, "die KI liest weiter");
});

Deno.test("Einladung: abgelaufen geht neu, schon im Team nicht", async () => {
  const ida = await neuesUnternehmen("ida"), I = await betriebVon(ida), an = `gast-${crypto.randomUUID().slice(0, 8)}@beispiel.test`;
  gleich((await api(ida, "einladen", { betrieb: I, email: ida.email })).status, 400, "nicht sich selbst");
  gleich((await api(ida, "einladen", { betrieb: I, email: an })).status, 200, "einladen");
  await admin.from("einladungen").update({ laeuft_ab: "2020-01-01" }).eq("betrieb_id", I);
  gleich((await api(ida, "einladen", { betrieb: I, email: an })).status, 200, "nach Ablauf noch einmal");
  const { data } = await admin.from("einladungen").select("laeuft_ab").eq("betrieb_id", I);
  wahr(data!.length === 1 && Date.parse(data![0].laeuft_ab) > Date.now(), "eine, wieder gültig");
});

Deno.test("Workspace löschen schließt offene Bezahlseiten", async () => {
  const ole = await neuesUnternehmen("ole"), O = await betriebVon(ole);
  await stellen({ offeneBezahlseiten: [{ id: "cs_ole", client_reference_id: O }, { id: "cs_andere", client_reference_id: B }] });
  gleich((await api(ole, "betrieb/loeschen", { betrieb: O, sicher: "löschen" })).status, 200, "löschen");
  const zu = (await stand()).aufrufe.map((a: { pfad: string }) => a.pfad).filter((p: string) => /cs_(ole|andere)/.test(p));
  gleich(zu, ["v1/checkout/sessions/cs_ole/expire"], "nur die eigene");
  await stellen({ offeneBezahlseiten: [] });
});

Deno.test("Adressen: Seiten der App, keine Weiterleitung auf fremde Seiten", async () => {
  const hin = async (pfad: string) => {
    const c = await Deno.connect({ hostname: "127.0.0.1", port: 8095 });
    await c.write(new TextEncoder().encode(`GET ${pfad} HTTP/1.1\r\nHost: app.funnel.de\r\nConnection: close\r\n\r\n`));
    const t = await new Response(c.readable).text();
    return [Number(t.split(" ")[1]), /^location: (.*)$/im.exec(t)?.[1].trim() ?? ""] as const;
  };
  for (const p of ["//fremd.example/", "/%5Cfremd.example/", "/\\fremd.example/", "//fremd.example/x.html", "/%2Ffremd.example/", "/%09/fremd.example/", "/dateien"]) gleich((await hin(p))[1], "", "leitet nicht weiter: " + p);
  for (const p of ["/", "/bilder", "/einstellungen", "/dateien/app.js", "/config.json", "/robots.txt"]) gleich((await hin(p))[0], 200, p);
  for (const p of ["/dateien/gibt-es-nicht.js", "/dateien/bilder/nichts.svg"]) gleich((await hin(p))[0], 404, p);
});

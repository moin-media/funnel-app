// MCP-Server von funnel: https://app.funnel.de/mcp
// Lesen ist kostenlos, Vorschläge gehören zum Abo. Geändert wird im Werbekonto erst, wenn ein Mensch in der App freigibt.
import { McpServer } from "npm:@modelcontextprotocol/sdk@1.32.3/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.32.3/server/webStandardStreamableHttp.js";
import { z } from "npm:zod@4.1.13";
import { GRUNDREGELN, THEMEN } from "../_geteilt/anleitungen.ts";
import { datum, euro, Hinweis, json, melden } from "../_geteilt/antwort.ts";
import { aboFehlt, bericht, berichtText, heute, link, mitZugang, NETZE, plusTage, tageBis, vorschlagen, ZEITRAEUME, zeitraum } from "../_geteilt/arbeit.ts";
import { type Ergebnis, FORMATE, SCHRIFTEN } from "../_geteilt/bild/formate.ts";
import { hatAbo, type Konto, lesen, type Person, person, server as dienst } from "../_geteilt/db.ts";
import { KNOEPFE, ortSuchen } from "../_geteilt/meta.ts";
import { APP_URL, SUPABASE_AUSSEN } from "../_geteilt/umgebung.ts";

const KOPF_FREMD = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, mcp-protocol-version, mcp-session-id", "access-control-allow-methods": "GET, POST, OPTIONS", "access-control-expose-headers": "www-authenticate, mcp-session-id" };
const NACHWEIS = `${APP_URL}/.well-known/oauth-protected-resource/mcp`;

const namen = new Map<string, string>();
async function kiName(client: string): Promise<string> {
  if (!namen.has(client)) {
    const { data } = await dienst.auth.admin.oauth.getClient(client);
    namen.set(client, (data?.client_name ?? "Deine KI").slice(0, 60));
  }
  return namen.get(client)!;
}

type Teil = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
type Antwort = { content: Teil[]; isError?: boolean };
/** Mit `bild` (JPEG als Base64) sieht die KI selbst, was sie gestaltet hat */
type Inhalt = string | { text: string; bild: string };
const antworten = (i: Inhalt): Antwort => ({ content: typeof i === "string" ? [{ type: "text", text: i }] : [{ type: "text", text: i.text }, { type: "image", data: i.bild, mimeType: "image/jpeg" }] });

function bauen(p: Person, ki: string): McpServer {
  const s = new McpServer({ name: "funnel", title: "funnel", version: "1.0.0", websiteUrl: APP_URL }, { instructions: GRUNDREGELN });

  // Claude und ChatGPT richten sich nach readOnlyHint: Lesen darf ohne Rückfrage laufen, alles andere gilt als Schreiben.
  // Die Voreinstellung selbst legt das Programm der Person fest, der Server kann sie nicht setzen.
  /** Fehler als verständlichen Text zurückgeben, Unerwartetes nur ins Log */
  const werkzeug = <T extends z.ZodRawShape>(name: string, title: string, description: string, inputSchema: T, art: "lesen" | "vorschlagen" | "zeichnen", tun: (e: z.infer<z.ZodObject<T>>) => Promise<Inhalt>, _meta?: Record<string, unknown>) => {
    const annotations = { title, readOnlyHint: art === "lesen", destructiveHint: false, idempotentHint: art === "lesen", openWorldHint: art === "vorschlagen" };
    // deno-lint-ignore no-explicit-any
    s.registerTool(name, { title, description, inputSchema: z.strictObject(inputSchema) as any, annotations, _meta }, (async (e: any): Promise<Antwort> => {
      try {
        return antworten(await tun(e));
      } catch (f) {
        if (f instanceof Hinweis) return { ...antworten(f.message), isError: true };
        melden(`mcp/${name}`, f);
        return { ...antworten("Das hat gerade nicht geklappt. Bitte in einer Minute noch einmal versuchen."), isError: true };
      }
    // deno-lint-ignore no-explicit-any
    }) as any);
  };

  // Alle Abfragen über p.db laufen mit dem Token der Person, RLS gilt also auch hier.
  const konten = () => lesen<Konto[]>(p.db.from("werbekonten").select("*").eq("aktiv", true).order("name"));
  /** Name je Workspace, nur wenn die Person mehrere hat. Sonst wäre er überflüssig. */
  const workspaces = async () => {
    const b = await lesen<{ id: string; name: string }[]>(p.db.from("betriebe").select("id, name"));
    return new Map(b.length > 1 ? b.map((x) => [x.id, x.name]) : []);
  };
  const waehlen = async (id: string | undefined, anbieter?: "meta" | "google"): Promise<Konto> => {
    const alle = (await konten()).filter((k) => !anbieter || k.anbieter === anbieter);
    if (!alle.length) throw new Hinweis(`Es ist noch kein Werbekonto${anbieter ? ` von ${NETZE[anbieter].name}` : ""} verbunden und ausgewählt. Das geht hier: ${APP_URL}`);
    if (!id && alle.length > 1) {
      const w = await workspaces();
      throw new Hinweis(`Welches Konto? Gib die ID an:\n${alle.map((k) => `- ${w.has(k.betrieb_id) ? `${w.get(k.betrieb_id)}: ` : ""}${k.name} (${NETZE[k.anbieter].name}): ${k.id}`).join("\n")}`);
    }
    const k = id ? alle.find((x) => x.id === id) : alle[0];
    if (!k) throw new Hinweis("Dieses Werbekonto ist nicht verbunden oder nicht ausgewählt.");
    return k;
  };

  const konto = z.string().uuid().optional().describe("ID des Werbekontos aus ueberblick. Weglassen, wenn es nur eins gibt.");
  const STATUS = { laeuft: "läuft", pausiert: "pausiert", beendet: "beendet", in_pruefung: "wird geprüft", problem: "hat ein Problem, bitte im Werbekonto nachsehen" };

  // ------------------------------------------------------------ Lesen (kostenlos)

  werkzeug("ueberblick", "Überblick", "Zeigt je Workspace (eine Firma), welche Werbekonten verbunden sind, ob das Abo läuft, welche Vorschläge auf Freigabe warten und was der nächste Schritt ist. Immer zuerst aufrufen.", {}, "lesen", async () => {
    const [betriebe, k, v, f] = await Promise.all([
      lesen<{ id: string; name: string; warnung_ab_cent: number | null }[]>(p.db.from("betriebe").select("id, name, warnung_ab_cent").order("erstellt_am")),
      konten(),
      lesen<{ betrieb_id: string; anbieter: "meta" | "google"; status: string }[]>(p.db.from("verbindungen").select("betrieb_id, anbieter, status")),
      lesen<{ id: string; betrieb_id: string; titel: string }[]>(p.db.from("freigaben").select("id, betrieb_id, titel").eq("status", "offen").gt("laeuft_ab", new Date().toISOString()).limit(20)),
    ]);
    const abos = await Promise.all(betriebe.map((b) => hatAbo(b.id)));
    const zeilen = [`Heute ist der ${datum(heute())}.`];
    if (betriebe.length > 1) zeilen.push(`Es gibt ${betriebe.length} Workspaces, jeder ist eine eigene Firma. Klär zuerst, um welche es geht, und vermische sie nicht.`);
    for (const [i, b] of betriebe.entries()) {
      zeilen.push(`Workspace: ${b.name}. ${abos[i] ? `Abo läuft: Lesen und Vorschläge sind möglich.${b.warnung_ab_cent ? ` Budget-Warnung ab ${euro(b.warnung_ab_cent)} am Tag je Werbekonto.` : ""}` : "Kostenlos: Berichte lesen. Vorschläge für Anzeigen gehören zum Abo."}`);
      const meine = k.filter((x) => x.betrieb_id === b.id);
      for (const x of meine) zeilen.push(`- Werbekonto ${x.name} (${NETZE[x.anbieter].name}, ${x.waehrung}), ID ${x.id}`);
      if (!meine.length) zeilen.push(`- Noch kein Werbekonto verbunden und ausgewählt. Das geht hier: ${link(b.id)}`);
      for (const x of v.filter((x) => x.betrieb_id === b.id && x.status === "erneuern")) zeilen.push(`- Achtung: Die Verbindung zu ${NETZE[x.anbieter].name} ist abgelaufen. Neu verbinden: ${link(b.id)}`);
      for (const x of f.filter((x) => x.betrieb_id === b.id)) zeilen.push(`- Wartet auf Freigabe: ${x.titel}: ${APP_URL}/freigabe/${x.id}`);
    }
    zeilen.push(`Nächster Schritt: ${!k.length ? "ein Werbekonto verbinden." : f.length ? "die offenen Vorschläge ansehen." : "Bericht ansehen oder die nächste Anzeige planen."}`);
    return zeilen.join("\n");
  });

  werkzeug("anleitung", "Anleitung", "Bewährtes Vorgehen von funnel. Vor dem Schreiben von Anzeigen, Seiten oder Auswertungen das passende Thema lesen: erste_anzeige (der ganze Weg), anzeigen_bauen (Texte, Suchbegriffe), bilder_gestalten (Anzeigenbilder selbst entwerfen), seite_zur_anzeige, wochencheck, nachfragen (wenn das Programm zu oft um Erlaubnis fragt).",
    { thema: z.enum(Object.keys(THEMEN) as [keyof typeof THEMEN]) }, "lesen", (e) => Promise.resolve(THEMEN[e.thema]));

  werkzeug("bericht", "Bericht lesen", "Zahlen eines Werbekontos: ausgegebenes Geld, wie oft gezeigt, Klicks, Anfragen und Käufe, dazu der Vergleich mit dem Zeitraum davor.", {
    konto, zeitraum: z.enum(ZEITRAEUME).default("letzte_7_tage"), je: z.enum(["konto", "kampagne", "anzeige"]).default("kampagne"),
  }, "lesen", async (e) => {
    const k = await waehlen(e.konto);
    return berichtText(k, await bericht(k, e.je, zeitraum(e.zeitraum)), e.je);
  });

  werkzeug("kampagnen", "Kampagnen ansehen", "Liste der Kampagnen mit ID, Status, Tagesbudget und Ende.", { konto }, "lesen", async (e) => {
    const k = await waehlen(e.konto);
    const liste = await mitZugang(k, (zg) => NETZE[k.anbieter].kampagnen(k, zg));
    if (!liste.length) return `In ${k.name} gibt es noch keine Kampagne.`;
    // Erst alles, was nicht pausiert oder beendet ist: Bei langen Listen darf Laufendes nie hinten herausfallen.
    const ruht = (c: { status: string }) => Number(c.status === "pausiert" || c.status === "beendet");
    const gezeigt = [...liste].sort((a, b) => ruht(a) - ruht(b)).slice(0, 60), rest = liste.length - gezeigt.length;
    return [`Kampagnen in ${k.name} (${NETZE[k.anbieter].name}):`, ...gezeigt.map((c) => `- ${c.name} [${c.id}]: ${STATUS[c.status]}${c.tagesbudget_cent ? `, ${euro(c.tagesbudget_cent, k.waehrung)} am Tag` : ""}${c.ende ? `, bis ${datum(c.ende)}` : ""}`), ...(rest ? [`Dazu ${rest} weitere, ältere Kampagnen, die hier nicht stehen.`] : [])].join("\n");
  });

  werkzeug("bilder", "Bilder ansehen", "Bilder, die schon in funnel liegen, mit ID. Neue Bilder bringst du selbst hinein: mit bild_gestalten (selbst entwerfen) oder bild_holen (fertiges Bild). Bilder gehören immer zu einem Workspace.", { konto }, "lesen", async (e) => {
    const nur = e.konto ? (await waehlen(e.konto)).betrieb_id : undefined;
    const [betriebe, b] = await Promise.all([
      lesen<{ id: string; name: string }[]>(p.db.from("betriebe").select("id, name").order("erstellt_am")),
      lesen<{ id: string; betrieb_id: string; name: string; breite: number; hoehe: number }[]>(p.db.from("bilder").select("id, betrieb_id, name, breite, hoehe").order("erstellt_am", { ascending: false }).limit(200)),
    ]);
    return betriebe.filter((x) => !nur || x.id === nur).map((w) => {
      const meine = b.filter((x) => x.betrieb_id === w.id).slice(0, 50), kopf = betriebe.length > 1 ? `Workspace ${w.name}. ` : "", hoch = `Neue Bilder legst du selbst an, mit bild_gestalten oder bild_holen. Nur für Fotos, die allein auf dem Handy der Person liegen: ${link(w.id, "bilder")}`;
      return meine.length ? [`${kopf}Bilder:`, ...meine.map((x) => `- ${x.name} [${x.id}], ${x.breite} × ${x.hoehe}${x.hoehe > x.breite ? ", hochkant" : x.hoehe === x.breite ? ", quadratisch" : ", quer"}`), hoch].join("\n") : `${kopf}Noch keine Bilder da. ${hoch}`;
    }).join("\n");
  });

  werkzeug("freigaben", "Freigaben ansehen", "Stand der letzten Vorschläge: wartet, freigegeben und gestartet, abgelehnt oder nicht geklappt. Hier nachsehen, bevor du sagst, dass etwas läuft.", {}, "lesen", async () => {
    const [w, f] = await Promise.all([
      workspaces(),
      lesen<{ id: string; betrieb_id: string; titel: string; art: string; status: string; meldung: string; laeuft_ab: string }[]>(p.db.from("freigaben").select("id, betrieb_id, titel, art, status, meldung, laeuft_ab").order("erstellt_am", { ascending: false }).limit(15)),
    ]);
    if (!f.length) return "Es gibt noch keine Vorschläge.";
    const ART: Record<string, string> = { anlegen: "neue Anzeige", starten: "einschalten", pausieren: "pausieren", budget: "Budget ändern" };
    return f.map((x) => {
      const abgelaufen = x.status === "offen" && x.laeuft_ab < new Date().toISOString();
      const stand = abgelaufen ? "abgelaufen, bitte neu vorschlagen" : { offen: `wartet auf Freigabe: ${APP_URL}/freigabe/${x.id}`, laeuft: "wird gerade ausgeführt", erledigt: "freigegeben und ausgeführt", abgelehnt: "abgelehnt", fehler: `nicht geklappt. ${x.meldung}` }[x.status];
      return `- ${w.has(x.betrieb_id) ? `${w.get(x.betrieb_id)}: ` : ""}${x.titel} (${ART[x.art]}): ${stand}`;
    }).join("\n");
  });

  // ------------------------------------------------------------ Bilder von der KI

  const bildname = z.string().trim().min(2).max(120).describe("Kurzer Name, unter dem die Person das Bild wiederfindet, z. B. Welpenkurs, Wiese");
  const bildFertig = (b: Ergebnis, name: string) => ({
    text: [
      b.id ? `Das Bild „${name}“ liegt in funnel, ID ${b.id}, ${b.breite} × ${b.hoehe}. Die ID kommt bei meta_anzeige_vorschlagen in "bild". Veröffentlicht ist noch nichts.` : `Probe, noch nicht gespeichert (${b.breite} × ${b.hoehe}). Passt alles, noch einmal mit nur_ansehen=false schicken.`,
      ...b.hinweise.map((h) => `Bitte prüfen: ${h}`),
    ].join("\n"),
    bild: b.klein,
  });

  werkzeug("bild_gestalten", "Anzeigenbild gestalten", `Du entwirfst das Anzeigenbild selbst als SVG, funnel macht daraus ein fertiges JPEG und legt es im Workspace ab. Die Person muss nichts hochladen. Vorher anleitung (bilder_gestalten) lesen. Du bekommst das Ergebnis als Bild zurück: ansehen, verbessern, erst dann vorschlagen. Schriften: ${SCHRIFTEN.join(", ")}. Fotos aus funnel mit <image href="foto:BILD-ID">. Kein <style>, kein HTML, keine Emojis.`, {
    konto, name: bildname,
    format: z.enum(Object.keys(FORMATE) as [keyof typeof FORMATE]).default("hochkant").describe("hochkant 1080 × 1350 (Standard), quadrat 1080 × 1080, story 1080 × 1920"),
    svg: z.string().min(20).max(60_000).describe('Vollständiges <svg viewBox="0 0 1080 1350">…</svg> in der Größe des Formats. <text data-breite="900"> bricht langen Text von selbst um.'),
    nur_ansehen: z.boolean().default(false).describe("true zeigt nur eine Probe und speichert nichts. Gut für den ersten Versuch."),
  }, "zeichnen", async (e) => bildFertig(await (await import("../_geteilt/bild/ablegen.ts")).gestalten(p, ki, await waehlen(e.konto, "meta"), e), e.name));

  werkzeug("bild_holen", "Fertiges Bild übernehmen", "Übernimmt ein fertiges Bild (JPG, PNG, WebP) in den Workspace, ohne dass die Person etwas hochladen muss: ein Bild, das du selbst erzeugt hast, ein Ergebnis aus einem verbundenen Bilddienst oder ein Foto von der Webseite des Betriebs. Entweder adresse oder datei angeben. Nur Bilder nehmen, die der Betrieb verwenden darf, keine Treffer aus der Bildersuche.", {
    konto, name: bildname,
    adresse: z.string().max(4000).optional().describe("Direkte https-Adresse der Bilddatei, ohne Anmeldung abrufbar"),
    datei: z.object({ download_url: z.string().max(4000), file_id: z.string().max(500), mime_type: z.string().max(100).optional(), file_name: z.string().max(500).optional() }).optional().describe("Nur in ChatGPT: das erzeugte oder angehängte Bild aus dem Gespräch. Andere Programme nutzen adresse."),
  }, "zeichnen", async (e) => {
    const quelle = e.datei?.download_url ?? e.adresse;
    if (!quelle) throw new Hinweis("Es kam kein Bild an. In ChatGPT das Bild aus dem Gespräch als datei übergeben und es noch einmal versuchen, sonst eine https-Adresse als adresse. Geht beides nicht, gestalte das Bild mit bild_gestalten.");
    return bildFertig(await (await import("../_geteilt/bild/ablegen.ts")).uebernehmen(p, ki, await waehlen(e.konto, "meta"), e.name, quelle), e.name);
  }, { "openai/fileParams": ["datei"] });

  // ------------------------------------------------------------ Vorschlagen (Abo)

  const tagesbudget_euro = z.number().min(1).max(100_000).describe("Tagesbudget in der Währung des Kontos, von der Person genannt oder bestätigt");
  const ende = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Letzter Tag, JJJJ-MM-TT. Üblich: 14 Tage nach heute.");
  const ziel_url = z.string().url().max(1000).describe("Seite, auf die die Anzeige führt. Muss mit https:// beginnen.");
  const titel = z.string().min(3).max(120).describe("Name, unter dem die Person die Anzeige wiederfindet, z. B. Welpenkurs Februar");
  const sonderthema = z.boolean().describe("true, wenn es um Stellenanzeigen, Wohnungen, Kredite, Finanzen, soziale Themen, Wahlen oder Politik geht");

  const rahmen = (e: { ende: string; ziel_url: string; sonderthema: boolean }) => {
    if (e.sonderthema) throw new Hinweis("Stellenanzeigen, Wohnungen, Kredite, Finanzen, soziale Themen und Politik haben eigene Regeln und gehen mit funnel noch nicht.");
    if (!URL.canParse(e.ziel_url) || new URL(e.ziel_url).protocol !== "https:") throw new Hinweis("Die Zielseite muss mit https:// beginnen.");
    if (Number.isNaN(Date.parse(e.ende)) || e.ende <= heute()) throw new Hinweis(`Das Ende muss in der Zukunft liegen. Heute ist der ${datum(heute())}.`);
    if (e.ende > plusTage(heute(), 92)) throw new Hinweis("Bitte höchstens drei Monate planen. Verlängern geht jederzeit.");
  };
  const fertig = ({ id, warnung }: { id: string; warnung: string }, was: string, k: Konto, cent?: number, bis?: string) => [
    `Der Vorschlag liegt bereit, es ist noch nichts gestartet: ${was}.`,
    cent && bis ? `Kosten: im Schnitt ${euro(cent, k.waehrung)} am Tag, zusammen etwa ${euro(cent * tageBis(heute(), bis), k.waehrung)} bis ${datum(bis)}. An einzelnen Tagen kann es mehr oder weniger sein.` : "",
    warnung && `Achtung, das bitte der Person sagen: ${warnung}`,
    `Ansehen und freigeben (nur die Person selbst, gilt 3 Tage): ${APP_URL}/freigabe/${id}`,
  ].filter(Boolean).join("\n");

  werkzeug("meta_anzeige_vorschlagen", "Facebook- und Instagram-Anzeige vorschlagen", "Bereitet eine Kampagne mit 1 bis 3 Bildanzeigen vor. Gehört zum Abo. Startet nichts: Die Person sieht alles in funnel und gibt es dort frei. Bilder legst du vorher selbst an (bild_gestalten oder bild_holen), die Person muss nichts hochladen. Vorher anleitung (anzeigen_bauen) lesen und Text, Ziel, Budget und Ende mit der Person klären.", {
    konto, titel, ziel_url, tagesbudget_euro, ende, sonderthema,
    ort: z.string().min(2).max(80).describe("Stadt, in deren Umgebung die Anzeige gezeigt wird"),
    umkreis_km: z.number().int().refine((n) => n === 0 || (n >= 17 && n <= 80), "0 oder 17 bis 80").describe("0 = nur die Stadt selbst, sonst 17 bis 80 km"),
    alter_ab: z.number().int().min(18).max(65).default(18), alter_bis: z.number().int().min(18).max(65).default(65).describe("65 heißt 65 und älter"),
    knopf: z.enum(Object.keys(KNOEPFE) as [keyof typeof KNOEPFE]).default("mehr_dazu"),
    auftraggeber: z.string().min(2).max(200).describe("Name des Betriebs aus dem Impressum. Meta zeigt ihn als Auftraggeber an (Pflicht in der EU)."),
    seite: z.string().optional().describe("Name der Facebook-Seite, falls es mehrere gibt"),
    anzeigen: z.array(z.strictObject({ bild: z.string().uuid().describe("ID aus bild_gestalten, bild_holen oder bilder"), text: z.string().min(10).max(1500), ueberschrift: z.string().min(3).max(60) })).min(1).max(3),
  }, "vorschlagen", async (e) => {
    const k = await waehlen(e.konto, "meta");
    if (!(await hatAbo(k.betrieb_id))) throw new Hinweis(aboFehlt(k.betrieb_id));
    rahmen(e);
    if (e.alter_bis < e.alter_ab) throw new Hinweis("Das Alter passt nicht zusammen.");
    const [gespeichert, bilder] = await Promise.all([
      lesen<{ externe_id: string; name: string }[]>(p.db.from("seiten").select("externe_id, name").eq("verbindung_id", k.verbindung_id)),
      lesen<{ id: string }[]>(p.db.from("bilder").select("id").eq("betrieb_id", k.betrieb_id).in("id", e.anzeigen.map((a) => a.bild))),
    ]);
    const seiten = gespeichert.length ? gespeichert : await mitZugang(k, async (zg) => await NETZE.meta.seiten!(k, zg));
    const passend = e.seite ? seiten.filter((s) => s.name.toLowerCase() === e.seite!.toLowerCase()) : seiten;
    if (!seiten.length) throw new Hinweis(`Meta nennt uns für dieses Werbekonto keine Facebook-Seite, ohne sie geht keine Anzeige. Bitte in funnel „Anzeigen erlauben“ oder „Seiten ändern“ anklicken und die Seite bei Facebook auswählen: ${link(k.betrieb_id)}`);
    if (passend.length !== 1) throw new Hinweis(`Welche Facebook-Seite? ${seiten.map((s) => s.name).join(", ")}`);
    const fehlt = e.anzeigen.find((a) => !bilder.some((b) => b.id === a.bild));
    if (fehlt) throw new Hinweis(`Das Bild ${fehlt.bild} gibt es nicht. Mit "bilder" siehst du alle.`);
    const ort = await mitZugang(k, (zg) => ortSuchen(zg, e.ort));
    const cent = Math.round(e.tagesbudget_euro * 100);
    const neu = await vorschlagen(p, ki, k, {
      art: "anlegen", titel: e.titel, tagesbudget_cent: cent, ende: e.ende,
      entwurf: {
        seite_id: passend[0].externe_id, seite_name: passend[0].name, ziel_url: e.ziel_url, ort: { ...ort, umkreis_km: e.umkreis_km }, alter_ab: e.alter_ab, alter_bis: e.alter_bis,
        knopf: e.knopf, auftraggeber: e.auftraggeber, anzeigen: e.anzeigen.map((a) => ({ bild_id: a.bild, text: a.text, ueberschrift: a.ueberschrift })),
      },
    });
    return fertig(neu, `${e.anzeigen.length === 1 ? "eine Anzeige" : `${e.anzeigen.length} Anzeigen`} „${e.titel}“ in ${ort.name}${e.umkreis_km ? ` und ${e.umkreis_km} km drumherum` : ""}`, k, cent, e.ende);
  });

  werkzeug("google_anzeige_vorschlagen", "Google-Anzeige vorschlagen", "Bereitet eine Suchanzeige bei Google vor. Gehört zum Abo. Startet nichts: Die Person sieht alles in funnel und gibt es dort frei. Vorher anleitung (anzeigen_bauen) lesen und Texte, Ziel, Budget und Ende mit der Person klären.", {
    konto, titel, ziel_url, tagesbudget_euro, ende, sonderthema,
    ort: z.string().min(2).max(80).describe("Stadt in Deutschland, um die herum die Anzeige gezeigt wird"), umkreis_km: z.number().int().min(1).max(500).default(25),
    ueberschriften: z.array(z.string().min(2).max(30)).min(3).max(15), beschreibungen: z.array(z.string().min(5).max(90)).min(2).max(4),
    suchbegriffe: z.array(z.string().min(2).max(80).refine((t) => t.trim().split(/\s+/).length <= 10, "höchstens 10 Wörter")).min(1).max(30),
    hoechstgebot_euro: z.number().min(0.1).max(50).default(2).describe("Höchstens so viel kostet ein Klick"),
  }, "vorschlagen", async (e) => {
    const k = await waehlen(e.konto, "google");
    if (!(await hatAbo(k.betrieb_id))) throw new Hinweis(aboFehlt(k.betrieb_id));
    rahmen(e);
    const cent = Math.round(e.tagesbudget_euro * 100);
    const neu = await vorschlagen(p, ki, k, {
      art: "anlegen", titel: e.titel, tagesbudget_cent: cent, ende: e.ende,
      entwurf: { ziel_url: e.ziel_url, ort: { name: e.ort, umkreis_km: e.umkreis_km }, titel: [...new Set(e.ueberschriften)], beschreibungen: [...new Set(e.beschreibungen)], suchbegriffe: [...new Set(e.suchbegriffe.map((t) => t.toLowerCase().trim()))], hoechstgebot_cent: Math.round(e.hoechstgebot_euro * 100) },
    });
    return fertig(neu, `eine Google-Suchanzeige „${e.titel}“ für ${e.ort} und ${e.umkreis_km} km drumherum`, k, cent, e.ende);
  });

  werkzeug("aenderung_vorschlagen", "Änderung vorschlagen", "Bereitet vor, eine Kampagne zu starten, zu pausieren oder ihr Tagesbudget zu ändern. Gehört zum Abo. Wirksam wird es erst, wenn die Person es in funnel freigibt.", {
    konto, kampagne: z.string().regex(/^\d{1,30}$/).describe("ID aus kampagnen"), aenderung: z.enum(["starten", "pausieren", "budget"]),
    tagesbudget_euro: tagesbudget_euro.optional().describe("Neues Tagesbudget, nur bei budget"),
  }, "vorschlagen", async (e) => {
    const k = await waehlen(e.konto);
    if (e.aenderung === "budget" && !e.tagesbudget_euro) throw new Hinweis("Wie hoch soll das neue Tagesbudget sein?");
    const v = { art: e.aenderung, titel: "", kampagne_id: e.kampagne, tagesbudget_cent: e.aenderung === "budget" ? Math.round(e.tagesbudget_euro! * 100) : undefined } as Parameters<typeof vorschlagen>[3];
    const neu = await vorschlagen(p, ki, k, v);
    return fertig(neu, `„${v.titel}“ ${e.aenderung === "budget" ? `von ${euro(v.budget_vorher_cent!, k.waehrung)} auf ${euro(v.tagesbudget_cent!, k.waehrung)} am Tag ändern` : e.aenderung}`, k);
  });

  // Fertige Einstiege, die manche KI-Programme als Vorlage anbieten
  const einstieg = (name: string, title: string, description: string, text: string) =>
    s.registerPrompt(name, { title, description }, () => ({ messages: [{ role: "user" as const, content: { type: "text" as const, text } }] }));
  einstieg("erste-anzeige", "Meine erste Anzeige", "Schritt für Schritt zur ersten Anzeige", "Ich möchte mit funnel meine erste Anzeige machen. Schau in den Überblick, lies die Anleitung erste_anzeige und stell mir dann höchstens drei Fragen.");
  einstieg("wochencheck", "Wochencheck", "Wie läuft meine Werbung?", "Mach mit funnel den Wochencheck: Lies die Anleitung wochencheck, hol den Bericht der letzten 7 Tage und sag mir in fünf Sätzen, was gut läuft und was ich tun soll.");
  return s;
}

Deno.serve(async (req) => {
  const weg = new URL(req.url).pathname;
  const mitKopf = (r: Response) => { for (const [k, v] of Object.entries(KOPF_FREMD)) r.headers.set(k, v); return r; };
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: KOPF_FREMD });
    if (weg.endsWith("/ausweis")) {
      return mitKopf(json({ resource: `${APP_URL}/mcp`, authorization_servers: [`${SUPABASE_AUSSEN}/auth/v1`], bearer_methods_supported: ["header"], scopes_supported: ["email"], resource_name: "funnel", resource_documentation: APP_URL }));
    }
    const p = await person(req);
    if (!p?.client) {
      return mitKopf(json({ error: "invalid_token", error_description: "Bitte mit funnel verbinden." }, 401, { "www-authenticate": `Bearer resource_metadata="${NACHWEIS}", scope="email"${req.headers.has("authorization") ? ', error="invalid_token"' : ""}` }));
    }
    if (req.method !== "POST") return mitKopf(json({ error: "Nur POST" }, 405, { allow: "POST" }));
    if (!(await lesen<boolean>(dienst.rpc("aufruf_zaehlen", { u: p.id, hoechstens: 120 })))) return mitKopf(json({ error: "Zu viele Anfragen, bitte kurz warten." }, 429, { "retry-after": "60" }));
    const s = bauen(p, await kiName(p.client));
    const t = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await s.connect(t);
    return mitKopf(new Response(...await (async (r: Response): Promise<[BodyInit | null, ResponseInit]> => [r.body, { status: r.status, headers: new Headers(r.headers) }])(await t.handleRequest(req))));
  } catch (f) {
    melden("mcp", f);
    return mitKopf(json({ error: "Interner Fehler" }, 500));
  }
});

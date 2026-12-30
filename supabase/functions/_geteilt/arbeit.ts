// Alles, was App und MCP-Server gemeinsam tun: Konten öffnen, Berichte rechnen, Vorschläge anlegen und ausführen.
import { datum, euro, Hinweis, melden, zahl } from "./antwort.ts";
import { hatAbo, type Konto, lesen, type Person, protokoll, server, type Zugang, zugangLesen, zugangSpeichern } from "./db.ts";
import { google, googleAnlegen } from "./google.ts";
import { meta, metaAnlegen } from "./meta.ts";
import { type Ebene, type GoogleEntwurf, type MetaEntwurf, type Netz, NeuVerbinden, type Zeile, type Zeitraum } from "./netz.ts";
import { APP_URL, eingerichtet } from "./umgebung.ts";

export const NETZE: Record<"meta" | "google", Netz> = { meta, google };

/** Welche Anbieter darf diese Person verbinden? Mit META_NUR_FUER / GOOGLE_NUR_FUER vorab nur für eigene Tests.
 *  Bei Google heißt leer "niemand": Für fremde Firmen braucht es erst die Zustimmung von Google (siehe google.ts), danach "alle". */
export function verfuegbar(anbieter: "meta" | "google", email: string): boolean {
  if (!eingerichtet[anbieter]()) return false;
  const nur = Deno.env.get(anbieter === "meta" ? "META_NUR_FUER" : "GOOGLE_NUR_FUER");
  if (anbieter === "google") { if (!nur) return false; if (nur.trim().toLowerCase() === "alle") return true; }
  return !nur || nur.toLowerCase().split(/[,\s]+/).includes(email.toLowerCase());
}

/** Führt etwas mit gültigem Zugang aus. Abgelaufene Zugänge werden erneuert oder als "neu verbinden" markiert. */
export async function mitZugang<T>(k: { verbindung_id: string; anbieter: "meta" | "google" }, tun: (z: Zugang) => Promise<T>): Promise<T> {
  try {
    const alt = await zugangLesen(k.verbindung_id);
    const z = await NETZE[k.anbieter].auffrischen(alt);
    if (z.access !== alt.access) await zugangSpeichern(k.verbindung_id, z);
    return await tun(z);
  } catch (f) {
    if (f instanceof NeuVerbinden) await lesen(server.from("verbindungen").update({ status: "erneuern" }).eq("id", k.verbindung_id));
    throw f;
  }
}

// ---------------------------------------------------------------- Zeiträume und Berichte

const TAG = 86_400_000;
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** Heutiges Datum in Deutschland */
export const heute = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());
export const plusTage = (tag: string, n: number) => iso(new Date(Date.parse(tag + "T12:00:00Z") + n * TAG));
export const tageBis = (von: string, bis: string) => Math.round((Date.parse(bis + "T12:00:00Z") - Date.parse(von + "T12:00:00Z")) / TAG) + 1;

export const ZEITRAEUME = ["heute", "gestern", "letzte_7_tage", "letzte_30_tage", "dieser_monat", "letzter_monat"] as const;
export type ZeitName = typeof ZEITRAEUME[number];

export function zeitraum(name: ZeitName, h = heute()): Zeitraum {
  const monat = h.slice(0, 8) + "01";
  switch (name) {
    case "heute": return { von: h, bis: h };
    case "gestern": return { von: plusTage(h, -1), bis: plusTage(h, -1) };
    case "letzte_7_tage": return { von: plusTage(h, -7), bis: plusTage(h, -1) };
    case "letzte_30_tage": return { von: plusTage(h, -30), bis: plusTage(h, -1) };
    case "dieser_monat": return { von: monat, bis: h };
    case "letzter_monat": { const ende = plusTage(monat, -1); return { von: ende.slice(0, 8) + "01", bis: ende }; }
  }
}
export function davor(z: Zeitraum): Zeitraum {
  const n = tageBis(z.von, z.bis);
  return { von: plusTage(z.von, -n), bis: plusTage(z.von, -1) };
}

export interface Bericht { zeit: Zeitraum; zeilen: Zeile[]; summe: Omit<Zeile, "id" | "name">; vorher: Omit<Zeile, "id" | "name"> }
const summe = (z: Zeile[]) => z.reduce((s, r) => ({ ausgaben_cent: s.ausgaben_cent + r.ausgaben_cent, gezeigt: s.gezeigt + r.gezeigt, klicks: s.klicks + r.klicks, anfragen: s.anfragen + r.anfragen, kaeufe: s.kaeufe + r.kaeufe }), { ausgaben_cent: 0, gezeigt: 0, klicks: 0, anfragen: 0, kaeufe: 0 });

export async function bericht(k: Konto, ebene: Ebene, zeit: Zeitraum): Promise<Bericht> {
  return await mitZugang(k, async (z) => {
    const n = NETZE[k.anbieter];
    const [zeilen, vor] = await Promise.all([n.bericht(k, z, ebene, zeit), n.bericht(k, z, "konto", davor(zeit))]);
    return { zeit, zeilen, summe: summe(zeilen), vorher: summe(vor) };
  });
}

// ---------------------------------------------------------------- Vorschläge

export interface Vorschlag {
  art: "anlegen" | "starten" | "pausieren" | "budget"; titel: string; kampagne_id?: string; tagesbudget_cent?: number;
  budget_vorher_cent?: number; ende?: string; entwurf?: MetaEntwurf | GoogleEntwurf;
}

/** Adresse in der App, die gleich im richtigen Workspace landet */
export const link = (betrieb: string, seite = "") => `${APP_URL}/${seite}?w=${betrieb}`;
export const aboFehlt = (betrieb: string) => `Anzeigen anlegen und ändern gehört zum Abo. Berichte lesen bleibt kostenlos. Was enthalten ist, steht hier: ${link(betrieb, "preise")}`;
const schreibenFehlt = (betrieb: string) => `funnel darf in diesem Werbekonto bisher nur lesen. Bitte hier einmal „Anzeigen erlauben“ anklicken: ${link(betrieb)}`;

/** Passt der Vorschlag noch zum Werbekonto? Gibt eine Warnung zurück, wenn die selbst gesetzte Budget-Marke überschritten wird, sonst "". */
async function pruefen(k: Konto, z: Zugang, v: Vorschlag): Promise<string> {
  if (v.art === "pausieren") return "";
  const { warnung_ab_cent: marke } = await lesen<{ warnung_ab_cent: number | null }>(server.from("betriebe").select("warnung_ab_cent").eq("id", k.betrieb_id).single());
  if (v.art === "anlegen" && !marke) return "";
  const alle = await NETZE[k.anbieter].kampagnen(k, z);
  if (v.art !== "anlegen") {
    const diese = alle.find((c) => c.id === v.kampagne_id);
    if (!diese) throw new Hinweis("Diese Kampagne gibt es im Werbekonto nicht mehr.");
    if ((v.art === "starten" ? v.tagesbudget_cent : v.budget_vorher_cent) !== diese.tagesbudget_cent) throw new Hinweis("Das Budget dieser Kampagne hat sich seit dem Vorschlag geändert. Bitte deine KI um einen neuen Vorschlag.");
  }
  if (!marke || (v.art === "budget" && v.tagesbudget_cent! <= v.budget_vorher_cent!)) return "";
  const laufend = alle.filter((c) => ["laeuft", "in_pruefung", "problem"].includes(c.status) && c.id !== v.kampagne_id);
  const summe = laufend.reduce((s, c) => s + (c.pro_tag_cent ?? 0), v.tagesbudget_cent!), unklar = laufend.find((c) => c.pro_tag_cent === null);
  const geld = (cent: number) => euro(cent, k.waehrung);
  if (summe > marke) return `Zusammen mit laufenden Kampagnen wären es ${geld(summe)} am Tag in diesem Werbekonto. Die Budget-Warnung steht auf ${geld(marke)}.`;
  // Im Zweifel nachfragen: Was sich nicht berechnen lässt, zählt nicht als null.
  return unklar ? `„${unklar.name}“ läuft ohne Tagesbudget. Deshalb wissen wir nicht, ob es über der Budget-Warnung von ${geld(marke)} am Tag liegt.` : "";
}

/** Bricht eine Freigabe ab, ohne sie zu verbrauchen: Der Mensch soll erst die Warnung sehen. */
class Rueckfrage extends Error {}

const schluessel = (k: Konto) => `${k.anbieter}:${k.externe_id}`;

export async function vorschlagen(p: Person, ki: string, k: Konto, v: Vorschlag): Promise<{ id: string; warnung: string }> {
  if (!(await hatAbo(k.betrieb_id))) throw new Hinweis(aboFehlt(k.betrieb_id), 402);
  if (!(await lesen<{ schreiben: boolean }>(server.from("verbindungen").select("schreiben").eq("id", k.verbindung_id).single())).schreiben) throw new Hinweis(schreibenFehlt(k.betrieb_id), 403);
  const warnung = await mitZugang(k, async (z) => {
    if (v.art !== "anlegen") {
      const c = (await NETZE[k.anbieter].kampagnen(k, z)).find((x) => x.id === v.kampagne_id);
      if (!c) throw new Hinweis("Diese Kampagne gibt es in dem Konto nicht. Die richtige ID steht in der Kampagnenliste.");
      v.titel = c.name.slice(0, 200) || "Kampagne";
      v.ende = c.ende ?? undefined;
      if (v.art === "budget") {
        if (c.tagesbudget_cent === null) throw new Hinweis("Diese Kampagne hat kein einfaches Tagesbudget. Bitte ändere es direkt beim Anbieter.");
        v.budget_vorher_cent = c.tagesbudget_cent;
      } else v.tagesbudget_cent = c.tagesbudget_cent ?? undefined;
      if (v.art === "starten" && c.tagesbudget_cent === null) throw new Hinweis("Diese Kampagne hat kein Tagesbudget, das funnel prüfen kann. Bitte starte sie direkt beim Anbieter.");
      if (v.art === "starten" && c.status === "laeuft") throw new Hinweis("Diese Kampagne läuft schon.");
      if (v.art === "pausieren" && c.status === "pausiert") throw new Hinweis("Diese Kampagne ist schon pausiert.");
    }
    // Google prüft den ganzen Auftrag, ohne etwas anzulegen. Abgelehnte Texte fallen so schon der KI auf und nicht erst bei der Freigabe.
    if (v.art === "anlegen" && k.anbieter === "google") await googleAnlegen(k, z, { titel: v.titel, tagesbudget_cent: v.tagesbudget_cent!, ende: v.ende! }, v.entwurf as GoogleEntwurf, true);
    return await pruefen(k, z, v);
  });
  const offen = await lesen<unknown[]>(server.from("freigaben").select("id").eq("betrieb_id", k.betrieb_id).eq("status", "offen").gt("laeuft_ab", new Date().toISOString()));
  if (offen.length >= 20) throw new Hinweis(`Es warten schon 20 Vorschläge auf eine Entscheidung. Bitte zuerst einige davon freigeben oder ablehnen, das Werkzeug „freigaben“ zeigt die Links.`);
  const f = await lesen<{ id: string }>(server.from("freigaben").insert({
    betrieb_id: k.betrieb_id, werbekonto_id: k.id, konto_schluessel: schluessel(k), art: v.art, titel: v.titel, kampagne_id: v.kampagne_id, tagesbudget_cent: v.tagesbudget_cent,
    budget_vorher_cent: v.budget_vorher_cent, ende: v.ende, entwurf: v.entwurf ?? {}, angefragt_von: p.id, ki_name: ki,
  }).select("id").single());
  await protokoll({ betrieb_id: k.betrieb_id, user_id: p.id, quelle: "ki", ki_name: ki, aktion: "vorschlag", text: `Vorschlag: ${WAS[v.art]} „${v.titel}“` });
  return { id: f.id, warnung };
}

const WAS = { anlegen: "Anzeige starten", starten: "Kampagne einschalten", pausieren: "Kampagne pausieren", budget: "Budget ändern für" };
const GETAN = { anlegen: "Angelegt und gestartet", starten: "Eingeschaltet", pausieren: "Pausiert", budget: "Budget geändert" };

/** Ein Mensch hat in der App entschieden. Führt genau den gespeicherten Inhalt aus, und das höchstens einmal. `trotzdem`: Budget-Warnung gesehen. */
export async function entscheiden(p: Person, id: string, ja: boolean, trotzdem = false): Promise<{ status: string; meldung: string }> {
  if (p.client) throw new Hinweis("Freigeben kann nur ein Mensch in der App.", 403);
  // RLS stellt sicher, dass der Vorschlag zum eigenen Betrieb gehört
  const f = await lesen(p.db.from("freigaben").select("*").eq("id", id).maybeSingle());
  if (!f) throw new Hinweis("Diesen Vorschlag gibt es nicht.", 404);
  const k = await lesen<Konto>(server.from("werbekonten").select("*").eq("id", f.werbekonto_id).single());
  if (ja && !(await hatAbo(f.betrieb_id))) throw new Hinweis("Zum Freigeben brauchst du das Abo.", 402);
  if (ja && !k.aktiv) throw new Hinweis("Dieses Werbekonto ist in funnel ausgeschaltet.");
  // Hängt eine alte Ausführung (Server mittendrin beendet), gibt sie das Konto nach zehn Minuten wieder frei
  if (ja) await lesen(server.from("freigaben").update({ status: "fehler", meldung: "Das wurde unterbrochen. Schau im Werbekonto nach, bevor du es noch einmal versuchst." })
    .eq("konto_schluessel", schluessel(k)).eq("status", "laeuft").lt("entschieden_am", new Date(Date.now() - 600_000).toISOString()));
  // Nur eine Anfrage gewinnt: doppelte Klicks lösen nichts doppelt aus. Je Werbekonto läuft immer nur eine Freigabe (freigaben_nacheinander).
  const { data: meine, error } = await server.from("freigaben").update({ status: ja ? "laeuft" : "abgelehnt", entschieden_von: p.id, entschieden_am: new Date().toISOString() })
    .eq("id", id).eq("status", "offen").gt("laeuft_ab", new Date().toISOString()).select("id");
  if (error?.code === "23505") throw new Hinweis("Für dieses Werbekonto wird gerade schon etwas ausgeführt. Bitte versuch es gleich noch einmal.", 409);
  if (error) throw new Error("Datenbank: " + error.message);
  if (!meine.length) throw new Hinweis("Dieser Vorschlag ist schon entschieden oder abgelaufen.", 409);
  if (!ja) {
    await protokoll({ betrieb_id: f.betrieb_id, user_id: p.id, quelle: "app", aktion: "abgelehnt", text: `Abgelehnt: ${WAS[f.art as keyof typeof WAS]} „${f.titel}“` });
    return { status: "abgelehnt", meldung: "" };
  }
  const v: Vorschlag = { art: f.art, titel: f.titel, kampagne_id: f.kampagne_id ?? undefined, tagesbudget_cent: f.tagesbudget_cent ?? undefined, budget_vorher_cent: f.budget_vorher_cent ?? undefined, ende: f.ende ?? undefined, entwurf: f.entwurf };
  let status = "erledigt", meldung = "", kampagne = f.kampagne_id as string | null;
  try {
    if (v.ende && v.ende < heute() && v.art !== "pausieren") throw new Hinweis("Das Enddatum liegt in der Vergangenheit.");
    kampagne = await mitZugang(k, async (z) => {
      const warnung = await pruefen(k, z, v);
      if (warnung && !trotzdem) throw new Rueckfrage(warnung);
      const n = NETZE[k.anbieter];
      if (v.art === "starten") await n.starten(k, z, v.kampagne_id!);
      else if (v.art === "pausieren") await n.pausieren(k, z, v.kampagne_id!);
      else if (v.art === "budget") await n.budget(k, z, v.kampagne_id!, v.tagesbudget_cent!);
      else {
        const a = { titel: v.titel, tagesbudget_cent: v.tagesbudget_cent!, ende: v.ende! };
        return k.anbieter === "meta" ? await metaAnlegen(k, z, a, v.entwurf as MetaEntwurf, bildLaden) : await googleAnlegen(k, z, a, v.entwurf as GoogleEntwurf);
      }
      return v.kampagne_id!;
    });
  } catch (e) {
    if (e instanceof Rueckfrage) {
      await lesen(server.from("freigaben").update({ status: "offen", entschieden_von: null, entschieden_am: null }).eq("id", id).eq("status", "laeuft"));
      return { status: "warnung", meldung: e.message };
    }
    status = "fehler";
    melden("freigabe", e);
    meldung = e instanceof Hinweis ? e.message : "Der Anbieter hat gerade nicht richtig geantwortet. Schau im Werbekonto nach, bevor du es noch einmal versuchst.";
  }
  await lesen(server.from("freigaben").update({ status, meldung, kampagne_id: kampagne }).eq("id", id));
  await protokoll({ betrieb_id: f.betrieb_id, user_id: p.id, quelle: "app", aktion: f.art, ok: status === "erledigt",
    text: status === "erledigt" ? `${GETAN[f.art as keyof typeof GETAN]}: „${f.titel}“${f.tagesbudget_cent ? `, ${euro(f.tagesbudget_cent)} am Tag` : ""}${f.ende ? `, bis ${datum(f.ende)}` : ""}` : `Nicht geklappt: „${f.titel}“. ${meldung}` });
  return { status, meldung };
}

async function bildLaden(id: string, betrieb: string): Promise<{ daten: Uint8Array; name: string }> {
  const b = await lesen<{ pfad: string; name: string } | null>(server.from("bilder").select("pfad, name").eq("id", id).eq("betrieb_id", betrieb).maybeSingle());
  if (!b) throw new Hinweis("Ein Bild aus dem Vorschlag wurde gelöscht.");
  if (!new RegExp(`^${betrieb}/[A-Za-z0-9_-]+\\.(jpg|jpeg|png)$`).test(b.pfad)) throw new Error("Bild: ungültiger Pfad");
  const { data, error } = await server.storage.from("bilder").download(b.pfad);
  if (error) throw new Error("Bild: " + error.message);
  return { daten: new Uint8Array(await data.arrayBuffer()), name: b.name };
}

// ---------------------------------------------------------------- Verbindung nach der Anmeldung speichern

export async function verbindungSpeichern(p: Person, betrieb: string, anbieter: "meta" | "google", code: string, pruefwort: string, rueckruf: string): Promise<void> {
  const n = NETZE[anbieter];
  const a = await n.einloesen({ code, pruefwort, rueckruf });
  const { konten, seiten } = await n.konten(a.zugang);
  if (!konten.length) throw new Hinweis(`Bei ${n.name} haben wir kein Werbekonto gefunden, auf das du Zugriff hast.`);
  const v = await lesen<{ id: string }>(server.from("verbindungen").upsert({
    betrieb_id: betrieb, anbieter, externe_id: a.externe_id, name: a.name, schreiben: a.schreiben, status: "aktiv", verbunden_von: p.id, verbunden_am: new Date().toISOString(), laeuft_ab: a.laeuft_ab ?? null,
  }, { onConflict: "betrieb_id,anbieter,externe_id" }).select("id").single());
  await zugangSpeichern(v.id, a.zugang);
  await kontenSpeichern(betrieb, v.id, anbieter, konten, seiten);
  await protokoll({ betrieb_id: betrieb, user_id: p.id, quelle: "app", aktion: "verbunden", text: `${n.name} verbunden (${konten.length === 1 ? "1 Konto" : `${konten.length} Konten`})` });
}

async function kontenSpeichern(betrieb: string, verbindung: string, anbieter: "meta" | "google", konten: Awaited<ReturnType<Netz["konten"]>>["konten"], seiten: Awaited<ReturnType<Netz["konten"]>>["seiten"]) {
  const alt = await lesen<{ externe_id: string }[]>(server.from("werbekonten").select("externe_id").eq("verbindung_id", verbindung));
  const bekannt = new Set(alt.map((x) => x.externe_id)), da = new Set(konten.map((x) => x.externe_id));
  const weg = [...bekannt].filter((x) => !da.has(x));
  if (weg.length) await lesen(server.from("werbekonten").delete().eq("verbindung_id", verbindung).in("externe_id", weg));
  await lesen(server.from("werbekonten").upsert(konten.map((k) => ({ betrieb_id: betrieb, verbindung_id: verbindung, anbieter, externe_id: k.externe_id, name: k.name, waehrung: k.waehrung, verwaltung_id: k.verwaltung_id ?? null })), { onConflict: "verbindung_id,externe_id" }));
  // Nur ein Konto? Dann gibt es nichts auszuwählen.
  if (konten.length === 1 && !bekannt.size) await lesen(server.from("werbekonten").update({ aktiv: true }).eq("verbindung_id", verbindung));
  await lesen(server.from("seiten").delete().eq("verbindung_id", verbindung));
  if (seiten.length) await lesen(server.from("seiten").insert(seiten.map((s) => ({ betrieb_id: betrieb, verbindung_id: verbindung, externe_id: s.externe_id, name: s.name, instagram_id: s.instagram_id ?? null }))));
}

export async function trennen(verbindung: { id: string; betrieb_id: string; anbieter: "meta" | "google" }, wer: { user_id?: string; quelle: "app" | "system" }) {
  // Beim Anbieter abmelden, soweit möglich. Unsere Kopie löschen wir in jedem Fall.
  // Dort gilt die Erlaubnis für funnel als Ganzes: Hängt dieselbe Anmeldung noch an einem anderen Workspace, muss sie bestehen bleiben.
  // Google nennt uns keine Nutzerkennung, dort zählt, wer verbunden hat.
  const { externe_id, verbunden_von } = await lesen<{ externe_id: string; verbunden_von: string }>(server.from("verbindungen").select("externe_id, verbunden_von").eq("id", verbindung.id).single());
  const gleiche = server.from("verbindungen").select("id").eq("anbieter", verbindung.anbieter).neq("id", verbindung.id).limit(1);
  const andere = await lesen<unknown[]>(verbindung.anbieter === "meta" ? gleiche.eq("externe_id", externe_id) : gleiche.eq("verbunden_von", verbunden_von));
  if (!andere.length) await mitZugang({ verbindung_id: verbindung.id, anbieter: verbindung.anbieter }, (z) => NETZE[verbindung.anbieter].widerrufen(z)).catch((f) => melden("trennen", f));
  await lesen(server.from("verbindungen").delete().eq("id", verbindung.id));
  await protokoll({ betrieb_id: verbindung.betrieb_id, ...wer, aktion: "getrennt", text: `${NETZE[verbindung.anbieter].name} getrennt, Zugangsdaten gelöscht` });
}

// ---------------------------------------------------------------- Texte für die KI

export function berichtText(k: Konto, b: Bericht, ebene: Ebene): string {
  const z = (r: Omit<Zeile, "id" | "name">) =>
    `${euro(r.ausgaben_cent, k.waehrung)} ausgegeben, ${zahl(r.gezeigt)}-mal gezeigt, ${zahl(r.klicks)} Klicks${r.klicks ? ` (${euro(Math.round(r.ausgaben_cent / r.klicks), k.waehrung)} je Klick)` : ""}, ${zahl(r.anfragen)} Anfragen${r.anfragen ? ` (${euro(Math.round(r.ausgaben_cent / r.anfragen), k.waehrung)} je Anfrage)` : ""}${r.kaeufe ? `, ${zahl(r.kaeufe)} Käufe (${euro(Math.round(r.ausgaben_cent / r.kaeufe), k.waehrung)} je Kauf)` : ""}`;
  return [
    `Werbekonto: ${k.name} (${NETZE[k.anbieter].name}), ${datum(b.zeit.von)} bis ${datum(b.zeit.bis)}`,
    `Zusammen: ${z(b.summe)}`,
    `Zeitraum davor: ${z(b.vorher)}`,
    ...(ebene === "konto" ? [] : b.zeilen.length ? [`Je ${ebene === "kampagne" ? "Kampagne" : "Anzeige"}:`, ...b.zeilen.slice(0, 50).map((r) => `- ${r.name} [${r.id}]: ${z(r)}`)] : ["In diesem Zeitraum wurde nichts gezeigt."]),
    k.anbieter === "meta" ? "Anfragen = Ergebnisse, die Meta als Kontakt, Formular oder Nachricht zählt. Käufe stehen extra dabei, wenn Meta welche gemessen hat." : "Anfragen = alle Conversions aus Google Ads, die kein Kauf sind, zum Beispiel Formulare oder Anrufe. Käufe stehen extra dabei, wenn Google welche gemessen hat.",
  ].join("\n");
}

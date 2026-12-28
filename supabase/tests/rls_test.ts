// Prüft die Zugriffsregeln der Datenbank mit echten Anmeldungen: eigener Betrieb, fremder Betrieb, KI, ohne Anmeldung.
import { admin, betriebVon, gleich, kiAnmelden, mitToken, type Nutzer, neuerNutzer, OEFFENTLICH, URL_, wahr } from "./hilfe.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const TABELLEN = ["betriebe", "mitglieder", "einladungen", "verbindungen", "zugangsdaten", "werbekonten", "seiten", "bilder",
  "freigaben", "protokoll", "abos", "anmeldungen", "loeschanfragen", "aufrufe"];

async function fuellen(n: Nutzer) {
  const b = await betriebVon(n);
  const ok = async (p: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await p; if (error) throw error; return data; };
  const v = await ok(admin.from("verbindungen").insert({ betrieb_id: b, anbieter: "meta", externe_id: "1", name: "Meta" }).select().single());
  await ok(admin.from("zugangsdaten").insert({ verbindung_id: v.id, geheim: "streng-geheim" }));
  const k = await ok(admin.from("werbekonten").insert({ betrieb_id: b, verbindung_id: v.id, anbieter: "meta", externe_id: "act_1", name: "Konto", aktiv: true }).select().single());
  await ok(admin.from("werbekonten").insert({ betrieb_id: b, verbindung_id: v.id, anbieter: "meta", externe_id: "act_2", name: "Privat" }));
  await ok(admin.from("seiten").insert({ betrieb_id: b, verbindung_id: v.id, externe_id: "9", name: "Seite" }));
  await ok(admin.from("bilder").insert({ betrieb_id: b, pfad: `${b}/bild.jpg`, name: "bild", breite: 1, hoehe: 1 }));
  const f = await ok(admin.from("freigaben").insert({ betrieb_id: b, werbekonto_id: k.id, konto_schluessel: "meta:act_1", art: "starten", kampagne_id: "1", titel: "K", tagesbudget_cent: 500 }).select().single());
  await ok(admin.from("protokoll").insert({ betrieb_id: b, user_id: n.id, quelle: "app", aktion: "test", text: "Test" }));
  await ok(admin.from("abos").insert({ betrieb_id: b, status: "kein" }));
  await ok(admin.from("anmeldungen").insert({ zustand_hash: crypto.randomUUID(), betrieb_id: b, user_id: n.id, anbieter: "meta", pruefwort: "x" }));
  return { b, v: v.id, k: k.id, f: f.id };
}

const [anna, ben] = await Promise.all([neuerNutzer("anna"), neuerNutzer("ben")]);
const [A, B] = await Promise.all([fuellen(anna), fuellen(ben)]);
const ki = await kiAnmelden(anna);
const kiDb = mitToken(ki.token);

const sicht = async (db: any, t: string) => { const { data, error } = await db.from(t).select("*"); return error ? "gesperrt" : data.length; };

Deno.test("jede Tabelle hat RLS und nichts ist für Unangemeldete offen", async () => {
  const ohne = createClient(URL_, OEFFENTLICH, { auth: { persistSession: false } });
  for (const t of TABELLEN) gleich(await sicht(ohne, t), "gesperrt", `ohne Anmeldung: ${t}`);
});

Deno.test("Anna sieht nur ihren Betrieb, nie Zugangsdaten", async () => {
  gleich(await sicht(anna.db, "werbekonten"), 2, "Anna: werbekonten");
  for (const t of ["betriebe", "mitglieder", "verbindungen", "seiten", "bilder", "freigaben", "protokoll", "abos"]) {
    gleich(await sicht(anna.db, t), 1, `Anna: ${t}`);
  }
  for (const t of ["zugangsdaten", "anmeldungen", "loeschanfragen", "aufrufe"]) gleich(await sicht(anna.db, t), "gesperrt", `Anna: ${t}`);
  const { data } = await anna.db.from("betriebe").select("id").eq("id", B.b);
  gleich(data, [], "Bens Betrieb");
});

Deno.test("Anna kann bei Ben nichts ändern", async () => {
  await anna.db.from("betriebe").update({ name: "gekapert" }).eq("id", B.b);
  await anna.db.from("werbekonten").update({ aktiv: false }).eq("id", B.k);
  await anna.db.from("mitglieder").delete().eq("betrieb_id", B.b);
  const e = await anna.db.from("einladungen").insert({ betrieb_id: B.b, email: "x@beispiel.test" });
  wahr(e.error, "Einladung in fremden Betrieb muss scheitern");
  const i = await anna.db.from("bilder").insert({ betrieb_id: B.b, pfad: `${B.b}/x.jpg`, name: "x", breite: 1, hoehe: 1 });
  wahr(i.error, "Bild in fremden Betrieb muss scheitern");
  const { data } = await admin.from("betriebe").select("name").eq("id", B.b).single();
  gleich(data!.name, "Mein Betrieb", "Name bei Ben");
  const { data: k } = await admin.from("werbekonten").select("aktiv").eq("id", B.k).single();
  gleich(k!.aktiv, true, "Konto bei Ben");
});

Deno.test("Anna kann Abo, Freigaben, Protokoll, Verbindungen nicht selbst schreiben", async () => {
  const versuche = [
    anna.db.from("abos").update({ status: "active", bezahlt_bis: "2099-01-01" }).eq("betrieb_id", A.b),
    anna.db.from("abos").insert({ betrieb_id: A.b, status: "active" }),
    anna.db.from("freigaben").update({ status: "erledigt" }).eq("id", A.f),
    anna.db.from("freigaben").insert({ betrieb_id: A.b, werbekonto_id: A.k, art: "starten", kampagne_id: "1", titel: "K", tagesbudget_cent: 500 }),
    anna.db.from("protokoll").delete().eq("betrieb_id", A.b),
    anna.db.from("protokoll").insert({ betrieb_id: A.b, quelle: "app", aktion: "x", text: "x" }),
    anna.db.from("verbindungen").insert({ betrieb_id: A.b, anbieter: "meta", externe_id: "2" }),
    anna.db.from("werbekonten").update({ externe_id: "act_fremd" }).eq("id", A.k),
    anna.db.from("mitglieder").insert({ betrieb_id: B.b, user_id: anna.id, email: anna.email, rolle: "inhaber" }),
    anna.db.from("mitglieder").update({ rolle: "inhaber" }).eq("betrieb_id", A.b),
    anna.db.from("betriebe").insert({ name: "zweiter" }),
    anna.db.rpc("aufruf_zaehlen", { u: anna.id, hoechstens: 1 }),
    anna.db.rpc("betrieb_anlegen_fuer", { u: anna.id, mail: ben.email }),
    anna.db.rpc("ich"),
    anna.db.rpc("hat_abo", { b: B.b }),
    anna.db.from("bilder").insert({ betrieb_id: A.b, pfad: `${A.b}/../${B.b}/bild.jpg`, name: "x", breite: 1, hoehe: 1 }),
    anna.db.from("bilder").insert({ betrieb_id: A.b, pfad: `${A.b}/..`, name: "x", breite: 1, hoehe: 1 }),
  ];
  for (const [i, v] of versuche.entries()) wahr((await v).error, `Versuch ${i} muss gesperrt sein`);
});

Deno.test("Anna darf Name, Budget-Warnung und Kontenauswahl ändern", async () => {
  gleich((await anna.db.from("betriebe").update({ name: "Pfotenglück", warnung_ab_cent: 3000 }).eq("id", A.b).select().single()).data?.warnung_ab_cent, 3000, "Warnung");
  gleich((await anna.db.from("werbekonten").update({ aktiv: true }).eq("id", A.k).select().single()).data?.aktiv, true, "Auswahl");
});

Deno.test("Die KI liest nur das Nötige und schreibt nichts", async () => {
  for (const t of ["betriebe", "verbindungen", "werbekonten", "seiten", "bilder", "freigaben"]) gleich(await sicht(kiDb, t), 1, `KI: ${t}`);
  for (const t of ["mitglieder", "einladungen", "protokoll", "abos"]) gleich(await sicht(kiDb, t), 0, `KI: ${t}`);
  for (const t of ["zugangsdaten", "anmeldungen"]) gleich(await sicht(kiDb, t), "gesperrt", `KI: ${t}`);
  await kiDb.from("betriebe").update({ warnung_ab_cent: 9999999 }).eq("id", A.b);
  await kiDb.from("werbekonten").update({ aktiv: false }).eq("id", A.k);
  await kiDb.from("bilder").delete().eq("betrieb_id", A.b);
  wahr((await kiDb.from("einladungen").insert({ betrieb_id: A.b, email: "dieb@beispiel.test" })).error, "KI darf nicht einladen");
  wahr((await kiDb.from("freigaben").update({ status: "erledigt" }).eq("id", A.f)).error, "KI darf nicht freigeben");
  const { data } = await admin.from("betriebe").select("warnung_ab_cent").eq("id", A.b).single();
  gleich(data!.warnung_ab_cent, 3000, "Warnung bleibt");
  gleich((await admin.from("bilder").select("id").eq("betrieb_id", A.b)).data!.length, 1, "Bild bleibt");
  const s = await kiDb.storage.from("bilder").upload(`${A.b}/ki.png`, new Blob([new Uint8Array([1])], { type: "image/png" }));
  wahr(s.error, "KI darf nichts hochladen");
});

Deno.test("Bilder: eigener Ordner ja, fremder nein", async () => {
  const datei = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
  const eigen = await anna.db.storage.from("bilder").upload(`${A.b}/a.png`, datei());
  gleich(eigen.error, null, "eigener Ordner");
  wahr((await anna.db.storage.from("bilder").upload(`${B.b}/a.png`, datei())).error, "fremder Ordner");
  wahr((await anna.db.storage.from("bilder").upload(`${A.b}/../${B.b}/a.png`, datei())).error, "Pfadtrick");
  wahr((await ben.db.storage.from("bilder").download(`${A.b}/a.png`)).error, "Ben liest Annas Bild");
  wahr((await anna.db.storage.from("bilder").upload(`${A.b}/a.svg`, new Blob(["<svg/>"], { type: "image/svg+xml" }))).error, "SVG");
});

Deno.test("Team: niemand landet ungefragt in einem fremden Betrieb", async () => {
  const mail = `carla-${crypto.randomUUID().slice(0, 8)}@beispiel.test`;
  gleich((await anna.db.from("einladungen").insert({ betrieb_id: A.b, email: mail })).error, null, "Einladung");
  const carla = await neuerNutzer("carla", mail);
  const eigen = (await carla.db.from("betriebe").select("id")).data!;
  wahr(eigen.length === 1 && eigen[0].id !== A.b, "Carla startet im eigenen Betrieb");
  const e = (await carla.db.rpc("meine_einladungen")).data as { id: string; betrieb: string; von: string }[];
  gleich([e.length, e[0].betrieb, e[0].von], [1, "Pfotenglück", anna.email], "Carla sieht, wer sie einlädt");
  gleich((await ben.db.rpc("meine_einladungen")).data, [], "Ben sieht Carlas Einladung nicht");
  gleich((await ben.db.rpc("einladung_beantworten", { einladung: e[0].id, ja: true })).data, null, "Ben kann sie nicht annehmen");
  gleich((await kiDb.rpc("meine_einladungen")).data, [], "KI sieht keine Einladungen");
  gleich((await carla.db.rpc("einladung_beantworten", { einladung: e[0].id, ja: true })).data, A.b, "Carla tritt bei");
  gleich((await carla.db.from("betriebe").select("id")).data, [{ id: A.b }], "der leere eigene Betrieb ist weg");
  await carla.db.from("betriebe").update({ warnung_ab_cent: 5000 }).eq("id", A.b);
  gleich((await admin.from("betriebe").select("warnung_ab_cent").eq("id", A.b).single()).data!.warnung_ab_cent, 3000, "Mitglied ändert die Warnung nicht");
  wahr((await carla.db.from("einladungen").insert({ betrieb_id: A.b, email: "z@beispiel.test" })).error, "Mitglied lädt nicht ein");
  await carla.db.from("mitglieder").delete().eq("user_id", anna.id);
  gleich((await admin.from("mitglieder").select("user_id").eq("betrieb_id", A.b)).data!.length, 2, "Inhaber bleibt");
  // Carla hat ein Konto verbunden. Wird sie entfernt, geht der Zugang mit, und sie bekommt wieder einen eigenen Betrieb.
  const { data: v } = await admin.from("verbindungen").insert({ betrieb_id: A.b, anbieter: "meta", externe_id: "carla", verbunden_von: carla.id }).select("id").single();
  await admin.from("zugangsdaten").insert({ verbindung_id: v!.id, geheim: "x" });
  await anna.db.from("mitglieder").delete().eq("user_id", carla.id);
  gleich((await admin.from("verbindungen").select("id").eq("id", v!.id)).data, [], "Carlas Verbindung");
  gleich((await admin.from("zugangsdaten").select("verbindung_id").eq("verbindung_id", v!.id)).data, [], "Carlas Zugangsdaten");
  gleich(await sicht(carla.db, "betriebe"), 0, "Carla ist draußen");
  await Promise.all([carla.db.rpc("betrieb_sichern"), carla.db.rpc("betrieb_sichern")]);
  gleich(await sicht(carla.db, "betriebe"), 1, "und hat genau einen neuen eigenen");
  // Ablehnen, und ein Betrieb mit Inhalt bleibt beim Beitreten erhalten
  await anna.db.from("einladungen").insert({ betrieb_id: A.b, email: ben.email });
  const eins = (await ben.db.rpc("meine_einladungen")).data[0].id;
  gleich((await ben.db.rpc("einladung_beantworten", { einladung: eins, ja: false })).data, null, "Ben lehnt ab");
  gleich([await sicht(ben.db, "betriebe"), (await ben.db.rpc("meine_einladungen")).data.length], [1, 0], "nichts passiert");
  await anna.db.from("einladungen").insert({ betrieb_id: A.b, email: ben.email });
  await ben.db.rpc("einladung_beantworten", { einladung: (await ben.db.rpc("meine_einladungen")).data[0].id, ja: true });
  gleich(await sicht(ben.db, "betriebe"), 2, "Ben behält seinen Betrieb mit Verbindung");
});

Deno.test("Neuer Workspace: nur der Mensch selbst, mit Namen, höchstens 50", async () => {
  const neu = await neuerNutzer("nina"), anlegen = (db: typeof neu.db, name: unknown) => db.rpc("betrieb_anlegen", { name });
  for (const n of ["", "   ", null, "x".repeat(81)]) wahr((await anlegen(neu.db, n)).error, `Name ${JSON.stringify(n)?.slice(0, 9)}`);
  wahr((await anlegen(kiDb, "KI")).error, "KI legt keinen an");
  wahr((await createClient(URL_, OEFFENTLICH, { auth: { persistSession: false } }).rpc("betrieb_anlegen", { name: "x" })).error, "ohne Anmeldung nicht");
  const b = (await anlegen(neu.db, "Zweite Firma")).data as string;
  gleich((await neu.db.from("mitglieder").select("rolle, email").eq("betrieb_id", b)).data, [{ rolle: "inhaber", email: neu.email }], "gehört Nina");
  gleich((await anna.db.from("betriebe").select("id").eq("id", b)).data, [], "Anna sieht ihn nicht");
  const alle = await Promise.all(Array.from({ length: 52 }, (_, i) => anlegen(neu.db, `Firma ${i}`)));
  gleich([alle.filter((x) => !x.error).length, await sicht(neu.db, "betriebe")], [48, 50], "Grenze hält auch gleichzeitig");
});

Deno.test("Abo: Rückstand sperrt nach drei Tagen, Auskunft nur für den eigenen Betrieb", async () => {
  const tag = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
  const laeuft = async (werte: Record<string, unknown>) => { await admin.from("abos").update({ rueckstand_seit: null, ...werte }).eq("betrieb_id", A.b); return (await anna.db.rpc("abo_laeuft", { b: A.b })).data; };
  gleich([await laeuft({ status: "active", bezahlt_bis: tag(20) }), await laeuft({ status: "active", bezahlt_bis: tag(-4) }), await laeuft({ status: "past_due", bezahlt_bis: tag(30), rueckstand_seit: tag(-2) }), await laeuft({ status: "past_due", bezahlt_bis: tag(30), rueckstand_seit: tag(-4) }), await laeuft({ status: "canceled", bezahlt_bis: tag(30) })],
    [true, false, true, false, false], "Abo");
  await admin.from("abos").update({ status: "active", bezahlt_bis: tag(20) }).eq("betrieb_id", B.b);
  const dora = await neuerNutzer("dora");
  gleich((await dora.db.rpc("abo_laeuft", { b: B.b })).data, false, "fremder Betrieb");
});

Deno.test("Eine getrennte KI kommt mit ihrem alten Token auch direkt an der Datenbank nicht weiter", async () => {
  const neu = await kiAnmelden(anna), db = mitToken(neu.token);
  gleich(await sicht(db, "werbekonten"), 1, "vorher, und nur das ausgewählte Konto");
  gleich((await anna.db.auth.oauth.revokeGrant({ clientId: neu.client })).error, null, "trennen");
  for (const t of ["betriebe", "werbekonten", "freigaben", "bilder"]) gleich(await sicht(db, t), 0, t);
});

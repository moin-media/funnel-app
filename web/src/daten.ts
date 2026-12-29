// Datenzugriff der App. Alles, was hier gelesen wird, begrenzt die Datenbank selbst auf den eigenen Betrieb (RLS).
import { createClient, type PostgrestSingleResponse, type SupabaseClient } from "@supabase/supabase-js";
import { type Abo, type Betrieb, type Bild, type EinladungAnMich, Fehler, type KiAnfrage, type Protokoll, type Schnittstelle, type Stand } from "./typen.ts";

/** Liest die Adresse von Supabase aus /config.json (schreibt server/start.envsh). Ohne Eintrag ist die App noch aus. */
export async function verbinden(): Promise<Daten | null> {
  const k = await (await fetch("/config.json", { cache: "no-cache" })).json() as { supabaseUrl: string; schluessel: string };
  if (!k.supabaseUrl || !k.schluessel) return null;
  const db = createClient(k.supabaseUrl, k.schluessel, { auth: { flowType: "pkce", detectSessionInUrl: false, storageKey: "funnel" } });
  return new Daten(db);
}

const ok = async <T>(anfrage: PromiseLike<PostgrestSingleResponse<T>>): Promise<T> => {
  const { data, error } = await anfrage;
  if (error) throw new Fehler("Das hat gerade nicht geklappt. Prüf kurz deine Internetverbindung und versuch es noch einmal.");
  return data;
};

export class Daten {
  private readonly db: SupabaseClient;
  constructor(db: SupabaseClient) { this.db = db; }

  async angemeldet() { return (await this.db.auth.getSession()).data.session?.user ?? null; }
  async codeSenden(email: string) {
    const { error } = await this.db.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw new Fehler(error.status === 429 ? "Gerade wurden zu viele Codes angefordert. Bitte warte eine Minute." : "Der Code konnte nicht verschickt werden. Stimmt die E-Mail-Adresse?");
  }
  async codePruefen(email: string, token: string) {
    const { error } = await this.db.auth.verifyOtp({ email, token, type: "email" });
    if (error) throw new Fehler("Der Code stimmt nicht oder ist abgelaufen.");
  }
  /** Nur dieses Gerät. Ohne "local" beendet Supabase alle Sitzungen, auch die der verbundenen KIs. */
  async abmelden() { await this.db.auth.signOut({ scope: "local" }); }

  async api<W extends keyof Schnittstelle>(weg: W, eingabe: Schnittstelle[W][0], ohneAnmeldung = false): Promise<Schnittstelle[W][1]> {
    const kopf: Record<string, string> = { "content-type": "application/json" };
    if (!ohneAnmeldung) {
      const { data } = await this.db.auth.getSession();
      if (!data.session) throw new Fehler("Bitte melde dich neu an.");
      kopf.authorization = `Bearer ${data.session.access_token}`;
    }
    const r = await fetch(`/api/${weg}`, { method: "POST", headers: kopf, body: JSON.stringify(eingabe) }).catch(() => null);
    if (!r) throw new Fehler("Keine Verbindung zum Internet.");
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Fehler(d.fehler ?? "Das hat gerade nicht geklappt.");
    return d;
  }

  async laden(): Promise<Stand> {
    const db = this.db, nutzer = await this.angemeldet();
    if (!nutzer) throw new Fehler("Bitte melde dich neu an.");
    const alle = () => ok(db.from("betriebe").select("*").order("erstellt_am").overrideTypes<Betrieb[], { merge: false }>());
    let betriebe = await alle();
    if (!betriebe.length) { await ok(db.rpc("betrieb_sichern")); betriebe = await alle(); }
    const gemerkt = localStorage.getItem("funnel-betrieb");
    const betrieb = betriebe.find((b) => b.id === gemerkt) ?? betriebe[0];
    const f = betrieb ? null : (await db.auth.getUser()).error;
    if (f && f.name !== "AuthRetryableFetchError") {
      // Anderswo abgemeldet oder Konto gelöscht: Das Token sieht hier noch gültig aus, die Datenbank gibt aber nichts mehr heraus
      await this.abmelden(); location.reload();
    }
    if (!betrieb) throw new Fehler("Dein Workspace konnte nicht geladen werden. Bitte lade die Seite neu.");
    const im = (t: string) => db.from(t).select("*").eq("betrieb_id", betrieb.id);
    const [mitglieder, einladungen, verbindungen, konten, freigaben, bilder, abos, aboLaeuft, einladungenAnMich, stand, kis] = await Promise.all([
      ok<Stand["mitglieder"]>(im("mitglieder").order("erstellt_am")),
      ok<Stand["einladungen"]>(im("einladungen").order("erstellt_am")),
      ok<Stand["verbindungen"]>(im("verbindungen").order("verbunden_am")),
      ok<Stand["konten"]>(im("werbekonten").order("name")),
      ok<Stand["freigaben"]>(im("freigaben").order("erstellt_am", { ascending: false }).limit(50)),
      ok<Bild[]>(im("bilder").order("erstellt_am", { ascending: false })),
      ok<{ status: string; bezahlt_bis: string | null; endet_am: string | null; stripe_kunde: string | null }[]>(im("abos")),
      ok<boolean>(db.rpc("abo_laeuft", { b: betrieb.id })),
      ok<EinladungAnMich[]>(db.rpc("meine_einladungen")),
      this.api("stand", {}),
      db.auth.oauth.listGrants().then((r) => r.data ?? [], () => []),
    ]);
    const a = abos[0];
    const abo: Abo = { laeuft: aboLaeuft === true, bis: a?.bezahlt_bis, endet: a?.endet_am, kunde: !!a?.stripe_kunde, rueckstand: a?.status === "past_due" };
    return {
      nutzer, betriebe, betrieb, mitglieder, einladungen, verbindungen, konten, freigaben, bilder, abo, stand, einladungenAnMich,
      kis: kis.map((g) => ({ id: g.client.id, name: g.client.name || "KI", seit: g.granted_at })),
      inhaber: mitglieder.some((m) => m.user_id === nutzer.id && m.rolle === "inhaber"),
    };
  }
  betriebWechseln(id: string) { localStorage.setItem("funnel-betrieb", id); }
  async betriebAnlegen(name: string) { this.betriebWechseln(await ok<string>(this.db.rpc("betrieb_anlegen", { name }))); }
  /** Zu welchem Workspace gehört ein Vorschlag? Links aus der KI sollen gleich im richtigen landen. */
  async betriebDerFreigabe(id: string) { return (await ok<{ betrieb_id: string } | null>(this.db.from("freigaben").select("betrieb_id").eq("id", id).maybeSingle()))?.betrieb_id; }

  protokoll(betrieb: string) { return ok<Protokoll[]>(this.db.from("protokoll").select("*").eq("betrieb_id", betrieb).order("id", { ascending: false }).limit(100)); }
  async betriebAendern(id: string, felder: Partial<Betrieb>) { if (!(await ok(this.db.from("betriebe").update(felder).eq("id", id).select("id"))).length) throw new Fehler("Das kann nur der Inhaber ändern."); }
  async kontoWaehlen(id: string, aktiv: boolean) { await ok(this.db.from("werbekonten").update({ aktiv }).eq("id", id)); }
  async einladungBeantworten(id: string, ja: boolean) { const b = await ok<string | null>(this.db.rpc("einladung_beantworten", { einladung: id, ja })); if (b) this.betriebWechseln(b); }
  async einladungZurueck(id: string) { await ok(this.db.from("einladungen").delete().eq("id", id)); }
  async kiTrennen(id: string) { const { error } = await this.db.auth.oauth.revokeGrant({ clientId: id }); if (error) throw new Fehler("Das hat nicht geklappt."); }

  async bildHochladen(betrieb: string, datei: Blob, name: string, breite: number, hoehe: number) {
    const pfad = `${betrieb}/${crypto.randomUUID()}.jpg`;
    const { error } = await this.db.storage.from("bilder").upload(pfad, datei, { contentType: "image/jpeg" });
    if (error) throw new Fehler("Das Bild konnte nicht hochgeladen werden.");
    await ok(this.db.from("bilder").insert({ betrieb_id: betrieb, pfad, name, breite, hoehe }));
  }
  async bildLoeschen(b: Bild) { await this.db.storage.from("bilder").remove([b.pfad]); await ok(this.db.from("bilder").delete().eq("id", b.id)); }
  async bildAdressen(bilder: Bild[]): Promise<Record<string, string>> {
    if (!bilder.length) return {};
    const { data } = await this.db.storage.from("bilder").createSignedUrls(bilder.map((b) => b.pfad), 3600);
    return Object.fromEntries(bilder.map((b, i) => [b.id, data?.[i]?.signedUrl ?? ""]));
  }

  async kiAnfrage(id: string): Promise<KiAnfrage> {
    const { data, error } = await this.db.auth.oauth.getAuthorizationDetails(id);
    if (error) throw new Fehler("Diese Anfrage ist abgelaufen. Geh zurück zu deiner KI und klick dort noch einmal auf „Verbinden“.");
    return data;
  }
  async kiAntwort(id: string, ja: boolean, name: string) {
    if (ja) await this.api("ki/erlaubt", { name });
    const { data, error } = ja ? await this.db.auth.oauth.approveAuthorization(id, { skipBrowserRedirect: true }) : await this.db.auth.oauth.denyAuthorization(id, { skipBrowserRedirect: true });
    if (error) throw new Fehler("Das hat nicht geklappt. Bitte starte die Verbindung in deiner KI noch einmal.");
    return data.redirect_url;
  }
}

// Schnittstelle der App. Erreichbar über https://app.funnel.de/api/…
import { Hinweis, json, melden } from "../_geteilt/antwort.ts";
import { bericht, entscheiden, mitZugang, NETZE, trennen, verbindungSpeichern, verfuegbar, ZEITRAEUME, type ZeitName, zeitraum } from "../_geteilt/arbeit.ts";
import { hatAbo, type Konto, istInhaber, istMitglied, lesen, type Person, person, protokoll, server } from "../_geteilt/db.ts";
import { sha256Hex, verschluesseln, zufall } from "../_geteilt/krypto.ts";
import { mailHtml, mailSenden, sicher } from "../_geteilt/mail.ts";
import { seitenprofil, unterschrieben } from "../_geteilt/meta.ts";
import { bezahlen, echt, ereignis, sofortBeenden, verwalten } from "../_geteilt/stripe.ts";
import { APP_URL, eingerichtet } from "../_geteilt/umgebung.ts";

// Beim Start ins Protokoll: Fehlt ein Secret? Nur Namen, nie Werte.
verschluesseln("", "start").then(() => [], () => ["TOKEN_SCHLUESSEL"]).then((fehlt: string[]) => {
  fehlt.push(...["RESEND_API_KEY", "MAIL_VON"].filter((n) => !Deno.env.get(n)));
  if (fehlt.length) console.warn(`Diese Secrets fehlen oder stimmen nicht: ${fehlt.join(", ")}`);
  else console.log("Alle nötigen Secrets sind da");
});

type Eingabe = Record<string, unknown>;
const text = (e: Eingabe, k: string, max = 4000) => {
  const v = e[k];
  if (typeof v !== "string" || !v || v.length > max) throw new Hinweis("Da fehlt eine Angabe.");
  return v;
};
const uuid = (e: Eingabe, k: string) => {
  const v = text(e, k, 36);
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v)) throw new Hinweis("Da stimmt eine Angabe nicht.");
  return v;
};
const anbieter = (e: Eingabe): "meta" | "google" => {
  if (e.anbieter !== "meta" && e.anbieter !== "google") throw new Hinweis("Diesen Anbieter kennen wir nicht.");
  return e.anbieter;
};
const rueckruf = (a: string) => `${APP_URL}/verbunden/${a}`;

async function mitgliedSein(p: Person, betrieb: string) {
  if (!(await istMitglied(p, betrieb))) throw new Hinweis("Dazu hast du keinen Zugriff.", 403);
}
/** Nettopreise und Bedingungen gelten nur gegenüber Unternehmen. Der Hinweis allein reicht nicht, deshalb prüft es auch der Server. */
const bestaetigt = (p: Person) => !!p.unternehmer && !!p.bedingungen;
function unternehmerSein(p: Person) {
  if (!bestaetigt(p)) throw new Hinweis("Bitte bestätige zuerst, dass du funnel für dein Unternehmen nutzt, und stimm den Nutzungsbedingungen zu. Lade dafür die Seite neu.", 403);
}
async function inhaberSein(p: Person, betrieb: string) {
  if (!(await istInhaber(p, betrieb))) throw new Hinweis("Das kann nur der Inhaber.", 403);
}

/** Stand der Nutzungsbedingungen auf www.funnel.de/nutzungsbedingungen. Bei einer neuen Fassung hier mit ändern. */
const BEDINGUNGEN = "2026-12-30";

const WEGE: Record<string, (p: Person, e: Eingabe) => Promise<unknown>> = {
  // deno-lint-ignore require-await
  "stand": async (p) => ({ meta: verfuegbar("meta", p.email), google: verfuegbar("google", p.email), abo: eingerichtet.stripe(), unternehmer: bestaetigt(p) }),

  // Nachweis mit Zeitpunkt. Liegt in app_metadata: Das kann nur der Server schreiben, und es verschwindet mit dem Konto.
  "unternehmer": async (p, e) => {
    if (e.ja !== true || e.bedingungen !== true) throw new Hinweis("Bitte setz zuerst beide Häkchen. Fehlt eins, lade die Seite neu.");
    if (!bestaetigt(p)) {
      const jetzt = new Date().toISOString();
      const { error } = await server.auth.admin.updateUserById(p.id, { app_metadata: { unternehmer: p.unternehmer ?? jetzt, bedingungen: p.bedingungen ?? { fassung: BEDINGUNGEN, am: jetzt } } });
      if (error) throw new Error(error.message);
    }
    return {};
  },

  "verbinden": async (p, e) => {
    const betrieb = uuid(e, "betrieb"), a = anbieter(e), schreiben = e.schreiben === true;
    await mitgliedSein(p, betrieb);
    unternehmerSein(p);
    if (!verfuegbar(a, p.email)) throw new Hinweis(`${NETZE[a].name} schalten wir gerade frei. Wir sagen dir Bescheid, sobald es losgeht.`, 503);
    if (schreiben && !(await hatAbo(betrieb))) throw new Hinweis("Schreibrechte gehören zum Abo.", 402);
    const zustand = zufall(), pruefwort = zufall(48);
    await lesen(server.from("anmeldungen").delete().lt("laeuft_ab", new Date().toISOString()));
    await lesen(server.from("anmeldungen").insert({ zustand_hash: await sha256Hex(zustand), betrieb_id: betrieb, user_id: p.id, anbieter: a, schreiben, pruefwort }));
    return { url: await NETZE[a].anmeldeUrl({ zustand, pruefwort, schreiben, rueckruf: rueckruf(a) }) };
  },

  // Läuft im Browser der Person, die begonnen hat. So kann niemand ein fremdes Werbekonto unterschieben bekommen.
  "verbinden/abschliessen": async (p, e) => {
    const zeile = await lesen<{ betrieb_id: string; anbieter: "meta" | "google"; pruefwort: string }[]>(
      server.from("anmeldungen").delete().eq("zustand_hash", await sha256Hex(text(e, "zustand", 200))).eq("user_id", p.id).eq("anbieter", anbieter(e)).gt("laeuft_ab", new Date().toISOString()).select("*"));
    if (!zeile.length) throw new Hinweis("Diese Anmeldung ist abgelaufen. Bitte noch einmal auf „Verbinden“ klicken.");
    const [{ betrieb_id, anbieter: a, pruefwort }] = zeile;
    await mitgliedSein(p, betrieb_id);
    await verbindungSpeichern(p, betrieb_id, a, text(e, "code"), pruefwort, rueckruf(a));
    return { betrieb: betrieb_id };
  },

  "trennen": async (p, e) => {
    const v = await lesen(p.db.from("verbindungen").select("id, betrieb_id, anbieter").eq("id", uuid(e, "verbindung")).maybeSingle());
    if (!v) throw new Hinweis("Diese Verbindung gibt es nicht mehr.", 404);
    await trennen(v, { user_id: p.id, quelle: "app" });
    return {};
  },

  "freigabe": async (p, e) => await entscheiden(p, uuid(e, "id"), e.ja === true, e.trotzdem === true),

  // Dieselben Zahlen, die auch die KI liest. Frisch vom Anbieter, gespeichert wird nichts.
  "zahlen": async (p, e) => {
    const zeit = text(e, "zeitraum", 20) as ZeitName;
    if (!ZEITRAEUME.includes(zeit)) throw new Hinweis("Diesen Zeitraum kennen wir nicht.");
    // RLS stellt sicher, dass das Werbekonto zum eigenen Betrieb gehört
    const k = await lesen<Konto | null>(p.db.from("werbekonten").select("*").eq("id", uuid(e, "konto")).eq("aktiv", true).maybeSingle());
    if (!k) throw new Hinweis("Dieses Werbekonto ist nicht verbunden oder nicht ausgewählt.", 404);
    return await bericht(k, "kampagne", zeitraum(zeit));
  },

  // Wer steht als Absender über der Anzeige? Nur für Seiten, die in einem eigenen Vorschlag vorkommen.
  "seite": async (p, e) => {
    const f = await lesen(p.db.from("freigaben").select("werbekonto_id, entwurf").eq("id", uuid(e, "freigabe")).maybeSingle());
    const k = f && await lesen<Konto | null>(p.db.from("werbekonten").select("*").eq("id", f.werbekonto_id).maybeSingle());
    if (k?.anbieter !== "meta" || !f.entwurf?.seite_id) throw new Hinweis("Zu diesem Vorschlag gehört keine Facebook-Seite.", 404);
    return await mitZugang(k, (z) => seitenprofil(z, f.entwurf.seite_id));
  },

  // Nachweis: Die Person hat ihre KI selbst verbunden und wusste, welche Daten dorthin gehen
  "ki/erlaubt": async (p, e) => {
    const name = text(e, "name", 100);
    unternehmerSein(p);
    const b = await lesen<{ betrieb_id: string }[]>(server.from("mitglieder").select("betrieb_id").eq("user_id", p.id));
    for (const { betrieb_id } of b) {
      await protokoll({ betrieb_id, user_id: p.id, quelle: "app", ki_name: name, aktion: "ki_erlaubt", text: `${name} erlaubt, Berichte, Kampagnen, Seiten- und Bildnamen der ausgewählten Werbekonten zu lesen und Vorschläge zu machen` });
    }
    return {};
  },

  "einladen": async (p, e) => {
    const betrieb = uuid(e, "betrieb"), email = text(e, "email", 200).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Hinweis("Diese E-Mail-Adresse sieht nicht richtig aus.");
    await inhaberSein(p, betrieb);
    const heuteSchon = await lesen<unknown[]>(server.from("protokoll").select("id").eq("betrieb_id", betrieb).eq("aktion", "eingeladen").gt("erstellt_am", new Date(Date.now() - 86_400_000).toISOString()));
    if (heuteSchon.length >= 30) throw new Hinweis("Heute hast du schon 30 Einladungen verschickt. Morgen geht es weiter.", 429);
    if ((await lesen<unknown[]>(server.from("mitglieder").select("user_id").eq("betrieb_id", betrieb).eq("email", email))).length) throw new Hinweis("Diese Person ist schon im Team.");
    // Eine abgelaufene Einladung darf der neuen nicht im Weg stehen
    await lesen(server.from("einladungen").delete().eq("betrieb_id", betrieb).eq("email", email).lt("laeuft_ab", new Date().toISOString()));
    const { error } = await p.db.from("einladungen").insert({ betrieb_id: betrieb, email });
    if (error?.code === "23505") throw new Hinweis("Diese Person ist schon eingeladen.");
    if (error) throw new Error(error.message);
    const { name } = await lesen<{ name: string }>(server.from("betriebe").select("name").eq("id", betrieb).single());
    // Geht die Mail nicht raus, gilt die Einladung trotzdem, sobald sich die Person mit dieser Adresse anmeldet.
    await mailSenden({
      an: email, antwortAn: p.email, betreff: `Einladung zu ${name} bei funnel`,
      html: mailHtml({
        titel: `Komm ins Team von ${sicher(name)}`, text: `${sicher(p.email)} hat dich zu funnel eingeladen. Dort nutzt ihr dieselben Werbekonten mit eurer KI.`,
        knopf: "Einladung ansehen", klein: `Melde dich mit <b>${sicher(email)}</b> an, ohne Passwort. Die Einladung gilt 14 Tage. Du kennst die Person nicht? Dann lösch diese E-Mail einfach.`,
      }),
    }).catch((f) => melden("mail", f));
    await protokoll({ betrieb_id: betrieb, user_id: p.id, quelle: "app", aktion: "eingeladen", text: `${email} eingeladen` });
    return {};
  },

  // Verlassen oder entfernen. Werbekonten, die diese Person verbunden hat, werden dabei getrennt.
  "team/entfernen": async (p, e) => {
    const betrieb = uuid(e, "betrieb"), wen = uuid(e, "user");
    if (wen !== p.id) await inhaberSein(p, betrieb); else await mitgliedSein(p, betrieb);
    const m = await lesen<{ rolle: string; email: string } | null>(server.from("mitglieder").select("rolle, email").eq("betrieb_id", betrieb).eq("user_id", wen).maybeSingle());
    if (!m || m.rolle === "inhaber") throw new Hinweis("Diese Person kann nicht entfernt werden.");
    for (const v of await lesen<{ id: string; betrieb_id: string; anbieter: "meta" | "google" }[]>(server.from("verbindungen").select("id, betrieb_id, anbieter").eq("betrieb_id", betrieb).eq("verbunden_von", wen))) await trennen(v, { user_id: p.id, quelle: "app" });
    await lesen(server.from("mitglieder").delete().eq("betrieb_id", betrieb).eq("user_id", wen).neq("rolle", "inhaber"));
    await protokoll({ betrieb_id: betrieb, user_id: p.id, quelle: "app", aktion: "entfernt", text: wen === p.id ? `${m.email} hat das Team verlassen` : `${m.email} aus dem Team entfernt` });
    return {};
  },

  // Bezahlen und kündigen liegen in einer Hand: beim Inhaber
  "abo/bezahlen": async (p, e) => {
    const betrieb = uuid(e, "betrieb");
    await inhaberSein(p, betrieb);
    if (e.unternehmer !== true) throw new Hinweis("Bitte bestätige zuerst, dass du das Abo für dein Unternehmen in Deutschland abschließt. Lade dafür die Seite neu.");
    const url = await bezahlen(p, betrieb);
    await protokoll({ betrieb_id: betrieb, user_id: p.id, quelle: "app", aktion: "abo_unternehmer", text: "Zur Kasse gegangen und bestätigt: Das Abo ist für ein Unternehmen mit Sitz in Deutschland" });
    return { url };
  },
  "abo/verwalten": async (p, e) => { await inhaberSein(p, uuid(e, "betrieb")); return { url: await verwalten(uuid(e, "betrieb")) }; },

  "betrieb/loeschen": async (p, e) => {
    const betrieb = uuid(e, "betrieb");
    await inhaberSein(p, betrieb);
    if (e.sicher !== "löschen") throw new Hinweis("Bitte schreib zur Sicherheit „löschen“ in das Feld.");
    await sofortBeenden(betrieb);
    for (const v of await lesen<{ id: string; betrieb_id: string; anbieter: "meta" | "google" }[]>(server.from("verbindungen").select("id, betrieb_id, anbieter").eq("betrieb_id", betrieb))) await trennen(v, { user_id: p.id, quelle: "app" });
    const bilder = await lesen<{ pfad: string }[]>(server.from("bilder").select("pfad").eq("betrieb_id", betrieb));
    if (bilder.length) await server.storage.from("bilder").remove(bilder.map((b) => b.pfad));
    await lesen(server.from("betriebe").delete().eq("id", betrieb));
    const rest = await lesen<unknown[]>(server.from("mitglieder").select("betrieb_id").eq("user_id", p.id));
    if (!rest.length) await server.auth.admin.deleteUser(p.id);
    return { abgemeldet: !rest.length };
  },
};

/** Nachrichten von Stripe und Meta, ohne Anmeldung, dafür unterschrieben */
async function vonAussen(weg: string, req: Request): Promise<Response | null> {
  if (weg === "stripe") {
    const roh = await req.text();
    if (!eingerichtet.stripe() || !(await echt(roh, req.headers.get("stripe-signature")))) return json({ fehler: "Unterschrift" }, 400);
    await ereignis(JSON.parse(roh));
    return json({ ok: true });
  }
  if (weg === "meta/daten-loeschen" || weg === "meta/abgemeldet") {
    if (!eingerichtet.meta()) return json({ fehler: "nicht eingerichtet" }, 503);
    const d = await unterschrieben(new URLSearchParams(await req.text()).get("signed_request"));
    if (!d) return json({ fehler: "Unterschrift" }, 400);
    const liste = await lesen<{ id: string; betrieb_id: string }[]>(server.from("verbindungen").select("id, betrieb_id").eq("anbieter", "meta").eq("externe_id", d.user_id));
    for (const v of liste) {
      await lesen(server.from("verbindungen").delete().eq("id", v.id)); // Werbekonten, Seiten und Zugangsdaten gehen mit
      await protokoll({ betrieb_id: v.betrieb_id, quelle: "system", aktion: "getrennt", text: "Meta getrennt, weil der Zugriff bei Facebook entfernt wurde. Zugangsdaten gelöscht" });
    }
    const code = zufall(12);
    await lesen(server.from("loeschanfragen").insert({ code, verbindungen: liste.length }));
    return json({ url: `${APP_URL}/loeschung/${code}`, confirmation_code: code });
  }
  if (weg === "loeschung") {
    const { code } = await req.json().catch(() => ({}));
    const l = await lesen(server.from("loeschanfragen").select("erledigt_am").eq("code", String(code ?? "").slice(0, 40)).maybeSingle());
    return l ? json(l) : json({ fehler: "Diesen Code kennen wir nicht." }, 404);
  }
  return null;
}

Deno.serve(async (req) => {
  const weg = new URL(req.url).pathname.replace(/^.*?\/api\//, "").replace(/\/$/, "");
  try {
    if (req.method !== "POST") return json({ fehler: "Nur POST" }, 405, { allow: "POST" });
    if (Number(req.headers.get("content-length") ?? 0) > 200_000) return json({ fehler: "Zu groß" }, 413);
    const extern = await vonAussen(weg, req);
    if (extern) return extern;
    const tun = WEGE[weg];
    if (!tun) return json({ fehler: "Gibt es nicht" }, 404);
    const p = await person(req);
    if (!p) return json({ fehler: "Bitte melde dich neu an." }, 401);
    if (p.client) return json({ fehler: "Das geht nur in der App, nicht über eine KI." }, 403);
    return json(await tun(p, (await req.json().catch(() => null)) ?? {}));
  } catch (f) {
    if (f instanceof Hinweis) return json({ fehler: f.message }, f.status);
    melden(`api/${weg}`, f);
    return json({ fehler: "Da ist bei uns etwas schiefgegangen. Bitte versuch es gleich noch einmal." }, 500);
  }
});

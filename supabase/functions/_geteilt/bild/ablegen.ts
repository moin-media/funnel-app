// Die drei Wege einer KI zu einem Anzeigenbild: selbst gestalten (SVG), ein fertiges Bild übergeben, vorhandene Fotos einsetzen.
import { Hinweis } from "../antwort.ts";
import { type Konto, lesen, type Person, protokoll, server } from "../db.ts";
import { type Ergebnis, FORMATE } from "./formate.ts";
import { bildHolen } from "./holen.ts";
import { svgPruefen } from "./svg.ts";
import { alsJpeg, base64, fotoSaeubern, nacheinander, svgZuPixel, verkleinern } from "./zeichnen.ts";

/** Je Workspace in 24 Stunden, damit eine KI in der Schleife den Speicher nicht füllt */
const AM_TAG = 100;

async function platz(k: Konto) {
  const { count, error } = await server.from("bilder").select("id", { count: "exact", head: true }).eq("betrieb_id", k.betrieb_id).gt("erstellt_am", new Date(Date.now() - 86_400_000).toISOString());
  if (error) throw new Error("Datenbank: " + error.message);
  if ((count ?? 0) >= AM_TAG) throw new Hinweis(`Heute sind schon ${AM_TAG} Bilder dazugekommen. Morgen geht es weiter.`);
}

async function ablegen(p: Person, ki: string, k: Konto, name: string, jpeg: Uint8Array, breite: number, hoehe: number): Promise<string> {
  const id = crypto.randomUUID(), pfad = `${k.betrieb_id}/${id}.jpg`;
  const { error } = await server.storage.from("bilder").upload(pfad, jpeg, { contentType: "image/jpeg" });
  if (error) throw new Error("Bild: " + error.message);
  try {
    await lesen(server.from("bilder").insert({ id, betrieb_id: k.betrieb_id, pfad, name, breite, hoehe, erstellt_von: p.id }));
  } catch (f) {
    await server.storage.from("bilder").remove([pfad]);
    throw f;
  }
  await protokoll({ betrieb_id: k.betrieb_id, user_id: p.id, quelle: "ki", ki_name: ki, aktion: "bild", text: `Bild hinzugefügt: „${name}“` });
  return id;
}

export async function gestalten(p: Person, ki: string, k: Konto, e: { name: string; format: keyof typeof FORMATE; svg: string; nur_ansehen: boolean }): Promise<Ergebnis> {
  if (!e.nur_ansehen) await platz(k);
  const [w, h] = FORMATE[e.format], geladen = new Map<string, string>();
  const { svg, hinweise } = await svgPruefen(e.svg, w, h, async (id) => {
    if (!geladen.has(id)) {
      // Mit den Rechten der Person nachsehen und nur im selben Workspace
      const b = await lesen<{ pfad: string } | null>(p.db.from("bilder").select("pfad").eq("id", id).eq("betrieb_id", k.betrieb_id).maybeSingle());
      if (!b) throw new Hinweis(`Das Foto ${id} gibt es in diesem Workspace nicht. Mit "bilder" siehst du alle.`);
      const { data, error } = await server.storage.from("bilder").download(b.pfad);
      if (error) throw new Error("Bild: " + error.message);
      geladen.set(id, `data:image/${b.pfad.endsWith(".png") ? "png" : "jpeg"};base64,${base64(new Uint8Array(await data.arrayBuffer()))}`);
    }
    return geladen.get(id)!;
  });
  const { jpeg, klein } = await nacheinander(async () => {
    const bild = await svgZuPixel(svg).catch((f) => { console.error("[bild] zeichnen: " + f); throw new Hinweis(`Das SVG ließ sich nicht zeichnen: ${String(f instanceof Error ? f.message : f).slice(0, 150)}`); });
    return { jpeg: alsJpeg(bild), klein: base64(alsJpeg(verkleinern(bild, 800), 80)) };
  });
  return { id: e.nur_ansehen ? undefined : await ablegen(p, ki, k, e.name, jpeg, w, h), breite: w, hoehe: h, klein, hinweise };
}

export async function uebernehmen(p: Person, ki: string, k: Konto, name: string, adresse: string): Promise<Ergebnis> {
  await platz(k);
  const { jpeg, breite, hoehe, klein } = await nacheinander(async () => await fotoSaeubern(await bildHolen(adresse)));
  const hinweise = Math.min(breite, hoehe) < 500 ? ["Das Bild ist klein. Als kleines Element in einer Gestaltung ist es gut, allein als Anzeige wirkt es unscharf."] : [];
  return { id: await ablegen(p, ki, k, name, jpeg, breite, hoehe), breite, hoehe, klein: base64(klein), hinweise };
}

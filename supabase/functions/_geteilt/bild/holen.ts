// Holt ein Bild von einer Adresse, die eine KI nennt. Die Adresse ist fremd: nur https, nur öffentliche Server, nur Bilder.
import { Hinweis } from "../antwort.ts";

const MAX = 12 * 1024 * 1024;

/** Private, lokale und reservierte Netze. Im Zweifel nein. */
export function oeffentlich(ip: string): boolean {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
    const [a, b, c] = ip.split(".").map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) || (a === 203 && b === 0 && c === 113));
  }
  // IPv6: nur echte Internetadressen (2000::/3), ohne Tunnel und Beispielnetze, die auf IPv4 zeigen können
  const [e, z] = ip.toLowerCase().split(":").map((t) => parseInt(t || "0", 16));
  return e >= 0x2000 && e < 0x4000 && e !== 0x2002 && !(e === 0x2001 && (z < 0x200 || z === 0xdb8));
}

async function pruefen(u: URL): Promise<void> {
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (u.protocol !== "https:" || u.port || u.username || u.password) throw new Hinweis("Die Bildadresse muss mit https:// beginnen und ohne Zugangsdaten auskommen.");
  if (h.startsWith("[") || /^[\d.]+$/.test(h) || !h.includes(".") || /\.(local|localhost|internal|intern|lan|home|corp|test|arpa|onion)$/.test(h)) throw new Hinweis("Diese Adresse ist nicht öffentlich erreichbar.");
  const suchen = (art: "A" | "AAAA") => Deno.resolveDns(h, art, { signal: AbortSignal.timeout(5000) }).catch((f) => { if (f instanceof Deno.errors.NotFound) return [] as string[]; throw f; });
  const ips = (await Promise.all([suchen("A"), suchen("AAAA")]).catch((f) => { console.error("[bild] DNS: " + f); throw new Hinweis("Die Bildadresse ließ sich nicht finden."); })).flat();
  if (!ips.length) throw new Hinweis("Die Bildadresse gibt es nicht.");
  if (!ips.every(oeffentlich)) throw new Hinweis("Diese Adresse ist nicht öffentlich erreichbar.");
}

/** Liefert die Bytes. Was der fremde Server sonst antwortet, erfährt die KI nie. */
export async function bildHolen(adresse: string): Promise<Uint8Array> {
  if (!URL.canParse(adresse)) throw new Hinweis("Das ist keine gültige Bildadresse.");
  let u = new URL(adresse);
  const ende = AbortSignal.timeout(20_000);
  for (let i = 0; i < 4; i++) {
    await pruefen(u);
    const r = await fetch(u, { redirect: "manual", signal: ende, headers: { accept: "image/jpeg,image/png,image/webp", "user-agent": "funnel-bild/1.0" } })
      .catch(() => { throw new Hinweis("Der Server mit dem Bild antwortet nicht."); });
    const weiter = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && weiter) {
      await r.body?.cancel();
      if (!URL.canParse(weiter, u)) break;
      u = new URL(weiter, u);
      continue;
    }
    if (!r.ok || !r.body) { await r.body?.cancel(); throw new Hinweis("Unter dieser Adresse gibt es kein Bild, oder der Server gibt es nicht heraus."); }
    const teile: Uint8Array[] = [];
    let n = 0;
    try {
      for await (const t of r.body) {
        if ((n += t.length) > MAX) throw new Hinweis("Die Bilddatei ist zu groß (höchstens 12 MB).");
        teile.push(t);
      }
    } catch (f) { throw f instanceof Hinweis ? f : new Hinweis("Das Bild ließ sich nicht ganz laden."); }
    const b = new Uint8Array(n);
    let z = 0;
    for (const t of teile) { b.set(t, z); z += t.length; }
    return b;
  }
  throw new Hinweis("Die Bildadresse leitet zu oft weiter.");
}

// Verschlüsselung der Zugangsdaten: AES-256-GCM. Der Schlüssel (TOKEN_SCHLUESSEL, 32 Byte in Base64) liegt nur
// in den Secrets der Edge Functions, nie in der Datenbank. Jeder Eintrag ist an seine Verbindung gebunden:
// Ein in eine andere Zeile kopierter Wert lässt sich nicht entschlüsseln.
import { env } from "./umgebung.ts";

const text = new TextEncoder();
export function zuB64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}
export const vonB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const zuB64Url = (b: Uint8Array) => zuB64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const vonB64Url = (s: string) => vonB64(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4));

async function aes(name: string): Promise<CryptoKey> {
  const roh = vonB64(env(name));
  if (roh.length !== 32) throw new Error(`${name} muss 32 Byte lang sein`);
  return await crypto.subtle.importKey("raw", roh, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function verschluesseln(klartext: string, gebundenAn: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text.encode(gebundenAn) }, await aes("TOKEN_SCHLUESSEL"), text.encode(klartext));
  return `v1.${zuB64Url(iv)}.${zuB64Url(new Uint8Array(ct))}`;
}

export async function entschluesseln(wert: string, gebundenAn: string): Promise<string> {
  const [v, iv, ct] = wert.split(".");
  if (v !== "v1") throw new Error("unbekanntes Format");
  const lesen = async (name: string) =>
    new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: vonB64Url(iv), additionalData: text.encode(gebundenAn) }, await aes(name), vonB64Url(ct)));
  try {
    return await lesen("TOKEN_SCHLUESSEL");
  } catch (f) {
    if (!Deno.env.get("TOKEN_SCHLUESSEL_ALT")) throw f; // nur beim Wechsel des Schlüssels gesetzt
    return await lesen("TOKEN_SCHLUESSEL_ALT");
  }
}

export const zufall = (bytes = 32) => zuB64Url(crypto.getRandomValues(new Uint8Array(bytes)));
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (s: string) => await crypto.subtle.digest("SHA-256", text.encode(s));
export const sha256Hex = async (s: string) => hex(await sha256(s));
/** PKCE: Abdruck des Prüfworts */
export const abdruck = async (s: string) => zuB64Url(new Uint8Array(await sha256(s)));

async function hmac(geheim: string, daten: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", text.encode(geheim), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, text.encode(daten)));
}
export const hmacHex = async (geheim: string, daten: string) => hex((await hmac(geheim, daten)).buffer as ArrayBuffer);
export const hmacB64Url = async (geheim: string, daten: string) => zuB64Url(await hmac(geheim, daten));

/** Vergleich ohne verräterische Laufzeit */
export function gleich(a: string, b: string): boolean {
  const x = text.encode(a), y = text.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i % (y.length || 1)] ?? 0);
  return diff === 0;
}

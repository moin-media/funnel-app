// Text messen und umbrechen, damit nichts aus dem Bild läuft. SVG kann das von sich aus nicht.
import { Hinweis } from "../antwort.ts";
import { BREITEN } from "./fremd/schriften.ts";

export const escape = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function zeichenPruefen(t: string) {
  const fehlt = [...new Set([...t].filter((c) => c >= " " && !(c in BREITEN["Mona Sans"][400])))];
  if (fehlt.length) throw new Hinweis(`Diese Zeichen kann funnel im Bild nicht darstellen: ${fehlt.slice(0, 8).join(" ")}. Bitte ohne Emojis und Sonderzeichen schreiben, Symbole als Form zeichnen.`);
}

export function breite(t: string, familie: string, staerke: number, px: number, abstand = 0): number {
  const f = BREITEN[familie] ?? BREITEN["Mona Sans"];
  const s = Object.keys(f).map(Number).reduce((a, b) => Math.abs(b - staerke) < Math.abs(a - staerke) ? b : a);
  let n = 0;
  for (const c of t) n += (f[s][c] ?? 600) * px / 1000 + abstand;
  return n;
}

export function umbrechen(t: string, max: number, messen: (s: string) => number): string[] {
  const zeilen: string[] = [];
  for (const wort of t.split(" ").filter(Boolean)) {
    const mit = zeilen.length ? `${zeilen.at(-1)} ${wort}` : wort;
    if (zeilen.length && messen(mit) <= max) zeilen[zeilen.length - 1] = mit; else zeilen.push(wort);
  }
  return zeilen;
}

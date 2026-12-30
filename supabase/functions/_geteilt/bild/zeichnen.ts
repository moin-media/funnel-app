// Macht aus geprüftem SVG ein JPEG und aus fremden Fotos saubere, verkleinerte JPEGs. Läuft ganz im Server, ohne fremden Dienst.
// deno-lint-ignore-file no-explicit-any
import jpegSchreiben from "npm:jpeg-js@0.4.4/lib/encoder.js";
import { Hinweis } from "../antwort.ts";
import { initWasm, Resvg } from "./fremd/resvg.js";
import jpegBauen from "./fremd/jpeg.js";
import webpBauen from "./fremd/webp.js";

export interface Pixel { data: Uint8Array | Uint8ClampedArray; width: number; height: number }

const auspacken = async (text: string) => new Uint8Array(await new Response(new Blob([Uint8Array.from(atob(text), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
/** Erst bauen, wenn es gebraucht wird, und nur einmal. Nach einem Fehler darf es der nächste Aufruf wieder versuchen. */
const einmal = <T>(f: () => Promise<T>) => { let p: Promise<T> | undefined; return () => p ??= f().catch((e) => { p = undefined; throw e; }); };

(globalThis as any).ImageData ??= class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} };
const baustein = (bauen: any, wasm: Promise<{ default: string }>) => wasm.then(async (w) => {
  const m = await WebAssembly.compile(await auspacken(w.default) as BufferSource);
  return await bauen({ noInitialRun: true, instantiateWasm: (i: WebAssembly.Imports, fertig: (x: WebAssembly.Instance) => void) => { const x = new WebAssembly.Instance(m, i); fertig(x); return x.exports; } });
});
const zeichner = einmal(async () => { await initWasm(await auspacken((await import("./fremd/resvg-wasm.ts")).default)); });
const schriften = einmal(async () => await Promise.all((await import("./fremd/schriften.ts")).DATEIEN.map(auspacken)));
const jpegLeser = einmal(() => baustein(jpegBauen, import("./fremd/jpeg-wasm.ts")));
const webpLeser = einmal(() => baustein(webpBauen, import("./fremd/webp-wasm.ts")));

/** Immer nur ein Bild gleichzeitig, sonst reicht der Speicher des Servers nicht */
let vorher: Promise<unknown> = Promise.resolve();
export function nacheinander<T>(f: () => Promise<T>): Promise<T> {
  const p = vorher.then(f, f);
  vorher = p.catch(() => {});
  return p;
}

function rendern(svg: string, fontBuffers: Uint8Array[]): Pixel {
  const r = new Resvg(svg, { font: { fontBuffers, defaultFontFamily: "Mona Sans" } } as any);
  try {
    const b = r.render();
    try { return { data: b.pixels, width: b.width, height: b.height }; } finally { b.free(); }
  } finally { r.free(); }
}

export async function svgZuPixel(svg: string): Promise<Pixel> {
  await zeichner();
  return rendern(svg, await schriften());
}

export const alsJpeg = (p: Pixel, guete = 90): Uint8Array => new Uint8Array((jpegSchreiben as any)(p, guete).data);

export function base64(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768));
  return btoa(s);
}

/** Verkleinert, indem alle Punkte eines Feldes gemittelt werden. Durchsichtiges wird weiß. */
export function verkleinern(p: Pixel, laengste: number): Pixel {
  const f = Math.min(1, laengste / Math.max(p.width, p.height)), w = Math.max(1, Math.round(p.width * f)), h = Math.max(1, Math.round(p.height * f));
  const aus = new Uint8Array(w * h * 4), q = p.data;
  for (let y = 0, z = 0; y < h; y++) {
    const y0 = Math.floor(y * p.height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * p.height / h));
    for (let x = 0; x < w; x++, z += 4) {
      const x0 = Math.floor(x * p.width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * p.width / w));
      let r = 0, g = 0, b = 0;
      for (let v = y0; v < y1; v++) for (let u = x0, i = (v * p.width + x0) * 4; u < x1; u++, i += 4) {
        const a = q[i + 3];
        if (a === 255) { r += q[i]; g += q[i + 1]; b += q[i + 2]; }
        else { const weiss = 255 - a; r += q[i] * a / 255 + weiss; g += q[i + 1] * a / 255 + weiss; b += q[i + 2] * a / 255 + weiss; }
      }
      const n = (y1 - y0) * (x1 - x0);
      aus[z] = r / n + .5; aus[z + 1] = g / n + .5; aus[z + 2] = b / n + .5; aus[z + 3] = 255;
    }
  }
  return { data: aus, width: w, height: h };
}

type Art = "jpeg" | "png" | "webp";
/** Art und Größe aus den ersten Bytes, noch bevor etwas ausgepackt wird. So kommt keine Bildbombe durch. */
export function erkennen(b: Uint8Array): { art: Art; breite: number; hoehe: number } | null {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), wort = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b.length < 32) return null;
  if (d.getUint32(0) === 0x89504e47 && wort(12, 4) === "IHDR") return { art: "png", breite: d.getUint32(16), hoehe: d.getUint32(20) };
  if (wort(0, 4) === "RIFF" && wort(8, 4) === "WEBP") {
    const c = wort(12, 4), u24 = (i: number) => b[i] | b[i + 1] << 8 | b[i + 2] << 16;
    if (c === "VP8X") return b[20] & 2 ? null : { art: "webp", breite: u24(24) + 1, hoehe: u24(27) + 1 }; // bewegte Bilder nicht
    if (c === "VP8L") { const v = d.getUint32(21, true); return { art: "webp", breite: (v & 0x3fff) + 1, hoehe: (v >>> 14 & 0x3fff) + 1 }; }
    if (c === "VP8 ") return { art: "webp", breite: d.getUint16(26, true) & 0x3fff, hoehe: d.getUint16(28, true) & 0x3fff };
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { art: "jpeg", breite: d.getUint16(i + 7), hoehe: d.getUint16(i + 5) };
      i += 2 + d.getUint16(i + 2);
    }
  }
  return null;
}

/** Fremdes Foto neu aufbauen: höchstens 1440 Pixel, ohne Ortsangaben und andere versteckte Daten */
export async function fotoSaeubern(b: Uint8Array): Promise<{ jpeg: Uint8Array; breite: number; hoehe: number; klein: Uint8Array }> {
  const i = erkennen(b);
  if (!i) throw new Hinweis("Das ist kein Bild, das funnel lesen kann. Es gehen JPG, PNG und WebP.");
  if (Math.min(i.breite, i.hoehe) < 200) throw new Hinweis(`Das Bild ist mit ${i.breite} × ${i.hoehe} Pixeln zu klein.`);
  if (i.breite * i.hoehe > (i.art === "png" ? 45e5 : 17e6) || Math.max(i.breite, i.hoehe) > 9000) throw new Hinweis(`Das Bild ist mit ${i.breite} × ${i.hoehe} Pixeln zu groß. Bitte eine kleinere Fassung nehmen, etwa 1600 Pixel an der langen Seite.`);
  let p: Pixel | null;
  try {
    if (i.art === "png") {
      await zeichner();
      const f = Math.min(1, 1440 / Math.max(i.breite, i.hoehe)), w = Math.round(i.breite * f), h = Math.round(i.hoehe * f);
      p = rendern(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><image width="${w}" height="${h}" preserveAspectRatio="none" href="data:image/png;base64,${base64(b)}"/></svg>`, []);
      // Ein kaputtes PNG lässt der Zeichner einfach weg, übrig bleibt eine leere Fläche
      if (!p.data.some((n, j) => j % 4 === 3 && n)) p = null;
    } else p = i.art === "jpeg" ? (await jpegLeser()).decode(b, true) : (await webpLeser()).decode(b);
    if (!p) throw new Error("leer");
  } catch (f) {
    console.error("[bild] lesen: " + (f instanceof Error ? f.message : f));
    throw new Hinweis("Das Bild ist beschädigt oder hat ein Format, das funnel nicht lesen kann.");
  }
  const g = verkleinern(p, 1440);
  return { jpeg: alsJpeg(g), breite: g.width, hoehe: g.height, klein: alsJpeg(verkleinern(g, 640), 80) };
}

// Prüft SVG, das eine KI geschrieben hat, und baut es neu auf. Durch kommt nur, was auf den Listen steht:
// keine Skripte, keine Stilblöcke, keine fremden Adressen, nichts, das sich selbst vervielfacht.
import { Hinweis } from "../antwort.ts";
import { SCHRIFTEN } from "./formate.ts";
import { breite, escape, umbrechen, zeichenPruefen } from "./text.ts";

const TEILE = new Set("svg g defs rect circle ellipse line polyline polygon path text tspan linearGradient radialGradient stop clipPath image filter feGaussianBlur feDropShadow feOffset feFlood feComposite feMerge feMergeNode feBlend feColorMatrix".split(" "));
const STUMM = new Set(["title", "desc", "metadata"]);
const ANGABEN = new Set(("id x y x1 y1 x2 y2 cx cy r rx ry fx fy dx dy width height d points transform fill stroke color opacity offset in in2 result mode operator type values k1 k2 k3 k4 stdDeviation rotate " +
  "gradientUnits gradientTransform spreadMethod clipPathUnits filterUnits primitiveUnits preserveAspectRatio fill-opacity fill-rule stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset " +
  "stop-color stop-opacity flood-color flood-opacity clip-path clip-rule filter font-family font-size font-weight font-style letter-spacing word-spacing text-anchor dominant-baseline text-decoration paint-order display visibility mix-blend-mode").split(" "));
const ERBLICH = ["font-family", "font-size", "font-weight", "letter-spacing", "text-anchor"];

interface Knoten { name: string; a: Record<string, string>; kinder: (Knoten | string)[] }

const entziffern = (t: string) => t.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w+);/gi, (g, n: string) => {
  const fest: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", euro: "€", auml: "ä", ouml: "ö", uuml: "ü", Auml: "Ä", Ouml: "Ö", Uuml: "Ü", szlig: "ß" };
  if (n[0] !== "#") return fest[n] ?? g;
  const c = /^#x/i.test(n) ? parseInt(n.slice(2), 16) : Number(n.slice(1));
  return c >= 32 && c <= 0x10ffff && !(c >= 0xd800 && c < 0xe000) ? String.fromCodePoint(c) : "";
});

function lesen(quelle: string): Knoten {
  const text = quelle.replace(/^\uFEFF?\s*<\?xml[^>]*\?>/, "").replace(/<!--[\s\S]*?-->/g, "").trim();
  if (/<[!?]/.test(text)) throw new Hinweis("Im SVG sind nur einfache Elemente erlaubt, kein DOCTYPE und kein CDATA.");
  const wurzel: Knoten = { name: "", a: {}, kinder: [] }, stapel = [wurzel];
  const muster = /<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*(\/?)>|([^<]+)/y;
  for (let zahl = 0; muster.lastIndex < text.length;) {
    const ab = muster.lastIndex, m = muster.exec(text);
    if (!m) throw new Hinweis(`Das SVG ist nicht sauber aufgebaut, bei: ${text.slice(ab, ab + 60)}`);
    const oben = stapel.at(-1)!;
    if (m[5] !== undefined) { oben.kinder.push(entziffern(m[5])); continue; }
    if (m[1]) {
      if (stapel.length < 2 || oben.name !== m[2]) throw new Hinweis(`Im SVG passt </${m[2]}> nicht zum offenen Element.`);
      stapel.pop(); continue;
    }
    if (++zahl > 1500) throw new Hinweis("Das SVG hat zu viele Elemente (höchstens 1500).");
    const k: Knoten = { name: m[2], a: {}, kinder: [] };
    for (const [, n, , d, e] of m[3].matchAll(/([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) k.a[n] = entziffern(d ?? e ?? "");
    oben.kinder.push(k);
    if (!m[4]) stapel.push(k);
    if (stapel.length > 40) throw new Hinweis("Das SVG ist zu tief verschachtelt.");
  }
  const erstes = wurzel.kinder.filter((k) => typeof k !== "string" || k.trim());
  if (stapel.length > 1 || erstes.length !== 1 || typeof erstes[0] === "string" || erstes[0].name !== "svg") throw new Hinweis("Bitte genau ein vollständiges <svg>…</svg> schicken.");
  return erstes[0];
}

/** `foto` liefert zu einer Bild-ID die Daten-Adresse, die ins SVG eingesetzt wird */
export async function svgPruefen(quelle: string, w: number, h: number, foto: (id: string) => Promise<string>): Promise<{ svg: string; hinweise: string[] }> {
  const wurzel = lesen(quelle), hinweise = new Set<string>();
  const sicht = (wurzel.a.viewBox ?? `0 0 ${parseFloat(wurzel.a.width ?? "") || w} ${parseFloat(wurzel.a.height ?? "") || h}`).trim().split(/[\s,]+/).map(Number);
  if (sicht.length !== 4 || sicht.some((n) => !Number.isFinite(n)) || sicht[2] <= 0 || Math.abs(sicht[2] / sicht[3] - w / h) > .01) throw new Hinweis(`Die viewBox passt nicht zum Format. Bitte viewBox="0 0 ${w} ${h}" nehmen.`);
  const [sx, , sb] = sicht;
  let teuer = 0, fotos = 0;
  // Wo Schrift steht, damit wir Überlappungen melden können. Manche KIs sehen das fertige Bild nicht.
  const flaechen: { t: string; x: number; b: number; y: number; h: number }[] = [];
  const merken = (t: string, a: Record<string, string>, anker: string | undefined, b: number, y: number, px: number) => {
    const x = parseFloat(a.x ?? "0") - (anker === "middle" ? b / 2 : anker === "end" ? b : 0), neu = { t: t.slice(0, 40), x, b, y: y - px * .72, h: px * .9 };
    const trifft = flaechen.find((f) => f.t !== neu.t && f.x < x + b && x < f.x + f.b && f.y < neu.y + neu.h && neu.y < f.y + f.h);
    if (trifft) hinweise.add(`„${neu.t}“ und „${trifft.t}“ liegen übereinander.`);
    flaechen.push(neu);
  };

  const bauen = async (k: Knoten, erbe: Record<string, string>, gedreht: boolean, oben: string): Promise<string> => {
    if (STUMM.has(k.name)) return "";
    if (!TEILE.has(k.name) || (k.name === "svg" && oben)) throw new Hinweis(`<${k.name}> geht im SVG nicht. Erlaubt sind: ${[...TEILE].join(", ")}. Farben und Schrift bitte direkt am Element angeben, nicht über <style>.`);
    const a: Record<string, string> = {}, roh = { ...k.a };
    for (const s of (roh.style ?? "").split(";")) { const i = s.indexOf(":"); if (i > 0) roh[s.slice(0, i).trim()] = s.slice(i + 1).trim(); }
    for (const [n, v] of Object.entries(roh)) {
      if (!ANGABEN.has(n)) continue;
      if (/url\s*\(/i.test(v) && !/^url\(\s*["']?#[\w-]+["']?\s*\)$/.test(v)) throw new Hinweis("Im SVG sind keine Verweise auf fremde Adressen erlaubt. Fotos zuerst mit bild_holen laden.");
      if (["filter", "clip-path"].includes(n) && v !== "none" && ++teuer > 10) throw new Hinweis("Bitte höchstens 10 Schatten, Unschärfen und Ausschnitte (filter, clip-path) verwenden.");
      a[n] = v;
    }
    const verweis = roh.href ?? roh["xlink:href"];
    if (k.name === "image") {
      const id = /^(?:foto:|bild:|#)?([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i.exec(verweis ?? "")?.[1];
      if (!id) throw new Hinweis('Fotos bitte so einsetzen: <image href="foto:BILD-ID" …>. Die ID kommt aus bilder oder bild_holen.');
      if (++fotos > 6) throw new Hinweis("Bitte höchstens 6 Fotos in einem Bild.");
      a.preserveAspectRatio ??= "xMidYMid slice";
      a.href = await foto(id.toLowerCase());
    } else if (/Gradient$/.test(k.name) && /^#[\w-]+$/.test(verweis ?? "")) a.href = verweis!;

    const e = { ...erbe };
    for (const n of ERBLICH) if (a[n]) e[n] = a[n];
    const kippt = gedreht || !!a.transform;
    let innen = "";
    if (k.name === "text" || k.name === "tspan") {
      const nurText = k.kinder.every((x) => typeof x === "string"), t = k.kinder.filter((x) => typeof x === "string").join("").replace(/\s+/g, " ");
      zeichenPruefen(t);
      const px = parseFloat(e["font-size"] ?? "16"), familie = (e["font-family"] ?? "Mona Sans").split(",")[0].replace(/["']/g, "").trim();
      if (!SCHRIFTEN.includes(familie)) hinweise.add(`Die Schrift „${familie.slice(0, 40)}“ gibt es nicht, stattdessen steht dort Mona Sans. Es gibt: ${SCHRIFTEN.join(", ")}.`);
      const staerke = e["font-weight"] === "bold" ? 700 : Number(e["font-weight"]) || 400, abstand = (parseFloat(e["letter-spacing"] ?? "0") || 0) * (/em$/.test(e["letter-spacing"] ?? "") ? px : 1);
      const messen = (s: string) => breite(s, familie, staerke, px, abstand);
      const max = parseFloat(roh["data-breite"] ?? "");
      if (k.name === "text" && max > 0 && nurText) {
        const zeilen = umbrechen(t.trim(), max, messen), hoch = parseFloat(roh["data-zeile"] ?? "") || Math.round(px * 1.15);
        if (zeilen.some((z) => messen(z) > max * 1.01)) hinweise.add(`Ein Wort in „${t.trim().slice(0, 40)}“ ist breiter als ${max}. Schrift kleiner machen.`);
        const last = parseFloat(a.y ?? "0") + hoch * (zeilen.length - 1);
        if (!kippt && last > sicht[1] + sicht[3]) hinweise.add(`„${t.trim().slice(0, 40)}“ läuft unten aus dem Bild.`);
        if (!kippt) zeilen.forEach((z, i) => merken(t.trim(), a, e["text-anchor"], messen(z), parseFloat(a.y ?? "0") + hoch * i, px));
        innen = zeilen.map((z, i) => `<tspan x="${escape(a.x ?? "0")}" dy="${i ? hoch : 0}">${escape(z)}</tspan>`).join("");
      } else {
        if (nurText && t.trim() && a.x && !kippt) {
          const b = messen(t.trim()), x = parseFloat(a.x), links = e["text-anchor"] === "middle" ? x - b / 2 : e["text-anchor"] === "end" ? x - b : x;
          if (links < sx - 2 || links + b > sx + sb + 2) hinweise.add(`„${t.trim().slice(0, 40)}“ ist etwa ${Math.round(b)} breit und ragt aus dem Bild. Kleiner machen oder data-breite für den Umbruch nutzen.`);
          merken(t.trim(), a, e["text-anchor"], b, parseFloat(a.y ?? "0"), px);
        }
        for (const x of k.kinder) innen += typeof x === "string" ? escape(x.replace(/\s+/g, " ")) : await bauen(x, e, kippt, k.name);
      }
    } else for (const x of k.kinder) if (typeof x !== "string") innen += await bauen(x, e, kippt, k.name);
    if (k.name === "svg") {
      const rest = Object.entries(a).filter(([n]) => !["x", "y", "width", "height", "id", "transform", "filter", "clip-path"].includes(n)).map(([n, v]) => ` ${n}="${escape(v)}"`).join("");
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${sicht.join(" ")}"><rect x="${sicht[0]}" y="${sicht[1]}" width="${sicht[2]}" height="${sicht[3]}" fill="#fff"/><g${rest}>${innen}</g></svg>`;
    }
    return `<${k.name}${Object.entries(a).map(([n, v]) => ` ${n}="${n === "href" && k.name === "image" ? v : escape(v)}"`).join("")}>${innen}</${k.name}>`;
  };
  return { svg: await bauen(wurzel, {}, false, ""), hinweise: [...hinweise] };
}

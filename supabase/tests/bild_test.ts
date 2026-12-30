// Bilder von der KI: Prüfung von SVG und Adressen, Zeichnen und Säubern. Braucht kein Supabase.
import { svgPruefen } from "../functions/_geteilt/bild/svg.ts";
import { FORMATE, SCHRIFTEN } from "../functions/_geteilt/bild/formate.ts";
import { BREITEN } from "../functions/_geteilt/bild/fremd/schriften.ts";
import { alsJpeg, base64, erkennen, fotoSaeubern, svgZuPixel } from "../functions/_geteilt/bild/zeichnen.ts";
import { bildHolen, oeffentlich } from "../functions/_geteilt/bild/holen.ts";
import { THEMEN } from "../functions/_geteilt/anleitungen.ts";
import { gleich, wahr } from "./pruefen.ts";

const ID = "0f0e0d0c-0b0a-4908-8706-050403020100";
const rahmen = (innen: string, kopf = "") => `<svg viewBox="0 0 1080 1350"${kopf}>${innen}</svg>`;
const ohneFoto = () => Promise.reject(new Error("kein Foto erwartet"));
const fehler = async (p: Promise<unknown>) => await p.then(() => "", (f) => (f as Error).message);

Deno.test("SVG: Gefährliches und Fremdes kommt nicht durch", async () => {
  for (const [innen, wort] of [
    ["<script>x</script>", "script"], ["<style>a{}</style>", "style"], ["<foreignObject/>", "foreignObject"], ['<use href="#a"/>', "use"], ["<mask/>", "mask"], ["<pattern/>", "pattern"], ["<feImage/>", "feImage"], ["<svg/>", "svg"],
    ['<image href="https://169.254.169.254/"/>', "Fotos"], ['<image href="file:///etc/passwd"/>', "Fotos"], ['<image href="data:image/png;base64,AAAA"/>', "Fotos"], ['<image xlink:href="http://x.de/a.png"/>', "Fotos"],
    ['<rect fill="url(http://x.de)"/>', "fremde Adressen"], ['<rect style="fill:url(//x.de#a)"/>', "fremde Adressen"], ['<rect fill="&#117;rl(http://x.de)"/>', "fremde Adressen"],
    ["<![CDATA[x]]>", "CDATA"], ["<g>", "nicht zum offenen"], ["<rect a=b/>", "nicht sauber"], ["<text>Hallo 🙂</text>", "🙂"],
    ['<rect filter="url(#a)"/>'.repeat(11), "höchstens 10"], ["<rect/>".repeat(1501), "zu viele"], ["<g>".repeat(41) + "</g>".repeat(41), "verschachtelt"],
  ]) { const f = await fehler(svgPruefen(rahmen(innen), 1080, 1350, ohneFoto)); wahr(f.includes(wort), `${innen.slice(0, 60)}: ${f}`); }
  wahr((await fehler(svgPruefen('<!DOCTYPE svg [<!ENTITY a "b">]><svg/>', 1080, 1350, ohneFoto))).includes("DOCTYPE"), "DOCTYPE");
  wahr((await fehler(svgPruefen('<svg viewBox="0 0 500 500"/>', 1080, 1350, ohneFoto))).includes("viewBox"), "falsches Format");
  const { svg } = await svgPruefen(rahmen(`<rect onclick="x" class="y" width="9"/><text>a &amp; b &lt;script&gt;</text><image href="foto:${ID}"/>`), 1080, 1350, (id) => Promise.resolve("data:" + id));
  wahr(!/onclick|class/.test(svg) && svg.includes("a &amp; b &lt;script&gt;") && svg.includes(`href="data:${ID}"`), svg);
});

Deno.test("SVG: Umbruch und Hinweise für KIs, die das Bild nicht sehen", async () => {
  const pruefen = async (innen: string) => await svgPruefen(rahmen(innen), 1080, 1350, ohneFoto);
  const u = await pruefen('<text x="80" y="200" font-size="100" data-breite="640">Wohnzimmer streichen lassen</text>');
  gleich([u.svg.match(/<tspan/g)!.length, u.hinweise], [3, []], u.svg);
  wahr((await pruefen('<text x="900" y="200" font-size="90">Viel zu lang</text>')).hinweise[0].includes("ragt aus dem Bild"), "Rand");
  wahr((await pruefen('<text x="80" y="200" font-size="90">Oben</text><text x="80" y="220" font-size="90">Unten</text>')).hinweise[0].includes("übereinander"), "Überlappung");
  wahr((await pruefen('<text x="80" y="200" font-family="Arial">Hallo</text>')).hinweise[0].includes("Mona Sans"), "fremde Schrift");
  gleich(SCHRIFTEN, Object.keys(BREITEN), "Schriften");
});

Deno.test("Das Beispiel aus der Anleitung wird ein sauberes JPEG", async () => {
  const beispiel = THEMEN.bilder_gestalten.match(/<svg viewBox="0 0 1080 1350"><defs>[\s\S]*?<\/svg>/)![0].replace("BILD-ID", ID);
  const rot = alsJpeg({ data: new Uint8Array(900 * 600 * 4).map((_, i) => i % 4 === 0 || i % 4 === 3 ? 255 : 0), width: 900, height: 600 });
  const { svg, hinweise } = await svgPruefen(beispiel, ...FORMATE.hochkant, () => Promise.resolve("data:image/jpeg;base64," + base64(rot)));
  gleich(hinweise, [], "Hinweise");
  const p = await svgZuPixel(svg);
  gleich([p.width, p.height, p.data[0] > 240, p.data[1] < 15], [1080, 1350, true, true], "Foto füllt den Hintergrund");
  gleich(erkennen(alsJpeg(p)), { art: "jpeg", breite: 1080, hoehe: 1350 }, "JPEG");
});

Deno.test("Fertige Bilder: neu aufgebaut, ohne versteckte Daten, gedreht wie aufgenommen", async () => {
  // 900 × 600 mit der Angabe "um 90 Grad gedreht" und einem Kommentar
  const roh = alsJpeg({ data: new Uint8Array(900 * 600 * 4).fill(128), width: 900, height: 600 }), kommentar = new TextEncoder().encode("GEHEIM");
  const exif = [0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  // JFIF-Kopf (20 Bytes) stehen lassen, dann EXIF und Kommentar
  const b = new Uint8Array([...roh.subarray(0, 20), ...exif, 0xff, 0xfe, 0, 8, ...kommentar, ...roh.subarray(20)]);
  const f = await fotoSaeubern(b);
  gleich([f.breite, f.hoehe], [600, 900], "gedreht");
  wahr(!new TextDecoder("latin1").decode(f.jpeg).includes("GEHEIM"), "Kommentar ist weg");
  wahr((await fehler(fotoSaeubern(new TextEncoder().encode("<html>" + "x".repeat(100))))).includes("kein Bild"), "HTML");
  const bombe = new Uint8Array(64); bombe.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x80, 0, 0, 0, 0x80, 0]);
  wahr((await fehler(fotoSaeubern(bombe))).includes("zu groß"), "Bildbombe");
  bombe.set([0, 0, 4, 0, 0, 0, 4, 0], 16);
  wahr((await fehler(fotoSaeubern(bombe))).includes("beschädigt"), "kaputtes PNG");
});

Deno.test("Adressen: nur öffentliche https-Server", async () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.17.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "::", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "fec0::1", "2002:7f00:1::", "2001:db8::1", "2001::1", "64:ff9b::a00:1"]) wahr(!oeffentlich(ip), ip);
  for (const ip of ["8.8.8.8", "172.32.0.1", "100.128.0.1", "2606:4700::1111", "2a00:1450:4001::1", "2001:4860:4860::8888"]) wahr(oeffentlich(ip), ip);
  for (const a of ["http://www.funnel.de/a.png", "https://127.0.0.1/a.png", "https://2130706433/", "https://0x7f.1/", "https://[::1]/", "https://localhost/", "https://db.internal/", "https://a:b@www.funnel.de/", "https://www.funnel.de:8443/", "file:///etc/passwd", "quatsch"]) wahr(await fehler(bildHolen(a)), a);
});

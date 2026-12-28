// Kleinzeug für alle Seiten: HTML-Vorlagen, Zahlen und Daten, Meldungen, Knöpfe und Formulare
import { Fehler, Fertig } from "./typen.ts";

const SONDER: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const wert = (v: unknown): string =>
  v == null || typeof v === "boolean" ? "" : v instanceof Fertig ? v.s : Array.isArray(v) ? v.map(wert).join("") : String(v).replace(/[&<>"']/g, (c) => SONDER[c]!);
export const h = (t: TemplateStringsArray, ...w: unknown[]) => new Fertig(t.reduce((a, s, i) => a + s + (i < w.length ? wert(w[i]) : ""), ""));
/** Attribut nur unter einer Bedingung: h`<button ${wenn(gesperrt, "disabled")}>` */
export const wenn = (ja: unknown, attribut: string) => new Fertig(ja ? attribut : "");

/** Element, das es geben muss */
export function $<T extends Element = HTMLElement>(s: string, e: ParentNode = document): T {
  const x = e.querySelector<T>(s);
  if (!x) throw new Error(`${s} fehlt`);
  return x;
}
export const $$ = <T extends Element = HTMLElement>(s: string, e: ParentNode = document) => [...e.querySelectorAll<T>(s)];

// ---------------------------------------------------------------- Zahlen und Daten

export const geld = (cent: number, w = "EUR") => new Intl.NumberFormat("de-DE", { style: "currency", currency: w, minimumFractionDigits: cent % 100 ? 2 : 0 }).format(cent / 100);
export const zahl = (n: number) => new Intl.NumberFormat("de-DE").format(n);
export const tag = (iso: string, mitJahr = false) => new Date(iso.length === 10 ? iso + "T12:00" : iso).toLocaleDateString("de-DE", { day: "numeric", month: "long", ...(mitJahr ? { year: "numeric" } : {}) });
export const wann = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? `heute, ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}` : tag(iso);
};
export const tageBis = (iso: string) => Math.max(1, Math.round((Date.parse(iso + "T12:00") - new Date().setHours(12, 0, 0, 0)) / 864e5) + 1);

// ---------------------------------------------------------------- Zeichen

const Z = {
  haken: '<path d="m4 10.5 4 4 8-9"/>',
  pfeil: '<path d="M4 10h12m-5-5 5 5-5 5"/>',
  zurueck: '<path d="M16 10H4m5-5-5 5 5 5"/>',
  start: '<path d="M3.5 9 10 3.5 16.5 9v7.5h-4.5V12H8v4.5H3.5z"/>',
  freigabe: '<path d="M10 2.8a7.2 7.2 0 1 0 0 14.4 7.2 7.2 0 0 0 0-14.4Zm-3 7.4 2.2 2.2L13.3 8"/>',
  bild: '<path d="M3 4.5h14v11H3zm0 8.5 4-3.8 3.5 3.3 2.5-2 4 3.5M12.8 8h.01"/>',
  rad: '<path d="M3 6h8m4 0h2M3 14h2m4 0h8M13 4v4M7 12v4"/>',
  kopie: '<path d="M7 7V3.5h9.5V13H13M3.5 7H13v9.5H3.5z"/>',
  weg: '<path d="m5 5 10 10M15 5 5 15"/>',
  plus: '<path d="M10 4v12M4 10h12"/>',
  auf: '<path d="m5.5 8 4.5 4.5L14.5 8"/>',
};
export type Zeichen = keyof typeof Z;
export const icon = (n: Zeichen) => new Fertig(`<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${Z[n]}</svg>`);

// ---------------------------------------------------------------- Meldungen, Knöpfe, Formulare

let meldenUhr = 0;
export function melden(text: string, schlecht = false) {
  const m = $("#meldung");
  m.textContent = text; m.className = `da${schlecht ? " schlecht" : ""}`;
  clearTimeout(meldenUhr); meldenUhr = setTimeout(() => { m.className = ""; }, schlecht ? 7000 : 3500);
}

/** Führt etwas aus, sperrt solange den Knopf und zeigt Fehler verständlich an */
export async function tun(knopf: HTMLElement | null, arbeit: () => Promise<unknown>) {
  if (knopf?.dataset.beschaeftigt) return;
  if (knopf) { knopf.dataset.beschaeftigt = "1"; knopf.setAttribute("aria-disabled", "true"); }
  try { await arbeit(); } catch (f) {
    if (!(f instanceof Fehler)) console.error(f);
    melden(f instanceof Fehler ? f.message : "Da ist etwas schiefgegangen. Bitte versuch es noch einmal.", true);
  } finally { if (knopf) { delete knopf.dataset.beschaeftigt; knopf.removeAttribute("aria-disabled"); } }
}

/** Klick auf jedes passende Element, das es gerade gibt */
export const klick = (s: string, arbeit: (e: HTMLElement) => Promise<unknown>) => $$(s).forEach((e) => e.addEventListener("click", () => void tun(e, () => arbeit(e))));

/** Absenden eines Formulars, falls es gerade da ist. `feld` liest einen Eintrag. */
export function formular(s: string, arbeit: (feld: (name: string) => string) => Promise<unknown>) {
  for (const f of $$<HTMLFormElement>(s)) f.addEventListener("submit", (e) => {
    e.preventDefault();
    const daten = new FormData(f);
    void tun(e.submitter ?? f.querySelector(".knopf"), () => arbeit((name) => String(daten.get(name) ?? "").trim()));
  });
}

export async function kopieren(knopf: HTMLElement, text: string) {
  await navigator.clipboard.writeText(text).catch(() => { throw new Fehler("Bitte markiere den Text und kopiere ihn selbst."); });
  const alt = knopf.innerHTML;
  knopf.innerHTML = wert(h`${icon("haken")}Kopiert`);
  setTimeout(() => { knopf.innerHTML = alt; }, 1800);
}

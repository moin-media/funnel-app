// Bilder für Anzeigen
import { kopfzeile } from "../bausteine.ts";
import { D, neu, S } from "../stand.ts";
import { Fehler, type Seite } from "../typen.ts";
import { $, $$, h, icon, klick, melden, tun } from "../werkzeug.ts";

export function seiteBilder(): Seite {
  return {
    titel: "Bilder", breit: true,
    html: h`${kopfzeile("Bilder", ["/", "Start"], h`<label class="knopf">${icon("plus")}Hochladen<input type="file" id="datei" accept="image/jpeg,image/png,image/webp,image/heic" multiple class="nur-vorlesen"></label>`)}
<p class="ein">Deine KI gestaltet die Bilder und legt sie selbst hier ab. Du musst nichts hochladen, kannst aber eigene Fotos dazugeben.</p>
${S.bilder.length ? h`<ul class="bilder">${S.bilder.map((b) => h`<li><img data-bild="${b.id}" alt="${b.name}" width="${b.breite}" height="${b.hoehe}" loading="lazy"><span>${b.name}</span><button class="rund" data-weg="${b.id}" aria-label="${b.name} löschen">${icon("weg")}</button></li>`)}</ul>` : h`<p class="leer">Noch keine Bilder da. Bitte deine KI: „Mach mir Bilder für meine Anzeige.“</p>`}`,
    async nach() {
      const wahl = $<HTMLInputElement>("#datei");
      wahl.onchange = () => void tun(wahl.closest("label"), async () => {
        const dateien = [...wahl.files ?? []].slice(0, 20);
        for (const [i, d] of dateien.entries()) { melden(`Bild ${i + 1} von ${dateien.length} wird hochgeladen …`); await hochladen(d); }
        await neu(); melden(dateien.length === 1 ? "Bild ist da." : `${dateien.length} Bilder sind da.`);
      });
      klick("[data-weg]", async (b) => { if (confirm("Dieses Bild löschen?")) { await D.bildLoeschen(S.bilder.find((x) => x.id === b.dataset.weg)!); await neu(); } });
      const adressen = await D.bildAdressen(S.bilder);
      $$<HTMLImageElement>("[data-bild]").forEach((i) => { i.src = adressen[i.dataset.bild!] ?? ""; });
    },
  };
}

/** Verkleinert im Browser auf höchstens 1440 Pixel. Damit verschwinden auch Ortsangaben aus dem Foto. */
async function hochladen(datei: File) {
  const bild = await createImageBitmap(datei, { imageOrientation: "from-image" }).catch(() => { throw new Fehler(`„${datei.name}“ kann dein Browser nicht öffnen. Bitte als JPG oder PNG speichern.`); });
  if (Math.min(bild.width, bild.height) < 500) throw new Fehler(`„${datei.name}“ ist zu klein. Es sollte mindestens 500 Pixel breit und hoch sein.`);
  const f = Math.min(1, 1440 / Math.max(bild.width, bild.height)), c = document.createElement("canvas");
  c.width = Math.round(bild.width * f); c.height = Math.round(bild.height * f);
  const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(bild, 0, 0, c.width, c.height);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.88));
  if (!blob) throw new Fehler(`„${datei.name}“ konnte nicht verkleinert werden.`);
  await D.bildHochladen(S.betrieb.id, blob, datei.name.replace(/\.[^.]+$/, "").slice(0, 120) || "Bild", c.width, c.height);
}

// Einmal je Person, gleich nach der ersten Anmeldung: funnel ist nur für Unternehmen, und die Nutzungsbedingungen gelten
import { schmal } from "../bausteine.ts";
import { D, neu, WEBSITE } from "../stand.ts";
import type { Seite } from "../typen.ts";
import { formular, h } from "../werkzeug.ts";

export const seiteUnternehmer = (): Seite => ({
  titel: "Nur für Unternehmen", ganz: true,
  html: schmal(h`<h1 tabindex="-1">Nutzt du funnel für dein Unternehmen?</h1><p class="ein">funnel ist nur für Unternehmen und Selbstständige, auch wenn du es kostenlos nutzt.</p>
<form id="unternehmer" class="auswahl"><label><input type="checkbox" name="ja" value="1" required><span>Ja, ich nutze funnel für mein Unternehmen oder meine selbstständige Arbeit.</span></label>
<label><input type="checkbox" name="bedingungen" value="1" required><span>Ich stimme den <a href="${WEBSITE}/nutzungsbedingungen" target="_blank" rel="noopener">Nutzungsbedingungen</a> zu.</span></label><button class="knopf">Weiter</button></form>
<p class="klein">Du bist als Privatperson hier? Dann kannst du <a href="/loeschen">dein Konto wieder löschen</a> oder <button class="textknopf" data-abmelden>dich abmelden</button>.</p>`),
  nach() { formular("#unternehmer", async (feld) => { await D.api("unternehmer", { ja: feld("ja") === "1", bedingungen: feld("bedingungen") === "1" }); await neu(); }); },
});

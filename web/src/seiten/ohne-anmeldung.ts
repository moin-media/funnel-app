// Seiten, die man ohne Anmeldung sieht
import { starten } from "../app.ts";
import { kopfzeile, schmal } from "../bausteine.ts";
import { D, WEBSITE } from "../stand.ts";
import type { Seite } from "../typen.ts";
import { $, $$, formular, h, klick, melden, tag, wert } from "../werkzeug.ts";

/** Solange SUPABASE_URL fehlt */
export const seiteBald = (): Seite => ({
  titel: "Startet bald", ganz: true,
  html: schmal(h`<h1 tabindex="-1">Die Verbindung startet bald</h1>
<p class="ein">funnel verbindet deine KI mit deinem Werbekonto. Sie erklärt dir deine Zahlen und bereitet Anzeigen vor, du gibst sie frei.</p>
<p>Schon jetzt kostenlos: der KI-Skill, der dich zu deiner ersten Anzeige führt.</p>
<a class="knopf" href="${WEBSITE}/funnel-skill">KI-Skill ansehen</a>`),
});

export function seiteAnmelden(grund?: string): Seite {
  let email = "";
  const erst = () => h`<h1 tabindex="-1">${grund ? "Kurz anmelden" : "Anmelden oder starten"}</h1><p class="ein">${grund ?? "Ohne Passwort: Wir schicken dir einen Code per E-Mail."}</p>
<form id="mail" class="formular"><label for="e">Deine E-Mail-Adresse</label><input id="e" type="email" name="email" required autocomplete="email" placeholder="deine@email.de" value="${email}"><button class="knopf">Code schicken</button>
<small>Kostenlos, nur für Unternehmen und Selbstständige. Es gelten unsere <a href="${WEBSITE}/nutzungsbedingungen" target="_blank" rel="noopener">Nutzungsbedingungen</a>. Mehr dazu, was mit deinen Daten passiert, steht im <a href="${WEBSITE}/datenschutz" target="_blank" rel="noopener">Datenschutz</a>.</small></form>`;
  const dann = () => h`<h1 tabindex="-1">Schau in dein Postfach</h1><p class="ein">Wir haben einen Code an <b>${email}</b> geschickt. Er gilt 60 Minuten.</p>
<form id="code" class="formular"><label for="c">Code aus der E-Mail</label><input id="c" class="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required placeholder="000000"><button class="knopf">Anmelden</button></form>
<p class="klein">Nichts angekommen? Schau im Spam-Ordner nach, <button class="textknopf" id="neuer-code">schick den Code erneut</button> oder <button class="textknopf" id="nochmal">ändere die Adresse</button>.</p>`;
  const zeigen = (x: ReturnType<typeof h>) => { $(".schmal main").innerHTML = wert(x); binden(); $(".schmal input").focus(); };
  const binden = () => {
    formular("#mail", async (feld) => { email = feld("email").toLowerCase(); await D.codeSenden(email); zeigen(dann()); });
    formular("#code", async (feld) => { await D.codePruefen(email, feld("code")); await starten(); });
    for (const c of $$<HTMLInputElement>("#c")) c.oninput = () => { c.value = c.value.replace(/\D/g, ""); if (c.value.length === 6) c.form!.requestSubmit(); };
    klick("#neuer-code", async () => { await D.codeSenden(email); $<HTMLInputElement>("#c").value = ""; $("#c").focus(); melden("Neuer Code ist unterwegs. Nur der neueste gilt."); });
    klick("#nochmal", async () => zeigen(erst()));
  };
  return { titel: "Anmelden", ganz: true, html: schmal(erst()), nach: binden };
}

/** Statusseite, auf die Meta nach einer Löschanfrage verweist */
export const seiteLoeschung = (code: string): Seite => ({
  titel: "Löschung", ganz: true,
  html: schmal(h`<h1 tabindex="-1">Deine Daten von Meta</h1><p class="ein" id="stand">Einen Moment …</p><p class="klein">Code: ${code}</p>`),
  async nach() {
    $("#stand").textContent = await D.api("loeschung", { code }, true).then(
      (d) => `Gelöscht am ${tag(d.erledigt_am, true)}. Zugangsdaten, Werbekonten und Seiten aus deiner Facebook-Verbindung sind bei uns entfernt.`,
      (f: Error) => f.message,
    );
  },
});

export const seite404 = (): Seite => ({ titel: "Nicht gefunden", html: h`${kopfzeile("Diese Seite gibt es nicht")}<a class="knopf" href="/">Zum Start</a>` });

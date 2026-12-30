// Anleitungen: Schritt für Schritt eine KI verbinden, Werbekonto anlegen
import { kopfzeile, kopierfeld } from "../bausteine.ts";
import { gehen, MCP, S } from "../stand.ts";
import type { Fertig, Seite } from "../typen.ts";
import { seite404 } from "./ohne-anmeldung.ts";
import { h, klick } from "../werkzeug.ts";

/** Öffnet Claude mit fertig ausgefüllten Feldern */
export const CLAUDE_LINK = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent("funnel")}&connectorUrl=${encodeURIComponent(MCP)}`;
const CLAUDE_CONNECTOREN = "https://claude.ai/customize/connectors/yours";
/** Freiwilliger letzter Schritt beim Einrichten: Wer ihn abgehakt hat, sieht ihn auf der Startseite nicht mehr */
const NACHFRAGEN = "funnel-nachfragen";
export const nachfragenOffen = () => !localStorage.getItem(NACHFRAGEN);
/** Nachgezeichnete Oberfläche. Der Zeiger zeigt, wo man klickt. */
const skizze = (titel: string, inhalt: Fertig) => h`<figure class="skizze"><div class="skizze__fenster"><div class="skizze__leiste"><i></i><i></i><i></i><span>${titel}</span></div><div class="skizze__inhalt">${inhalt}</div></div></figure>`;
const hierKlicken = (t: string) => h`<span class="klick">${t}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l13 9-6 1.200L9 20z" fill="#10233a" stroke="#fff" stroke-width="1.500" stroke-linejoin="round"/></svg></span>`;
const feld = (n: string, t: string) => h`<div class="skizze__feld"><small>${n}</small><span>${t}</span></div>`;
const unsere = h`<figure class="skizze"><div class="skizze__fenster"><div class="skizze__leiste"><i></i><i></i><i></i><span>funnel.de</span></div><img src="/dateien/bilder/erlauben-v2.webp" alt="Seite von funnel mit der Frage, ob Claude verbunden werden soll, und dem Knopf Erlauben" width="880" height="1132" loading="lazy"></div></figure>`;
const anleitung = (schritte: [string, Fertig, unknown][]) => h`<ol class="anleitung">${schritte.map(([t, text, bild], i) => h`<li><span class="nummer">${i + 1}</span><div><h2>${t}</h2><p>${text}</p>${bild}</div></li>`)}</ol>`;
export const PROBE = "Wie läuft meine Werbung? Schau mit funnel nach.";

const HILFE: Record<string, [string, () => Fertig]> = {
  claude: ["funnel in Claude hinzufügen", () => h`<p class="ein">Am besten am Computer. Danach geht es auch auf dem Handy, auch mit dem kostenlosen Claude.</p>
${anleitung([
    ["Claude öffnen", h`Claude öffnet sich in einem neuen Fenster, alles ist schon ausgefüllt. Klick dort auf <b>Hinzufügen</b>.`, h`<a class="knopf" href="${CLAUDE_LINK}" target="_blank" rel="noopener">Claude öffnen</a>${skizze("claude.ai", h`<b>Benutzerdefinierten Connector hinzufügen</b>${feld("Name", "funnel")}${feld("URL", MCP)}<div class="skizze__knoepfe">${hierKlicken("Hinzufügen")}</div>`)}`],
    ["Auf „Verbinden“ klicken", h`Claude zeigt dir jetzt <b>funnel</b> in der Liste. Mit <b>Verbinden</b> geht es zu uns.`, skizze("claude.ai", h`<div class="skizze__marke"><img src="/dateien/bilder/d-kachel-v2.svg" alt="" width="36" height="36"><span><b>funnel</b><small>funnel.de</small></span></div><div class="skizze__knoepfe">${hierKlicken("Verbinden")}</div>`)],
    ["Erlauben", h`Du landest bei funnel. Prüf kurz, was Claude darf, und klick auf <b>Erlauben</b>.`, unsere],
    ["Losfragen", h`Öffne in Claude einen neuen Chat und füg diesen Satz ein.`, kopierfeld(PROBE)],
  ])}
<details class="mehr"><summary>Der Knopf geht nicht?</summary><p>Öffne in Claude <b>Anpassen</b> und dann <b>Connectoren</b>. Klick auf <b>Hinzufügen</b> und <b>Benutzerdefinierten Connector hinzufügen</b>. Dort trägst du diese Adresse ein:</p>${kopierfeld(MCP)}<p>In einem Team- oder Unternehmenskonto kann das nur der Inhaber hinzufügen. Danach klicken alle anderen auf <b>Verbinden</b>. Im kostenlosen Claude ist Platz für einen eigenen Connector.</p></details>`],
  chatgpt: ["funnel in ChatGPT hinzufügen", () => h`<p class="hinweis"><span>Sicher klappt es mit ChatGPT Business, Enterprise und Edu. Dort richtet es ein Admin ein. Bei Plus und Pro ist es noch nicht eindeutig.</span></p>
${anleitung([
    ["Plugins öffnen", h`Öffne ChatGPT am Computer im Browser und geh auf die Seite für Plugins.`, h`<a class="knopf" href="https://chatgpt.com/plugins" target="_blank" rel="noopener">Plugins öffnen</a>`],
    ["Eigenen Server hinzufügen", h`Klick auf das <b>Plus</b> und dann auf <b>Add custom MCP server</b>.`, skizze("chatgpt.com", h`<div class="skizze__menue"><span>Browse</span>${hierKlicken("Add custom MCP server")}</div>`)],
    ["Adresse eintragen", h`Als Name <b>funnel</b>, als Server URL diese Adresse. Bei der Anmeldung <b>OAuth</b> wählen, den Hinweis bestätigen und auf <b>Create as a plugin</b> klicken.`, h`${kopierfeld(MCP)}${skizze("chatgpt.com", h`${feld("Name", "funnel")}${feld("Server URL", MCP)}${feld("Authentication", "OAuth")}<div class="skizze__knoepfe">${hierKlicken("Create as a plugin")}</div>`)}`],
    ["Erlauben", h`Du landest bei funnel. Klick auf <b>Erlauben</b>.`, ""],
    ["Losfragen", h`Tipp im neuen Chat <b>@</b>, wähle funnel und füg diesen Satz ein.`, kopierfeld(PROBE)],
  ])}`],
  innogpt: ["funnel in innoGPT hinzufügen", () => h`<p class="ein">Du brauchst ein Konto, das Integrationen einrichten darf. Sonst frag kurz euren Admin.</p>
${anleitung([
    ["Integrationen öffnen", h`Klick oben links auf euer <b>Workspace-Profil</b>, dann auf <b>Einstellungen</b> und <b>Integrationen</b>.`, skizze("innoGPT", h`<div class="skizze__menue"><span>Allgemein</span><span>Mitglieder</span>${hierKlicken("Integrationen")}</div>`)],
    ["MCP-Server hinzufügen", h`Wähle <b>Integration hinzufügen</b> und <b>MCP-Server</b>. Als Name <b>funnel</b>, als Transport-Typ <b>HTTP</b>, als Authentifizierung <b>OAuth</b> und als Server-URL:`, h`${kopierfeld(MCP)}${skizze("innoGPT", h`${feld("Name", "funnel")}${feld("Server-URL", MCP)}${feld("Transport-Typ", "HTTP")}${feld("Authentifizierung", "OAuth")}<div class="skizze__knoepfe">${hierKlicken("Authentifizieren")}</div>`)}`],
    ["Erlauben", h`Klick auf <b>Authentifizieren</b>. Du landest bei funnel und klickst auf <b>Erlauben</b>.`, ""],
    ["Losfragen", h`Schalte funnel im neuen Chat über das MCP-Symbol ein und füg diesen Satz ein.`, kopierfeld(PROBE)],
  ])}`],
  nachfragen: ["Wie oft soll Claude nachfragen?", () => h`<p class="ein">Das entscheidest du. Eine Anzeige geht in beiden Fällen erst live, wenn du sie hier in funnel freigibst.</p>
<section class="absatz"><h2>Selbst die Oberhand behalten</h2><p>Dann lass alles so, wie es ist. Je nach Einstellung fragt Claude dich, bevor es ein Bild oder einen Vorschlag anlegt. Willst du jedes Mal gefragt werden, wähl beim Schreiben <b>Immer fragen</b>, falls Claude dir das anbietet.</p></section>
<section class="absatz"><h2>Claude selbst vorbereiten lassen</h2><p>Dann legt Claude Bilder und Vorschläge ohne Rückfrage in funnel ab. Du siehst sie dir danach in Ruhe an.</p></section>
${anleitung([
    ["funnel in Claude öffnen", h`Klick in deiner Liste der Connectoren auf <b>funnel</b>.`, h`<a class="knopf" href="${CLAUDE_CONNECTOREN}" target="_blank" rel="noopener">Connectoren öffnen</a>`],
    ["„Immer erlauben“ wählen", h`Bei den Berechtigungen stehen zwei Gruppen: Werkzeuge, die nur lesen, und Werkzeuge, die schreiben. Stell beide auf <b>Immer erlauben</b>. Auf Englisch heißt das <b>Always allow</b>.`, skizze("claude.ai", h`<b>funnel</b>${feld("Nur lesen", "Immer erlauben")}<div class="skizze__feld"><small>Schreiben</small></div><div class="skizze__knoepfe">${hierKlicken("Immer erlauben")}</div>`)],
  ])}
<p class="ende"><button class="knopf" data-nachfragen>Fertig</button></p>
<details class="mehr"><summary>Claude fragt schon beim Lesen?</summary><p>Dann stell nur die Gruppe zum Lesen auf <b>Immer erlauben</b>. Claude holt deine Zahlen dann ohne Rückfrage und fragt weiter, bevor es etwas anlegt.</p></details>
<details class="mehr"><summary>Die Auswahl ist gesperrt?</summary><p>In einem Team- oder Unternehmenskonto kann der Inhaber das für alle festlegen. Frag dort kurz nach.</p></details>`],
  werbekonto: ["Noch kein Werbekonto?", () => h`<p class="ein">Das Konto gehört immer dir und du zahlst direkt beim Anbieter.</p>
<section class="absatz"><h2>Facebook und Instagram</h2><p>Du brauchst eine Facebook-Seite für deine Firma. Das Werbekonto öffnest du im Werbeanzeigenmanager. Hinterlege dort eine Zahlungsart, sonst wird nichts gezeigt.</p><a class="knopf knopf--rand" href="https://www.facebook.com/adsmanager" target="_blank" rel="noopener">Werbeanzeigenmanager öffnen</a></section>
<section class="absatz"><h2>Google Ads</h2><p>Melde dich mit deinem Google-Konto an und folge den Fragen. Richte für dein Google-Konto auch einen Passkey ein, Google verlangt ihn für die Verbindung. Ein neuer Passkey kann einige Tage brauchen, bis er dafür gilt.</p><a class="knopf knopf--rand" href="https://ads.google.com" target="_blank" rel="noopener">Google Ads öffnen</a></section>`],
};
export function seiteHilfe(name = ""): Seite {
  const thema = HILFE[name];
  if (!thema) return seite404();
  return {
    titel: thema[0], breit: true, nach: () => klick("[data-nachfragen]", async () => { localStorage.setItem(NACHFRAGEN, "1"); gehen("/"); }),
    html: h`${kopfzeile(thema[0], name === "werbekonto" ? ["/verbinden", "Zurück"] : S.kis.length ? ["/", "Start"] : ["/ki", "Zurück"])}${thema[1]()}${name !== "werbekonto" && h`<p class="klein">Die Bilder sind vereinfacht nachgezeichnet. Je nach Version heißen Knöpfe etwas anders. Klappt etwas nicht? Schreib uns an <a href="mailto:hi@funnel.de">hi@funnel.de</a>.</p>`}`,
  };
}

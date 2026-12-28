// E-Mails über Resend. Der Code zum Anmelden kommt von Supabase, Vorlage in supabase/vorlagen/code.html, gleicher Aufbau.
import { melden } from "./antwort.ts";
import { APP_URL } from "./umgebung.ts";

export const sicher = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const p = (text: string, stil: string) => `<p style="margin:0 0 16px;font-size:17px;line-height:1.5;${stil}">${text}</p>`;

/** `titel`, `text` und `klein` sind fertiges HTML, Eingaben von Menschen vorher mit `sicher` entschärfen. Tabellen, weil Outlook nichts anderes kann. */
export const mailHtml = (m: { titel: string; text: string; knopf: string; klein: string }) => `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:#f5f3fc">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f3fc"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;font-family:Arial,Helvetica,sans-serif;color:#10233a">
<tr><td style="padding:0 0 24px"><img src="${APP_URL}/dateien/bilder/mail-logo-v1.png" width="185" height="32" alt="funnel.de" style="display:block;border:0;font-size:22px;font-weight:bold;color:#10233a"></td></tr>
<tr><td style="padding:36px 32px;background:#ffffff;border-radius:20px">
<h1 style="margin:0 0 14px;font-size:27px;line-height:1.2;color:#10233a">${m.titel}</h1>${p(m.text, "color:#10233a")}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0"><tr><td style="background:#6732ff;border-radius:12px"><a href="${APP_URL}" style="display:inline-block;padding:15px 28px;font-size:17px;font-weight:bold;color:#ffffff;text-decoration:none">${m.knopf}</a></td></tr></table>
${p(m.klein, "margin:0;font-size:14px;color:#55617a")}</td></tr>
<tr><td style="padding:22px 0 0;font-size:13px;line-height:1.5;color:#55617a">funnel GmbH &middot; <a href="https://www.funnel.de/impressum" style="color:#55617a">Impressum</a></td></tr>
</table></td></tr></table></body></html>`;

export async function mailSenden(m: { an: string; antwortAn?: string; betreff: string; html: string }) {
  const schluessel = Deno.env.get("RESEND_API_KEY"), absender = Deno.env.get("MAIL_VON");
  if (!schluessel || !absender) return;
  const r = await fetch(Deno.env.get("RESEND_API_URL") || "https://api.resend.com/emails", {
    method: "POST", headers: { authorization: `Bearer ${schluessel}`, "content-type": "application/json" }, signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({ from: absender, to: [m.an], reply_to: m.antwortAn, subject: m.betreff.replace(/[\r\n]/g, " "), html: m.html }),
  });
  await r.body?.cancel();
  if (!r.ok) melden("mail", new Error(`Resend ${r.status}`));
}

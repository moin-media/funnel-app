// Einstellungen: Betrieb, Abo, Team, Verlauf, Löschen
import { kopfzeile, zeileLink } from "../bausteine.ts";
import { D, neu, S } from "../stand.ts";
import { Fehler, type Protokoll, type Seite } from "../typen.ts";
import { $, formular, h, icon, klick, melden, tag, wann, wenn, wert } from "../werkzeug.ts";

export function seiteEinstellungen(): Seite {
  return {
    titel: "Einstellungen",
    html: h`${kopfzeile("Einstellungen", ["/", "Verbindungen"])}<ul class="liste">${zeileLink("/preise", "Abo", S.abo.laeuft ? (S.abo.endet ? `Endet am ${tag(S.abo.endet, true)}` : "Läuft") : "Kostenlos, nur lesen")}
${zeileLink("/team", "Team", S.mitglieder.length === 1 ? "Nur du" : `${S.mitglieder.length} Personen`)}
${zeileLink("/verlauf", "Verlauf", "Wer hat wann was gemacht")}</ul>
<form id="betrieb" class="formular"><h2>Betrieb</h2><label for="name">Name</label><input id="name" name="name" maxlength="80" required value="${S.betrieb.name}" ${wenn(!S.inhaber, "disabled")}>
<label for="limit">Tageslimit je Werbekonto</label><div class="mit-einheit"><input id="limit" name="limit" inputmode="numeric" pattern="[0-9]+" required value="${Math.round(S.betrieb.tageslimit_cent / 100)}" ${wenn(!S.inhaber, "disabled")}><span>€ am Tag</span></div>
<small>funnel startet nichts, was zusammen mit laufenden Kampagnen darüber liegt. Änderungen direkt beim Anbieter sind davon nicht betroffen.</small>${S.inhaber && h`<button class="knopf knopf--rand">Speichern</button>`}</form>
<section class="ende"><p>Angemeldet als ${S.nutzer.email}</p><button class="textknopf" id="abmelden">Abmelden</button>${S.inhaber && h`<a href="/loeschen">Betrieb und alle Daten löschen</a>`}</section>`,
    nach() {
      formular("#betrieb", async (feld) => {
        const cent = Number(feld("limit")) * 100;
        if (!(cent >= 100 && cent <= 1e8)) throw new Fehler("Das Tageslimit muss mindestens 1 € sein.");
        await D.betriebAendern(S.betrieb.id, { name: feld("name"), tageslimit_cent: cent }); await neu(); melden("Gespeichert.");
      });
      klick("#abmelden", async () => { await D.abmelden(); location.href = "/"; });
    },
  };
}

export function seiteTeam(): Seite {
  return {
    titel: "Team",
    html: h`${kopfzeile("Team", ["/einstellungen", "Einstellungen"])}<p class="ein">Hol dazu, wen du brauchst. Es kostet nichts extra. Alle sehen Berichte und können Vorschläge freigeben, das Tageslimit ändert nur der Inhaber.</p>
<ul class="liste liste--ruhig">${S.mitglieder.map((m) => h`<li><span><b>${m.email}</b><small>${m.rolle === "inhaber" ? "Inhaber" : "Mitglied"}</small></span>${m.rolle !== "inhaber" && (S.inhaber || m.user_id === S.nutzer.id) && h`<button class="knopf knopf--klein knopf--rand" data-raus="${m.user_id}">${m.user_id === S.nutzer.id ? "Verlassen" : "Entfernen"}</button>`}</li>`)}
${S.einladungen.map((e) => h`<li><span><b>${e.email}</b><small>Eingeladen</small></span>${S.inhaber && h`<button class="knopf knopf--klein knopf--rand" data-zurueck="${e.id}">Zurücknehmen</button>`}</li>`)}</ul>
${S.inhaber && h`<form id="einladen" class="formular"><label for="em">Jemanden einladen</label><div class="zeile"><input id="em" type="email" name="email" required placeholder="name@betrieb.de" autocomplete="off"><button class="knopf">Einladen</button></div></form>`}`,
    nach() {
      formular("#einladen", async (feld) => { await D.api("einladen", { betrieb: S.betrieb.id, email: feld("email") }); await neu(); melden("Einladung ist unterwegs."); });
      klick("[data-raus]", async (b) => {
        if (!confirm("Wirklich? Werbekonten, die diese Person verbunden hat, werden dabei getrennt.")) return;
        await D.api("team/entfernen", { betrieb: S.betrieb.id, user: b.dataset.raus! }); await neu();
      });
      klick("[data-zurueck]", async (b) => { await D.einladungZurueck(b.dataset.zurueck!); await neu(); });
    },
  };
}

export function seitePreise(): Seite {
  const bezahlt = new URLSearchParams(location.search).has("bezahlt");
  const plan = (name: string, preis: string, neben: string, punkte: string[], knopf: unknown, stark = false) => h`<section class="plan ${stark ? "plan--stark" : ""}"><h2>${name}</h2><p class="preis">${preis}<small>${neben}</small></p><ul>${punkte.map((p) => h`<li>${icon("haken")}${p}</li>`)}</ul>${knopf}</section>`;
  return {
    titel: "Abo",
    html: h`${kopfzeile("Lesen kostenlos, Anzeigen im Abo", ["/einstellungen", "Einstellungen"])}
${bezahlt && !S.abo.laeuft && h`<p class="hinweis"><span>Danke! Die Zahlung wird gerade bestätigt.</span><button class="knopf knopf--klein" id="nachsehen">Aktualisieren</button></p>`}
<div class="plaene">${plan("Kostenlos", "0 €", "ohne Zeitlimit", ["Werbekonten verbinden", "Berichte in deiner KI", "Wochencheck mit klarer Empfehlung", "Beliebig viele Personen im Team"], S.abo.laeuft ? "" : h`<p class="aktuell">Dein aktueller Stand</p>`)}
${plan("Abo", "15 €", "im Monat für den ganzen Betrieb", ["Alles aus Kostenlos", "Deine KI bereitet Anzeigen für dich vor", "Mit einem Klick freigeben und starten", "Pausieren und Budget ändern", "Tageslimit als Sicherheitsnetz"], S.abo.laeuft ? h`<p class="aktuell">${S.abo.endet ? `Läuft noch bis ${tag(S.abo.endet, true)}` : "Dein aktueller Stand"}</p>${S.inhaber && h`<button class="knopf knopf--hell" id="verwalten">Rechnungen und Kündigen</button>`}` : S.stand.abo ? h`<button class="knopf knopf--hell" id="bezahlen">Abo starten</button>` : h`<p class="aktuell">Startet bald</p>`, true)}</div>
<p class="klein">Preise zuzüglich Mehrwertsteuer, monatlich kündbar. Dein Werbebudget zahlst du direkt an Meta oder Google, deine KI direkt beim jeweiligen Anbieter.</p>`,
    nach() {
      klick("#bezahlen", async () => { location.href = (await D.api("abo/bezahlen", { betrieb: S.betrieb.id })).url; });
      klick("#verwalten", async () => { location.href = (await D.api("abo/verwalten", { betrieb: S.betrieb.id })).url; });
      klick("#nachsehen", neu);
    },
  };
}

export function seiteVerlauf(): Seite {
  return {
    titel: "Verlauf",
    html: h`${kopfzeile("Verlauf", ["/einstellungen", "Einstellungen"])}<ul class="verlauf" id="verlauf"><li class="laedt"></li></ul>`,
    async nach() {
      const l = await D.protokoll(S.betrieb.id);
      const wer = (p: Protokoll) => p.quelle === "ki" ? p.ki_name || "KI" : p.quelle === "system" ? "funnel" : S.mitglieder.find((m) => m.user_id === p.user_id)?.email ?? "App";
      $("#verlauf").innerHTML = wert(l.length ? l.map((p) => h`<li class="${p.ok ? "" : "schlecht"}"><time>${wann(p.erstellt_am)}</time><span>${p.text}<small>${wer(p)}</small></span></li>`) : h`<li><span>Noch nichts passiert.</span></li>`);
    },
  };
}

export const seiteLoeschen = (): Seite => ({
  titel: "Löschen",
  html: h`${kopfzeile("Alles löschen", ["/einstellungen", "Einstellungen"])}<p class="ein">Wir trennen alle Werbekonten, beenden das Abo und löschen Zugänge, Bilder, Vorschläge und Verlauf von „${S.betrieb.name}“. Das lässt sich nicht rückgängig machen. Laufende Anzeigen laufen beim Anbieter weiter, pausiere sie vorher.</p>
<form id="weg" class="formular"><label for="s">Schreib zur Sicherheit „löschen“</label><input id="s" name="s" required autocomplete="off"><button class="knopf knopf--schlecht">Endgültig löschen</button></form>`,
  nach() {
    formular("#weg", async (feld) => {
      const r = await D.api("betrieb/loeschen", { betrieb: S.betrieb.id, sicher: feld("s").toLowerCase() });
      if (r.abgemeldet) await D.abmelden();
      location.href = "/";
    });
  },
});

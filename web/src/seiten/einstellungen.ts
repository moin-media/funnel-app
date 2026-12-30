// Einstellungen eines Workspace: Name, Team, Abo, Budget-Warnung, Verlauf, Löschen
import { kopfzeile, zeileAuf, zeileLink } from "../bausteine.ts";
import { D, neu, S, WEBSITE } from "../stand.ts";
import { Fehler, type Protokoll, type Seite } from "../typen.ts";
import { $, formular, geld, h, icon, klick, melden, tag, wann, wert } from "../werkzeug.ts";

export function seiteEinstellungen(): Seite {
  const marke = S.betrieb.warnung_ab_cent, nurInhaber = "Das kann nur der Inhaber ändern.";
  return {
    titel: "Einstellungen",
    html: h`${kopfzeile("Einstellungen", ["/", "Start"])}<ul class="liste">
${zeileAuf("Name", h`<small>${S.betrieb.name}</small>`, S.inhaber ? h`<form id="name" class="zeile"><input name="name" aria-label="Name des Workspace" maxlength="80" required value="${S.betrieb.name}"><button class="knopf">Speichern</button></form>` : h`<p>${nurInhaber}</p>`)}
${zeileLink("/team", "Team", S.mitglieder.length === 1 ? "Nur du" : `${S.mitglieder.length} Personen`)}
${zeileLink("/preise", "Abo", S.abo.laeuft ? (S.abo.endet ? `Endet am ${tag(S.abo.endet, true)}` : "Läuft") : S.abo.rueckstand ? "Zahlung offen" : "Kostenlos")}
${zeileAuf("Budget-Warnung", h`<small>${marke ? `Ab ${geld(marke)} am Tag` : "Aus"}</small>`, h`<p>Liegt eine Freigabe darüber, fragen wir noch einmal nach. Deine laufenden Anzeigen ändert das nicht.</p>${S.inhaber ? h`<form id="marke" class="zeile"><div class="mit-einheit"><input name="euro" aria-label="Warnen ab, Euro am Tag je Werbekonto" inputmode="numeric" pattern="[0-9]*" placeholder="50" value="${marke ? Math.round(marke / 100) : ""}"><span>€ am Tag je Werbekonto</span></div><button class="knopf">Speichern</button></form><p class="klein">Leer lassen heißt: keine Warnung.</p>` : nurInhaber}`)}
${S.abo.laeuft && zeileLink("/bilder", "Bilder", S.bilder.length ? `${S.bilder.length}` : "Noch keine")}
${zeileLink("/verlauf", "Verlauf", "")}</ul>
<p class="ende">${S.inhaber ? h`<a href="/loeschen">Workspace löschen</a>` : h`<button class="textknopf" id="verlassen">Workspace verlassen</button>`}</p>`,
    nach() {
      formular("#name", async (feld) => { if (!feld("name")) throw new Fehler("Bitte gib einen Namen ein."); await D.betriebAendern(S.betrieb.id, { name: feld("name") }); await neu(); melden("Gespeichert."); });
      formular("#marke", async (feld) => {
        const cent = feld("euro") ? Number(feld("euro")) * 100 : null;
        if (cent !== null && !(cent >= 100 && cent <= 1e8)) throw new Fehler("Bitte gib mindestens 1 € ein oder lass das Feld leer.");
        await D.betriebAendern(S.betrieb.id, { warnung_ab_cent: cent }); await neu(); melden("Gespeichert.");
      });
      klick("#verlassen", async () => {
        if (!confirm(`„${S.betrieb.name}“ verlassen? Werbekonten, die du verbunden hast, werden dabei getrennt.`)) return;
        await D.api("team/entfernen", { betrieb: S.betrieb.id, user: S.nutzer.id }); location.href = "/";
      });
    },
  };
}

export function seiteTeam(): Seite {
  return {
    titel: "Team",
    html: h`${kopfzeile("Team", ["/einstellungen", "Einstellungen"])}
${S.inhaber && h`<form id="einladen" class="formular"><label for="em">Zu „${S.betrieb.name}“ einladen</label><div class="zeile"><input id="em" type="email" name="email" required placeholder="name@firma.de" autocomplete="off"><button class="knopf">Einladen</button></div><small>Kostenlos. Alle im Team sehen die Zahlen und können Anzeigen freigeben.</small></form>`}
<ul class="liste liste--ruhig">${S.mitglieder.map((m) => h`<li><b>${m.email}</b><small>${m.rolle === "inhaber" ? "Inhaber" : "Mitglied"}</small>${m.rolle !== "inhaber" && S.inhaber && h`<button class="textknopf" data-raus="${m.user_id}">Entfernen</button>`}</li>`)}
${S.einladungen.map((e) => h`<li><b>${e.email}</b><small>Eingeladen</small>${S.inhaber && h`<button class="textknopf" data-zurueck="${e.id}">Zurücknehmen</button>`}</li>`)}</ul>`,
    nach() {
      formular("#einladen", async (feld) => { await D.api("einladen", { betrieb: S.betrieb.id, email: feld("email") }); await neu(); melden("Einladung ist unterwegs."); });
      klick("[data-raus]", async (b) => {
        if (!confirm("Wirklich entfernen? Werbekonten, die diese Person verbunden hat, werden dabei getrennt.")) return;
        await D.api("team/entfernen", { betrieb: S.betrieb.id, user: b.dataset.raus! }); await neu();
      });
      klick("[data-zurueck]", async (b) => { await D.einladungZurueck(b.dataset.zurueck!); await neu(); });
    },
  };
}

export function seitePreise(): Seite {
  const bezahlt = new URLSearchParams(location.search).has("bezahlt"), punkte = ["Deine KI bereitet Anzeigen vor", "Du gibst sie mit einem Klick frei", "Pausieren und Budget ändern"];
  return {
    titel: "Abo",
    html: h`${kopfzeile(S.abo.laeuft ? "Dein Abo läuft" : "Anzeigen mit deiner KI", ["/einstellungen", "Einstellungen"])}
${bezahlt && !S.abo.laeuft && h`<p class="hinweis"><span>Danke! Die Zahlung wird gerade bestätigt.</span><button class="knopf knopf--klein" id="nachsehen">Aktualisieren</button></p>`}
${S.abo.rueckstand && h`<p class="ergebnis schlecht"><b>Zahlung offen</b>Die letzte Abbuchung hat nicht geklappt. ${S.abo.laeuft ? "Noch läuft alles weiter." : "Bis sie da ist, kannst du nichts freigeben."} ${S.inhaber ? "Bitte prüf deine Zahlungsart." : "Bitte sag dem Inhaber Bescheid."}</p>`}
<section class="plan"><p class="preis">15 €<small>im Monat für „${S.betrieb.name}“, zuzüglich Mehrwertsteuer. Nur für Unternehmen und Selbstständige in Deutschland.</small></p><ul>${punkte.map((p) => h`<li>${icon("haken")}${p}</li>`)}</ul>
${S.abo.laeuft ? h`${S.abo.endet && h`<p class="aktuell">Läuft noch bis ${tag(S.abo.endet, true)}</p>`}${S.inhaber && h`<button class="knopf knopf--hell knopf--gross" id="verwalten">Rechnungen und Kündigen</button>`}` : S.abo.rueckstand ? S.inhaber && h`<button class="knopf knopf--hell knopf--gross" id="verwalten">Zahlungsart prüfen</button>` : S.stand.abo ? S.inhaber ? h`<form id="bezahlen" class="bestaetigen"><label><input type="checkbox" name="ja" value="1" required><span>Ich schließe das Abo für mein Unternehmen oder meine selbstständige Arbeit mit Sitz in Deutschland ab. Es gelten die <a href="${WEBSITE}/nutzungsbedingungen" target="_blank" rel="noopener">Nutzungsbedingungen</a>.</span></label><button class="knopf knopf--hell knopf--gross">Abo starten</button></form>` : h`<p class="aktuell">Das Abo kann nur der Inhaber starten: ${S.mitglieder.find((m) => m.rolle === "inhaber")?.email}</p>` : h`<p class="aktuell">Startet bald</p>`}</section>
<p class="klein">Monatlich kündbar zum Ende des bezahlten Monats, bis dahin läuft alles weiter. Verbinden, Berichte und Team bleiben kostenlos, in beliebig vielen Workspaces. Dein Werbebudget zahlst du direkt an Meta oder Google.</p>
${S.abo.kunde && !S.abo.laeuft && !S.abo.rueckstand && S.inhaber && h`<p class="klein"><button class="textknopf" id="verwalten">Bisherige Rechnungen ansehen</button></p>`}`,
    nach() {
      formular("#bezahlen", async (feld) => { location.href = (await D.api("abo/bezahlen", { betrieb: S.betrieb.id, unternehmer: feld("ja") === "1" })).url; });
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
  html: h`${kopfzeile(`„${S.betrieb.name}“ löschen`, ["/einstellungen", "Einstellungen"])}<p class="ein">Wir trennen die Werbekonten, beenden das Abo und löschen alle Daten dieses Workspace.${S.betriebe.length === 1 && " Es ist dein letzter, damit löschen wir auch dein Konto bei funnel."} Laufende Anzeigen laufen beim Anbieter weiter.</p>
${S.abo.laeuft && h`<p class="hinweis"><span>Dein Abo endet damit sofort. Für den schon bezahlten Monat gibt es kein Geld zurück. Willst du ihn noch nutzen, <a href="/preise">kündige zuerst nur das Abo</a>.</span></p>`}
<form id="weg" class="formular"><label for="s">Schreib zur Sicherheit „löschen“</label><input id="s" name="s" required autocomplete="off"><button class="knopf knopf--schlecht">Endgültig löschen</button></form>`,
  nach() {
    formular("#weg", async (feld) => {
      const r = await D.api("betrieb/loeschen", { betrieb: S.betrieb.id, sicher: feld("s").toLowerCase() });
      if (r.abgemeldet) await D.abmelden();
      location.href = "/";
    });
  },
});

// Die KI schlägt vor, ein Mensch entscheidet. Den Link hierher gibt die KI im Chat.
import { kopfzeile } from "../bausteine.ts";
import { D, NETZ, neu, offen, S } from "../stand.ts";
import { type Freigabe, KNOPF, type Seite } from "../typen.ts";
import { $, $$, geld, h, klick, tag, tageBis, wann, wert, zahl } from "../werkzeug.ts";

const ART: Record<Freigabe["art"], string> = { anlegen: "Neue Anzeige", starten: "Kampagne einschalten", pausieren: "Kampagne pausieren", budget: "Budget ändern" };
const JA: Record<Freigabe["art"], string> = { anlegen: "Freigeben und starten", starten: "Freigeben und einschalten", pausieren: "Pausieren", budget: "Neues Budget freigeben" };
const standText = (f: Freigabe): [string, string] => f.status === "offen" ? (offen(f) ? ["Wartet auf dich", "wartet"] : ["Abgelaufen", ""]) : ({ laeuft: ["Wird ausgeführt", "wartet"], erledigt: ["Erledigt", "gut"], abgelehnt: ["Abgelehnt", ""], fehler: ["Nicht geklappt", "schlecht"] } satisfies Record<string, [string, string]> as Record<string, [string, string]>)[f.status]!;

export function seiteFreigabe(id = ""): Seite {
  const f = S.freigaben.find((x) => x.id === id);
  if (!f) return { titel: "Nicht gefunden", html: h`${kopfzeile("Diesen Vorschlag finden wir nicht")}<p class="ein">Vielleicht wurde er gelöscht, oder du bist mit einer anderen E-Mail-Adresse angemeldet.</p>` };
  const k = S.konten.find((x) => x.id === f.werbekonto_id), e = f.entwurf ?? {}, w = k?.waehrung, wartet = offen(f);
  const punkt = (n: string, t: unknown) => h`<div><dt>${n}</dt><dd>${t}</dd></div>`;
  const seite = e.ziel_url && URL.canParse(e.ziel_url) ? new URL(e.ziel_url) : null;
  const summe = f.ende && f.tagesbudget_cent ? h`<b>${geld(f.tagesbudget_cent, w)} am Tag</b>, zusammen etwa ${geld(f.tagesbudget_cent * tageBis(f.ende), w)} bis ${tag(f.ende)}` : h`<b>${geld(f.tagesbudget_cent ?? 0, w)} am Tag</b>, ohne Enddatum`;
  const ergebnis = { erledigt: { anlegen: `${k?.anbieter === "google" ? "Google" : "Meta"} prüft die Anzeige jetzt, das dauert meist bis zu einem Tag. Danach wird sie gezeigt.`, starten: "Die Kampagne ist eingeschaltet.", pausieren: "Die Kampagne ist pausiert und kostet nichts mehr.", budget: "Das neue Budget gilt ab jetzt." }[f.art], fehler: f.meldung, abgelehnt: "Es wurde nichts geändert.", laeuft: "Einen Moment noch, bitte lade die Seite gleich neu.", offen: "Der Vorschlag ist abgelaufen. Bitte deine KI um einen neuen." }[f.status];
  return {
    titel: f.titel, breit: true,
    html: h`${kopfzeile(f.titel, null, h`<p class="unterzeile">${ART[f.art]}, vorgeschlagen von ${f.ki_name || "deiner KI"} ${wann(f.erstellt_am)}</p>`)}
${!wartet && h`<p class="ergebnis ${standText(f)[1]}"><b>${standText(f)[0]}</b>${ergebnis}</p>`}
${(e.anzeigen?.length ?? 0) > 1 && h`<p class="wischen">${e.anzeigen!.length} Anzeigen, zum Ansehen zur Seite wischen</p>`}
<div class="${e.anzeigen ? "freigabe" : ""}">${e.anzeigen && h`<div class="vorschau">${e.anzeigen.map((a) => h`<figure class="meta-anzeige"><figcaption><img data-seite alt="" width="40" height="40" hidden><span><b>${e.seite_name}</b><small>Anzeige</small></span></figcaption><p>${a.text}</p><img data-bild="${a.bild_id}" alt="Bild der Anzeige: ${a.ueberschrift}" width="1080" height="1350"><div><b>${a.ueberschrift}</b><span>${e.knopf && KNOPF[e.knopf]}</span></div></figure>`)}</div>`}
${e.titel && h`<div class="vorschau vorschau--google"><figure class="google-anzeige"><figcaption>Gesponsert<small>${seite?.host}</small></figcaption><b>${e.titel.slice(0, 3).join(" · ")}</b><p>${e.beschreibungen?.slice(0, 2).join(" ")}</p></figure><details><summary>Alle Texte und Suchbegriffe</summary><p><b>Überschriften:</b> ${e.titel.join(" · ")}</p><p><b>Beschreibungen:</b> ${e.beschreibungen?.join(" · ")}</p><p><b>Suchbegriffe:</b> ${e.suchbegriffe?.join(", ")}</p></details></div>`}
<div><dl class="fakten">${f.art !== "pausieren" && punkt("Kosten", f.art === "budget" ? h`<b>${geld(f.tagesbudget_cent ?? 0, w)} am Tag</b> statt bisher ${geld(f.budget_vorher_cent ?? 0, w)}` : summe)}
${e.ort && punkt("Wird gezeigt in", `${e.ort.name}${e.ort.umkreis_km ? ` und ${e.ort.umkreis_km} km drumherum` : ""}`)}${e.alter_ab && punkt("Für wen", (e.alter_bis ?? 65) >= 65 ? `ab ${e.alter_ab} Jahren` : `${e.alter_ab} bis ${e.alter_bis} Jahre`)}
${seite && punkt("Führt zu", h`<a href="${seite.protocol === "https:" ? seite.href : "#"}" target="_blank" rel="noopener noreferrer">${seite.host + (seite.pathname === "/" && !seite.search ? "" : seite.pathname) + seite.search + seite.hash}</a>`)}${e.seite_name && punkt("Facebook-Seite", h`${e.seite_name}<small data-follower></small>`)}${e.auftraggeber && punkt("Auftraggeber", e.auftraggeber)}${e.hoechstgebot_cent && punkt("Ein Klick kostet", `höchstens ${geld(e.hoechstgebot_cent, w)}`)}
${k && punkt("Werbekonto", `${k.name} (${NETZ[k.anbieter]})`)}${S.betriebe.length > 1 && punkt("Workspace", S.betrieb.name)}</dl>
<div id="warnung"></div>${wartet && h`<div class="entscheiden">${S.abo.laeuft ? h`<button class="knopf knopf--gross" id="ja">${JA[f.art]}</button><button class="knopf knopf--rand knopf--gross" id="nein">Ablehnen</button>` : h`<a class="knopf knopf--gross" href="/preise">${S.inhaber ? "Zum Freigeben Abo starten" : "Zum Freigeben braucht ihr das Abo"}</a><button class="knopf knopf--rand knopf--gross" id="nein">Ablehnen</button>`}</div>
<p class="klein">${f.art === "anlegen" ? "An einzelnen Tagen kann es mehr oder weniger kosten, über die Laufzeit gleicht es sich aus. Mit der Freigabe bestätigst du, dass die Angaben stimmen und es keine politische Werbung ist." : "Etwas passt nicht? Lehne ab und sag deiner KI, was anders sein soll."}</p>`}</div></div>`,
    async nach() {
      // Auf dem Handy ist nur eine Anzeige ganz zu sehen. Freigegeben werden aber alle.
      const marken = $$(".meta-anzeige figcaption small");
      if (marken.length > 1) marken.forEach((m, i) => { m.textContent = `Anzeige ${i + 1} von ${marken.length}`; });
      const adressen = await D.bildAdressen(S.bilder.filter((b) => (e.anzeigen ?? []).some((a) => a.bild_id === b.id)));
      $$<HTMLImageElement>("[data-bild]").forEach((i) => { const b = S.bilder.find((x) => x.id === i.dataset.bild); if (b) { i.width = b.breite; i.height = b.hoehe; i.src = adressen[b.id] ?? ""; } else i.replaceWith(Object.assign(document.createElement("p"), { className: "leer", textContent: "Das Bild wurde gelöscht." })); });
      // Bild und Follower der Seite sind eine Zugabe: Klappt das nicht, bleibt die Freigabe, wie sie ist.
      if (e.seite_name && k) void D.api("seite", { freigabe: f.id }).then((s) => {
        if (s.bild) for (const i of $$<HTMLImageElement>("[data-seite]")) { i.src = s.bild; i.hidden = false; }
        if (s.follower !== null) for (const x of $$("[data-follower]")) x.textContent = `${zahl(s.follower)} Follower`;
      }, () => {});
      let trotzdem = false;
      const fertig = async () => { await neu(); scrollTo(0, 0); };
      klick("#ja", async (knopf) => {
        knopf.textContent = "Einen Moment …"; $("#nein").hidden = true;
        const r = await D.api("freigabe", { id, ja: true, trotzdem }).catch(async (f) => { await neu(); throw f; });
        if (r.status !== "warnung") return fertig();
        // Über der eigenen Budget-Warnung: noch nichts ausgeführt, die Person entscheidet mit dem zweiten Klick
        trotzdem = true; knopf.textContent = "Trotzdem freigeben"; $("#nein").hidden = false;
        $("#warnung").innerHTML = wert(h`<p class="ergebnis warnung" role="alert"><b>Über deiner Budget-Warnung</b>${r.meldung}</p>`);
      });
      klick("#nein", async () => { await D.api("freigabe", { id, ja: false }); await fertig(); });
    },
  };
}

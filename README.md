# funnel

funnel verbindet dein Werbekonto mit deiner KI. Du verbindest einmal Facebook und Instagram oder Google Ads, fügst funnel in
Claude, ChatGPT oder innoGPT hinzu und fragst los: „Wie läuft meine Werbung?“

Wer mehrere Firmen betreut, legt für jede einen **Workspace** an, mit eigenen Werbekonten, eigenem Team und eigenem Abo. Anlegen
und Lesen ist kostenlos. Im Code heißt ein Workspace `betrieb`.

**Die KI schlägt nur vor.** Eine Anzeige landet erst im Werbekonto, wenn ein Mensch sie in der App freigibt. Die KI selbst hat
dafür kein Werkzeug.

| | |
|---|---|
| Lesen | Berichte und Kampagnen, kostenlos |
| Übertragen | Anzeigen anlegen, pausieren, Budget ändern, jeweils nach Freigabe, im Abo (15 € im Monat je Workspace) |
| Werbeplattformen | Facebook und Instagram, Google Ads (vor dem Start prüfen beide die App). LinkedIn Ads ist geplant |

## Rückfragen in der KI

Jedes Werkzeug sagt der KI, ob es nur liest (`readOnlyHint`). Lesen kann dann ohne Rückfrage laufen, Bilder und Vorschläge gelten als
Schreiben. Ob wirklich gefragt wird, stellt jede Person in ihrem Programm ein, der Server kann das nicht vorgeben. Wie das in Claude
geht, steht in der App unter `/hilfe/nachfragen` und für die KI in der Anleitung `nachfragen`. Die Freigabe in funnel bleibt davon
unberührt.

## Bilder

Die KI macht die Anzeigenbilder selbst, niemand muss etwas hochladen:

- `bild_gestalten`: Die KI schreibt ein SVG, der Server zeichnet daraus ein JPEG und zeigt ihr das Ergebnis. Dafür läuft
  [resvg](https://github.com/thx/resvg-js) direkt in der Funktion, ohne fremden Dienst.
- `bild_holen`: übernimmt ein fertiges Bild von einer https-Adresse (Bilddienst, Webseite) oder als Datei aus ChatGPT
  (`openai/fileParams`). Es wird neu aufgebaut und verkleinert, versteckte Daten wie Ortsangaben fallen weg.

SVG wird nur mit Elementen von einer festen Liste neu zusammengesetzt, ohne Skripte, Stilblöcke und fremde Verweise. Bildadressen
müssen öffentlich sein, jede Weiterleitung wird neu geprüft. Fremder Code und Schriften: [fremd/LIZENZEN.md](supabase/functions/_geteilt/bild/fremd/LIZENZEN.md).

## Aufbau

| Pfad | Inhalt |
|---|---|
| `web/` | Oberfläche in TypeScript ohne Framework. `src/seiten/` die Seiten, `src/daten.ts` der Zugriff auf Supabase |
| `supabase/functions/mcp/` | MCP-Server für die KI, erreichbar unter `/mcp` |
| `supabase/functions/api/` | Schnittstelle der App: verbinden, freigeben, Team, Abo |
| `supabase/functions/_geteilt/` | Anbindung an Meta, Google und Stripe, Verschlüsselung, Regeln für Freigaben |
| `supabase/migrations/` | Datenbank mit Zeilenschutz (RLS) für jede Tabelle |
| `server/` | nginx: liefert die Oberfläche aus und gibt `/mcp` und `/api` an Supabase weiter |
| `Dockerfile` | baut Oberfläche und Server in ein Image, Port 80 oder 3000 |

## Sicherheit

- Passwörter sieht funnel nie. Die Anmeldung läuft direkt bei Meta oder Google.
- Zugänge liegen mit AES-256-GCM verschlüsselt in der Datenbank. Der Schlüssel liegt getrennt davon, nur der Server kommt heran.
- Zugänge gehen nie an die KI und nie an den Browser.
- Bei jeder Freigabe prüft der Server das Abo noch einmal und ob sich das Budget seit dem Vorschlag geändert hat, je Werbekonto
  immer nur eine gleichzeitig.
- Wer möchte, hinterlegt eine Budget-Warnung. Liegt eine Freigabe darüber oder lässt sich die Summe nicht sicher berechnen, passiert
  erst nach einer zweiten Bestätigung etwas.
- Nur für Unternehmen: Jede Person bestätigt das einmal nach der Anmeldung und stimmt den Nutzungsbedingungen zu, sonst verbindet der
  Server nichts. Zeitpunkt und Fassung stehen in `app_metadata.unternehmer` und `app_metadata.bedingungen`, das kann nur der Server
  schreiben. Ändern sich die Bedingungen, gehört das neue Datum in `BEDINGUNGEN` in `supabase/functions/api/index.ts`. Vor der Kasse kommt die Bestätigung noch einmal und steht im Verlauf.
- Abo starten und kündigen kann nur der Inhaber.
- Eine Lücke gefunden? Siehe [SECURITY.md](SECURITY.md).

## Einrichten

### 1. Supabase
1. Ein eigenes Projekt anlegen.
2. **Project Settings > Integrations > GitHub**: dieses Repository verbinden, Working directory `.`, **Deploy to production**
   einschalten. Danach spielt Supabase Datenbank und Funktionen bei jedem Push auf `main` ein.
   Ohne GitHub geht es mit der CLI: `supabase link`, `supabase db push`, `supabase functions deploy`.
   Für app.funnel.de spielen wir beides von Hand ein. Die Funktionen dort verweisen auf einen festen Commit dieses Repositorys und
   müssen nach Änderungen neu eingespielt werden.
3. **Edge Functions > Secrets**: die Werte aus [`.env.beispiel`](supabase/functions/.env.beispiel) eintragen. Pflicht sind
   `APP_URL` und `TOKEN_SCHLUESSEL`.
4. Unter **Authentication** einstellen:

| Einstellung | Wert |
|---|---|
| Site URL und erlaubte Weiterleitung | die Adresse der App, zum Beispiel `https://app.beispiel.de` |
| E-Mail-Code | 6 Ziffern, gültig 3600 Sekunden |
| E-Mail-Vorlagen „Magic Link“ und „Confirm signup“ | Inhalt aus `supabase/vorlagen/code.html`, Betreff `{{ .Token }} ist dein Code für funnel` |
| SMTP | eigener Versand. Ohne ihn verschickt Supabase nur wenige E-Mails pro Stunde |
| OAuth Server | einschalten, Authorization Path `/erlauben`, „Allow Dynamic OAuth Apps“ an. Darüber melden sich die KIs an |

### 2. App
Das Image aus dem `Dockerfile` starten, zum Beispiel mit Coolify (Build Pack „Dockerfile“, Port 80 oder 3000), mit zwei Umgebungsvariablen:

| Variable | Wert |
|---|---|
| `SUPABASE_URL` | `https://<projekt>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…`, der **öffentliche** Schlüssel. Andere Schlüssel lehnt der Server ab |

Solange sie fehlen, zeigt die App „startet bald“.

Dieses Repository nutzt das Git-Format SHA-256 (Git ab 2.30). Coolify baut damit bei jedem Push auf `main` richtig. Beim Neubau von
Hand bitte **Redeploy (without cache)** wählen: Coolify 4.7.13 erkennt die langen Commit-Nummern dort nicht und startet sonst die
alte Version neu.

### 3. Anbieter

| Anbieter | Feld | Adresse |
|---|---|---|
| Meta | Gültige OAuth-Weiterleitung | `/verbunden/meta` |
| Meta | Datenlöschung (Callback) | `/api/meta/daten-loeschen` |
| Meta | Abmeldung (Callback) | `/api/meta/abgemeldet` |
| Google | Weiterleitung des OAuth-Clients | `/verbunden/google` |
| Stripe | Webhook: `checkout.session.completed`, alle `customer.subscription.*` | `/api/stripe` |

Rechte bei Meta: Lesen braucht `ads_read`. Schreiben zusätzlich `ads_management`, `pages_show_list`, `pages_read_engagement` und
`pages_manage_ads`.

## Entwickeln

```bash
npm install && npm run check && npm run build
```

Zum Testen braucht es Docker, die Supabase-CLI und Deno. Meta, Google und Stripe sind nachgebaut, es wird kein echtes Konto berührt.

```bash
cp supabase/tests/lokal.env supabase/functions/.env && supabase start
```
```bash
docker build -t funnel . && docker run -d -p 8095:80 --network supabase_network_funnel -e SUPABASE_URL=http://supabase_kong_funnel:8000 -e SUPABASE_URL_BROWSER=http://127.0.0.1:54321 -e SUPABASE_PUBLISHABLE_KEY=<publishable key aus "supabase status"> funnel
```
```bash
cd supabase/tests && (deno run -A nachbau.ts &) && deno test -A --no-check
```

Die App ist dann unter http://127.0.0.1:8095 offen, die Anmelde-Codes stehen unter http://127.0.0.1:54324.

---
Schrift: Mona Sans, [SIL Open Font License](web/statisch/dateien/schrift/mona-sans-OFL.txt). Anbieter: funnel GmbH, [Impressum](https://www.funnel.de/impressum).

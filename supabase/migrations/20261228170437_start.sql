-- funnel: Werbekonten mit der eigenen KI verbinden
--
-- Regeln, die hier in der Datenbank gelten und nicht nur im Programm:
--   1. Jede Tabelle hat RLS. Wer nicht zum Betrieb gehört, sieht nichts.
--   2. Eine verbundene KI meldet sich als der Nutzer an, ihr Token trägt aber die Angabe client_id.
--      Mit so einem Token kann man nur lesen, was die KI braucht. Schreiben kann man damit nichts.
--   3. Zugangsdaten zu Meta und Google sind verschlüsselt (Schlüssel liegt nicht in der Datenbank)
--      und für niemanden außer dem Server lesbar.
--   4. Abo, Freigaben und Protokoll kann nur der Server schreiben.

-- ---------------------------------------------------------------- Tabellen

create table public.betriebe (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mein Betrieb' check (char_length(name) between 1 and 80),
  -- Obergrenze je Werbekonto: laufende und neue Tagesbudgets zusammen, in Cent
  tageslimit_cent integer not null default 2000 check (tageslimit_cent between 100 and 100000000),
  erstellt_am timestamptz not null default now()
);

create table public.mitglieder (
  betrieb_id uuid not null references public.betriebe on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  email text not null,
  rolle text not null default 'mitglied' check (rolle in ('inhaber', 'mitglied')),
  erstellt_am timestamptz not null default now(),
  primary key (betrieb_id, user_id)
);
create index mitglieder_user on public.mitglieder (user_id);

create table public.einladungen (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  email text not null check (email = lower(email) and email like '%_@_%'),
  erstellt_von uuid references auth.users on delete set null default auth.uid(),
  erstellt_am timestamptz not null default now(),
  laeuft_ab timestamptz not null default now() + interval '14 days',
  unique (betrieb_id, email)
);
create index einladungen_email on public.einladungen (email);

create table public.verbindungen (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  anbieter text not null check (anbieter in ('meta', 'google')),
  externe_id text not null,
  name text not null default '',
  schreiben boolean not null default false,
  status text not null default 'aktiv' check (status in ('aktiv', 'erneuern')),
  -- Der Zugang gehört dieser Person. Verlässt sie das Team, wird er gelöscht (siehe mitglied_weg).
  verbunden_von uuid references auth.users on delete cascade,
  verbunden_am timestamptz not null default now(),
  laeuft_ab timestamptz,
  unique (betrieb_id, anbieter, externe_id)
);

-- Verschlüsselte Tokens. Bewusst ohne jede Policy: nur der Server kommt heran.
create table public.zugangsdaten (
  verbindung_id uuid primary key references public.verbindungen on delete cascade,
  geheim text not null,
  geaendert_am timestamptz not null default now()
);

create table public.werbekonten (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  verbindung_id uuid not null references public.verbindungen on delete cascade,
  anbieter text not null check (anbieter in ('meta', 'google')),
  externe_id text not null,
  verwaltung_id text,
  name text not null default '',
  waehrung text not null default 'EUR',
  aktiv boolean not null default false,
  erstellt_am timestamptz not null default now(),
  unique (verbindung_id, externe_id)
);
create index werbekonten_betrieb on public.werbekonten (betrieb_id);

-- Facebook-Seiten: in ihrem Namen erscheint eine Anzeige
create table public.seiten (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  verbindung_id uuid not null references public.verbindungen on delete cascade,
  externe_id text not null,
  name text not null default '',
  instagram_id text,
  unique (verbindung_id, externe_id)
);
create index seiten_betrieb on public.seiten (betrieb_id);

create table public.bilder (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  pfad text not null unique,
  name text not null check (char_length(name) between 1 and 120),
  breite integer not null check (breite between 1 and 20000),
  hoehe integer not null check (hoehe between 1 and 20000),
  erstellt_von uuid references auth.users on delete set null default auth.uid(),
  erstellt_am timestamptz not null default now(),
  -- Genau ein Ordner und ein einfacher Dateiname, damit niemand auf fremde Dateien zeigen kann
  check (pfad ~ ('^' || betrieb_id::text || '/[A-Za-z0-9_-]+\.(jpg|jpeg|png)$'))
);
create index bilder_betrieb on public.bilder (betrieb_id);

-- Alles, was die KI im Werbekonto ändern möchte, landet hier als Vorschlag. Erst wenn ein Mensch in der App
-- freigibt, führt der Server genau diesen Inhalt aus.
create table public.freigaben (
  id uuid primary key default gen_random_uuid(),
  betrieb_id uuid not null references public.betriebe on delete cascade,
  werbekonto_id uuid not null references public.werbekonten on delete cascade,
  konto_schluessel text not null, -- Anbieter und Kontonummer dort, über Betriebe hinweg gleich
  art text not null check (art in ('anlegen', 'starten', 'pausieren', 'budget')),
  titel text not null check (char_length(titel) between 1 and 200),
  kampagne_id text,
  tagesbudget_cent integer check (tagesbudget_cent > 0),
  budget_vorher_cent integer,
  ende date,
  entwurf jsonb not null default '{}'::jsonb,
  angefragt_von uuid references auth.users on delete set null,
  ki_name text not null default '',
  status text not null default 'offen' check (status in ('offen', 'laeuft', 'erledigt', 'abgelehnt', 'fehler')),
  meldung text not null default '',
  entschieden_von uuid references auth.users on delete set null,
  entschieden_am timestamptz,
  erstellt_am timestamptz not null default now(),
  laeuft_ab timestamptz not null default now() + interval '3 days',
  check (art = 'anlegen' or kampagne_id is not null),
  check (art not in ('anlegen', 'budget') or tagesbudget_cent is not null)
);
create index freigaben_betrieb on public.freigaben (betrieb_id, erstellt_am desc);
-- Je Werbekonto wird immer nur eine Freigabe ausgeführt. Sonst könnten mehrere zugleich das Tageslimit überschreiten.
create unique index freigaben_nacheinander on public.freigaben (konto_schluessel) where status = 'laeuft';

create table public.protokoll (
  id bigint generated always as identity primary key,
  betrieb_id uuid not null references public.betriebe on delete cascade,
  user_id uuid references auth.users on delete set null,
  quelle text not null check (quelle in ('ki', 'app', 'system')),
  ki_name text not null default '',
  aktion text not null,
  text text not null,
  ok boolean not null default true,
  erstellt_am timestamptz not null default now()
);
create index protokoll_betrieb on public.protokoll (betrieb_id, id desc);

create table public.abos (
  betrieb_id uuid primary key references public.betriebe on delete cascade,
  status text not null default 'kein',
  stripe_kunde text unique,
  stripe_abo text unique,
  endet_am timestamptz,
  bezahlt_bis timestamptz,
  rueckstand_seit timestamptz, -- seit wann eine Abbuchung offen ist
  geaendert_am timestamptz not null default now()
);

-- Laufende Anmeldungen bei Meta und Google (nur Server)
create table public.anmeldungen (
  zustand_hash text primary key,
  betrieb_id uuid not null references public.betriebe on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  anbieter text not null check (anbieter in ('meta', 'google')),
  schreiben boolean not null default false,
  pruefwort text not null,
  laeuft_ab timestamptz not null default now() + interval '15 minutes'
);

-- Löschanfragen von Meta (nur Server): Meta verlangt einen Code, mit dem man den Stand abfragen kann
create table public.loeschanfragen (
  code text primary key,
  anbieter text not null default 'meta',
  verbindungen integer not null default 0,
  erledigt_am timestamptz not null default now()
);

-- Zähler gegen zu viele Aufrufe (nur Server)
create table public.aufrufe (
  user_id uuid not null references auth.users on delete cascade,
  minute timestamptz not null,
  zahl integer not null default 1,
  primary key (user_id, minute)
);

-- ---------------------------------------------------------------- Prüffunktionen für die Policies

-- true, wenn eine KI (OAuth-Client) mit dem Token des Nutzers kommt
create function public.ist_ki() returns boolean
language sql stable set search_path = '' as
$$ select coalesce((select auth.jwt()) ->> 'client_id', '') <> '' $$;

-- Gilt die Anmeldung noch? Ein Token läuft bis zu einer Stunde weiter, auch wenn die KI schon getrennt ist.
create function public.sitzung_gilt() returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from auth.sessions s
   where s.id::text = (select auth.jwt()) ->> 'session_id' and s.user_id = (select auth.uid())) $$;

create function public.ist_mitglied(b uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.mitglieder m where m.betrieb_id = b and m.user_id = (select auth.uid()))
   and (select public.sitzung_gilt()) $$;

create function public.ist_inhaber(b uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.mitglieder m
   where m.betrieb_id = b and m.user_id = (select auth.uid()) and m.rolle = 'inhaber')
   and (select public.sitzung_gilt()) $$;

-- Schreibrechte gibt es nur mit laufendem Abo. Drei Tage Puffer, falls eine Abbuchung hakt. Nur für den Server.
create function public.hat_abo(b uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.abos a where a.betrieb_id = b
   and ((a.status in ('active', 'trialing') and a.bezahlt_bis + interval '3 days' > now())
     or (a.status = 'past_due' and a.rueckstand_seit + interval '3 days' > now()))) $$;

-- Dasselbe für die App, aber nur für den eigenen Betrieb
create function public.abo_laeuft(b uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select public.ist_mitglied(b) and public.hat_abo(b) $$;

-- ---------------------------------------------------------------- Rechte: erst alles weg, dann gezielt geben

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

grant usage on schema public to authenticated, service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant execute on function public.ist_ki(), public.ist_mitglied(uuid), public.ist_inhaber(uuid), public.abo_laeuft(uuid) to authenticated;

grant select on public.betriebe, public.mitglieder, public.einladungen, public.verbindungen, public.werbekonten,
  public.seiten, public.bilder, public.freigaben, public.protokoll, public.abos to authenticated;
grant update (name, tageslimit_cent) on public.betriebe to authenticated;
grant update (aktiv) on public.werbekonten to authenticated;
grant insert (betrieb_id, email), delete on public.einladungen to authenticated;
grant delete on public.mitglieder to authenticated;
grant insert (id, betrieb_id, pfad, name, breite, hoehe), delete on public.bilder to authenticated;

alter table public.betriebe enable row level security;
alter table public.mitglieder enable row level security;
alter table public.einladungen enable row level security;
alter table public.verbindungen enable row level security;
alter table public.zugangsdaten enable row level security;
alter table public.werbekonten enable row level security;
alter table public.seiten enable row level security;
alter table public.bilder enable row level security;
alter table public.freigaben enable row level security;
alter table public.protokoll enable row level security;
alter table public.abos enable row level security;
alter table public.anmeldungen enable row level security;
alter table public.loeschanfragen enable row level security;
alter table public.aufrufe enable row level security;

-- Lesen: auch für die KI, soweit sie es braucht
create policy lesen on public.betriebe    for select to authenticated using (public.ist_mitglied(id));
create policy lesen on public.werbekonten for select to authenticated using (public.ist_mitglied(betrieb_id) and (aktiv or not public.ist_ki()));
create policy lesen on public.verbindungen for select to authenticated using (public.ist_mitglied(betrieb_id));
create policy lesen on public.seiten      for select to authenticated using (public.ist_mitglied(betrieb_id));
create policy lesen on public.bilder      for select to authenticated using (public.ist_mitglied(betrieb_id));
create policy lesen on public.freigaben   for select to authenticated using (public.ist_mitglied(betrieb_id));

-- Lesen: nur der Mensch in der App, nicht die KI
create policy lesen on public.mitglieder  for select to authenticated using (public.ist_mitglied(betrieb_id) and not public.ist_ki());
create policy lesen on public.einladungen for select to authenticated using (public.ist_mitglied(betrieb_id) and not public.ist_ki());
create policy lesen on public.protokoll   for select to authenticated using (public.ist_mitglied(betrieb_id) and not public.ist_ki());
create policy lesen on public.abos        for select to authenticated using (public.ist_mitglied(betrieb_id) and not public.ist_ki());

-- Schreiben: nur der Mensch in der App
create policy aendern on public.betriebe for update to authenticated
  using (public.ist_inhaber(id) and not public.ist_ki()) with check (public.ist_inhaber(id) and not public.ist_ki());
create policy auswaehlen on public.werbekonten for update to authenticated
  using (public.ist_mitglied(betrieb_id) and not public.ist_ki()) with check (public.ist_mitglied(betrieb_id) and not public.ist_ki());
create policy einladen on public.einladungen for insert to authenticated
  with check (public.ist_inhaber(betrieb_id) and not public.ist_ki());
create policy zuruecknehmen on public.einladungen for delete to authenticated
  using (public.ist_inhaber(betrieb_id) and not public.ist_ki());
-- Inhaber entfernen Mitglieder, Mitglieder können selbst gehen. Der Inhaber bleibt immer.
create policy entfernen on public.mitglieder for delete to authenticated
  using (rolle <> 'inhaber' and not public.ist_ki()
    and (public.ist_inhaber(betrieb_id) or user_id = (select auth.uid())));
create policy hochladen on public.bilder for insert to authenticated
  with check (public.ist_mitglied(betrieb_id) and not public.ist_ki());
create policy loeschen on public.bilder for delete to authenticated
  using (public.ist_mitglied(betrieb_id) and not public.ist_ki());

-- ---------------------------------------------------------------- Abläufe

-- Neue Nutzer bekommen immer einen eigenen Betrieb. Einem anderen treten sie erst bei, wenn sie selbst zustimmen.
create function public.betrieb_anlegen_fuer(u uuid, mail text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  insert into public.betriebe default values returning id into b;
  insert into public.mitglieder (betrieb_id, user_id, email, rolle) values (b, u, lower(mail), 'inhaber');
  return b;
end $$;

create function public.neuer_nutzer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Erst wenn die E-Mail-Adresse mit dem Code bestätigt ist, gehört sie wirklich dem Nutzer
  if new.email_confirmed_at is not null and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    perform public.betrieb_anlegen_fuer(new.id, new.email);
  end if;
  return new;
end $$;
create trigger neuer_nutzer after insert or update of email_confirmed_at on auth.users
  for each row execute function public.neuer_nutzer();

-- Der angemeldete Mensch mit bestätigter E-Mail-Adresse. Leer für eine KI.
create function public.ich() returns auth.users
language sql stable security definer set search_path = '' as
$$ select u.* from auth.users u where u.id = (select auth.uid()) and u.email_confirmed_at is not null
   and not public.ist_ki() and public.sitzung_gilt() $$;

-- Wer keinen Betrieb mehr hat (aus dem Team entfernt), bekommt beim Öffnen der App wieder einen eigenen
create function public.betrieb_sichern() returns void
language plpgsql security definer set search_path = '' as $$
declare i auth.users := public.ich();
begin
  if i.id is null then return; end if;
  perform pg_advisory_xact_lock(hashtext(i.id::text));
  if not exists (select 1 from public.mitglieder where user_id = i.id) then perform public.betrieb_anlegen_fuer(i.id, i.email); end if;
end $$;

create function public.meine_einladungen() returns table (id uuid, betrieb text, von text)
language sql stable security definer set search_path = '' as
$$ select e.id, b.name, coalesce(m.email, '') from public.einladungen e
   join public.betriebe b on b.id = e.betrieb_id
   left join public.mitglieder m on m.betrieb_id = e.betrieb_id and m.user_id = e.erstellt_von
   where e.email = lower((public.ich()).email) and e.laeuft_ab > now() $$;

-- Beitreten oder ablehnen. Gibt den Betrieb zurück, dem man beigetreten ist.
create function public.einladung_beantworten(einladung uuid, ja boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i auth.users := public.ich(); b uuid;
begin
  delete from public.einladungen where id = einladung and email = lower(i.email) and laeuft_ab > now() returning betrieb_id into b;
  if b is null or not ja then return null; end if;
  insert into public.mitglieder (betrieb_id, user_id, email) values (b, i.id, lower(i.email)) on conflict do nothing;
  -- Der eigene, noch leere Betrieb wäre nur im Weg
  delete from public.betriebe x where x.id <> b and x.name = 'Mein Betrieb'
    and exists (select 1 from public.mitglieder m where m.betrieb_id = x.id and m.user_id = i.id and m.rolle = 'inhaber')
    and not exists (select 1 from public.mitglieder m where m.betrieb_id = x.id and m.user_id <> i.id)
    and not exists (select 1 from public.verbindungen v where v.betrieb_id = x.id)
    and not exists (select 1 from public.bilder p where p.betrieb_id = x.id)
    and not exists (select 1 from public.einladungen e where e.betrieb_id = x.id)
    and not exists (select 1 from public.abos a where a.betrieb_id = x.id);
  return b;
end $$;

-- Wer das Team verlässt, nimmt seinen Zugang zu Meta und Google mit
create function public.mitglied_weg() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.verbindungen where betrieb_id = old.betrieb_id and verbunden_von = old.user_id;
  return null;
end $$;
create trigger mitglied_weg after delete on public.mitglieder for each row execute function public.mitglied_weg();

-- Zählt einen Aufruf und sagt, ob er noch erlaubt ist (nur Server)
create function public.aufruf_zaehlen(u uuid, hoechstens integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.aufrufe as a (user_id, minute) values (u, date_trunc('minute', now()))
    on conflict (user_id, minute) do update set zahl = a.zahl + 1 returning zahl into n;
  if n = 1 then delete from public.aufrufe where minute < now() - interval '1 hour'; end if;
  return n <= hoechstens;
end $$;

revoke execute on function public.betrieb_anlegen_fuer(uuid, text), public.neuer_nutzer(), public.ich(), public.betrieb_sichern(), public.meine_einladungen(),
  public.einladung_beantworten(uuid, boolean), public.mitglied_weg(), public.aufruf_zaehlen(uuid, integer) from public, anon, authenticated;
grant execute on function public.betrieb_sichern(), public.meine_einladungen(), public.einladung_beantworten(uuid, boolean) to authenticated;
grant execute on function public.aufruf_zaehlen(uuid, integer) to service_role;

-- ---------------------------------------------------------------- Bilder für Anzeigen (privater Speicher)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('bilder', 'bilder', false, 4194304, array['image/jpeg', 'image/png']);

-- Ordner = Betrieb. Ungültige Ordnernamen ergeben keinen Zugriff statt eines Fehlers.
create function public.ordner_betrieb(pfad text) returns uuid
language sql immutable set search_path = '' as
$$ select case when pfad ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/[A-Za-z0-9_-]+\.(jpg|jpeg|png)$'
   then split_part(pfad, '/', 1)::uuid end $$;
revoke execute on function public.ordner_betrieb(text) from public, anon;
grant execute on function public.ordner_betrieb(text) to authenticated, service_role;

create policy funnel_bilder_lesen on storage.objects for select to authenticated
  using (bucket_id = 'bilder' and public.ist_mitglied(public.ordner_betrieb(name)) and not public.ist_ki());
create policy funnel_bilder_hochladen on storage.objects for insert to authenticated
  with check (bucket_id = 'bilder' and public.ist_mitglied(public.ordner_betrieb(name)) and not public.ist_ki());
create policy funnel_bilder_loeschen on storage.objects for delete to authenticated
  using (bucket_id = 'bilder' and public.ist_mitglied(public.ordner_betrieb(name)) and not public.ist_ki());

-- Mehrere Workspaces je Person, einer je Firma. In der Datenbank heißt ein Workspace weiter "Betrieb".
-- Anlegen und Lesen ist kostenlos, jeder Workspace hat eigene Werbekonten, ein eigenes Team und ein eigenes Abo.

create function public.betrieb_anlegen(name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare i auth.users := public.ich(); b uuid; n text := btrim(betrieb_anlegen.name);
begin
  if i.id is null then raise exception 'nicht erlaubt' using errcode = '42501'; end if;
  if n is null or char_length(n) not between 1 and 80 then raise exception 'name' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext(i.id::text));
  if (select count(*) from public.mitglieder m where m.user_id = i.id and m.rolle = 'inhaber') >= 50 then
    raise exception 'zu viele' using errcode = '54000';
  end if;
  insert into public.betriebe (name) values (n) returning id into b;
  insert into public.mitglieder (betrieb_id, user_id, email, rolle) values (b, i.id, lower(i.email), 'inhaber');
  return b;
end $$;
revoke execute on function public.betrieb_anlegen(text) from public, anon, authenticated;
grant execute on function public.betrieb_anlegen(text) to authenticated;

-- Aus dem festen Tageslimit wird eine freiwillige Marke: Liegt eine Freigabe darüber, fragt funnel noch einmal nach.
alter table public.betriebe rename column tageslimit_cent to warnung_ab_cent;
alter table public.betriebe alter column warnung_ab_cent drop default, alter column warnung_ab_cent drop not null;
update public.betriebe set warnung_ab_cent = null where warnung_ab_cent = 2000; -- der alte Startwert, den niemand gewählt hat

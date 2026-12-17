-- Privacy dei dati: nessuno vede niente senza essere autorizzato.
-- I controlli valgono per TUTTE le tabelle dello schema public, anche quelle aggiunte in futuro.
-- Avvio: npx supabase db start && npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(5);

-- un utente di prova senza autorizzazioni e uno autorizzato (se lo schema lo prevede)
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000aa', 'estraneo@test.local', 'authenticated', 'authenticated'),
  ('00000000-0000-0000-0000-0000000000bb', 'autorizzato@test.local', 'authenticated', 'authenticated');

-- dati di prova in ogni tabella che li accetta così come sono (le tabelle con altri vincoli restano vuote)
do $$ begin
  begin insert into public.utenti_autorizzati (email) values ('autorizzato@test.local'); exception when others then null; end;
  begin insert into public.documenti (collezione, id, dati) values ('rilevazioni', 'prova', '{"catena":"Prova"}'); exception when others then null; end;
  insert into public.errori (utente, messaggio) values ('00000000-0000-0000-0000-0000000000bb', 'errore di prova');
end $$;

-- elenco delle tabelle di public con almeno una riga visibile per il ruolo corrente
create function pg_temp.tabelle_visibili() returns text[] language plpgsql as $$
declare t text; n bigint; vis text[] := '{}';
begin
  for t in select tablename from pg_tables where schemaname = 'public' order by 1 loop
    begin
      execute format('select count(*) from public.%I', t) into n;
      if n > 0 then vis := vis || t; end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  return vis;
end $$;
grant execute on function pg_temp.tabelle_visibili() to anon, authenticated;

select is(
  array(select c.relname::text from pg_class c join pg_namespace s on s.oid = c.relnamespace
        where s.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity order by 1),
  '{}'::text[], 'tutte le tabelle di public hanno la sicurezza per riga attiva');

select isnt_empty($$ select 1 from public.errori $$, 'ci sono dati di prova');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(pg_temp.tabelle_visibili(), '{}'::text[], 'chi non ha fatto l''accesso non vede nessuna riga');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000aa","email":"estraneo@test.local"}';
select is(pg_temp.tabelle_visibili(), '{}'::text[], 'un utente non autorizzato non vede nessuna riga');
select throws_ok(
  $$ insert into public.documenti (collezione, id, dati) values ('rilevazioni', 'intruso', '{}') $$,
  '42501', null, 'un utente non autorizzato non può scrivere rilevazioni');

select * from finish();
rollback;

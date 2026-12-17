-- Test dei ruoli e della separazione tra clienti (pgTAP: `supabase test db`).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(24);

-- dati di prova: due clienti, quattro persone
insert into public.clienti (id, nome) values
  ('00000000-0000-0000-0000-00000000000a', 'Cliente A'),
  ('00000000-0000-0000-0000-00000000000b', 'Cliente B');
insert into public.membri (cliente_id, email, ruolo) values
  ('00000000-0000-0000-0000-00000000000a', 'resp@a.it', 'responsabile'),
  ('00000000-0000-0000-0000-00000000000a', 'ril@a.it', 'rilevatore'),
  ('00000000-0000-0000-0000-00000000000a', 'LETTURA@a.it', 'lettura'),
  ('00000000-0000-0000-0000-00000000000b', 'resp@b.it', 'responsabile');
insert into public.amministratori (email) values ('admin@piattaforma.it');
insert into public.documenti (cliente_id, collezione, id, dati) values
  ('00000000-0000-0000-0000-00000000000a', 'rilevazioni', 'r1', '{"n":1}'),
  ('00000000-0000-0000-0000-00000000000b', 'rilevazioni', 'r1', '{"n":2}');

create function pg_temp.come(email text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('email', email, 'role', 'authenticated')::text, true);
$$;

select is((select email from public.membri where ruolo = 'lettura'), 'lettura@a.it', 'email salvate in minuscolo');

set local role authenticated;

-- rilevatore del cliente A
select pg_temp.come('ril@a.it');
select is((select count(*)::int from public.documenti), 1, 'rilevatore A vede solo i documenti di A');
select is((select dati->>'n' from public.documenti), '1', 'e sono proprio quelli di A');
select lives_ok($$ insert into public.documenti (cliente_id, collezione, id, dati) values ('00000000-0000-0000-0000-00000000000a', 'rilevazioni', 'r2', '{}') $$, 'rilevatore salva');
select lives_ok($$ update public.documenti set dati = '{"n":9}' where id = 'r2' $$, 'rilevatore modifica');
with x as (delete from public.documenti where id = 'r2' returning 1) select is(count(*)::int, 0, 'rilevatore non elimina') from x;
select throws_ok($$ insert into public.documenti (cliente_id, collezione, id, dati) values ('00000000-0000-0000-0000-00000000000b', 'rilevazioni', 'x', '{}') $$, '42501', null, 'rilevatore A non scrive in B');
select is((select count(*)::int from public.membri), 1, 'rilevatore vede solo la propria iscrizione');
select throws_ok($$ insert into public.membri (cliente_id, email, ruolo) values ('00000000-0000-0000-0000-00000000000a', 'nuovo@a.it', 'responsabile') $$, '42501', null, 'rilevatore non aggiunge utenti');
select ok(public.autorizzato(), 'rilevatore puo'' analizzare foto');

-- sola lettura
select pg_temp.come('lettura@a.it');
select is((select count(*)::int from public.documenti), 2, 'lettura vede i documenti di A');
select throws_ok($$ insert into public.documenti (cliente_id, collezione, id, dati) values ('00000000-0000-0000-0000-00000000000a', 'rilevazioni', 'r3', '{}') $$, '42501', null, 'lettura non salva');
with x as (update public.documenti set dati = '{}' returning 1) select is(count(*)::int, 0, 'lettura non modifica') from x;
select ok(not public.autorizzato(), 'lettura non usa l''analisi foto');
select is((select ruolo from public.miei_clienti()), 'lettura', 'miei_clienti riporta il ruolo');

-- responsabile A
select pg_temp.come('resp@a.it');
select is((select count(*)::int from public.membri), 3, 'responsabile A vede i membri di A');
select lives_ok($$ insert into public.membri (cliente_id, email, ruolo) values ('00000000-0000-0000-0000-00000000000a', 'nuovo@a.it', 'rilevatore') $$, 'responsabile aggiunge utenti');
select throws_ok($$ insert into public.membri (cliente_id, email, ruolo) values ('00000000-0000-0000-0000-00000000000b', 'spia@a.it', 'responsabile') $$, '42501', null, 'responsabile A non aggiunge utenti a B');
select throws_ok($$ update public.membri set ruolo = 'lettura' where email = 'resp@a.it' $$, 'P0001', null, 'non si toglie l''ultimo responsabile');
with x as (delete from public.documenti where id = 'r2' returning 1) select is(count(*)::int, 1, 'responsabile elimina') from x;
select throws_ok($$ insert into public.clienti (nome) values ('Nuovo') $$, '42501', null, 'responsabile non crea clienti');

-- estraneo
select pg_temp.come('estraneo@x.it');
select is((select count(*)::int from public.documenti) + (select count(*)::int from public.clienti), 0, 'estraneo non vede nulla');

-- amministratore della piattaforma
select pg_temp.come('admin@piattaforma.it');
select ok((select count(*) from public.miei_clienti()) = (select count(*) from public.clienti), 'amministratore vede tutti i clienti');
select lives_ok($$ insert into public.clienti (nome) values ('Cliente C') $$, 'amministratore crea clienti');

select * from finish();
rollback;

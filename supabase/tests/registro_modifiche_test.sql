-- Registro modifiche (GDPR): ogni inserimento, modifica ed eliminazione viene annotato
-- e nessun utente dell'app può cambiarlo o cancellarlo.
-- Avvio: npx supabase db start && npx supabase test db
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(8);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000cc', 'registro@test.local', 'authenticated', 'authenticated');
do $$ begin
  begin insert into public.utenti_autorizzati (email) values ('registro@test.local'); exception when others then null; end;
end $$;
delete from public.registro_modifiche;

-- le scritture avvengono come le fa l'app; con lo schema multi-cliente servirebbe anche cliente_id,
-- quindi i test creano un cliente di prova se la colonna esiste
create function pg_temp.scrivi(sql_senza_cliente text, sql_con_cliente text) returns void language plpgsql as $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'documenti' and column_name = 'cliente_id')
  then execute sql_con_cliente; else execute sql_senza_cliente; end if;
end $$;

select pg_temp.scrivi(
  $$ insert into public.documenti (collezione, id, dati) values ('rilevazioni', 'reg-prova', '{"catena":"Penny","luogo":"Prova","data":"2026-11-30","righe":[{"id":"a"}]}') $$,
  $$ with c as (insert into public.clienti (nome) values ('Cliente del test registro') returning id)
     insert into public.documenti (cliente_id, collezione, id, dati) select id, 'rilevazioni', 'reg-prova', '{"catena":"Penny","luogo":"Prova","data":"2026-11-30","righe":[{"id":"a"}]}' from c $$);
update public.documenti set dati = '{"catena":"Penny","luogo":"Prova","data":"2026-11-30","righe":[{"id":"a"},{"id":"b"}]}' where id = 'reg-prova';
update public.documenti set dati = dati where id = 'reg-prova';
delete from public.documenti where id = 'reg-prova';

select results_eq(
  $$ select azione from public.registro_modifiche where documento_id = 'reg-prova' order by id $$,
  array['inserimento', 'modifica', 'eliminazione'],
  'inserimento, modifica ed eliminazione annotati; il salvataggio identico no');
select is(
  (select descrizione from public.registro_modifiche where documento_id = 'reg-prova' and azione = 'modifica'),
  'Penny Prova · 30/11/2026 · 2 prezzi', 'descrizione leggibile della rilevazione');
select ok(
  (select prima is not null and dopo is not null from public.registro_modifiche where documento_id = 'reg-prova' and azione = 'modifica'),
  'la modifica conserva il contenuto prima e dopo');

set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000cc","email":"registro@test.local"}';
select throws_ok($$ insert into public.registro_modifiche (azione, collezione, documento_id) values ('modifica', 'x', 'y') $$, '42501', null, 'non si possono aggiungere voci a mano');
select throws_ok($$ update public.registro_modifiche set email = 'altro' $$, '42501', null, 'non si possono cambiare le voci');
select throws_ok($$ delete from public.registro_modifiche $$, '42501', null, 'non si possono cancellare le voci');
reset role;

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is((select count(*) from public.registro_modifiche), 0::bigint, 'chi non ha fatto l''accesso non vede il registro');
reset role;

select is(public.descrivi_documento('rilevazioni', 'x', '{"data":"ieri"}'), 'ieri', 'una data non valida non blocca il salvataggio');

select * from finish();
rollback;

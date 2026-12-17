-- Registro errori: l'app scrive ma non legge; il controllo giornaliero vede solo il numero.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(8);

insert into auth.users (id, email, aud, role) values
  ('00000000-0000-0000-0000-0000000000cc', 'utente@test.local', 'authenticated', 'authenticated');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ insert into public.errori (messaggio) values ('da anonimo') $$, '42501', null, 'senza accesso non si registrano errori');
select is(public.errori_recenti(24), 0, 'il controllo giornaliero legge il numero di errori');

reset role;
set local role authenticated;
set local request.jwt.claims = '{"role":"authenticated","sub":"00000000-0000-0000-0000-0000000000cc","email":"utente@test.local"}';
select lives_ok($$ insert into public.errori (origine, tipo, messaggio, dettagli, pagina, versione)
                   values ('web', 'errore', 'Errore di prova', '{"stack":"..."}', '#rileva', '1.7.0') $$, 'l''app registra un errore');
select throws_ok($$ select * from public.errori $$, '42501', null, 'l''app non rilegge gli errori');
select throws_ok($$ insert into public.errori (utente, messaggio) values ('00000000-0000-0000-0000-0000000000aa', 'a nome di altri') $$,
                 '42501', null, 'non si registrano errori a nome di un altro utente');
select throws_ok($$ insert into public.errori (messaggio) values (repeat('x', 1001)) $$, '23514', null, 'messaggi troppo lunghi rifiutati');
select throws_ok($$ delete from public.errori $$, '42501', null, 'l''app non cancella gli errori');

reset role;
select is(public.errori_recenti(24), 1, 'l''errore registrato è contato');

select * from finish();
rollback;

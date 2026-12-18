-- Dati di prova per il test dello spostamento al server privato (workflow "Server privato"):
-- un utente con password, autorizzato, e due rilevazioni. Funziona sia con lo schema a un solo
-- cliente (utenti_autorizzati) sia con quello a più clienti (clienti/membri).
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                        raw_app_meta_data, raw_user_meta_data, confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-0000-4000-8000-000000000001', 'authenticated', 'authenticated',
        'cliente@prova.invalid', extensions.crypt('Password-di-prova-1', extensions.gen_salt('bf')), now(), now(), now(),
        '{"provider":"email","providers":["email"]}', '{"nome":"Cliente di prova"}', '', '', '', '');
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001',
        '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","email":"cliente@prova.invalid","email_verified":true}', 'email', now(), now(), now());

do $$
declare c uuid;
begin
  if to_regclass('public.membri') is not null then
    select id into c from public.clienti order by creato_il limit 1;
    if c is null then insert into public.clienti (nome) values ('Cliente di prova') returning id into c; end if;
    insert into public.membri (cliente_id, email, ruolo, nome) values (c, 'cliente@prova.invalid', 'responsabile', 'Cliente di prova');
    execute 'insert into public.documenti (cliente_id, collezione, id, dati) values ($1, ''rilevazioni'', ''alfa-torino-2026-10-05'', ''{"catena":"Market Alfa","luogo":"Torino","data":"2026-10-05","righe":[]}''), ($1, ''rilevazioni'', ''beta-torino-2026-11-02'', ''{"catena":"Super Beta","luogo":"Torino","data":"2026-11-02","righe":[]}'')' using c;
  else
    insert into public.utenti_autorizzati (email, nome) values ('cliente@prova.invalid', 'Cliente di prova');
    insert into public.documenti (collezione, id, dati) values
      ('rilevazioni', 'alfa-torino-2026-10-05', '{"catena":"Market Alfa","luogo":"Torino","data":"2026-10-05","righe":[]}'),
      ('rilevazioni', 'beta-torino-2026-11-02', '{"catena":"Super Beta","luogo":"Torino","data":"2026-11-02","righe":[]}');
  end if;
  insert into public.errori (utente, messaggio) values ('aaaaaaaa-0000-4000-8000-000000000001', 'Errore registrato sul vecchio server');
end $$;

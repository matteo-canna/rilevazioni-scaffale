-- Rilevazioni Scaffale: piu' clienti separati e utenti con ruoli.
--
-- Cosa fa:
--   * clienti        : le aziende che usano l'app (ognuna vede solo i propri dati)
--   * membri         : chi puo' entrare in un cliente e con quale ruolo
--                        responsabile = tutto, compresi utenti, eliminazioni e importazioni
--                        rilevatore   = legge e salva rilevazioni, anagrafica, punti vendita, EAN; non elimina
--                        lettura      = solo consultazione ed esportazione
--   * amministratori : chi gestisce la piattaforma (crea clienti, entra in tutti)
--   * documenti      : ogni riga appartiene a un cliente (colonna cliente_id)
--
-- Migrazione dei dati attuali: tutte le rilevazioni esistenti vanno al cliente "Cliente principale"
-- e le email di utenti_autorizzati ne diventano responsabili.
-- Si puo' eseguire piu' volte senza danni.

create extension if not exists pgcrypto;

/* ---------------- tabelle ---------------- */
create table if not exists public.clienti (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null check (length(trim(nome)) > 0),
  creato_il timestamptz not null default now()
);
comment on table public.clienti is 'Aziende che usano l''app: ognuna vede solo i propri dati.';

create table if not exists public.amministratori (
  email     text primary key check (email = lower(email)),
  creato_il timestamptz not null default now()
);
comment on table public.amministratori is
  'Gestori della piattaforma: creano clienti ed entrano in tutti. Si modifica solo dal pannello Supabase.';

create table if not exists public.membri (
  cliente_id uuid not null references public.clienti(id) on delete cascade,
  email      text not null check (email = lower(email) and position('@' in email) > 1),
  ruolo      text not null check (ruolo in ('responsabile', 'rilevatore', 'lettura')),
  nome       text,
  creato_il  timestamptz not null default now(),
  primary key (cliente_id, email)
);
create index if not exists membri_email on public.membri (email);
comment on table public.membri is 'Chi puo'' entrare in un cliente e con quale ruolo.';

/* ---------------- funzioni di controllo ---------------- */
create or replace function public.mia_email()
returns text language sql stable as $$
  select lower(coalesce(auth.jwt() ->> 'email', ''))
$$;

create or replace function public.e_amministratore()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.amministratori where email = public.mia_email())
$$;

-- true se l'utente collegato ha uno dei ruoli indicati nel cliente (gli amministratori sempre)
create or replace function public.ha_ruolo(p_cliente uuid, p_ruoli text[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.e_amministratore() or exists (
    select 1 from public.membri
    where cliente_id = p_cliente and email = public.mia_email() and ruolo = any (p_ruoli)
  )
$$;

-- Usata dalla funzione "analizza-foto": puo' analizzare chi puo' salvare in almeno un cliente.
create or replace function public.autorizzato()
returns boolean language sql stable security definer set search_path = public as $$
  select public.e_amministratore() or exists (
    select 1 from public.membri
    where email = public.mia_email() and ruolo in ('responsabile', 'rilevatore')
  )
$$;

-- Clienti a cui l'utente collegato ha accesso, con il suo ruolo.
create or replace function public.miei_clienti()
returns table (id uuid, nome text, ruolo text)
language sql stable security definer set search_path = public as $$
  select c.id, c.nome,
         case when public.e_amministratore() then 'amministratore' else m.ruolo end
  from public.clienti c
  left join public.membri m on m.cliente_id = c.id and m.email = public.mia_email()
  where public.e_amministratore() or m.email is not null
  order by c.nome
$$;

revoke all on function public.e_amministratore() from public;
revoke all on function public.ha_ruolo(uuid, text[]) from public;
revoke all on function public.autorizzato() from public;
revoke all on function public.miei_clienti() from public;
grant execute on function public.mia_email() to authenticated;
grant execute on function public.e_amministratore() to authenticated;
grant execute on function public.ha_ruolo(uuid, text[]) to authenticated;
grant execute on function public.autorizzato() to authenticated;
grant execute on function public.miei_clienti() to authenticated;

/* ---------------- documenti: un cliente per riga, con i dati attuali ---------------- */
do $$
declare c uuid;
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'documenti' and column_name = 'cliente_id') then
    alter table public.documenti add column cliente_id uuid references public.clienti(id) on delete cascade;
    -- dati gia' presenti: tutto al "Cliente principale". Su un'installazione nuova non si crea nessun cliente.
    if exists (select 1 from public.documenti) or exists (select 1 from public.utenti_autorizzati) then
      insert into public.clienti (nome) values ('Cliente principale') returning id into c;
      update public.documenti set cliente_id = c;
      insert into public.membri (cliente_id, email, ruolo, nome)
        select c, lower(trim(email)), 'responsabile', nome from public.utenti_autorizzati
        on conflict do nothing;
    end if;
    alter table public.documenti alter column cliente_id set not null;
    alter table public.documenti drop constraint if exists documenti_pkey;
    alter table public.documenti add primary key (cliente_id, collezione, id);
  end if;
end $$;

comment on table public.utenti_autorizzati is
  'Non piu'' usata: sostituita da clienti, membri e amministratori (migrazione 20261218000000).';

/* ---------------- regole di accesso ---------------- */
alter table public.clienti enable row level security;
alter table public.membri enable row level security;
alter table public.amministratori enable row level security;
alter table public.documenti enable row level security;

drop policy if exists "solo autorizzati: lettura" on public.documenti;
drop policy if exists "solo autorizzati: scrittura" on public.documenti;
drop policy if exists "documenti: lettura" on public.documenti;
drop policy if exists "documenti: inserimento" on public.documenti;
drop policy if exists "documenti: modifica" on public.documenti;
drop policy if exists "documenti: eliminazione" on public.documenti;
create policy "documenti: lettura" on public.documenti for select to authenticated
  using (public.ha_ruolo(cliente_id, array['responsabile', 'rilevatore', 'lettura']));
create policy "documenti: inserimento" on public.documenti for insert to authenticated
  with check (public.ha_ruolo(cliente_id, array['responsabile', 'rilevatore']));
create policy "documenti: modifica" on public.documenti for update to authenticated
  using (public.ha_ruolo(cliente_id, array['responsabile', 'rilevatore']))
  with check (public.ha_ruolo(cliente_id, array['responsabile', 'rilevatore']));
create policy "documenti: eliminazione" on public.documenti for delete to authenticated
  using (public.ha_ruolo(cliente_id, array['responsabile']));

drop policy if exists "clienti: lettura" on public.clienti;
drop policy if exists "clienti: creazione" on public.clienti;
drop policy if exists "clienti: modifica" on public.clienti;
drop policy if exists "clienti: eliminazione" on public.clienti;
create policy "clienti: lettura" on public.clienti for select to authenticated
  using (public.ha_ruolo(id, array['responsabile', 'rilevatore', 'lettura']));
create policy "clienti: creazione" on public.clienti for insert to authenticated
  with check (public.e_amministratore());
create policy "clienti: modifica" on public.clienti for update to authenticated
  using (public.ha_ruolo(id, array['responsabile'])) with check (public.ha_ruolo(id, array['responsabile']));
create policy "clienti: eliminazione" on public.clienti for delete to authenticated
  using (public.e_amministratore());

drop policy if exists "membri: lettura" on public.membri;
drop policy if exists "membri: gestione" on public.membri;
create policy "membri: lettura" on public.membri for select to authenticated
  using (public.ha_ruolo(cliente_id, array['responsabile']) or email = public.mia_email());
create policy "membri: gestione" on public.membri for all to authenticated
  using (public.ha_ruolo(cliente_id, array['responsabile']))
  with check (public.ha_ruolo(cliente_id, array['responsabile']));
-- amministratori: nessuna policy => si gestisce solo dal pannello Supabase.

grant select, insert, update, delete on public.clienti, public.membri to authenticated;

/* Ogni cliente deve conservare almeno un responsabile, cosi' nessuno resta chiuso fuori. */
create or replace function public.resta_un_responsabile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.ruolo = 'responsabile'
     and (tg_op = 'DELETE' or new.ruolo <> 'responsabile' or new.cliente_id <> old.cliente_id)
     and exists (select 1 from public.clienti where id = old.cliente_id)
     and not exists (select 1 from public.membri
                     where cliente_id = old.cliente_id and ruolo = 'responsabile' and email <> old.email) then
    raise exception 'Serve almeno un responsabile per cliente' using errcode = 'P0001', hint = 'ultimo_responsabile';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists membri_resta_un_responsabile on public.membri;
create trigger membri_resta_un_responsabile before update or delete on public.membri
  for each row execute function public.resta_un_responsabile();

/* Email sempre in minuscolo */
create or replace function public.membri_email_minuscola()
returns trigger language plpgsql as $$
begin new.email := lower(trim(new.email)); return new; end $$;
drop trigger if exists membri_email on public.membri;
create trigger membri_email before insert or update on public.membri
  for each row execute function public.membri_email_minuscola();

/* Registro modifiche (GDPR), se e' gia' stato installato prima di questo script:
   le voci vecchie passano al cliente principale e lo leggono solo i responsabili di quel cliente. */
do $$
begin
  if to_regclass('public.registro_modifiche') is not null then
    update public.registro_modifiche set cliente_id = (select cliente_id from public.documenti limit 1)
      where cliente_id is null and (select count(distinct cliente_id) from public.documenti) = 1;
    drop policy if exists "solo autorizzati: lettura registro" on public.registro_modifiche;
    drop policy if exists "responsabili: lettura registro" on public.registro_modifiche;
    create policy "responsabili: lettura registro" on public.registro_modifiche
      for select to authenticated using (public.ha_ruolo(cliente_id, array['responsabile']));
  end if;
end $$;

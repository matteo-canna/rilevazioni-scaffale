-- Rilevazioni Scaffale: schema iniziale.
-- Un'unica tabella "documenti" che replica le collezioni del prototipo
-- (rilevazioni, config, ean): ogni riga e' un documento JSON.
-- Funziona uguale su Supabase cloud e su Supabase installato sul vostro server.

create table if not exists public.utenti_autorizzati (
  email text primary key,
  nome  text,
  creato_il timestamptz not null default now()
);
comment on table public.utenti_autorizzati is
  'Email delle persone che possono usare l''app. Aggiungere qui il cliente (e Matteo).';

create or replace function public.autorizzato()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.utenti_autorizzati
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.autorizzato() from public;
grant execute on function public.autorizzato() to authenticated;

create table if not exists public.documenti (
  collezione  text not null,
  id          text not null,
  dati        jsonb not null,
  aggiornato  timestamptz not null default now(),
  aggiornato_da uuid default auth.uid(),
  primary key (collezione, id)
);

create or replace function public.tocca_aggiornato()
returns trigger language plpgsql as $$
begin
  new.aggiornato := now();
  new.aggiornato_da := auth.uid();
  return new;
end $$;

drop trigger if exists documenti_aggiornato on public.documenti;
create trigger documenti_aggiornato before insert or update on public.documenti
  for each row execute function public.tocca_aggiornato();

alter table public.documenti enable row level security;
alter table public.utenti_autorizzati enable row level security;

drop policy if exists "solo autorizzati: lettura" on public.documenti;
drop policy if exists "solo autorizzati: scrittura" on public.documenti;
create policy "solo autorizzati: lettura" on public.documenti
  for select to authenticated using (public.autorizzato());
create policy "solo autorizzati: scrittura" on public.documenti
  for all to authenticated using (public.autorizzato()) with check (public.autorizzato());
-- utenti_autorizzati: nessuna policy => nessun accesso dall'app, si gestisce dal pannello.

-- Aggiornamenti in tempo reale tra PC e telefono.
alter table public.documenti replica identity full;
do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and tablename = 'documenti') then
    alter publication supabase_realtime add table public.documenti;
  end if;
end $$;

-- Usata dal controllo automatico che evita la pausa del piano gratuito.
create or replace function public.ping() returns text language sql stable as $$ select 'ok' $$;
grant execute on function public.ping() to anon, authenticated;

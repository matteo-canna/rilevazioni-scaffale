-- Registro degli errori dell'app (web, desktop e funzioni server).
-- Resta sullo stesso server dei dati: nessun servizio esterno, si sposta con il resto
-- quando si passa al server privato. Si consulta dal pannello: Table Editor > errori
-- (o la vista errori_riepilogo). Le righe più vecchie di 90 giorni si cancellano da sole.

create table if not exists public.errori (
  id        bigint generated always as identity primary key,
  quando    timestamptz not null default now(),
  utente    uuid default auth.uid(),
  origine   text not null default 'web' check (origine in ('web', 'desktop', 'server')),
  tipo      text not null default 'errore' check (char_length(tipo) <= 40),
  messaggio text not null check (char_length(messaggio) <= 1000),
  dettagli  jsonb check (dettagli is null or pg_column_size(dettagli) <= 20000),
  pagina    text check (char_length(pagina) <= 200),
  versione  text check (char_length(versione) <= 40),
  agente    text check (char_length(agente) <= 400)
);
comment on table public.errori is
  'Errori dell''app e delle funzioni server. Solo scrittura dall''app; si legge dal pannello. Conservati 90 giorni.';
create index if not exists errori_quando on public.errori (quando desc);

alter table public.errori enable row level security;
-- l'app può solo aggiungere righe a nome dell'utente collegato; nessuna lettura, modifica o cancellazione
drop policy if exists "app: registra errori" on public.errori;
create policy "app: registra errori" on public.errori
  for insert to authenticated with check (utente = auth.uid());
revoke all on public.errori from anon;
revoke select, update, delete, truncate on public.errori from authenticated;
grant insert on public.errori to authenticated;

-- al massimo 200 errori all'ora per utente (un errore in un ciclo non riempie il database)
-- e pulizia delle righe più vecchie di 90 giorni
create or replace function public.errori_limiti()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.utente is not null and (
       select count(*) from public.errori
       where utente = new.utente and quando > now() - interval '1 hour') >= 200 then
    return null;
  end if;
  if random() < 0.02 then
    delete from public.errori where quando < now() - interval '90 days';
  end if;
  return new;
end $$;
revoke all on function public.errori_limiti() from public;
drop trigger if exists errori_limiti on public.errori;
create trigger errori_limiti before insert on public.errori
  for each row execute function public.errori_limiti();

-- riepilogo per il pannello: errori raggruppati per messaggio
create or replace view public.errori_riepilogo with (security_invoker = true) as
  select origine, tipo, messaggio, count(*) as volte, max(quando) as ultima_volta,
         count(distinct utente) as utenti, max(versione) as ultima_versione
  from public.errori
  group by origine, tipo, messaggio
  order by max(quando) desc;
revoke all on public.errori_riepilogo from anon, authenticated;

-- numero di errori nelle ultime N ore: usato dal controllo automatico giornaliero (solo il numero, nessun dettaglio)
create or replace function public.errori_recenti(ore integer default 24)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::integer from public.errori
  where quando > now() - make_interval(hours => least(greatest(coalesce(ore, 24), 1), 720));
$$;
revoke all on function public.errori_recenti(integer) from public;
grant execute on function public.errori_recenti(integer) to anon, authenticated;

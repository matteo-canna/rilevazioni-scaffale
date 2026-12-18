-- Rilevazioni Scaffale: registro delle modifiche (chi ha modificato cosa e quando).
-- Serve per la responsabilizzazione prevista dal GDPR (art. 5.2 e 32): ogni inserimento,
-- modifica o eliminazione di un documento viene annotato in automatico dal database.
-- L'app puo' solo leggere il registro: nessun utente, nemmeno autorizzato, puo' cambiarlo o cancellarlo.
-- Si esegue una volta sola (SQL Editor > New query > incolla > Run), dopo le migrazioni precedenti.
-- Rieseguirlo non fa danni. Funziona sia con lo schema a un cliente sia con quello multi-cliente
-- (colonna documenti.cliente_id e funzione ha_ruolo): se si esegue prima di quello multi-cliente,
-- rieseguirlo dopo per passare ai permessi per ruolo.

create table if not exists public.registro_modifiche (
  id            bigint generated always as identity primary key,
  quando        timestamptz not null default now(),
  utente        uuid,
  email         text,
  cliente_id    uuid,
  azione        text not null check (azione in ('inserimento', 'modifica', 'eliminazione')),
  collezione    text not null,
  documento_id  text not null,
  descrizione   text,
  prima         jsonb,
  dopo          jsonb
);
comment on table public.registro_modifiche is
  'Registro automatico delle modifiche ai dati (GDPR art. 5.2 e 32). Solo lettura dall''app. Conservazione: 24 mesi.';

create index if not exists registro_modifiche_quando on public.registro_modifiche (cliente_id, quando desc);
create index if not exists registro_modifiche_doc on public.registro_modifiche (collezione, documento_id, quando desc);

-- Descrizione leggibile di un documento, per l'elenco nell'app.
create or replace function public.descrivi_documento(col text, doc_id text, d jsonb)
returns text language sql immutable as $$
  select case
    when d is null then doc_id
    when col = 'rilevazioni' then concat_ws(' · ',
      nullif(concat_ws(' ', d->>'catena', d->>'luogo'), ''),
      case when d->>'data' ~ '^\d{4}-\d{2}-\d{2}$'
           then substr(d->>'data', 9, 2) || '/' || substr(d->>'data', 6, 2) || '/' || substr(d->>'data', 1, 4)
           else d->>'data' end,
      case when jsonb_typeof(d->'righe') = 'array'
           then jsonb_array_length(d->'righe') || case when jsonb_array_length(d->'righe') = 1 then ' prezzo' else ' prezzi' end end)
    when col = 'config' and doc_id = 'nomi' then 'Anagrafica prodotti'
    when col = 'config' and doc_id = 'negozi' then 'Punti vendita'
    when col = 'ean' then concat_ws(' · ', 'Codice EAN ' || doc_id, d->>'prodotto')
    else col || ' / ' || doc_id
  end
$$;

create or replace function public.registra_modifica()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  riga jsonb := to_jsonb(coalesce(new, old)); -- legge cliente_id solo se la colonna esiste
  rec_old jsonb;
  rec_new jsonb;
  az text;
begin
  if tg_op in ('UPDATE', 'DELETE') then rec_old := old.dati; end if;
  if tg_op in ('INSERT', 'UPDATE') then rec_new := new.dati; end if;
  if tg_op = 'UPDATE' and rec_old is not distinct from rec_new then
    return null; -- salvataggio identico: niente da annotare
  end if;
  az := case tg_op when 'INSERT' then 'inserimento' when 'UPDATE' then 'modifica' else 'eliminazione' end;
  insert into public.registro_modifiche (utente, email, cliente_id, azione, collezione, documento_id, descrizione, prima, dopo)
  values (auth.uid(), auth.jwt() ->> 'email', nullif(riga ->> 'cliente_id', '')::uuid, az,
          riga ->> 'collezione', riga ->> 'id',
          public.descrivi_documento(riga ->> 'collezione', riga ->> 'id', coalesce(rec_new, rec_old)), rec_old, rec_new);
  -- conservazione: le voci piu' vecchie di 24 mesi si cancellano da sole (controllo saltuario)
  if random() < 0.02 then
    delete from public.registro_modifiche where quando < now() - interval '24 months';
  end if;
  return null;
end $$;
revoke all on function public.registra_modifica() from public;

drop trigger if exists documenti_registro on public.documenti;
create trigger documenti_registro after insert or update or delete on public.documenti
  for each row execute function public.registra_modifica();

-- Accesso: solo lettura. Con lo schema multi-cliente vede il registro chi e' responsabile
-- di quel cliente (ha_ruolo); altrimenti gli utenti autorizzati. Nessuna scrittura dall'app.
alter table public.registro_modifiche enable row level security;
drop policy if exists "solo autorizzati: lettura registro" on public.registro_modifiche;
drop policy if exists "responsabili: lettura registro" on public.registro_modifiche;
do $$ begin
  if to_regprocedure('public.ha_ruolo(uuid, text[])') is not null then
    execute $p$create policy "responsabili: lettura registro" on public.registro_modifiche
      for select to authenticated using (public.ha_ruolo(cliente_id, array['responsabile']))$p$;
  else
    execute $p$create policy "solo autorizzati: lettura registro" on public.registro_modifiche
      for select to authenticated using (public.autorizzato())$p$;
  end if;
end $$;
revoke insert, update, delete, truncate on public.registro_modifiche from anon, authenticated;
grant select on public.registro_modifiche to authenticated;

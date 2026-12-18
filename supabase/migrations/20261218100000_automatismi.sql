-- Rilevazioni Scaffale: email automatiche (promemoria dei giri, report periodici, avvisi prezzi).
-- Ogni ora il database chiama la funzione server "automatismi", che decide cosa inviare
-- in base alle impostazioni scelte nell'app (documento config/automatismi di ogni cliente).
-- Funziona uguale su Supabase cloud (anche gratuito) e su Supabase installato sul vostro server.
--
-- Dopo questo file, una sola riga da eseguire a parte con l'indirizzo del vostro progetto
-- (lo stesso di web/config.js, non è un segreto):
--   select vault.create_secret('https://IL-VOSTRO-PROGETTO.supabase.co', 'automatismi_url');

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Stato degli invii (cosa è già partito, per non mandarlo due volte) e registro delle email.
-- "chiave" è l'id del cliente, o "unico" se l'app ne gestisce uno solo.
-- Nessuna policy: le leggono e scrivono solo la funzione server e il pannello Supabase.
create table if not exists public.automatismi_stato (
  chiave     text primary key,
  dati       jsonb not null default '{}'::jsonb,
  aggiornato timestamptz not null default now()
);
create table if not exists public.automatismi_registro (
  id           bigint generated always as identity primary key,
  chiave       text not null,
  quando       timestamptz not null default now(),
  tipo         text not null,
  destinatari  text[] not null default '{}',
  esito        text not null
);
create index if not exists automatismi_registro_chiave on public.automatismi_registro (chiave, quando desc);
alter table public.automatismi_stato enable row level security;
alter table public.automatismi_registro enable row level security;
comment on table public.automatismi_registro is 'Email automatiche inviate dall''app: quando, a chi, con che esito. Si svuota da sola dopo 12 mesi.';

-- Segreto condiviso tra il database e la funzione: generato qui, resta nel Vault, nessuno deve copiarlo.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'automatismi_segreto') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'automatismi_segreto',
      'Usato dal giro orario per chiamare la funzione automatismi');
  end if;
end $$;

-- La funzione server controlla il segreto ricevuto chiamando questa (solo con la chiave di servizio).
create or replace function public.automatismi_verifica(segreto text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'automatismi_segreto' and decrypted_secret = segreto);
$$;
revoke all on function public.automatismi_verifica(text) from public, anon, authenticated;
grant execute on function public.automatismi_verifica(text) to service_role;

-- Giro orario (al minuto 5 di ogni ora). Se l'indirizzo del progetto non è ancora nel Vault non fa nulla.
select cron.schedule('automatismi', '5 * * * *', $cron$
  select net.http_post(
    url     := u.decrypted_secret || '/functions/v1/automatismi',
    headers := jsonb_build_object('Content-Type', 'application/json',
                 'x-automatismi', (select decrypted_secret from vault.decrypted_secrets where name = 'automatismi_segreto')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 120000)
  from vault.decrypted_secrets u
  where u.name = 'automatismi_url';
$cron$);

-- Pulizia del registro (più vecchio di 12 mesi), ogni domenica notte.
select cron.schedule('automatismi-pulizia', '30 3 * * 0',
  $cron$ delete from public.automatismi_registro where quando < now() - interval '12 months' $cron$);

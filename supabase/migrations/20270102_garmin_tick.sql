-- Měření Body Battery během dne: funkce garmin (akce tick) volaná každou hodinu, sama vybírá 7, 10, 12, 14, 17 a 20 h.
create extension if not exists pg_cron;
create extension if not exists pg_net;
alter table public.garmin_link add column readings jsonb;
create table public.garmin_cron (
  id int primary key default 1 check (id = 1),
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.garmin_cron enable row level security;
revoke all on public.garmin_cron from anon, authenticated;
insert into public.garmin_cron default values;

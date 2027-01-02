-- Osobní API klíč ke Garmin Connect. Z aplikace se nedá číst ani zapisovat, přístup má jen Edge Function (service role).
create table public.garmin_link (
  user_id uuid primary key references auth.users(id) on delete cascade,
  api_key text not null,
  token text,
  token_exp bigint,
  last jsonb,
  synced_at timestamptz,
  connected_at timestamptz not null default now()
);
alter table public.garmin_link enable row level security;
revoke all on public.garmin_link from anon, authenticated;

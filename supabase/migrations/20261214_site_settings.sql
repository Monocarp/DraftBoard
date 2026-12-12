-- Site-wide switches the admin can flip from the admin pages.
--
-- First use: "position_boards_hidden_years", a JSON array of draft years whose
-- Position Boards are hidden from everyone but the admin (e.g. [2027] early in
-- a season, until the boards are filled in). Set from Admin › Position boards.
--
-- Public read (the site checks it on every page), admin-only write via
-- public.is_admin() from 20261213_admin_only_writes.sql, which must already be
-- applied. Safe to run more than once.

begin;

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.site_settings enable row level security;

drop policy if exists "site_settings public read" on public.site_settings;
create policy "site_settings public read" on public.site_settings
  for select using (true);

drop policy if exists "site_settings admin write" on public.site_settings;
create policy "site_settings admin write" on public.site_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

commit;

-- Only the admin account may write content tables.
--
-- The old policies allowed writes for auth.role() = 'authenticated', i.e. ANY
-- signed-in account, and registration is open: anyone could sign up and then
-- edit or delete players, rankings, commentary, boards, etc. straight through
-- the REST API with the public key. Admin writes in the app run as the admin's
-- own session (createSupabaseServer), so they keep working; imports that use
-- the service-role key bypass RLS entirely. Public read policies are unchanged,
-- and so are the user_boards / user_position_ranks "own rows" policies.
--
-- BEFORE RUNNING: replace REPLACE_WITH_ADMIN_EMAIL below with the admin
-- account's email (the same address as ADMIN_EMAIL in the app's env). If no
-- account has that email, the script stops and changes nothing.

begin;

-- ─── Who is an admin ────────────────────────────────────────────────────────

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
-- RLS with no policies: only the SQL editor / service role can read or change it.
alter table public.app_admins enable row level security;

insert into public.app_admins (user_id)
select id from auth.users where lower(email) = lower('REPLACE_WITH_ADMIN_EMAIL')
on conflict (user_id) do nothing;

do $$
begin
  if not exists (select 1 from public.app_admins) then
    raise exception 'No admin account found: put the admin email in the insert above. Nothing was changed.';
  end if;
end $$;

-- security definer so policies can consult app_admins, which has no policies.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid());
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ─── Content tables: public read, admin-only write ──────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array[
    'adp_entries', 'ages', 'board_entries', 'commentary', 'injury_history',
    'media_links', 'mock_picks', 'name_corrections', 'player_comps',
    'player_rankings', 'players', 'position_board_entries',
    'positional_rankings', 'projected_rounds', 'rankings', 'source_dates',
    'unmatched_commentary'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Auth insert" on public.%I', t);
    execute format('drop policy if exists "Auth update" on public.%I', t);
    execute format('drop policy if exists "Auth delete" on public.%I', t);
    execute format('drop policy if exists "Admin insert" on public.%I', t);
    execute format('drop policy if exists "Admin update" on public.%I', t);
    execute format('drop policy if exists "Admin delete" on public.%I', t);
    execute format(
      'create policy "Admin insert" on public.%I for insert to authenticated with check ((select public.is_admin()))', t);
    execute format(
      'create policy "Admin update" on public.%I for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
    execute format(
      'create policy "Admin delete" on public.%I for delete to authenticated using ((select public.is_admin()))', t);
  end loop;
end $$;

-- site_updates: public read stays; writing was any signed-in account.
alter table public.site_updates enable row level security;
drop policy if exists "Auth write site_updates" on public.site_updates;
drop policy if exists "Admin write site_updates" on public.site_updates;
create policy "Admin write site_updates" on public.site_updates
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- ─── Admin work queues: admin only, read and write ──────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array['college_corrections', 'pending_colleges', 'pending_seed_players', 'pending_players'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "Authenticated full access" on public.%I', t);
    execute format('drop policy if exists "Admin full access" on public.%I', t);
    execute format(
      'create policy "Admin full access" on public.%I for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

drop policy if exists "Authenticated users can insert pending_players" on public.pending_players;
drop policy if exists "Authenticated users can select pending_players" on public.pending_players;
drop policy if exists "Authenticated users can update pending_players" on public.pending_players;
drop policy if exists "Authenticated users can delete pending_players" on public.pending_players;

commit;

-- ─── Check (should return no rows) ──────────────────────────────────────────
-- Any remaining policy that lets every signed-in account write, or any public
-- table with row security switched off.
select 'open write policy' as problem, tablename as name, policyname as detail
from pg_policies
where schemaname = 'public'
  and cmd <> 'SELECT'
  and (coalesce(qual, '') ilike '%authenticated%' or coalesce(with_check, '') ilike '%authenticated%'
       or qual = 'true' or with_check = 'true')
union all
select 'row security off', c.relname, ''
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;

-- ============================================================================
-- PFF API sync: runs + staged report rows, and a stable PFF id on players
-- ----------------------------------------------------------------------------
-- /admin/pff pulls NCAA reports from PFF's Premium Stats Pro API
-- (https://api.pff.com) one report per step, keeps only the rows that match a
-- board player, and stages them here. Nothing touches player records until the
-- admin reviews the run and clicks Apply.
--
-- players.pff_id is PFF's own player id, saved the first time a player is
-- matched by name. Later syncs match on it directly, so a name change or a
-- second player with the same name can't move the data to the wrong profile.
--
-- RLS is enabled with NO policies on both new tables: only the service-role
-- key (admin server actions) can read or write them.
-- Safe to run more than once.
-- ============================================================================

alter table players add column if not exists pff_id integer;
create index if not exists idx_players_pff_id on players(pff_id) where pff_id is not null;

create table if not exists pff_sync_runs (
  id            uuid primary key default gen_random_uuid(),
  draft_year    int not null,
  -- Every report to fetch: [{ "key": "defense:2026", "report": "defense", "season": 2026,
  --   "status": "pending"|"done"|"failed", "attempts": 0, "error": null, "matched": 0, "rows": 0 }]
  tasks         jsonb not null default '[]'::jsonb,
  status        text not null default 'fetching'
                check (status in ('fetching', 'ready', 'applied')),
  error         text,
  -- Filled when the run is applied: counts, unmatched board players, etc.
  result        jsonb not null default '{}'::jsonb,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  applied_at    timestamptz
);

create table if not exists pff_sync_rows (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid not null references pff_sync_runs(id) on delete cascade,
  report         text not null,               -- "defense", "coverage", ...
  season         int not null,
  player_id      uuid not null references players(id) on delete cascade,
  pff_player_id  int not null,
  pff_name       text not null,
  pff_position   text,
  pff_team       text,
  match_kind     text not null,               -- "pff_id" | "exact" | "suffix" | "fuzzy"
  data           jsonb not null,              -- the report row exactly as PFF returned it
  unique (run_id, report, season, pff_player_id, player_id)
);

create index if not exists idx_pff_sync_rows_run on pff_sync_rows(run_id, player_id);

alter table pff_sync_runs enable row level security;
alter table pff_sync_rows enable row level security;

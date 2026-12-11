-- ============================================================================
-- PFF Big Board collector
-- ----------------------------------------------------------------------------
-- The collector (public/pff-board-collector.js) runs in the admin's own
-- signed-in browser tab on pff.com. It makes the same two requests the Big
-- Board page makes (the board list, then each player's modal) and posts the
-- results to /api/pff-board/collect with a short-lived run code.
--
-- Everything is staged here; nothing touches player records until the admin
-- imports the run from /admin/pff-board.
--
-- RLS is enabled with NO policies: only the service-role key (the collect
-- route and admin server actions) can read or write. The run code is stored
-- only as a SHA-256 hash. Safe to run more than once.
-- ============================================================================

create table if not exists pff_board_runs (
  id                 uuid primary key default gen_random_uuid(),
  code_hash          text not null unique,
  draft_year         int not null,
  status             text not null default 'collecting'
                     check (status in ('collecting', 'collected', 'imported')),
  expires_at         timestamptz not null,

  -- The ranked board list: [{ "pffId": 183710, "rank": 1, "name": "...", ... }]
  manifest           jsonb,
  board_updated_at   text,                -- PFF's own "last updated" stamp
  players_expected   int not null default 0,
  players_received   int not null default 0,

  import_result      jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  collected_at       timestamptz,
  imported_at        timestamptz
);

create table if not exists pff_board_profiles (
  id             uuid primary key default gen_random_uuid(),
  run_id         uuid not null references pff_board_runs(id) on delete cascade,
  pff_id         int not null,
  rank           int,
  data           jsonb not null,
  received_at    timestamptz not null default now(),
  player_id      uuid references players(id) on delete set null,
  import_status  text check (import_status in ('imported', 'unmatched', 'error', 'skipped')),
  import_note    text,
  unique (run_id, pff_id)
);

create index if not exists pff_board_profiles_run_idx on pff_board_profiles (run_id, rank);

alter table pff_board_runs enable row level security;
alter table pff_board_profiles enable row level security;

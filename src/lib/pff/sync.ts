// PFF API sync: fetch → review → apply, in short resumable steps.
//
//   createRun   plans every (report, season) the draft class needs (~26 calls).
//   runStep     fetches a few of them in parallel, keeps only the rows that
//               match a board player, and stages those in pff_sync_rows. PFF's
//               reports take 30–60 s and its gateway sometimes answers 504, so
//               a failed fetch is retried on later steps (up to MAX_ATTEMPTS).
//   getPreview  what Apply would do: who matched and how, who didn't, and any
//               names that were ambiguous.
//   applyRun    writes pff_scores, alignments and pff_id to matched players.
//
// Takes a Supabase client (service role, see app/admin/pff/actions.ts) and has
// no Next.js imports, so it can run outside the app too.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PositionTemplate } from "../position-templates";
import { fetchPositionReport, PffApiError, type PffRow } from "./client";
import { matchReport, settleIds, templateFor, type BoardPlayer, type MatchKind } from "./match";
import { buildPlayerStats, fieldsFor, planTasks, seasonsFor, trimRow, type SyncTask } from "./mapping";
import { rankWithinGroup } from "./percentiles";

export const TASKS_PER_STEP = 3;
const MAX_ATTEMPTS = 4;
const FETCH_TIMEOUT_MS = 200_000;   // three run in parallel; Vercel allows 300 s per call

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ─── Types ──────────────────────────────────────────────────────────────────

export type RunStatus = "fetching" | "ready" | "applied";

export interface TaskState extends SyncTask {
  status: "pending" | "done" | "failed";
  attempts: number;
  error: string | null;
  rows: number;      // rows PFF returned
  matched: number;   // of those, rows matched to a board player
}

export interface RunSummary {
  id: string;
  draftYear: number;
  status: RunStatus;
  error: string | null;
  tasks: TaskState[];
  createdAt: string;
  appliedAt: string | null;
  result: ApplyResult | null;
}

export interface StepResult { run: RunSummary; message: string }

export interface PreviewPlayer {
  playerId: string;
  name: string;
  position: string | null;
  college: string | null;
  pffId: number;
  pffName: string;
  pffPosition: string | null;
  pffTeam: string | null;
  kind: MatchKind;
}

export interface Preview {
  boardTotal: number;
  matched: PreviewPlayer[];
  unmatched: { playerId: string; name: string; position: string | null; college: string | null }[];
  ambiguous: { playerId: string; name: string; candidates: string[] }[];
  conflicts: { name: string; pffId: number; heldBy: string }[];
  noTemplate: string[];
  failedTasks: string[];
}

export interface ApplyResult {
  updated: number;
  newlyLinked: number;
  errors: string[];
  unmatched: number;
  skippedNoTemplate: number;
}

interface RunRow {
  id: string;
  draft_year: number;
  status: RunStatus;
  error: string | null;
  tasks: TaskState[];
  result: { ambiguous?: Record<string, string[]>; apply?: ApplyResult } | null;
  created_at: string;
  applied_at: string | null;
}

const toSummary = (r: RunRow): RunSummary => ({
  id: r.id, draftYear: r.draft_year, status: r.status, error: r.error, tasks: r.tasks ?? [],
  createdAt: r.created_at, appliedAt: r.applied_at, result: r.result?.apply ?? null,
});

// ─── Runs ───────────────────────────────────────────────────────────────────

async function loadRun(db: SupabaseClient, id: string): Promise<RunRow> {
  const { data, error } = await db.from("pff_sync_runs").select("*").eq("id", id).single();
  if (error || !data) throw new Error(`Sync run not found: ${error?.message ?? id}`);
  return data as RunRow;
}

async function saveRun(db: SupabaseClient, id: string, patch: Partial<RunRow>): Promise<void> {
  const { error } = await db.from("pff_sync_runs").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) throw new Error(`Could not save progress: ${error.message}`);
}

export async function listRuns(db: SupabaseClient): Promise<RunSummary[]> {
  const { data, error } = await db.from("pff_sync_runs").select("*").order("created_at", { ascending: false }).limit(10);
  if (error) {
    throw new Error(`Could not load PFF sync runs (has supabase/migrations/20261211_pff_api_sync.sql been run?): ${error.message}`);
  }
  return (data as RunRow[]).map(toSummary);
}

export async function createRun(db: SupabaseClient, draftYear: number): Promise<RunSummary> {
  const { data: open } = await db.from("pff_sync_runs").select("id").eq("draft_year", draftYear).neq("status", "applied").limit(1);
  if (open?.length) throw new Error("There is already an unfinished sync for this draft year. Resume or delete it first.");

  const tasks: TaskState[] = planTasks(draftYear).map((t) => ({ ...t, status: "pending", attempts: 0, error: null, rows: 0, matched: 0 }));
  const { data, error } = await db.from("pff_sync_runs").insert({ draft_year: draftYear, tasks }).select("*").single();
  if (error || !data) throw new Error(`Could not start a sync: ${error?.message}`);
  return toSummary(data as RunRow);
}

export async function deleteRun(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from("pff_sync_runs").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// ─── Board ──────────────────────────────────────────────────────────────────

async function loadBoard(db: SupabaseClient, draftYear: number): Promise<BoardPlayer[]> {
  const out: BoardPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players")
      .select("id, name, position, college, pff_id").eq("draft_year", draftYear).order("id").range(from, from + 999);
    if (error) {
      throw new Error(`Could not load board players (has supabase/migrations/20261211_pff_api_sync.sql been run?): ${error.message}`);
    }
    out.push(...(data as BoardPlayer[]));
    if (data.length < 1000) break;
  }
  return out;
}

// ─── Fetching ───────────────────────────────────────────────────────────────

const teamOf = (r: PffRow) => String(r.teamName ?? r.teamAbbreviation ?? r.team ?? "") || null;

async function stageReport(
  db: SupabaseClient, run: RunRow, task: TaskState, rows: PffRow[], board: BoardPlayer[], ambiguous: Record<string, string[]>,
): Promise<number> {
  const { matches, ambiguous: amb } = matchReport(rows, board, run.draft_year);
  for (const a of amb) ambiguous[a.playerId] = a.candidates;

  const keep = fieldsFor(task.report);
  const staged = matches.map((m) => ({
    run_id: run.id, report: task.report, season: task.season, player_id: m.playerId,
    pff_player_id: m.row.playerId, pff_name: m.row.player, pff_position: m.row.position ?? null,
    pff_team: teamOf(m.row), match_kind: m.kind, data: trimRow(m.row, keep),
  }));
  for (let i = 0; i < staged.length; i += 500) {
    const { error } = await db.from("pff_sync_rows")
      .upsert(staged.slice(i, i + 500), { onConflict: "run_id,report,season,pff_player_id,player_id" });
    if (error) throw new Error(`Could not stage ${task.key}: ${error.message}`);
  }
  return staged.length;
}

/** Fetch the next few reports. Call repeatedly until status is no longer "fetching". */
export async function runStep(db: SupabaseClient, id: string): Promise<StepResult> {
  const run = await loadRun(db, id);
  if (run.status !== "fetching") return { run: toSummary(run), message: run.status === "ready" ? "Ready to review" : "Already applied" };

  if (!process.env.PFF_API_KEY?.trim()) throw new Error("PFF_API_KEY is not configured on this deployment.");

  const tasks = [...run.tasks];
  const todo = tasks.filter((t) => t.status === "pending").slice(0, TASKS_PER_STEP);

  if (todo.length === 0) {
    await saveRun(db, id, { status: "ready", error: null });
    const failed = tasks.filter((t) => t.status === "failed").length;
    return {
      run: toSummary({ ...run, status: "ready", error: null }),
      message: failed ? `Fetched with ${failed} report${failed === 1 ? "" : "s"} failing — review before applying` : "All reports fetched — ready to review",
    };
  }

  const board = await loadBoard(db, run.draft_year);
  const ambiguous = { ...(run.result?.ambiguous ?? {}) };
  const notes: string[] = [];

  await Promise.all(todo.map(async (t) => {
    const i = tasks.findIndex((x) => x.key === t.key);
    try {
      const report = await fetchPositionReport(t.report, t.season, FETCH_TIMEOUT_MS);
      const matched = await stageReport(db, run, t, report.rows, board, ambiguous);
      tasks[i] = { ...t, status: "done", attempts: t.attempts + 1, error: null, rows: report.rows.length, matched };
    } catch (e) {
      const attempts = t.attempts + 1;
      const retry = !(e instanceof PffApiError) || e.retryable;
      const status = retry && attempts < MAX_ATTEMPTS ? "pending" : "failed";
      tasks[i] = { ...t, status, attempts, error: errMsg(e) };
      notes.push(`${t.key}: ${errMsg(e)}${status === "pending" ? " (will retry)" : ""}`);
      // A bad key fails every report the same way: stop instead of burning attempts.
      if (e instanceof PffApiError && (e.status === 401 || e.status === 403)) throw e;
    }
  })).catch(async (e) => {
    await saveRun(db, id, { tasks, error: errMsg(e) });
    throw e;
  });

  await saveRun(db, id, { tasks, error: null, result: { ...(run.result ?? {}), ambiguous } });
  const done = tasks.filter((t) => t.status !== "pending").length;
  return {
    run: toSummary({ ...run, tasks }),
    message: notes.length ? notes.join(" · ") : `Fetched ${done} of ${tasks.length} reports`,
  };
}

/** Put failed reports back in the queue (e.g. after PFF had an outage). */
export async function retryFailed(db: SupabaseClient, id: string): Promise<void> {
  const run = await loadRun(db, id);
  if (run.status === "applied") throw new Error("This sync has already been applied.");
  const tasks = run.tasks.map((t) => (t.status === "failed" ? { ...t, status: "pending" as const, attempts: 0, error: null } : t));
  await saveRun(db, id, { tasks, status: "fetching" });
}

// ─── Review ─────────────────────────────────────────────────────────────────

interface StagedLite { player_id: string; pff_player_id: number; pff_name: string; pff_position: string | null; pff_team: string | null; match_kind: MatchKind }

async function loadStaged<T>(db: SupabaseClient, runId: string, columns: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("pff_sync_rows").select(columns).eq("run_id", runId).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/**
 * settleIds, minus players whose name was ambiguous in any report. A same-name
 * pair can both appear in one report (flagged) while only one appears in
 * another (an "exact" match) — that one-sided match is a guess, so it's dropped
 * unless the player is already linked by pff_id.
 */
function settle(staged: StagedLite[], run: RunRow) {
  const ambiguous = run.result?.ambiguous ?? {};
  const s = settleIds(staged);
  for (const [playerId, c] of s.chosen) {
    if (ambiguous[playerId] && c.kind !== "pff_id") s.chosen.delete(playerId);
  }
  return s;
}

export async function getPreview(db: SupabaseClient, id: string): Promise<Preview> {
  const run = await loadRun(db, id);
  const board = await loadBoard(db, run.draft_year);
  const byId = new Map(board.map((p) => [p.id, p]));
  const staged = await loadStaged<StagedLite>(db, id, "player_id, pff_player_id, pff_name, pff_position, pff_team, match_kind");
  const { chosen, conflicts } = settle(staged, run);

  const info = new Map<string, StagedLite>();
  for (const s of staged) if (chosen.get(s.player_id)?.pffId === s.pff_player_id) info.set(s.player_id, s);

  const matched: PreviewPlayer[] = [];
  for (const [playerId, c] of chosen) {
    const p = byId.get(playerId);
    const s = info.get(playerId);
    if (!p || !s) continue;
    matched.push({
      playerId, name: p.name, position: p.position, college: p.college,
      pffId: c.pffId, pffName: s.pff_name, pffPosition: s.pff_position, pffTeam: s.pff_team, kind: c.kind,
    });
  }
  matched.sort((a, b) => a.name.localeCompare(b.name));

  const ambiguousMap = run.result?.ambiguous ?? {};
  const unmatched = board
    .filter((p) => !chosen.has(p.id) && !ambiguousMap[p.id])
    .map((p) => ({ playerId: p.id, name: p.name, position: p.position, college: p.college }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    boardTotal: board.length,
    matched,
    unmatched,
    ambiguous: Object.entries(ambiguousMap)
      .filter(([pid]) => !chosen.has(pid))
      .map(([pid, candidates]) => ({ playerId: pid, name: byId.get(pid)?.name ?? pid, candidates })),
    conflicts: conflicts.map((c) => ({ name: byId.get(c.playerId)?.name ?? c.playerId, pffId: c.pffId, heldBy: byId.get(c.heldBy)?.name ?? c.heldBy })),
    noTemplate: matched.filter((m) => !templateFor(m.position)).map((m) => `${m.name} (${m.position ?? "no position"})`),
    failedTasks: run.tasks.filter((t) => t.status === "failed").map((t) => `${t.key}: ${t.error ?? "failed"}`),
  };
}

/** Drop one player's match from this run, e.g. a fuzzy match that is the wrong person. */
export async function rejectMatch(db: SupabaseClient, id: string, playerId: string): Promise<void> {
  const run = await loadRun(db, id);
  if (run.status === "applied") throw new Error("This sync has already been applied.");
  const { error } = await db.from("pff_sync_rows").delete().eq("run_id", id).eq("player_id", playerId);
  if (error) throw new Error(error.message);
}

// ─── Apply ──────────────────────────────────────────────────────────────────

interface StagedFull extends StagedLite { report: string; season: number; data: PffRow }

export async function applyRun(db: SupabaseClient, id: string): Promise<ApplyResult> {
  const run = await loadRun(db, id);
  if (run.status === "fetching") throw new Error("This sync is still fetching reports.");
  if (run.status === "applied") throw new Error("This sync has already been applied.");

  const board = await loadBoard(db, run.draft_year);
  const byId = new Map(board.map((p) => [p.id, p]));
  const staged = await loadStaged<StagedFull>(db, id, "player_id, pff_player_id, pff_name, pff_position, pff_team, match_kind, report, season, data");
  const { chosen } = settle(staged, run);
  const seasons = seasonsFor(run.draft_year);

  const rowsByPlayer = new Map<string, Map<string, PffRow>>();
  for (const s of staged) {
    if (chosen.get(s.player_id)?.pffId !== s.pff_player_id) continue;
    const m = rowsByPlayer.get(s.player_id) ?? new Map<string, PffRow>();
    m.set(`${s.report}:${s.season}`, s.data);
    rowsByPlayer.set(s.player_id, m);
  }

  // Build every player's stats, then rank within position groups as the spreadsheet import does.
  const built = new Map<string, { template: PositionTemplate; scores: Record<string, string>; alignments: Record<string, Record<string, number | null>> }>();
  let skippedNoTemplate = 0;
  for (const [playerId, rows] of rowsByPlayer) {
    const template = templateFor(byId.get(playerId)?.position ?? null);
    if (!template) { skippedNoTemplate++; continue; }
    const stats = buildPlayerStats(template, (report, season) => rows.get(`${report}:${season}`), seasons);
    built.set(playerId, { template, ...stats });
  }

  const groups = new Map<string, Map<string, Record<string, string>>>();
  for (const [playerId, b] of built) {
    const g = groups.get(b.template) ?? new Map<string, Record<string, string>>();
    g.set(playerId, b.scores);
    groups.set(b.template, g);
  }
  const ranked = new Map<string, Record<string, { value: string; percentile: number | null }>>();
  for (const g of groups.values()) for (const [pid, s] of rankWithinGroup(g)) ranked.set(pid, s);

  // Merge into existing JSON so other keys (e.g. spreadsheet-only metrics) survive.
  const ids = [...built.keys()];
  const existing = new Map<string, { pff_scores: Record<string, unknown> | null; alignments: Record<string, unknown> | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await db.from("players").select("id, pff_scores, alignments").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) existing.set(r.id, r);
  }

  const result: ApplyResult = { updated: 0, newlyLinked: 0, errors: [], unmatched: board.length - chosen.size, skippedNoTemplate };
  const queue = [...built.entries()];
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const [playerId, b] = item;
      const prev = existing.get(playerId);
      const pffId = chosen.get(playerId)!.pffId;
      const { error } = await db.from("players").update({
        pff_scores: { ...(prev?.pff_scores ?? {}), ...(ranked.get(playerId) ?? {}) },
        alignments: { ...(prev?.alignments ?? {}), ...b.alignments },
        pff_id: pffId,
      }).eq("id", playerId);
      if (error) result.errors.push(`${byId.get(playerId)?.name ?? playerId}: ${error.message}`);
      else {
        result.updated++;
        if (byId.get(playerId)?.pff_id !== pffId) result.newlyLinked++;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));

  const now = new Date().toISOString();
  await saveRun(db, id, { status: "applied", applied_at: now, result: { ...(run.result ?? {}), apply: result } });
  // Staged rows are only needed until the run is applied.
  await db.from("pff_sync_rows").delete().eq("run_id", id);
  return result;
}

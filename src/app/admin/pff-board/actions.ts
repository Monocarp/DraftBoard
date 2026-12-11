"use server";

// Server actions for /admin/pff-board: create collector runs, review what a run
// collected (and how it matches the board), and import it.
//
// Importing reuses importData("pff_big_board", ...) from the upload page — the
// same admin-checked code path as the PFF Big Board spreadsheet upload — by
// shaping each collected player into a spreadsheet row
// (src/lib/pffBoard/mapping.ts). Imports run in short steps.

import { createHash, randomInt } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServer } from "@/lib/supabase-server";
import { importData } from "../upload/actions";
import { formatCode, normalizeCode } from "@/lib/draftbuzz/mapping";
import { computeReport, IDENTITY_MAPPING, type BoardReport } from "@/lib/pffBoard/mapping";
import {
  countStatuses, importBoardStep, loadBoard, loadProfiles, matchProfiles,
  type ImportCounts, type ImportStepResult,
} from "@/lib/pffBoard/importStep";

export type { ImportCounts, ImportStepResult } from "@/lib/pffBoard/importStep";

const CODE_LIFETIME_MS = 24 * 60 * 60 * 1000;

function createServiceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

async function requireAdmin(): Promise<SupabaseClient> {
  const auth = await createSupabaseServer();
  const { data: { user } } = await auth.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");
  return createServiceClient();
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface RunSummary {
  id: string;
  draftYear: number;
  status: "collecting" | "collected" | "imported";
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  expected: number;
  received: number;
  boardUpdatedAt: string | null;
  collectedAt: string | null;
  importedAt: string | null;
  importResult: Partial<ImportCounts>;
}

interface RunRow {
  id: string; draft_year: number; status: RunSummary["status"]; created_at: string; expires_at: string;
  players_expected: number; players_received: number; board_updated_at: string | null;
  collected_at: string | null; imported_at: string | null; import_result: Partial<ImportCounts> | null;
}

const toSummary = (r: RunRow): RunSummary => ({
  id: r.id, draftYear: r.draft_year, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at,
  expired: new Date(r.expires_at).getTime() < Date.now(), expected: r.players_expected, received: r.players_received,
  boardUpdatedAt: r.board_updated_at, collectedAt: r.collected_at, importedAt: r.imported_at, importResult: r.import_result ?? {},
});

const RUN_COLUMNS = "id, draft_year, status, created_at, expires_at, players_expected, players_received, board_updated_at, collected_at, imported_at, import_result";

// ─── Runs ───────────────────────────────────────────────────────────────────

export async function getRuns(): Promise<RunSummary[]> {
  const db = await requireAdmin();
  const { data, error } = await db.from("pff_board_runs").select(RUN_COLUMNS).order("created_at", { ascending: false }).limit(10);
  if (error) throw new Error(`Could not load runs (has supabase/migrations/20261212_pff_board_collector.sql been run?): ${error.message}`);
  return (data as RunRow[]).map(toSummary);
}

/** Create a run and return its code. The code is shown once; only its hash is stored. */
export async function createRun(draftYear: number): Promise<{ run: RunSummary; code: string }> {
  const db = await requireAdmin();
  const thisYear = new Date().getFullYear();
  if (!Number.isInteger(draftYear) || draftYear < thisYear - 1 || draftYear > thisYear + 2) {
    throw new Error("Pick a draft year close to the current one.");
  }
  const code = formatCode(Array.from({ length: 12 }, () => randomInt(32)));
  const { data, error } = await db.from("pff_board_runs").insert({
    code_hash: createHash("sha256").update(normalizeCode(code)).digest("hex"),
    draft_year: draftYear,
    expires_at: new Date(Date.now() + CODE_LIFETIME_MS).toISOString(),
  }).select(RUN_COLUMNS).single();
  if (error || !data) throw new Error(`Could not create run: ${error?.message}`);
  return { run: toSummary(data as RunRow), code };
}

export async function deleteRun(runId: string): Promise<void> {
  const db = await requireAdmin();
  const { error } = await db.from("pff_board_runs").delete().eq("id", runId);
  if (error) throw new Error(error.message);
}

// ─── Review ─────────────────────────────────────────────────────────────────

export interface ReviewPlayer {
  rank: number | null;
  name: string;
  position: string;
  college: string;
  boardName: string | null;
  how: string | null;
  status: string | null;
  note: string | null;
}

export interface RunDetail {
  run: RunSummary;
  report: BoardReport;
  counts: ImportCounts;
  matched: number;
  /** Board players that already have a PFF rank but are not on this PFF board. */
  staleRanks: number;
  ambiguous: { name: string; candidates: string[] }[];
  /** PFF players not in the class who would be added to it (not ambiguous). */
  toCreate: number;
  /** Of those, names that already belong to a player in another class. */
  otherClass: { name: string; draftYear: number }[];
  players: ReviewPlayer[];
}

export async function getRunDetail(runId: string): Promise<RunDetail> {
  const db = await requireAdmin();
  const { data: run, error } = await db.from("pff_board_runs").select(RUN_COLUMNS).eq("id", runId).single();
  if (error || !run) throw new Error("Run not found.");
  const r = run as RunRow;
  const staged = await loadProfiles(db, runId, "id, pff_id, rank, data, import_status, import_note");
  const board = await loadBoard(db, r.draft_year);
  const { byPffId, ambiguous, ambiguousPffIds } = matchProfiles(staged.map((s) => s.data), board, r.draft_year);

  // Board players with an existing PFF rank who aren't on PFF's current board.
  const onBoard = new Set([...byPffId.values()].map((m) => m.player.id));
  let staleRanks = 0;
  if (r.status !== "collecting" && staged.length) {
    const ids = board.map((b) => b.id);
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await db.from("rankings").select("player_id").eq("source", "PFF").in("player_id", ids.slice(i, i + 300));
      staleRanks += (data ?? []).filter((x) => !onBoard.has(x.player_id)).length;
    }
  }

  const pendingNew = staged.filter((s) => !s.import_status && !byPffId.has(s.pff_id) && !ambiguousPffIds.has(s.pff_id));
  const otherClass: { name: string; draftYear: number }[] = [];
  const names = pendingNew.map((s) => s.data.name);
  for (let i = 0; i < names.length; i += 100) {
    const { data } = await db.from("players").select("name, draft_year").in("name", names.slice(i, i + 100)).neq("draft_year", r.draft_year);
    otherClass.push(...(data ?? []).map((x) => ({ name: x.name as string, draftYear: x.draft_year as number })));
  }

  return {
    run: toSummary(r),
    toCreate: pendingNew.length,
    otherClass,
    report: computeReport(staged.map((s) => s.data), r.players_expected),
    counts: countStatuses(staged),
    matched: byPffId.size,
    staleRanks,
    ambiguous,
    players: staged.map((s) => {
      const m = byPffId.get(s.pff_id);
      return {
        rank: s.rank, name: s.data.name, position: s.data.position, college: s.data.college,
        boardName: m?.player.name ?? null, how: m?.kind ?? null, status: s.import_status, note: s.import_note,
      };
    }),
  };
}

// ─── Import ─────────────────────────────────────────────────────────────────

/**
 * Import the next batch of matched players; the page calls this until done.
 * Ranks, bio, scouting text and comps go through importData("pff_big_board").
 * With createMissing, PFF players not in the class are added to it first.
 */
export async function importRunStep(runId: string, createMissing: boolean): Promise<ImportStepResult> {
  const db = await requireAdmin();
  return importBoardStep(db, runId, {
    importRows: (rows, draftYear) => importData("pff_big_board", rows, IDENTITY_MAPPING, "PFF", undefined, draftYear),
  }, createMissing);
}

"use server";

// Server actions for /admin/draftbuzz: create collector runs, review what a run
// collected, and import it.
//
// Importing reuses importData("draftbuzz_grades", ...) from the upload page —
// the same admin-checked code path every DraftBuzz spreadsheet upload uses —
// by shaping each collected profile into a spreadsheet row
// (src/lib/draftbuzz/mapping.ts). Imports run in short steps so a full class
// (~350 players) never approaches the serverless time limit.
//
// A rankings-only run collects just DraftBuzz's overall list (about a minute)
// and imports DraftBuzz overall and position ranks through the same ranking
// importer CBS, PFSN and Bleacher Report use (src/lib/rankingImport.ts).

import { createHash, randomInt } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { importData, buildCaches, resolvePlayerId } from "../upload/actions";
import { computeReport, formatCode, fullName, normalizeCode, type RunReport } from "@/lib/draftbuzz/mapping";
import {
  countStatuses, importRunStep as runImportStep, loadStaged,
  type ImportCounts, type ImportStepResult,
} from "@/lib/draftbuzz/importStep";

import { DRAFTBUZZ_SOURCE, rankedFromList, type ListedPlayer } from "@/lib/draftbuzz/rankings";
import {
  buildRankingPreview, finishRankImport, importRankItems,
  type RankImportItem, type RankingPreview, type StepResult,
} from "@/lib/rankingImport";

export type { ImportCounts, ImportStepResult } from "@/lib/draftbuzz/importStep";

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

export type RunMode = "full" | "rankings";

export interface RunSummary {
  id: string;
  /** "rankings": the overall list only, for DraftBuzz overall and position ranks. */
  mode: RunMode;
  draftYear: number;
  status: "collecting" | "collected" | "imported";
  createdAt: string;
  expiresAt: string;
  expired: boolean;
  expected: number;
  received: number;
  collectedAt: string | null;
  importedAt: string | null;
  importResult: Partial<ImportCounts>;
}

interface RunRow {
  id: string; draft_year: number; status: RunSummary["status"]; created_at: string; expires_at: string;
  profiles_expected: number; profiles_received: number; collected_at: string | null; imported_at: string | null;
  import_result: Partial<ImportCounts> | null;
  list_stats: { mode?: string } | null;
}

const toSummary = (r: RunRow): RunSummary => ({
  id: r.id, mode: r.list_stats?.mode === "rankings" ? "rankings" : "full", draftYear: r.draft_year, status: r.status, createdAt: r.created_at, expiresAt: r.expires_at,
  expired: new Date(r.expires_at).getTime() < Date.now(), expected: r.profiles_expected, received: r.profiles_received,
  collectedAt: r.collected_at, importedAt: r.imported_at, importResult: r.import_result ?? {},
});

const RUN_COLUMNS = "id, draft_year, status, created_at, expires_at, profiles_expected, profiles_received, collected_at, imported_at, import_result, list_stats";

// ─── Runs ───────────────────────────────────────────────────────────────────

export async function getRuns(): Promise<RunSummary[]> {
  const db = await requireAdmin();
  const { data, error } = await db.from("draftbuzz_runs").select(RUN_COLUMNS).order("created_at", { ascending: false }).limit(10);
  if (error) throw new Error(`Could not load runs (has the migration been run?): ${error.message}`);
  return (data as RunRow[]).map(toSummary);
}

/** Create a run and return its code. The code is shown once; only its hash is stored. */
export async function createRun(draftYear: number, mode: RunMode = "full"): Promise<{ run: RunSummary; code: string }> {
  const db = await requireAdmin();
  const thisYear = new Date().getFullYear();
  if (!Number.isInteger(draftYear) || draftYear < thisYear - 1 || draftYear > thisYear + 2) {
    throw new Error("Pick a draft year close to the current one.");
  }
  const code = formatCode(Array.from({ length: 12 }, () => randomInt(32)));
  const { data, error } = await db.from("draftbuzz_runs").insert({
    code_hash: createHash("sha256").update(normalizeCode(code)).digest("hex"),
    draft_year: draftYear,
    expires_at: new Date(Date.now() + CODE_LIFETIME_MS).toISOString(),
    list_stats: mode === "rankings" ? { mode } : {},
  }).select(RUN_COLUMNS).single();
  if (error || !data) throw new Error(`Could not create run: ${error?.message}`);
  return { run: toSummary(data as RunRow), code };
}

export async function deleteRun(runId: string): Promise<void> {
  const db = await requireAdmin();
  const { error } = await db.from("draftbuzz_runs").delete().eq("id", runId);
  if (error) throw new Error(error.message);
}

// ─── Report ─────────────────────────────────────────────────────────────────

export interface RunDetail {
  run: RunSummary;
  report: RunReport;
  counts: ImportCounts;
  problems: { name: string; status: string; note: string }[];
}

export async function getRunDetail(runId: string): Promise<RunDetail> {
  const db = await requireAdmin();
  const { data: run, error } = await db.from("draftbuzz_runs").select(RUN_COLUMNS).eq("id", runId).single();
  if (error || !run) throw new Error("Run not found.");
  const staged = await loadStaged(db, runId, "id, url, data, import_status, import_note");
  return {
    run: toSummary(run as RunRow),
    report: computeReport(staged.map((s) => s.data), (run as RunRow).profiles_expected),
    counts: countStatuses(staged),
    problems: staged
      .filter((s) => s.import_status && s.import_status !== "imported")
      .map((s) => ({ name: fullName(s.data), status: s.import_status!, note: s.import_note ?? "" })),
  };
}

// ─── Import ─────────────────────────────────────────────────────────────────

/**
 * Import the next batch of staged profiles; the page calls this until done.
 * Grades/overview/ratings/bio/comps/rounds go through importData — the same
 * admin-checked importer the DraftBuzz spreadsheet upload uses.
 */
export async function importRunStep(runId: string, includeCommentary: boolean): Promise<ImportStepResult> {
  const db = await requireAdmin();
  const authClient = await createSupabaseServer();
  let caches: Awaited<ReturnType<typeof buildCaches>> | null = null;

  return runImportStep(db, runId, includeCommentary, {
    importRows: (rows, group, draftYear) =>
      importData("draftbuzz_grades", rows, { player_name: "player_name" }, `DB ${group}`, undefined, draftYear),
    resolvePlayerId: async (name, draftYear, extras) => {
      caches ??= await buildCaches(authClient, draftYear);
      return resolvePlayerId(authClient, caches, name, { ...extras, source: "DraftBuzz" });
    },
  });
}

// ─── Rankings only ──────────────────────────────────────────────────────────

/** The signed-in admin's own client, for the ranking writes (RLS lets the admin write). */
async function rankingClient(): Promise<SupabaseClient> {
  const auth = await createSupabaseServer();
  const { data: { user } } = await auth.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return auth;
}

/** Match a rankings run's list to its class's board. */
export async function getRankingsPreview(runId: string): Promise<RankingPreview> {
  const db = await requireAdmin();
  const { data: run, error } = await db.from("draftbuzz_runs")
    .select("draft_year, status, manifest, collected_at, list_stats").eq("id", runId).single();
  if (error || !run) throw new Error("Run not found.");
  if ((run.list_stats as { mode?: string } | null)?.mode !== "rankings") throw new Error("That isn't a rankings run.");
  const entries = Array.isArray(run.manifest) ? (run.manifest as ListedPlayer[]) : [];
  if (!entries.length) throw new Error("Nothing collected yet for this run.");

  const { prospects, problems } = rankedFromList(entries);
  if (run.status === "collecting") problems.unshift("The collector hasn't said it finished; the list may be incomplete.");
  // DraftBuzz's list carries no date: use the day it was collected (US Eastern).
  const updated = new Date(run.collected_at ?? Date.now()).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return buildRankingPreview(await rankingClient(), { label: DRAFTBUZZ_SOURCE, classYear: run.draft_year, prospects, problems, updated });
}

/** Write one batch of DraftBuzz overall and position ranks (no bio: the list run doesn't carry any). */
export async function importRankingsStep(items: RankImportItem[], draftYear: number): Promise<StepResult> {
  return importRankItems(await rankingClient(), DRAFTBUZZ_SOURCE, items, draftYear, { importBio: async () => ({ errors: [] }) });
}

/** Date the DraftBuzz source, clear ranks DraftBuzz dropped (whole list only), and mark the run imported. */
export async function finishRankingsImport(
  runId: string,
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
  updated: string | null,
): Promise<{ cleared: number }> {
  const db = await requireAdmin();
  const res = await finishRankImport(await rankingClient(), DRAFTBUZZ_SOURCE, draftYear, importedIds, clearStale, updated);
  const now = new Date().toISOString();
  await db.from("draftbuzz_runs").update({
    status: "imported", imported_at: now, updated_at: now,
    import_result: { rankings: importedIds.length, cleared: clearStale ? res.cleared : null },
  }).eq("id", runId);
  for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) revalidatePath(path);
  return res;
}

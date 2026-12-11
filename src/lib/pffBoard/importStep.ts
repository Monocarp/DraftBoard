// PFF Big Board collector: match staged players to the board, then import them.
//
// Matching reuses the PFF API sync's matcher (saved players.pff_id first, then
// exact name, name without suffix, and a cautious fuzzy match that needs the
// position family and school to agree). Matched players go to the importer
// under the board player's own name. With createMissing, PFF players who aren't
// in the class are added to it first (same convention as 2027 seeding: a
// "-YYYY" slug suffix when the name's slug belongs to another class) — except
// names where several board players could fit, which are left for review.
//
// The database writes (PFF rank, bio at priority 4, PFF commentary, PFF comp)
// are done by the existing "pff_big_board" importer, passed in as
// deps.importRows by the admin page. No Next.js imports here.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PffRow } from "../pff/client";
import { matchReport, settleIds, type BoardPlayer, type MatchKind } from "../pff/match";
import { normalizePosition } from "../types";

export const CREATED_NOTE = "Added to your board from PFF's Big Board.";
import { toImportRow, type CollectedProfile } from "./mapping";

export interface ImportDeps {
  /** importData("pff_big_board", rows, IDENTITY_MAPPING, "PFF", undefined, draftYear) */
  importRows(rows: Record<string, string>[], draftYear: number): Promise<{ success: boolean; errors: string[] }>;
}

export interface StagedProfile {
  id: string;
  pff_id: number;
  rank: number | null;
  data: CollectedProfile;
  import_status: string | null;
  import_note: string | null;
}

export interface ImportCounts { imported: number; unmatched: number; error: number; skipped: number; pending: number }
export interface ImportStepResult { done: boolean; processed: number; counts: ImportCounts }

export const PLAYERS_PER_STEP = 40;

export async function loadProfiles(db: SupabaseClient, runId: string, columns: string): Promise<StagedProfile[]> {
  const rows: StagedProfile[] = [];
  for (let from = 0; ; from += 500) {
    const { data, error } = await db.from("pff_board_profiles").select(columns).eq("run_id", runId)
      .order("rank").range(from, from + 499);
    if (error) throw new Error(error.message);
    rows.push(...((data ?? []) as unknown as StagedProfile[]));
    if (!data || data.length < 500) break;
  }
  return rows;
}

export async function loadBoard(db: SupabaseClient, draftYear: number): Promise<BoardPlayer[]> {
  const out: BoardPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players")
      .select("id, name, position, college, pff_id").eq("draft_year", draftYear).order("id").range(from, from + 999);
    if (error) throw new Error(`Could not load board players: ${error.message}`);
    out.push(...(data as BoardPlayer[]));
    if (data.length < 1000) break;
  }
  return out;
}

export interface ProfileMatch { player: BoardPlayer; kind: MatchKind | "created" }

export interface MatchResult {
  /** PFF id → the board player it belongs to. */
  byPffId: Map<number, ProfileMatch>;
  /** Board players with more than one equally good PFF candidate (left unmatched). */
  ambiguous: { name: string; candidates: string[] }[];
  /** PFF ids named as candidates in an ambiguous match — never auto-created. */
  ambiguousPffIds: Set<number>;
}

export function matchProfiles(profiles: CollectedProfile[], board: BoardPlayer[], draftYear: number): MatchResult {
  const rows: PffRow[] = profiles.map((p) => ({ playerId: p.pffId, player: p.name, position: p.position, teamName: p.college }));
  const { matches, ambiguous } = matchReport(rows, board, draftYear);
  const { chosen } = settleIds(matches.map((m) => ({
    player_id: m.playerId, pff_player_id: m.row.playerId as number, match_kind: m.kind,
  })));
  const boardById = new Map(board.map((b) => [b.id, b]));
  const byPffId = new Map<number, ProfileMatch>();
  for (const [playerId, { pffId, kind }] of chosen) {
    const player = boardById.get(playerId);
    if (player && !byPffId.has(pffId)) byPffId.set(pffId, { player, kind });
  }
  const ambiguousPffIds = new Set<number>();
  for (const a of ambiguous) for (const c of a.candidates) {
    const m = c.match(/PFF (\d+)\)$/);
    if (m && !byPffId.has(Number(m[1]))) ambiguousPffIds.add(Number(m[1]));
  }
  return {
    byPffId,
    ambiguousPffIds,
    ambiguous: ambiguous.map((a) => ({ name: boardById.get(a.playerId)?.name ?? a.playerId, candidates: a.candidates })),
  };
}

/**
 * PFF's position rank, worked out the way the Big Board page does it: the
 * order of the board within each of PFF's own positions (WR, ED, DI, T, ...).
 * The board data has no position-rank field of its own.
 */
export function positionRanks(profiles: { pffId: number; rank: number; position: string }[]): Map<number, number> {
  const byPos = new Map<string, { pffId: number; rank: number }[]>();
  for (const p of profiles) {
    const list = byPos.get(p.position) ?? [];
    list.push(p);
    byPos.set(p.position, list);
  }
  const out = new Map<number, number>();
  for (const list of byPos.values()) {
    list.sort((a, b) => a.rank - b.rank).forEach((p, i) => out.set(p.pffId, i + 1));
  }
  return out;
}

/** Once a run is fully imported: save each imported player's PFF position rank. */
async function writePositionRanks(db: SupabaseClient, runId: string): Promise<void> {
  const profiles = await loadProfiles(db, runId, "id, pff_id, rank, data, import_status, import_note");
  const ranks = positionRanks(profiles.map((p) => p.data));
  const { data: linked, error } = await db.from("pff_board_profiles")
    .select("pff_id, player_id").eq("run_id", runId).eq("import_status", "imported").not("player_id", "is", null);
  if (error) throw new Error(error.message);
  const rows = (linked ?? []) as { pff_id: number; player_id: string }[];
  for (let i = 0; i < rows.length; i += 20) {
    await Promise.all(rows.slice(i, i + 20).map(async (r) => {
      const positional = ranks.get(r.pff_id);
      if (positional == null) return;
      const { error: upErr } = await db.from("player_rankings")
        .update({ positional_rank: positional }).eq("player_id", r.player_id).eq("source", "PFF");
      if (upErr) throw new Error(upErr.message);
    }));
  }
}

/** Remove PFF ranks from players in the class who aren't on this run's board. */
async function clearStaleRanks(db: SupabaseClient, runId: string, draftYear: number): Promise<void> {
  const { data: linked, error } = await db.from("pff_board_profiles")
    .select("player_id").eq("run_id", runId).eq("import_status", "imported").not("player_id", "is", null);
  if (error) throw new Error(error.message);
  const onBoard = new Set((linked ?? []).map((r) => r.player_id as string));
  const classIds = (await loadBoard(db, draftYear)).map((p) => p.id).filter((id) => !onBoard.has(id));
  for (let i = 0; i < classIds.length; i += 200) {
    const ids = classIds.slice(i, i + 200);
    for (const table of ["rankings", "player_rankings"]) {
      const { error: delErr } = await db.from(table).delete().eq("source", "PFF").in("player_id", ids);
      if (delErr) throw new Error(delErr.message);
    }
  }
}

export function countStatuses(rows: { import_status: string | null }[]): ImportCounts {
  const c: ImportCounts = { imported: 0, unmatched: 0, error: 0, skipped: 0, pending: 0 };
  for (const r of rows) {
    if (r.import_status === "imported") c.imported++;
    else if (r.import_status === "unmatched") c.unmatched++;
    else if (r.import_status === "error") c.error++;
    else if (r.import_status === "skipped") c.skipped++;
    else c.pending++;
  }
  return c;
}

/** Import the next batch of staged players (best rank first); call until done. */
export async function importBoardStep(
  db: SupabaseClient,
  runId: string,
  deps: ImportDeps,
  createMissing = false,
  perStep = PLAYERS_PER_STEP,
): Promise<ImportStepResult> {
  const { data: run, error: runErr } = await db.from("pff_board_runs").select("id, draft_year, status, players_expected, players_received").eq("id", runId).single();
  if (runErr || !run) throw new Error("Run not found.");
  if (run.status === "imported") throw new Error("This run has already been imported.");

  const profiles = await loadProfiles(db, runId, "id, pff_id, rank, data, import_status, import_note");
  const board = await loadBoard(db, run.draft_year);
  const { byPffId, ambiguousPffIds } = matchProfiles(profiles.map((p) => p.data), board, run.draft_year);

  const batch = profiles.filter((p) => !p.import_status).slice(0, perStep);
  const now = new Date().toISOString();
  const updates: { id: string; import_status: string; import_note: string | null; player_id: string | null }[] = [];
  const items: { staged: StagedProfile; match: ProfileMatch }[] = [];

  for (const staged of batch) {
    const match = byPffId.get(staged.pff_id);
    if (match) { items.push({ staged, match }); continue; }
    if (ambiguousPffIds.has(staged.pff_id)) {
      updates.push({ id: staged.id, import_status: "unmatched", import_note: "Several board players could be this one — not added. Link it by hand.", player_id: null });
    } else if (!createMissing) {
      updates.push({ id: staged.id, import_status: "unmatched", import_note: "Not on your board.", player_id: null });
    } else {
      try {
        const player = await createPlayer(db, staged.data, run.draft_year);
        items.push({ staged, match: { player, kind: "created" } });
      } catch (e) {
        updates.push({ id: staged.id, import_status: "error", import_note: `Could not add to your board: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500), player_id: null });
      }
    }
  }

  if (items.length) {
    let result: { success: boolean; errors: string[] };
    try {
      result = await deps.importRows(items.map((i) => toImportRow(i.staged.data, i.match.player.name, i.match.player.id)), run.draft_year);
    } catch (e) {
      result = { success: false, errors: [e instanceof Error ? e.message : String(e)] };
    }

    // The importer reports per-row problems as "Row N: ..." (1-based).
    const rowErrors = new Map<number, string>();
    const general: string[] = [];
    for (const msg of result.errors) {
      const m = msg.match(/^Row (\d+): (.*)$/);
      if (m) rowErrors.set(Number(m[1]) - 1, m[2]);
      else general.push(msg);
    }

    for (let i = 0; i < items.length; i++) {
      const { staged, match } = items[i];
      const rowError = rowErrors.get(i);
      if (!result.success && general.length) {
        updates.push({ id: staged.id, import_status: "error", import_note: general.join("; ").slice(0, 500), player_id: match.player.id });
      } else if (rowError) {
        updates.push({ id: staged.id, import_status: "error", import_note: rowError.slice(0, 500), player_id: match.player.id });
      } else {
        // Remember PFF's id so later runs (and the API sync) match by id.
        if (match.player.pff_id == null) {
          await db.from("players").update({ pff_id: staged.pff_id }).eq("id", match.player.id).is("pff_id", null);
        }
        const note = match.kind === "created" ? CREATED_NOTE
          : match.kind === "fuzzy" || match.kind === "suffix" ? `Matched by ${match.kind === "fuzzy" ? "similar name" : "name without suffix"}` : null;
        updates.push({ id: staged.id, import_status: "imported", import_note: note, player_id: match.player.id });
      }
    }
  }

  for (const u of updates) {
    const { error } = await db.from("pff_board_profiles")
      .update({ import_status: u.import_status, import_note: u.import_note, player_id: u.player_id }).eq("id", u.id);
    if (error) throw new Error(error.message);
  }

  const counts = countStatuses(await loadProfiles(db, runId, "id, import_status"));
  const done = counts.pending === 0;
  if (done) {
    await writePositionRanks(db, runId);
    // PFF's board replaces the last one: a player who has dropped off it loses
    // his old PFF rank. Only with the whole board, so a partial run clears nothing.
    if (run.players_expected > 0 && run.players_received >= run.players_expected) {
      await clearStaleRanks(db, runId, run.draft_year);
    }
    const { error } = await db.from("pff_board_runs")
      .update({ status: "imported", imported_at: now, import_result: counts, updated_at: now }).eq("id", runId);
    if (error) throw new Error(error.message);
  }
  return { done, processed: batch.length, counts };
}

const slugify = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

/**
 * Add a PFF player to the class, the way 2027 seeding does: slug from the name,
 * with a "-YYYY" suffix if that slug belongs to a player in another class. The
 * PFF id is saved so later runs and the API sync match by id. Bio, rank and
 * scouting are written by the importer right after.
 */
async function createPlayer(db: SupabaseClient, p: CollectedProfile, draftYear: number): Promise<BoardPlayer> {
  let slug = slugify(p.name);
  if (!slug) throw new Error("empty name");
  const { data: taken, error: slugErr } = await db.from("players").select("id, draft_year").eq("slug", slug).maybeSingle();
  if (slugErr) throw new Error(slugErr.message);
  const position = normalizePosition(p.position) || null;
  if (taken) {
    // Another player in this class has the name: tell them apart by position
    // (e.g. jordan-hall-dt); in another class: by year (e.g. keon-sabb-2027).
    if (taken.draft_year === draftYear && !position) throw new Error(`a ${draftYear} player already uses the slug "${slug}"`);
    slug = taken.draft_year === draftYear ? `${slug}-${position!.toLowerCase()}` : `${slug}-${draftYear}`;
    const { data: suffixTaken } = await db.from("players").select("id").eq("slug", slug).maybeSingle();
    if (suffixTaken) throw new Error(`slug "${slug}" is also taken`);
  }
  const { data, error } = await db.from("players").insert({
    name: p.name, slug, position, college: p.college || null, draft_year: draftYear, pff_id: p.pffId, overview: {},
  }).select("id, name, position, college, pff_id").single();
  if (error || !data) throw new Error(error?.message ?? "insert failed");
  return data as BoardPlayer;
}

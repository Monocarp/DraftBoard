// CBS prospect rankings import: match CBS's list to the board, then write it as
// the "CBS" ranking source. No Next.js imports here.
//
// What lands where, per matched player:
//   rankings / player_rankings.overall_rank         ← CBS overall rank
//   positional_rankings / .positional_rank          ← CBS position rank (within
//                                                     CBS's own label: DL, OL, EDGE...)
//   bio_sources.cbs                                 ← height, weight, class year
// The bio write goes through the spreadsheet importer (deps.importBio) so the
// usual priority rules (CBS = 2) pick the value shown. School and position are
// used for matching only; the board's own values are left alone.

import type { SupabaseClient } from "@supabase/supabase-js";
import { matchCandidates, type BoardPlayer, type MatchCandidate, type MatchKind } from "../boardMatch";
import type { CBSProspect } from "./parse";

export type { BoardPlayer, MatchKind } from "../boardMatch";

export const SOURCE = "CBS";
export const ITEMS_PER_STEP = 25;

/** CBS position label → board positions he could be listed at. */
const CBS_POSITIONS: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], FB: ["RB"], WR: ["WR"], TE: ["TE"],
  OT: ["OT"], T: ["OT"], IOL: ["OG", "C"], OG: ["OG"], G: ["OG"], C: ["C"], OL: ["OT", "OG", "C"],
  EDGE: ["ED"], DE: ["ED"], DL: ["DT", "ED"], DT: ["DT"], NT: ["DT"],
  LB: ["LB"], ILB: ["LB"], OLB: ["LB", "ED"],
  CB: ["CB"], S: ["SAF"], SAF: ["SAF"], DB: ["CB", "SAF"],
  K: ["K"], P: ["P"], LS: ["LS"],
};

export interface CBSImportItem {
  playerId: string;
  slug: string;
  /** The board player's name (for messages). */
  name: string;
  matchKind: MatchKind;
  /** CBS's name when it differs from the board's. */
  cbsName: string;
  overallRank: number;
  positionalRank: number | null;
  /** CBS's position label, e.g. "DL". */
  cbsPosition: string;
  boardPosition: string;
  school: string;
  year: string;
  height: string;
  weight: string;
}

export interface CBSUnmatched {
  rank: number;
  name: string;
  school: string;
  position: string;
  reason: string;
}

type Candidate = MatchCandidate & { prospect: CBSProspect };

export function matchCBS(
  prospects: CBSProspect[],
  board: BoardPlayer[],
  corrections: Map<string, string>,
): { items: CBSImportItem[]; unmatched: CBSUnmatched[] } {
  const cands: Candidate[] = [...prospects]
    .sort((a, b) => a.rank - b.rank)
    .map((p) => ({ name: p.name, aliases: [p.name], school: p.school, boardPositions: CBS_POSITIONS[p.position] ?? [], prospect: p }));
  const { matched, unmatched } = matchCandidates(cands, board, corrections, "CBS");
  return {
    items: matched
      .map(({ cand: { prospect: p }, player, kind }) => ({
        playerId: player.id,
        slug: player.slug,
        name: player.name,
        matchKind: kind,
        cbsName: p.name !== player.name ? p.name : "",
        overallRank: p.rank,
        positionalRank: p.posRank,
        cbsPosition: p.position,
        boardPosition: player.position ?? "",
        school: p.school,
        year: p.year,
        height: p.height,
        weight: p.weight,
      }))
      .sort((a, b) => a.overallRank - b.overallRank),
    unmatched: unmatched
      .map(({ cand: { prospect: p }, reason }) => ({ rank: p.rank, name: p.name, school: p.school, position: p.position, reason }))
      .sort((a, b) => a.rank - b.rank),
  };
}

export interface ImportDeps {
  /** importData("bio_data", rows, mapping with player_id, "CBS", priority, draftYear) */
  importBio(rows: Record<string, string>[], draftYear: number): Promise<{ errors: string[] }>;
}

export interface StepResult { written: number; errors: string[] }

/** Write one batch of matched players. */
export async function importItems(db: SupabaseClient, items: CBSImportItem[], draftYear: number, deps: ImportDeps): Promise<StepResult> {
  const errors: string[] = [];
  let written = 0;

  for (const it of items) {
    const writes = await Promise.all([
      db.from("rankings").upsert(
        { player_id: it.playerId, source: SOURCE, rank_value: it.overallRank, slug: it.slug }, { onConflict: "player_id,source" }),
      it.positionalRank != null
        ? db.from("positional_rankings").upsert(
          { player_id: it.playerId, source: SOURCE, rank_value: it.positionalRank, slug: it.slug }, { onConflict: "player_id,source" })
        : db.from("positional_rankings").delete().eq("player_id", it.playerId).eq("source", SOURCE),
      db.from("player_rankings").upsert(
        { player_id: it.playerId, source: SOURCE, overall_rank: it.overallRank, positional_rank: it.positionalRank },
        { onConflict: "player_id,source" }),
    ]);
    const failed = writes.map((w, i) => (w.error ? `${["rank", "position rank", "profile ranks"][i]}: ${w.error.message}` : "")).filter(Boolean);
    if (failed.length) errors.push(`${it.name}: ${failed.join("; ")}`);
    else written++;
  }

  const bioRows = items
    .filter((it) => it.height || it.weight || it.year)
    .map((it) => ({ player_name: it.name, player_id: it.playerId, height: it.height, weight: it.weight, year: it.year }));
  if (bioRows.length) {
    try {
      const res = await deps.importBio(bioRows, draftYear);
      // Curated-value conflicts are notices, not failures; keep real errors.
      errors.push(...res.errors.filter((e) => !/conflict on player/.test(e)).map((e) => `Bio: ${e}`));
    } catch (e) {
      errors.push(`Bio: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { written, errors };
}

/**
 * After every batch is written: record today's date for CBS in this class, and,
 * only when the whole list loaded and every batch went through, remove CBS
 * ranks from class players CBS no longer lists (a new list replaces the old).
 */
export async function finishImport(
  db: SupabaseClient,
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
): Promise<{ cleared: number }> {
  let cleared = 0;
  if (clearStale) {
    const keep = new Set(importedIds);
    const classIds: string[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("players").select("id").eq("draft_year", draftYear).order("id").range(from, from + 999);
      if (error) throw new Error(error.message);
      classIds.push(...(data ?? []).map((r) => r.id as string));
      if (!data || data.length < 1000) break;
    }
    const stale = classIds.filter((id) => !keep.has(id));
    for (let i = 0; i < stale.length; i += 200) {
      const ids = stale.slice(i, i + 200);
      const { data: had, error: findErr } = await db.from("player_rankings").select("player_id").eq("source", SOURCE).in("player_id", ids);
      if (findErr) throw new Error(findErr.message);
      cleared += (had ?? []).length;
      for (const table of ["rankings", "positional_rankings", "player_rankings"]) {
        const { error } = await db.from(table).delete().eq("source", SOURCE).in("player_id", ids);
        if (error) throw new Error(error.message);
      }
    }
  }
  // CBS's page shows no "updated" date: record the day it was imported (US
  // Eastern, so an evening import isn't stamped tomorrow in UTC), at noon UTC so
  // the date doesn't show as the day before in US time zones.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { error } = await db.from("source_dates").upsert(
    { source: SOURCE, source_type: "ranking", date: `${today}T12:00:00.000Z`, draft_year: draftYear },
    { onConflict: "source,source_type,draft_year" });
  if (error) throw new Error(error.message);
  return { cleared };
}

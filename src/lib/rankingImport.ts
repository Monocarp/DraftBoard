// Importing an outside site's ranked prospect list (CBS, PFSN) as a ranking
// source: match it to the board, then write it. No Next.js imports here.
//
// What lands where, per matched player (source = "CBS", "PFSN"...):
//   rankings / player_rankings.overall_rank         ← the site's overall rank
//   positional_rankings / .positional_rank          ← the site's position rank,
//                                                     within its own labels
//   bio_sources[source key]                         ← height, weight, class year
// The bio write goes through the spreadsheet importer (deps.importBio) so the
// usual priority rules pick the value shown. School and position are used for
// matching only; the board's own values are left alone.

import type { SupabaseClient } from "@supabase/supabase-js";
import { correctionKey, matchCandidates, type BoardPlayer, type MatchCandidate, type MatchKind } from "./boardMatch";

export type { BoardPlayer, MatchKind } from "./boardMatch";

/** One row of a site's ranked list. */
export interface RankedProspect {
  rank: number;
  name: string;
  school: string;
  /** Class year as the site shows it ("Jr", "RS Senior"...). */
  year: string;
  /** The site's position label ("DL", "EDGE", "OG/OC"...). */
  position: string;
  posRank: number | null;
  height: string;
  weight: string;
  /** The player's page on the site, if it has one. */
  url?: string;
  /** The site's grade for him, when it gives one (ESPN). */
  grade?: string;
  /** The site's written analysis, when it gives one (ESPN). */
  analysis?: string;
  /** The site's NFL comparison, when its list gives one (Bleacher Report). */
  comp?: string;
}

export interface RankImportItem {
  playerId: string;
  slug: string;
  /** The board player's name (for messages). */
  name: string;
  matchKind: MatchKind;
  /** The site's name for him when it differs from the board's. */
  siteName: string;
  overallRank: number;
  positionalRank: number | null;
  /** The site's position label, e.g. "DL". */
  sitePosition: string;
  boardPosition: string;
  school: string;
  year: string;
  height: string;
  weight: string;
  /** The player's page on the site ("" when none). */
  siteUrl: string;
  grade?: string;
  analysis?: string;
  comp?: string;
}

export interface RankUnmatched {
  rank: number;
  name: string;
  school: string;
  position: string;
  reason: string;
  /** Other draft classes with a player of this name ("2026"), if any. */
  otherClass: string;
}

export interface RankingPreview {
  /** The class the site's list is for; the import writes to that class. */
  draftYear: number;
  items: RankImportItem[];
  unmatched: RankUnmatched[];
  /** The whole list parsed cleanly: the import may remove ranks the site no longer lists. */
  complete: boolean;
  summary: string;
  problems: string[];
  /** The list's own "updated" date (YYYY-MM-DD), when the site shows one. */
  updated: string | null;
}

export interface StepResult { written: number; errors: string[] }

export interface ImportDeps {
  /** importData("bio_data", rows, mapping with player_id, source, priority, draftYear) */
  importBio(rows: Record<string, string>[], draftYear: number): Promise<{ errors: string[] }>;
}

// ─── Positions ─────────────────────────────────────────────────────────────

/** A site's position label → board positions he could be listed at. */
const SITE_POSITIONS: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], HB: ["RB"], FB: ["RB"], WR: ["WR"], TE: ["TE"],
  OT: ["OT"], T: ["OT"], IOL: ["OG", "C"], OG: ["OG"], G: ["OG"], C: ["C"], OC: ["C"], OL: ["OT", "OG", "C"],
  EDGE: ["ED"], ED: ["ED"], DE: ["ED"], DL: ["DT", "ED"], DT: ["DT"], IDL: ["DT"], NT: ["DT"],
  LB: ["LB"], ILB: ["LB"], MLB: ["LB"], OLB: ["LB", "ED"],
  CB: ["CB"], NB: ["CB", "SAF"], S: ["SAF"], SAF: ["SAF"], FS: ["SAF"], SS: ["SAF"], DB: ["CB", "SAF"],
  K: ["K"], PK: ["K"], P: ["P"], LS: ["LS"],
};

/** "DL" → DT, ED; "OG/OC" → OG, C. */
export function siteBoardPositions(label: string): string[] {
  const out = new Set<string>();
  for (const part of label.toUpperCase().split(/[\/,]/)) for (const p of SITE_POSITIONS[part.trim()] ?? []) out.add(p);
  return [...out];
}

// ─── Matching ──────────────────────────────────────────────────────────────

type Candidate = MatchCandidate & { prospect: RankedProspect };

/** Match a ranked list to the board (best-ranked first); `label` names the site in messages. */
export function matchRankedList(
  prospects: RankedProspect[],
  board: BoardPlayer[],
  corrections: Map<string, string>,
  label: string,
): { items: RankImportItem[]; unmatched: Omit<RankUnmatched, "otherClass">[] } {
  const cands: Candidate[] = [...prospects]
    .sort((a, b) => a.rank - b.rank)
    .map((p) => ({ name: p.name, aliases: [p.name], school: p.school, boardPositions: siteBoardPositions(p.position), prospect: p }));
  const { matched, unmatched } = matchCandidates(cands, board, corrections, label);
  return {
    items: matched
      .map(({ cand: { prospect: p }, player, kind }) => ({
        playerId: player.id,
        slug: player.slug,
        name: player.name,
        matchKind: kind,
        siteName: p.name !== player.name ? p.name : "",
        overallRank: p.rank,
        positionalRank: p.posRank,
        sitePosition: p.position,
        boardPosition: player.position ?? "",
        school: p.school,
        year: p.year,
        height: p.height,
        weight: p.weight,
        siteUrl: p.url ?? "",
        ...(p.grade ? { grade: p.grade } : {}),
        ...(p.analysis ? { analysis: p.analysis } : {}),
        ...(p.comp ? { comp: p.comp } : {}),
      }))
      .sort((a, b) => a.overallRank - b.overallRank),
    unmatched: unmatched
      .map(({ cand: { prospect: p }, reason }) => ({ rank: p.rank, name: p.name, school: p.school, position: p.position, reason }))
      .sort((a, b) => a.rank - b.rank),
  };
}

/** Load the class's board and the name corrections, match, and describe the result. */
export async function buildRankingPreview(
  db: SupabaseClient,
  list: { label: string; classYear: number; prospects: RankedProspect[]; problems: string[]; updated: string | null },
): Promise<RankingPreview> {
  const { label, classYear, prospects, problems, updated } = list;
  const players: BoardPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("id, slug, name, position, college")
      .eq("draft_year", classYear).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    players.push(...(data as BoardPlayer[]));
    if (!data || data.length < 1000) break;
  }
  const corrections = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("name_corrections").select("variant_name, canonical_slug").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const c of data ?? []) corrections.set(correctionKey(String(c.variant_name)), c.canonical_slug);
    if (!data || data.length < 1000) break;
  }

  const { items, unmatched } = matchRankedList(prospects, players, corrections, label);

  // Say when an unmatched name belongs to a player in another class.
  const others = new Map<string, number[]>();
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("name, draft_year").neq("draft_year", classYear).order("id").range(from, from + 999);
    if (error) break;
    for (const p of data ?? []) others.set(fold(p.name), [...(others.get(fold(p.name)) ?? []), p.draft_year]);
    if (!data || data.length < 1000) break;
  }

  return {
    draftYear: classYear,
    items,
    unmatched: unmatched.map((u) => ({ ...u, otherClass: (others.get(fold(u.name)) ?? []).join(", ") })),
    complete: problems.length === 0,
    summary: [
      `${label} ${classYear} rankings${updated ? ` (updated ${updated})` : ""}: ${prospects.length} players`,
      `${items.length} on your ${classYear} board`,
      `${unmatched.length} not matched`,
    ].join(" · "),
    problems,
    updated,
  };
}

// ─── Writing ───────────────────────────────────────────────────────────────

/** Write one batch of matched players under `source`. */
export async function importRankItems(
  db: SupabaseClient,
  source: string,
  items: RankImportItem[],
  draftYear: number,
  deps: ImportDeps,
): Promise<StepResult> {
  const errors: string[] = [];
  let written = 0;

  for (const it of items) {
    const writes = await Promise.all([
      db.from("rankings").upsert(
        { player_id: it.playerId, source, rank_value: it.overallRank, slug: it.slug }, { onConflict: "player_id,source" }),
      it.positionalRank != null
        ? db.from("positional_rankings").upsert(
          { player_id: it.playerId, source, rank_value: it.positionalRank, slug: it.slug }, { onConflict: "player_id,source" })
        : db.from("positional_rankings").delete().eq("player_id", it.playerId).eq("source", source),
      db.from("player_rankings").upsert(
        { player_id: it.playerId, source, overall_rank: it.overallRank, positional_rank: it.positionalRank },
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
 * After every batch is written: record the list's date for `source` in this
 * class (`updated`, or today in US Eastern when the site shows none) and, only
 * when the whole list loaded and every batch went through, remove `source`
 * ranks from class players the list no longer has (a new list replaces the old).
 */
export async function finishRankImport(
  db: SupabaseClient,
  source: string,
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
  updated: string | null,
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
      const { data: had, error: findErr } = await db.from("player_rankings").select("player_id").eq("source", source).in("player_id", ids);
      if (findErr) throw new Error(findErr.message);
      cleared += (had ?? []).length;
      for (const table of ["rankings", "positional_rankings", "player_rankings"]) {
        const { error } = await db.from(table).delete().eq("source", source).in("player_id", ids);
        if (error) throw new Error(error.message);
      }
    }
  }
  // Noon UTC so the date doesn't show as the day before in US time zones. With
  // no date from the site, use today in US Eastern so an evening import isn't
  // stamped tomorrow in UTC.
  const day = updated && /^\d{4}-\d{2}-\d{2}$/.test(updated)
    ? updated
    : new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { error } = await db.from("source_dates").upsert(
    { source, source_type: "ranking", date: `${day}T12:00:00.000Z`, draft_year: draftYear },
    { onConflict: "source,source_type,draft_year" });
  if (error) throw new Error(error.message);
  return { cleared };
}

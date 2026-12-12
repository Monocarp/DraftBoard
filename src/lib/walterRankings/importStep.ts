// Walter Football rankings import: match WF's Big Board and position pages to
// the board, then write them as the "Walter Football" ranking source.
//
// What lands where, per matched player:
//   rankings / player_rankings.overall_rank  ← Big Board rank (top 100 only)
//   positional_rankings / .positional_rank   ← rank on the WF page for his board
//                                              position (DE before 3-4 OLB for ED;
//                                              DT, NT, 3-4 DE for DT; ILB, OLB for LB)
//   bio_sources["Walter Football"]           ← height, weight, projected round
//   commentary (source "Walter Football")    ← "Big Board" and "Position Rankings"
//                                              sections; other sections are kept
// The bio write goes through the spreadsheet importer (deps.importBio) so the
// usual priority rules pick the value shown. No Next.js imports here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizePosition } from "../types";
import {
  FAMILY, baseName, lastName, matchCandidates, sameSchool, schoolKey,
  type BoardPlayer, type MatchKind,
} from "../boardMatch";
import type { WFBigBoard, WFPositionPage, WFRankedPlayer } from "./parse";

export type { BoardPlayer, MatchKind } from "../boardMatch";

export const SOURCE = "Walter Football";
/** Commentary sections this import owns. The scouting-report import keeps them. */
export const RANKING_SECTIONS = ["Big Board", "Position Rankings"] as const;
/** The report import's one-paragraph preview: an older copy of the position-page note. */
export const PREVIEW_SECTION = "Prospect Preview";
export const ITEMS_PER_STEP = 25;

/** WF page label → board position. WF's "OLB" page is the 4-3 (off-ball) linebacker. */
export const PAGE_POSITION: Record<string, string> = {
  QB: "QB", RB: "RB", FB: "RB", WR: "WR", TE: "TE",
  OT: "OT", G: "OG", C: "C",
  DE: "ED", "3-4 OLB": "ED",
  DT: "DT", NT: "DT", "3-4 DE": "DT",
  ILB: "LB", OLB: "LB",
  CB: "CB", S: "SAF", K: "K", P: "P",
};
/** When several of a player's pages map to his board position, the first listed wins. */
const PAGE_ORDER = ["QB", "RB", "FB", "WR", "TE", "OT", "G", "C", "DE", "3-4 OLB", "DT", "NT", "3-4 DE", "ILB", "OLB", "CB", "S", "K", "P"];

/** Board position for a code on the Big Board ("G", "DE", "S", "OLB"...). */
function codePosition(code: string): string {
  const first = code.split("/")[0].trim().toUpperCase();
  if (first === "3-4OLB" || first === "OLB") return "ED";
  if (first === "3-4DE" || first === "NT") return "DT";
  return normalizePosition(first) ?? first;
}

// ─── Combining pages into players ──────────────────────────────────────────

export interface WFPageRank { page: string; rank: number; boardPosition: string }

export interface WFPlayer {
  key: string;
  name: string;
  /** Every name WF uses for him ("Zeke Berry", "Ezekiel Berry"); the first is `name`. */
  aliases: string[];
  school: string;
  underclass: "" | "*" | "**";
  reportUrl: string;
  /** Board positions WF lists him at. */
  boardPositions: string[];
  pageRanks: WFPageRank[];
  boardRank: number | null;
  previousBoardRank: number | null;
  height: string;
  weight: string;
  forty: string;
  projectedRound: string;
  boardNotes: string;
  positionNotes: string;
}

function keyOf(p: WFRankedPlayer): string {
  return `${baseName(p.name)}|${schoolKey(p.school)}`;
}

export function combine(board: WFBigBoard | null, pages: WFPositionPage[]): WFPlayer[] {
  const byKey = new Map<string, WFPlayer>();
  const get = (p: WFRankedPlayer): WFPlayer => {
    const key = keyOf(p);
    let w = byKey.get(key);
    if (!w) {
      w = {
        key, name: p.name, aliases: [p.name], school: p.school, underclass: p.underclass, reportUrl: p.reportUrl,
        boardPositions: [], pageRanks: [], boardRank: null, previousBoardRank: null,
        height: "", weight: "", forty: "", projectedRound: "", boardNotes: "", positionNotes: "",
      };
      byKey.set(key, w);
    }
    if (!w.reportUrl && p.reportUrl) w.reportUrl = p.reportUrl;
    if (!w.underclass && p.underclass) w.underclass = p.underclass;
    return w;
  };

  const ordered = [...pages].sort((a, b) => PAGE_ORDER.indexOf(a.label) - PAGE_ORDER.indexOf(b.label));
  for (const page of ordered) {
    const boardPosition = PAGE_POSITION[page.label];
    if (!boardPosition) continue;
    for (const e of page.entries) {
      const w = get(e);
      w.pageRanks.push({ page: page.label, rank: e.rank, boardPosition });
      if (!w.boardPositions.includes(boardPosition)) w.boardPositions.push(boardPosition);
      // The first page (in PAGE_ORDER) supplies bio and notes; later pages repeat them.
      if (!w.height) w.height = e.height;
      if (!w.weight) w.weight = e.weight;
      if (!w.forty) w.forty = e.forty;
      if (!w.projectedRound) w.projectedRound = e.projectedRound;
      if (!w.positionNotes) w.positionNotes = e.notes;
    }
  }
  // A Big Board entry joins its position-page player by name and school; else
  // the one unranked page player with the same name (the Big Board can keep a
  // transfer's old school: Sam Leavitt, Arizona State / LSU); else the one at the
  // same school with the same last name and position ("Ezekiel Berry" / "Zeke
  // Berry", "A.J. Holmes" / "Anthony Holmes").
  const pagePlayers = [...byKey.values()];
  for (const e of board?.entries ?? []) {
    let w = byKey.get(keyOf(e));
    if (!w) {
      const same = pagePlayers.filter((p) => p.boardRank == null && baseName(p.name) === baseName(e.name));
      if (same.length === 1) w = same[0];
    }
    if (!w) {
      const fam = FAMILY[codePosition(e.position)] ?? [codePosition(e.position)];
      const near = pagePlayers.filter((p) => p.boardRank == null && lastName(p.name) === lastName(e.name)
        && sameSchool(p.school, e.school) && p.boardPositions.some((b) => fam.includes(b)));
      if (near.length === 1) w = near[0];
    }
    if (!w) w = get(e);
    if (!w.aliases.includes(e.name)) w.aliases.push(e.name);
    if (!w.reportUrl && e.reportUrl) w.reportUrl = e.reportUrl;
    w.boardRank = e.rank;
    w.previousBoardRank = e.previousRank;
    w.boardNotes = e.notes;
    const pos = codePosition(e.position);
    if (!w.boardPositions.includes(pos)) w.boardPositions.push(pos);
  }
  return [...byKey.values()];
}

// ─── Matching to the board ─────────────────────────────────────────────────

export interface WFUnmatched {
  name: string;
  school: string;
  positions: string;
  boardRank: number | null;
  projectedRound: string;
  reason: string;
}

export interface WFMatchResult {
  matched: { wf: WFPlayer; player: BoardPlayer; kind: MatchKind }[];
  unmatched: WFUnmatched[];
}

/** Match WF players to the board with the shared matcher (src/lib/boardMatch.ts). */
export function matchToBoard(
  players: WFPlayer[],
  board: BoardPlayer[],
  corrections: Map<string, string>,
): WFMatchResult {
  // Best-ranked players claim first, so a same-name late-rounder can't take a top prospect's row.
  const order = [...players].sort((a, b) =>
    (a.boardRank ?? 1000) - (b.boardRank ?? 1000) || Math.min(...a.pageRanks.map((r) => r.rank), 1000) - Math.min(...b.pageRanks.map((r) => r.rank), 1000));
  const { matched, unmatched } = matchCandidates(order, board, corrections, "WF");
  return {
    matched: matched.map(({ cand, player, kind }) => ({ wf: cand, player, kind })),
    unmatched: unmatched.map(({ cand: w, reason }) => ({
      name: w.name, school: w.school, positions: w.pageRanks.map((r) => `${r.page}${r.rank}`).join(", ") || w.boardPositions.join("/"),
      boardRank: w.boardRank, projectedRound: w.projectedRound, reason,
    })),
  };
}

// ─── What gets written ─────────────────────────────────────────────────────

export interface WFImportItem {
  playerId: string;
  slug: string;
  /** The board player's name (for messages). */
  name: string;
  matchKind: MatchKind;
  /** WF's name when it differs from the board's. */
  wfName: string;
  overallRank: number | null;
  positionalRank: number | null;
  /** The WF page the positional rank comes from ("DE"), or "" when none fits. */
  positionalPage: string;
  /** WF's pages, e.g. "DE4, 3-4 OLB2", for display. */
  pages: string;
  height: string;
  weight: string;
  projectedRound: string;
  boardNotes: string;
  positionNotes: string;
}

export function toItems(matched: WFMatchResult["matched"]): WFImportItem[] {
  return matched.map(({ wf, player, kind }) => {
    const pos = normalizePosition(player.position);
    const fit = wf.pageRanks
      .filter((r) => r.boardPosition === pos)
      .sort((a, b) => PAGE_ORDER.indexOf(a.page) - PAGE_ORDER.indexOf(b.page))[0];
    return {
      playerId: player.id,
      slug: player.slug,
      name: player.name,
      matchKind: kind,
      wfName: wf.name !== player.name ? wf.name : "",
      overallRank: wf.boardRank,
      positionalRank: fit?.rank ?? null,
      positionalPage: fit?.page ?? "",
      pages: wf.pageRanks.map((r) => `${r.page}${r.rank}`).join(", "),
      height: wf.height,
      weight: wf.weight,
      projectedRound: wf.projectedRound,
      boardNotes: wf.boardNotes,
      positionNotes: wf.positionNotes,
    };
  });
}

export interface ImportDeps {
  /** importData("bio_data", rows, mapping with player_id, "Walter Football", priority, draftYear) */
  importBio(rows: Record<string, string>[], draftYear: number): Promise<{ errors: string[] }>;
}

export interface StepResult { written: number; errors: string[] }

/** Write one batch of matched players. */
export async function importItems(db: SupabaseClient, items: WFImportItem[], draftYear: number, deps: ImportDeps): Promise<StepResult> {
  const errors: string[] = [];
  let written = 0;
  const fail = (it: WFImportItem, what: string, e: { message: string } | null) => {
    if (e) errors.push(`${it.name}: ${what}: ${e.message}`);
    return !!e;
  };

  for (const it of items) {
    let bad = false;
    // Overall rank: the Big Board's top 100. Off it → no WF overall rank.
    if (it.overallRank != null) {
      const { error } = await db.from("rankings").upsert(
        { player_id: it.playerId, source: SOURCE, rank_value: it.overallRank, slug: it.slug }, { onConflict: "player_id,source" });
      bad = fail(it, "rank", error) || bad;
    } else {
      const { error } = await db.from("rankings").delete().eq("player_id", it.playerId).eq("source", SOURCE);
      bad = fail(it, "clearing rank", error) || bad;
    }
    if (it.positionalRank != null) {
      const { error } = await db.from("positional_rankings").upsert(
        { player_id: it.playerId, source: SOURCE, rank_value: it.positionalRank, slug: it.slug }, { onConflict: "player_id,source" });
      bad = fail(it, "position rank", error) || bad;
    } else {
      const { error } = await db.from("positional_rankings").delete().eq("player_id", it.playerId).eq("source", SOURCE);
      bad = fail(it, "clearing position rank", error) || bad;
    }
    if (it.overallRank != null || it.positionalRank != null) {
      const { error } = await db.from("player_rankings").upsert(
        { player_id: it.playerId, source: SOURCE, overall_rank: it.overallRank, positional_rank: it.positionalRank },
        { onConflict: "player_id,source" });
      bad = fail(it, "profile ranks", error) || bad;
    } else {
      const { error } = await db.from("player_rankings").delete().eq("player_id", it.playerId).eq("source", SOURCE);
      bad = fail(it, "clearing profile ranks", error) || bad;
    }

    bad = (await writeNotes(db, it).catch((e: Error) => { errors.push(`${it.name}: notes: ${e.message}`); return true; })) || bad;
    if (!bad) written++;
  }

  const bioRows = items
    .filter((it) => it.height || it.weight || it.projectedRound)
    .map((it) => ({ player_name: it.name, player_id: it.playerId, height: it.height, weight: it.weight, projected_round: it.projectedRound }));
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
 * Put the Big Board and position-page notes into the player's Walter Football
 * commentary, keeping the scouting report's sections. A "Prospect Preview" is
 * an older copy of the position-page note, so it goes once that note is in.
 */
async function writeNotes(db: SupabaseClient, it: WFImportItem): Promise<boolean> {
  const fresh: { title: string; text: string }[] = [];
  if (it.boardNotes) fresh.push({ title: "Big Board", text: it.boardNotes });
  // The Big Board repeats the position-page note for some players; keep one copy.
  if (it.positionNotes && it.positionNotes !== it.boardNotes) fresh.push({ title: "Position Rankings", text: it.positionNotes });

  const { data: rows, error } = await db.from("commentary").select("id, sections").eq("player_id", it.playerId).eq("source", SOURCE);
  if (error) throw new Error(error.message);
  const existing = (rows ?? []) as { id: string; sections: { title: string; text: string }[] | null }[];
  const kept = existing.flatMap((r) => r.sections ?? []).filter((s) =>
    !(RANKING_SECTIONS as readonly string[]).includes(s.title) && !(s.title === PREVIEW_SECTION && it.positionNotes));
  const sections = [...kept, ...fresh];

  if (!existing.length && !sections.length) return false;
  if (existing.length) {
    const { error: delErr } = await db.from("commentary").delete().eq("player_id", it.playerId).eq("source", SOURCE);
    if (delErr) throw new Error(delErr.message);
  }
  if (sections.length) {
    const { error: insErr } = await db.from("commentary").insert({ player_id: it.playerId, source: SOURCE, sections });
    if (insErr) throw new Error(insErr.message);
  }
  return false;
}

/**
 * After every batch is written: record the Big Board's date, and — only when
 * every page loaded — remove WF ranks from class players WF no longer lists, the
 * way a new PFF board replaces the old one.
 */
export async function finishImport(
  db: SupabaseClient,
  draftYear: number,
  importedIds: string[],
  boardDate: string,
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
  const { error } = await db.from("source_dates").upsert(
    // Noon UTC, so "2026-12-08" doesn't show as Dec 7 in US time zones.
    { source: SOURCE, source_type: "ranking", date: boardDate ? `${boardDate}T12:00:00.000Z` : new Date().toISOString(), draft_year: draftYear },
    { onConflict: "source,source_type,draft_year" });
  if (error) throw new Error(error.message);
  return { cleared };
}

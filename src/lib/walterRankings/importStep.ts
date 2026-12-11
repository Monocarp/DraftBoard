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
import { decodeEntities, type WFBigBoard, type WFPositionPage, type WFRankedPlayer } from "./parse";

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

/** Board positions a player at one position could plausibly be listed under elsewhere. */
const FAMILY: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"],
  OT: ["OT", "OG"], OG: ["OG", "OT", "C"], C: ["C", "OG"],
  ED: ["ED", "DT", "LB"], DT: ["DT", "ED"], LB: ["LB", "ED", "SAF"],
  CB: ["CB", "SAF"], SAF: ["SAF", "CB", "LB"], K: ["K", "P"], P: ["P", "K"],
};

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

const fold = (s: string) => decodeEntities(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const compact = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b\.?/g;
const baseName = (s: string) => compact(fold(s).replace(/\./g, "").replace(SUFFIX, " "));
const schoolKey = (s: string) => compact(s.replace(/\(.*?\)/g, ""));
const nameWords = (s: string) => fold(s).replace(/\./g, "").replace(SUFFIX, " ").replace(/[^a-z0-9' -]/g, " ").trim().split(/\s+/).filter(Boolean);
const lastName = (s: string) => compact(nameWords(s).slice(-1)[0] ?? "");
const firstName = (s: string) => compact(nameWords(s)[0] ?? "");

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

export interface BoardPlayer { id: string; slug: string; name: string; position: string | null; college: string | null }

export type MatchKind = "correction" | "exact" | "suffix" | "nickname" | "fuzzy";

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

function sameSchool(a: string | null, b: string): boolean {
  if (!a || !b) return false;
  const x = fold(a.replace(/\(.*?\)/g, "")).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const y = fold(b.replace(/\(.*?\)/g, "")).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!x.length || !y.length) return false;
  if (x.join("") === y.join("")) return true;
  return x.length === y.length && x.every((w, i) => w.startsWith(y[i]) || y[i].startsWith(w));
}

function positionFits(p: BoardPlayer, w: WFPlayer): boolean {
  const pos = normalizePosition(p.position);
  if (!pos) return true;
  const fam = FAMILY[pos] ?? [pos];
  return w.boardPositions.some((b) => fam.includes(b));
}

function exactPosition(p: BoardPlayer, w: WFPlayer): boolean {
  const pos = normalizePosition(p.position);
  return !!pos && w.boardPositions.includes(pos);
}

function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  const l1 = s1.length, l2 = s2.length;
  if (!l1 || !l2) return 0;
  const dist = Math.max(Math.floor(Math.max(l1, l2) / 2) - 1, 0);
  const m1 = new Array(l1).fill(false), m2 = new Array(l2).fill(false);
  let matches = 0;
  for (let i = 0; i < l1; i++) {
    for (let j = Math.max(0, i - dist); j < Math.min(i + dist + 1, l2); j++) {
      if (m2[j] || s1[i] !== s2[j]) continue;
      m1[i] = m2[j] = true; matches++; break;
    }
  }
  if (!matches) return 0;
  let k = 0, t = 0;
  for (let i = 0; i < l1; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) t++;
    k++;
  }
  const jaro = (matches / l1 + matches / l2 + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, l1, l2) && s1[i] === s2[i]; i++) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Match WF players to the board:
 *   1. name_corrections (variant → slug in this class)
 *   2. exact name, then name without suffix — a lone candidate must share the
 *      position family or the school; several are told apart by position, then school
 *   3. similar name (Jaro-Winkler ≥ 0.92) with the school and position family
 *      agreeing and no close second ("Amare Farrell" → Amare Ferrell)
 * Nothing is queued to pending players: WF lists 300+ prospects a class and
 * many are late-rounders who aren't on the board.
 */
export function matchToBoard(
  players: WFPlayer[],
  board: BoardPlayer[],
  corrections: Map<string, string>,
): WFMatchResult {
  const bySlug = new Map(board.map((p) => [p.slug, p]));
  const byExact = new Map<string, BoardPlayer[]>();
  const byBase = new Map<string, BoardPlayer[]>();
  for (const p of board) {
    byExact.set(compact(p.name), [...(byExact.get(compact(p.name)) ?? []), p]);
    byBase.set(baseName(p.name), [...(byBase.get(baseName(p.name)) ?? []), p]);
  }

  const claimed = new Map<string, { wf: WFPlayer; player: BoardPlayer; kind: MatchKind }>();
  const unmatched: WFUnmatched[] = [];
  const miss = (w: WFPlayer, reason: string) => unmatched.push({
    name: w.name, school: w.school, positions: w.pageRanks.map((r) => `${r.page}${r.rank}`).join(", ") || w.boardPositions.join("/"),
    boardRank: w.boardRank, projectedRound: w.projectedRound, reason,
  });

  // Best-ranked players claim first, so a same-name late-rounder can't take a top prospect's row.
  const order = [...players].sort((a, b) =>
    (a.boardRank ?? 1000) - (b.boardRank ?? 1000) || Math.min(...a.pageRanks.map((r) => r.rank), 1000) - Math.min(...b.pageRanks.map((r) => r.rank), 1000));

  for (const w of order) {
    let found: { player: BoardPlayer; kind: MatchKind } | null = null;
    let decided = false;
    let reason = "Not on your board.";
    const fits = (c: BoardPlayer) => positionFits(c, w) || sameSchool(c.college, w.school);

    // Corrections are global, so the player must still look right.
    for (const n of w.aliases) {
      const slug = corrections.get(n.replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase());
      const c = slug ? bySlug.get(slug) : undefined;
      if (c && fits(c)) { found = { player: c, kind: "correction" }; break; }
    }

    // Same name: a lone candidate must share the position family or the school;
    // several are told apart by position, then school. Either way the search stops.
    const pick = (cands: BoardPlayer[] | undefined, kind: MatchKind): boolean => {
      if (!cands?.length) return false;
      decided = true;
      if (cands.length === 1) {
        const c = cands[0];
        if (fits(c)) found = { player: c, kind };
        else reason = `Same name as ${c.name} (${c.position ?? "?"}, ${c.college ?? "?"}) on your board, but a different position and school.`;
        return true;
      }
      let pool = cands.filter((c) => exactPosition(c, w));
      if (pool.length !== 1) pool = (pool.length ? pool : cands.filter((c) => positionFits(c, w))).filter((c) => sameSchool(c.college, w.school));
      if (pool.length === 1) found = { player: pool[0], kind };
      else reason = `Several players on your board are named ${w.name}; couldn't tell which.`;
      return true;
    };
    if (!found) w.aliases.some((n) => pick(byExact.get(compact(n)), "exact"));
    if (!found && !decided) w.aliases.some((n) => pick(byBase.get(baseName(n)), "suffix"));

    // Nickname: same last name and school, position family agrees, and one first
    // name starts the other (Greg / Gregory, Josh / Joshua).
    if (!found && !decided) {
      const near = board.filter((p) => positionFits(p, w) && sameSchool(p.college, w.school) && w.aliases.some((n) => {
        if (lastName(n) !== lastName(p.name)) return false;
        const a = firstName(n), b = firstName(p.name);
        return a.length >= 3 && b.length >= 3 && a !== b && (a.startsWith(b) || b.startsWith(a));
      }));
      if (near.length === 1) found = { player: near[0], kind: "nickname" };
    }

    // Similar name, with school and position family agreeing and no close second.
    if (!found && !decided) {
      let best: { p: BoardPlayer; sim: number } | null = null, second = 0;
      for (const p of board) {
        if (!positionFits(p, w) || !sameSchool(p.college, w.school)) continue;
        const sim = Math.max(...w.aliases.map((n) => jaroWinkler(baseName(n), baseName(p.name))));
        if (!best || sim > best.sim) { second = best?.sim ?? second; best = { p, sim }; }
        else if (sim > second) second = sim;
      }
      if (best && best.sim >= 0.92 && best.sim - second >= 0.03) found = { player: best.p, kind: "fuzzy" };
    }

    const hit = found as { player: BoardPlayer; kind: MatchKind } | null;
    if (!hit) { miss(w, reason); continue; }
    const prior = claimed.get(hit.player.id);
    if (prior) { miss(w, `${hit.player.name} on your board is already matched to WF's ${prior.wf.name} (${prior.wf.school}).`); continue; }
    claimed.set(hit.player.id, { wf: w, player: hit.player, kind: hit.kind });
  }
  return { matched: [...claimed.values()], unmatched };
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

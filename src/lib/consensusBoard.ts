// "Rebuild from consensus": build a class's consensus big board from the
// consensus rankings (the Rankings page's formula, src/lib/consensus.ts), and
// replace the board with it. No Next.js imports here; the admin check and page
// revalidation are in src/app/admin/boards/consensusActions.ts.
//
// board_entries has no draft_year column: a class's board is the rows whose
// player is in that class, so replacing one class's board leaves the others alone.
//
// Replacing the board also saves how it was built (number of players, sources,
// minimum sources) per class in site_settings, so the rebuild panel starts from
// it next time and the public Big Board describes its sources and rank ranges
// from the same list.

import type { SupabaseClient } from "@supabase/supabase-js";
import { consensusScore, rankListSizes, HIDDEN_SOURCES, DEFAULT_CONSENSUS_SOURCES } from "./consensus";
import { SOURCE_WEIGHTS } from "./types";

export const CONSENSUS_BOARD = "consensus";
export const MAX_BOARD_SIZE = 500;

/** site_settings key: { "<year>": BigBoardBuild }. */
export const BIG_BOARD_BUILD_KEY = "big_board_build";

/** How a class's consensus board was last built from the consensus rankings. */
export interface BigBoardBuild {
  /** Players put on the board. */
  count: number;
  /** The sources the consensus was taken from, best-weighted first. */
  sources: string[];
  /** Players needed at least this many of those sources to qualify. */
  minSources: number;
  /** When the board was replaced (ISO). */
  builtAt: string;
}

/**
 * The Rankings page's default sources in its order (PFF, ESPN, … CBS, Walter
 * Football), then the rest best-weighted first, then by name. The rebuild panel
 * lists sources this way and the Big Board names them this way.
 */
export function orderSources(sources: Iterable<string>): string[] {
  const defaults: readonly string[] = DEFAULT_CONSENSUS_SOURCES;
  const place = (s: string) => (defaults.includes(s) ? defaults.indexOf(s) : defaults.length);
  return [...new Set(sources)].sort((a, b) =>
    place(a) - place(b) || (SOURCE_WEIGHTS[b] ?? 0.5) - (SOURCE_WEIGHTS[a] ?? 0.5) || a.localeCompare(b));
}

/** One class's saved build out of the site_settings value, or null when there's none (or it's malformed). */
export function readBigBoardBuild(value: unknown, year: number): BigBoardBuild | null {
  const b = (value as Record<string, unknown> | null)?.[String(year)] as Record<string, unknown> | undefined;
  if (!b || typeof b !== "object") return null;
  const sources = Array.isArray(b.sources) ? b.sources.filter((x): x is string => typeof x === "string" && x.length > 0) : [];
  const count = Number(b.count);
  if (!sources.length || !Number.isInteger(count) || count < 1) return null;
  const minSources = Number(b.minSources);
  return {
    count,
    sources: orderSources(sources),
    minSources: Number.isInteger(minSources) && minSources >= 1 ? minSources : 1,
    builtAt: typeof b.builtAt === "string" ? b.builtAt : "",
  };
}

/** Save how a class's board was built, keeping other classes' entries. */
export async function saveBigBoardBuild(
  db: SupabaseClient,
  draftYear: number,
  build: Omit<BigBoardBuild, "builtAt">,
): Promise<BigBoardBuild> {
  const sources = orderSources(build.sources.filter((s) => typeof s === "string" && s.length > 0 && s.length <= 40)).slice(0, 30);
  if (!sources.length) throw new Error("No sources to save.");
  const saved: BigBoardBuild = {
    count: Math.max(1, Math.min(MAX_BOARD_SIZE, Math.floor(build.count))),
    sources,
    minSources: Math.max(1, Math.min(10, Math.floor(build.minSources) || 1)),
    builtAt: new Date().toISOString(),
  };
  const { data, error } = await db.from("site_settings").select("value").eq("key", BIG_BOARD_BUILD_KEY).maybeSingle();
  if (error) throw new Error(error.message);
  const value = { ...((data?.value as Record<string, unknown> | null) ?? {}), [String(draftYear)]: saved };
  const { error: upErr } = await db.from("site_settings")
    .upsert({ key: BIG_BOARD_BUILD_KEY, value, updated_at: saved.builtAt });
  if (upErr) throw new Error(upErr.message);
  return saved;
}

export interface ConsensusPick {
  playerId: string;
  slug: string;
  name: string;
  position: string | null;
  college: string | null;
  /** 0–1, as the Rankings page computes it. */
  score: number;
  /** How many of the selected sources rank the player. */
  sourceCount: number;
  /** Already on the class's consensus board. */
  onBoard: boolean;
}

export interface ConsensusSource {
  source: string;
  /** Players in the class this source ranks. */
  players: number;
  weight: number;
  selected: boolean;
}

export interface ConsensusBoardPreview {
  draftYear: number;
  count: number;
  minSources: number;
  sources: ConsensusSource[];
  picks: ConsensusPick[];
  /** Players with a consensus score from the selected sources (and enough of them). */
  eligible: number;
  /** Entries on the board now. */
  current: number;
  /** Players on the board now who aren't in the picks. */
  leaving: string[];
}

export interface RebuiltEntry {
  id: string;
  rank: number;
  playerName: string;
  position: string | null;
  college: string | null;
  slug: string;
}

interface ClassPlayer {
  id: string;
  slug: string;
  name: string;
  position: string | null;
  college: string | null;
  source_rankings: Record<string, number | null>;
}

const PAGE = 1000;
const CHUNK = 100;

/** Every ranked player in the class with their ranks by source (hidden sources left out). */
async function loadClassRankings(db: SupabaseClient, draftYear: number): Promise<ClassPlayer[]> {
  const byId = new Map<string, ClassPlayer>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await db
      .from("rankings")
      .select("id, source, rank_value, players!inner(id, slug, name, position, college, draft_year)")
      .eq("players.draft_year", draftYear)
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Couldn't load rankings: ${error.message}`);
    for (const r of data ?? []) {
      if (HIDDEN_SOURCES.has(r.source as string)) continue;
      const p = r.players as unknown as { id: string; slug: string; name: string; position: string | null; college: string | null };
      let entry = byId.get(p.id);
      if (!entry) {
        entry = { id: p.id, slug: p.slug, name: p.name, position: p.position, college: p.college, source_rankings: {} };
        byId.set(p.id, entry);
      }
      entry.source_rankings[r.source as string] = r.rank_value as number | null;
    }
    if (!data || data.length < PAGE) break;
  }
  return [...byId.values()];
}

/** The class's consensus board entries with their player, in rank order. */
async function loadBoard(db: SupabaseClient, draftYear: number) {
  const { data, error } = await db
    .from("board_entries")
    .select("id, player_id, board_type, rank, grades, ranks, summary, players!inner(slug, name, position, college, draft_year)")
    .eq("board_type", CONSENSUS_BOARD)
    .eq("players.draft_year", draftYear)
    .order("rank");
  if (error) throw new Error(`Couldn't load the board: ${error.message}`);
  return (data ?? []).map((r) => {
    const p = r.players as unknown as { slug: string; name: string; position: string | null; college: string | null };
    return {
      row: { id: r.id as string, player_id: r.player_id as string, board_type: r.board_type as string, rank: r.rank as number, grades: r.grades, ranks: r.ranks, summary: r.summary },
      entry: { id: r.id as string, rank: r.rank as number, playerName: p.name, position: p.position, college: p.college, slug: p.slug } as RebuiltEntry,
    };
  });
}

/**
 * The top `count` players by consensus. `sources` null means the Rankings page's
 * default selection; `minSources` drops players fewer selected sources rank.
 */
export async function buildConsensusPreview(
  db: SupabaseClient,
  opts: { draftYear: number; count: number; sources: string[] | null; minSources: number },
): Promise<ConsensusBoardPreview> {
  const count = Math.max(1, Math.min(MAX_BOARD_SIZE, Math.floor(opts.count) || 150));
  const minSources = Math.max(1, Math.min(10, Math.floor(opts.minSources) || 1));
  const [players, board] = await Promise.all([loadClassRankings(db, opts.draftYear), loadBoard(db, opts.draftYear)]);

  const listSizes = rankListSizes(players);
  const present = orderSources(Object.keys(listSizes));
  const wanted = opts.sources ?? [...DEFAULT_CONSENSUS_SOURCES];
  const selected = new Set(wanted.filter((s) => present.includes(s)));

  const onBoard = new Set(board.map((b) => b.row.player_id));
  const scored = players
    .map((p) => ({ p, ...consensusScore(p.source_rankings, listSizes, selected) }))
    .filter((x) => x.score >= 0 && x.sourceCount >= minSources)
    // Ties: more sources first, then by name, so the order doesn't depend on load order.
    .sort((a, b) => b.score - a.score || b.sourceCount - a.sourceCount || a.p.name.localeCompare(b.p.name));
  const picks: ConsensusPick[] = scored.slice(0, count).map((x) => ({
    playerId: x.p.id, slug: x.p.slug, name: x.p.name, position: x.p.position, college: x.p.college,
    score: x.score, sourceCount: x.sourceCount, onBoard: onBoard.has(x.p.id),
  }));
  const picked = new Set(picks.map((p) => p.playerId));

  return {
    draftYear: opts.draftYear,
    count,
    minSources,
    sources: present.map((s) => ({ source: s, players: listSizes[s], weight: SOURCE_WEIGHTS[s] ?? 0.5, selected: selected.has(s) })),
    picks,
    eligible: scored.length,
    current: board.length,
    leaving: board.filter((b) => !picked.has(b.row.player_id)).map((b) => b.entry.playerName),
  };
}

/**
 * Replace the class's consensus board with these players, ranked in this order.
 * The old entries are put back if the new ones can't be written.
 */
export async function replaceConsensusBoard(
  db: SupabaseClient,
  draftYear: number,
  playerIds: string[],
): Promise<{ entries: RebuiltEntry[]; removed: number }> {
  if (!Array.isArray(playerIds) || !playerIds.length) throw new Error("No players to put on the board.");
  if (playerIds.length > MAX_BOARD_SIZE) throw new Error(`At most ${MAX_BOARD_SIZE} players.`);
  if (new Set(playerIds).size !== playerIds.length) throw new Error("A player is listed twice.");

  // Every player must be in this class.
  for (let i = 0; i < playerIds.length; i += CHUNK) {
    const chunk = playerIds.slice(i, i + CHUNK);
    const { data, error } = await db.from("players").select("id").in("id", chunk).eq("draft_year", draftYear);
    if (error) throw new Error(`Couldn't check the players: ${error.message}`);
    if ((data ?? []).length !== chunk.length) throw new Error(`Some players aren't in the ${draftYear} class. Preview again.`);
  }

  const old = (await loadBoard(db, draftYear)).map((b) => b.row);
  for (let i = 0; i < old.length; i += CHUNK) {
    const { error } = await db.from("board_entries").delete().in("id", old.slice(i, i + CHUNK).map((r) => r.id));
    if (error) throw new Error(`Couldn't clear the old board: ${error.message}`);
  }

  const rows = playerIds.map((player_id, i) => ({
    player_id, board_type: CONSENSUS_BOARD, rank: i + 1, grades: {}, ranks: {}, summary: null,
  }));
  const { error: insertError } = await db.from("board_entries").insert(rows);
  if (insertError) {
    const { error: restoreError } = old.length ? await db.from("board_entries").insert(old) : { error: null };
    throw new Error(
      `Couldn't write the new board: ${insertError.message}. `
      + (restoreError ? `Restoring the old board also failed: ${restoreError.message}` : "The old board was put back."),
    );
  }

  return { entries: (await loadBoard(db, draftYear)).map((b) => b.entry), removed: old.length };
}

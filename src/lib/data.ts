import "server-only";
import { supabase } from "./supabase";
import { createSupabaseServer } from "./supabase-server";
import { getActiveDraftYear } from "./draft-year";

// Re-export types so server pages can import everything from @/lib/data
export type {
  BoardPlayer, BigBoard, PlayerIndex, Ranking, Commentary, PlayerProfile,
  MockPick, RankingEntry, ADPEntry, PositionBoardPlayer,
} from "./types";

import type {
  BigBoard, BoardPlayer, ExpandedBoardPlayer, PlayerIndex, PlayerProfile,
  MockPick, RankingEntry, ADPEntry, PositionBoardPlayer,
  Ranking, Commentary,
} from "./types";
import { SOURCE_WEIGHTS, RANKING_SOURCES } from "./types";

// ─── Source Filtering ────────────────────────────────────────────────────────

// Sources excluded from public display (legacy migration artifacts); shared with
// the consensus formula.
import { HIDDEN_SOURCES, DEFAULT_CONSENSUS_SOURCES } from "./consensus";
import { getBigBoardBuild } from "./site-settings";
import { playerAge } from "./age";

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Supabase caps `.select()` at 1 000 rows by default.
 *  This helper fetches ALL rows in pages of 1 000. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll<T>(
  table: string,
  select: string = "*",
  filter?: (q: any) => any,
): Promise<T[]> {
  const PAGE = 1000;
  let all: T[] = [];
  let from = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    let q: any = supabase.from(table).select(select).range(from, from + PAGE - 1);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`Supabase error (${table}): ${error.message}`);
    if (!data || data.length === 0) break;
    all = all.concat(data as T[]);
    if (data.length < PAGE) break;
    from += PAGE;
  }
  return all;
}

// ─── Big Board ──────────────────────────────────────────────────────────────

export async function getBigBoard(): Promise<BigBoard> {
  const year = await getActiveDraftYear();
  const rows = await fetchAll<{
    board_type: string;
    rank: number;
    grades: Record<string, string | number>;
    ranks: Record<string, string | number>;
    summary: string | null;
    players: { slug: string; name: string; position: string | null; college: string | null };
  }>("board_entries", "board_type, rank, grades, ranks, summary, players!inner(slug, name, position, college)", (q) => q.eq("players.draft_year", year));

  const consensus: BoardPlayer[] = [];
  const bengals: BoardPlayer[] = [];
  const expanded: ExpandedBoardPlayer[] = [];

  for (const r of rows) {
    const p = r.players as unknown as { slug: string; name: string; position: string | null; college: string | null };
    const base: BoardPlayer = {
      rank: r.rank,
      player: p.name,
      position: p.position ?? "",
      school: p.college ?? "",
      slug: p.slug,
    };
    if (r.board_type === "consensus") consensus.push(base);
    else if (r.board_type === "bengals") bengals.push(base);
    else if (r.board_type === "expanded") {
      expanded.push({ ...base, grades: r.grades ?? {}, ranks: r.ranks ?? {}, summary: r.summary ?? null });
    }
  }

  consensus.sort((a, b) => a.rank - b.rank);
  bengals.sort((a, b) => a.rank - b.rank);
  expanded.sort((a, b) => a.rank - b.rank);

  return { consensus, bengals, expanded };
}

// ─── Enriched Big Board (adds year + age) ───────────────────────────────────

export async function getEnrichedBigBoard(): Promise<BigBoard> {
  const board = await getBigBoard();

  // Gather all slugs we need ages/years for
  const allSlugs = new Set<string>();
  [...board.consensus, ...board.bengals, ...board.expanded].forEach((p) => allSlugs.add(p.slug));

  // The old ages table (a spreadsheet import), used only when a player has
  // neither a birth date nor a stored age (use fetchAll to avoid 1000-row limit)
  const ageRows = await fetchAll<{
    player_id: string; age_final: string | null;
    players: { slug: string } | null;
  }>("ages", "player_id, age_final, players(slug)");
  const legacyAges = new Map<string, string | null>();
  for (const a of ageRows) if (a.players) legacyAges.set(a.players.slug, a.age_final);

  // Year, birth date, stored age, size and projection from the players themselves
  const { data: playerRows, error: playerError } = await supabase
    .from("players")
    .select("id, slug, year, dob, age, draft_year, height, weight, projected_round")
    .in("slug", [...allSlugs])
    .limit(1000);
  if (playerError) console.error("Failed to fetch player details:", playerError.message);
  const playerMap = new Map((playerRows ?? []).map((p) => [p.slug as string, p]));

  // Each player's best and worst rank among the sources the board was built
  // from (Admin › Boards › Rebuild saves them; until then the Rankings page's
  // defaults), to show how much the boards agree.
  const build = await getBigBoardBuild(await getActiveDraftYear());
  const boardSources: string[] = build?.sources.length ? build.sources : [...DEFAULT_CONSENSUS_SOURCES];
  const consensusSources = new Set<string>(boardSources);
  const ranksById = new Map<string, number[]>();
  const sourcesSeen = new Set<string>();
  const ids = (playerRows ?? []).map((p) => p.id as string);
  // Players per query so (players × sources) stays under the 1,000-row cap.
  const perQuery = Math.max(1, Math.min(100, Math.floor(1000 / Math.max(1, consensusSources.size))));
  for (let i = 0; i < ids.length; i += perQuery) {
    const { data, error } = await supabase
      .from("player_rankings")
      .select("player_id, source, overall_rank")
      .in("player_id", ids.slice(i, i + perQuery))
      .in("source", [...consensusSources])
      .limit(1000);
    if (error) { console.error("Failed to fetch board ranks:", error.message); break; }
    for (const r of data ?? []) {
      const rank = typeof r.overall_rank === "number" ? r.overall_rank : parseInt(String(r.overall_rank), 10);
      if (!Number.isFinite(rank) || rank < 1) continue;
      sourcesSeen.add(r.source as string);
      const list = ranksById.get(r.player_id as string) ?? [];
      list.push(rank);
      ranksById.set(r.player_id as string, list);
    }
  }

  const enrich = <T extends { slug: string }>(players: T[]) =>
    players.map((p) => {
      const pl = playerMap.get(p.slug);
      const ranks = pl ? ranksById.get(pl.id as string) : undefined;
      return {
        ...p,
        year: pl?.year ?? null,
        age: playerAge(pl ?? {}, pl?.draft_year ?? null, { legacy: legacyAges.get(p.slug) }),
        height: pl?.height ?? null,
        weight: pl?.weight ?? null,
        projected: pl?.projected_round ?? null,
        rankRange: ranks?.length ? { best: Math.min(...ranks), worst: Math.max(...ranks), count: ranks.length } : null,
      };
    });

  return {
    consensus: enrich(board.consensus),
    bengals: enrich(board.bengals),
    expanded: enrich(board.expanded),
    sources: boardSources.filter((s) => sourcesSeen.has(s)),
  };
}

// ─── Players Index ──────────────────────────────────────────────────────────

export async function getPlayers(): Promise<PlayerIndex[]> {
  const year = await getActiveDraftYear();
  // Only return players that have profiles (non-empty overview)
  const rows = await fetchAll<{
    name: string; slug: string; position: string | null; college: string | null;
    height: string | null; weight: string | null; age: number | null; dob: string | null;
    year: string | null; projected_round: string | null; games: number | null;
  }>(
    "players",
    "name, slug, position, college, height, weight, age, dob, year, projected_round, games",
    (q) => q.not("overview", "eq", "{}").eq("draft_year", year),
  );

  return rows.map((r) => ({
    name: r.name,
    slug: r.slug,
    position: r.position,
    college: r.college,
    height: r.height,
    weight: r.weight,
    age: playerAge(r, year),
    year: r.year,
    projected_round: r.projected_round,
    games: r.games,
  }));
}

// ─── Player Profile ─────────────────────────────────────────────────────────

export async function getPlayerProfile(slug: string): Promise<PlayerProfile | null> {
  // Core player data
  const { data: player } = await supabase
    .from("players")
    .select("*")
    .eq("slug", slug)
    .single();

  if (!player) return null;

  const pid = player.id as string;

  // Fetch related data in parallel
  const results = await Promise.all([
    supabase.from("player_rankings").select("source, overall_rank, positional_rank").eq("player_id", pid),
    supabase.from("player_comps").select("source, comp").eq("player_id", pid),
    supabase.from("projected_rounds").select("source, round").eq("player_id", pid),
    supabase.from("commentary").select("source, sections").eq("player_id", pid),
    supabase.from("media_links").select("description, source, url").eq("player_id", pid),
    supabase.from("injury_history").select("detail, recovery_time, year").eq("player_id", pid),
    supabase.from("adp_entries").select("source, adp_value").eq("player_id", pid),
  ]);

  // Log any Supabase errors (data falls back to [] via ?? below)
  const queryNames = ["player_rankings", "player_comps", "projected_rounds", "commentary", "media_links", "injury_history", "adp_entries"];
  results.forEach((r, i) => { if (r.error) console.error(`getPlayerProfile(${slug}) ${queryNames[i]}:`, r.error.message); });

  const [{ data: rankings }, { data: comps }, { data: projRounds }, { data: commentaryRows }, { data: mediaLinks }, { data: injuries }, { data: adpEntries }] = results;

  // Build adp_by_source map (exclude hidden sources)
  const adp_by_source: Record<string, number | null> = {};
  for (const a of adpEntries ?? []) {
    if (!HIDDEN_SOURCES.has(a.source)) adp_by_source[a.source] = a.adp_value;
  }

  // Build projected_round_by_source map (exclude hidden sources)
  const projected_round_by_source: Record<string, string | null> = {};
  for (const pr of projRounds ?? []) {
    if (!HIDDEN_SOURCES.has(pr.source)) projected_round_by_source[pr.source] = pr.round;
  }

  // Build player_comps map (exclude hidden sources)
  const player_comps: Record<string, string> = {};
  for (const c of comps ?? []) {
    if (!HIDDEN_SOURCES.has(c.source)) player_comps[c.source] = c.comp;
  }

  const profile: PlayerProfile = {
    name: player.name,
    slug: player.slug,
    position: player.position,
    college: player.college,
    height: player.height,
    weight: player.weight,
    age: playerAge(player, player.draft_year),
    dob: player.dob,
    year: player.year,
    projected_round: player.projected_round,
    games: player.games,
    snaps: player.snaps,
    overview: player.overview ?? {},
    site_ratings: player.site_ratings ?? {},
    pff_scores: player.pff_scores ?? {},
    athletic_scores: player.athletic_scores ?? {},
    rankings: (rankings ?? []).filter((r) => !HIDDEN_SOURCES.has(r.source)).map((r) => ({
      source: r.source,
      overall_rank: r.overall_rank,
      positional_rank: r.positional_rank,
    })) as Ranking[],
    adp_by_source,
    projected_round_by_source,
    player_comps,
    strengths: player.strengths,
    weaknesses: player.weaknesses,
    accolades: player.accolades,
    player_summary: player.player_summary,
    draftbuzz_grades: player.draftbuzz_grades ?? {},
    projected_role: player.projected_role,
    nfl_profile: (player.nfl_profile as Record<string, string | number | null>) ?? null,
    ideal_scheme: player.ideal_scheme,
    alignments: player.alignments ?? {},
    skills_traits: player.skills_traits ?? {},
    analyzed_sources: (player.analyzed_sources as string[]) ?? [],
    media_links: (mediaLinks ?? []).map((m) => ({
      description: m.description ?? "",
      source: m.source ?? undefined,
      url: m.url ?? undefined,
    })),
    commentary: (commentaryRows ?? []).filter((c) => !HIDDEN_SOURCES.has(c.source)).map((c) => ({
      source: c.source,
      sections: c.sections ?? [],
    })) as Commentary[],
    injury_history: (injuries ?? []).map((i) => ({
      detail: i.detail,
      recovery_time: i.recovery_time,
      year: i.year,
    })),
  };

  return profile;
}

// ─── All Player Slugs (for generateStaticParams) ───────────────────────────

export async function getAllPlayerSlugs(): Promise<string[]> {
  const rows = await fetchAll<{ slug: string }>(
    "players",
    "slug",
    (q) => q.not("overview", "eq", "{}"),
  );
  return rows.map((r) => r.slug);
}

// ─── Mocks ──────────────────────────────────────────────────────────────────

import { normalizeTeam } from "@/lib/teams";

export async function getMocks(): Promise<{ mocks: Record<string, MockPick[]>; mock_dates: Record<string, string> }> {
  const year = await getActiveDraftYear();
  const rows = await fetchAll<{
    source: string; pick_number: number; team: string;
    player_name: string; position: string | null; college: string | null;
    players: { slug: string } | null;
  }>("mock_picks", "source, pick_number, team, player_name, position, college, players(slug)", (q) => q.eq("draft_year", year));

  const mocks: Record<string, MockPick[]> = {};
  // No HIDDEN_SOURCES filter here: that list holds legacy ranking/ADP names, and
  // "Bleacher" is the live mock-source name for Bleacher Report's mock drafts.
  for (const r of rows) {
    if (!mocks[r.source]) mocks[r.source] = [];
    const pl = r.players as unknown as { slug: string } | null;
    const { team, tradeNote } = normalizeTeam(r.team || "");
    mocks[r.source].push({
      pick: r.pick_number,
      team,
      tradeNote,
      player: r.player_name,
      position: r.position,
      college: r.college,
      slug: pl?.slug ?? null,
    });
  }
  // Sort picks within each source
  for (const src of Object.keys(mocks)) {
    mocks[src].sort((a, b) => (a.pick ?? 0) - (b.pick ?? 0));
  }

  // Source dates
  const { data: dateRows, error: dateError } = await supabase
    .from("source_dates")
    .select("source, date")
    .eq("source_type", "mock")
    .eq("draft_year", year);
  if (dateError) console.error("Failed to fetch mock source_dates:", dateError.message);

  const mock_dates: Record<string, string> = {};
  for (const d of dateRows ?? []) {
    mock_dates[d.source] = d.date ?? "";
  }

  return { mocks, mock_dates };
}

// ─── Rankings ───────────────────────────────────────────────────────────────

export async function getRankings(): Promise<{ players: RankingEntry[]; source_dates: Record<string, string> }> {
  const year = await getActiveDraftYear();
  // Fetch all ranking rows with player info
  const rows = await fetchAll<{
    source: string; rank_value: number | null;
    players: { slug: string; name: string; position: string | null; college: string | null; height: string | null; weight: string | null; eligibility: string | null };
  }>("rankings", "source, rank_value, players!inner(slug, name, position, college, height, weight, eligibility)", (q) => q.eq("players.draft_year", year));

  // Group by the player's own slug (exclude hidden sources). The slug stored on
  // a ranking row is the slug of the uploaded name, which can differ from the
  // player's (keon-sabb vs keon-sabb-2027), so it isn't used.
  const playerMap = new Map<string, RankingEntry>();
  for (const r of rows) {
    if (HIDDEN_SOURCES.has(r.source)) continue;
    const p = r.players as unknown as { slug: string; name: string; position: string | null; college: string | null; height: string | null; weight: string | null; eligibility: string | null };
    if (!playerMap.has(p.slug)) {
      playerMap.set(p.slug, {
        player: p.name,
        school: p.college,
        position: p.position,
        height: p.height,
        weight: p.weight,
        eligibility: p.eligibility,
        athletic_score: null,
        source_rankings: {},
        slug: p.slug,
      });
    }
    const entry = playerMap.get(p.slug)!;
    entry.source_rankings[r.source] = r.rank_value;
  }

  const players = [...playerMap.values()];

  // Source dates
  const { data: dateRows, error: dateError } = await supabase
    .from("source_dates")
    .select("source, date")
    .eq("source_type", "ranking")
    .eq("draft_year", year);
  if (dateError) console.error("Failed to fetch ranking source_dates:", dateError.message);

  const source_dates: Record<string, string> = {};
  for (const d of dateRows ?? []) {
    source_dates[d.source] = d.date ?? "";
  }

  return { players, source_dates };
}

// ─── ADP ────────────────────────────────────────────────────────────────────

export async function getADP(): Promise<{ players: ADPEntry[]; source_dates: Record<string, string> }> {
  const year = await getActiveDraftYear();
  const rows = await fetchAll<{
    source: string; adp_value: number | null;
    players: { slug: string; name: string; position: string | null; college: string | null };
  }>("adp_entries", "source, adp_value, players!inner(slug, name, position, college)", (q) => q.eq("players.draft_year", year));

  const playerMap = new Map<string, ADPEntry>();
  for (const r of rows) {
    const p = r.players as unknown as { slug: string; name: string; position: string | null; college: string | null };
    if (!playerMap.has(p.slug)) {
      playerMap.set(p.slug, {
        player: p.name,
        school: p.college,
        position: p.position,
        source_adps: {},
        consensus_adp: null,
        slug: p.slug,
      });
    }
    const entry = playerMap.get(p.slug)!;
    entry.source_adps[r.source] = r.adp_value;
  }

  // Compute consensus from "Con" source, then strip hidden sources from display
  for (const entry of playerMap.values()) {
    if (entry.source_adps["Con"] != null) {
      entry.consensus_adp = entry.source_adps["Con"] as number;
    }
    for (const src of HIDDEN_SOURCES) delete entry.source_adps[src];
  }

  // Source dates
  const { data: dateRows, error: dateError } = await supabase
    .from("source_dates")
    .select("source, date")
    .eq("source_type", "adp")
    .eq("draft_year", year);
  if (dateError) console.error("Failed to fetch ADP source_dates:", dateError.message);

  const source_dates: Record<string, string> = {};
  for (const d of dateRows ?? []) {
    source_dates[d.source] = d.date ?? "";
  }

  return { players: [...playerMap.values()], source_dates };
}

// ─── Position Boards ────────────────────────────────────────────────────────

/** All 12 canonical ranking sources used for position board consensus columns. */
const CONSENSUS_SOURCES = [...RANKING_SOURCES];

export async function getPositionBoards(): Promise<Record<string, PositionBoardPlayer[]>> {
  const year = await getActiveDraftYear();
  const rows = await fetchAll<{
    player_id: string;
    position_group: string; pos_rank: number | null;
    height: string | null; weight: string | null; age: string | null;
    projected_role: string | null; projected_round: string | null;
    grades: Record<string, string | number>;
    pff_scores: Record<string, { value: string | number; percentile: number | null } | string | number>;
    athletic_scores: Record<string, string | number>;
    strengths: string | null; weaknesses: string | null;
    players: { slug: string; name: string; position: string | null; college: string | null; dob: string | null; age: number | null };
  }>("position_board_entries", "player_id, position_group, pos_rank, height, weight, age, projected_role, projected_round, grades, pff_scores, athletic_scores, strengths, weaknesses, players!inner(slug, name, position, college, dob, age)", (q) => q.eq("players.draft_year", year));

  // Fetch live rankings for all board players in one query
  const playerIds = [...new Set(rows.map((r) => r.player_id))];
  const rankingRows = await fetchAll<{
    player_id: string; source: string; overall_rank: number | null; positional_rank: number | null;
  }>("player_rankings", "player_id, source, overall_rank, positional_rank", (q) =>
    q.in("player_id", playerIds).in("source", CONSENSUS_SOURCES)
  );

  // Compute per-source list sizes (needed for percentile normalisation)
  const listSizes: Record<string, number> = {};
  for (const rk of rankingRows) {
    if (rk.overall_rank != null) listSizes[rk.source] = (listSizes[rk.source] ?? 0) + 1;
  }

  // Index rankings by player_id
  const rankingsByPlayer = new Map<string, { source: string; overall_rank: number | null; positional_rank: number | null }[]>();
  for (const rk of rankingRows) {
    if (!rankingsByPlayer.has(rk.player_id)) rankingsByPlayer.set(rk.player_id, []);
    rankingsByPlayer.get(rk.player_id)!.push(rk);
  }

  const boards: Record<string, PositionBoardPlayer[]> = {};
  for (const r of rows) {
    const p = r.players as unknown as { slug: string; name: string; position: string | null; college: string | null; dob: string | null; age: number | null };
    const pRankings = rankingsByPlayer.get(r.player_id) || [];

    // Build overall_rankings and pos_rankings from live data
    const overall_rankings: Record<string, string | number> = {};
    const pos_rankings: Record<string, string | number> = {};
    const overallValues: number[] = [];
    const posValues: number[] = [];

    for (const rk of pRankings) {
      if (rk.overall_rank != null) {
        const v = Number(rk.overall_rank);
        if (!isNaN(v)) {
          overall_rankings[rk.source] = v;
          overallValues.push(v);
        }
      }
      if (rk.positional_rank != null) {
        const v = Number(rk.positional_rank);
        if (!isNaN(v)) {
          pos_rankings[rk.source] = v;
          posValues.push(v);
        }
      }
    }

    // Compute weighted-percentile consensus scores
    // percentile_i = 1 - (rank_i - 1) / (list_size_i - 1);  score = Σ(w*pct) / Σ(w)
    if (overallValues.length > 0) {
      let totalW = 0, totalS = 0;
      for (const rk of pRankings) {
        if (rk.overall_rank == null) continue;
        const v = Number(rk.overall_rank);
        if (isNaN(v)) continue;
        const n = listSizes[rk.source] ?? 1;
        const pct = n < 2 ? 1 : Math.max(0, Math.min(1, 1 - (v - 1) / (n - 1)));
        const w = SOURCE_WEIGHTS[rk.source] ?? 0.5;
        totalW += w; totalS += w * pct;
      }
      if (totalW > 0) overall_rankings["Avg"] = Math.round((totalS / totalW) * 1000) / 1000;
    }
    if (posValues.length > 0) {
      let totalW = 0, totalS = 0;
      for (const rk of pRankings) {
        if (rk.positional_rank == null) continue;
        const v = Number(rk.positional_rank);
        if (isNaN(v)) continue;
        const n = listSizes[rk.source] ?? 1;
        const pct = n < 2 ? 1 : Math.max(0, Math.min(1, 1 - (v - 1) / (n - 1)));
        const w = SOURCE_WEIGHTS[rk.source] ?? 0.5;
        totalW += w; totalS += w * pct;
      }
      if (totalW > 0) pos_rankings["Avg"] = Math.round((totalS / totalW) * 1000) / 1000;
    }

    if (!boards[r.position_group]) boards[r.position_group] = [];

    // For OL groups, rename bare pressure metrics to "...Allowed" to disambiguate
    // from DL/ED generated stats (where higher is better).
    // IOL/OT: "Hits" means "Hits Allowed" (lower is better)
    // DT/ED:  "Hits" means "Hits Generated" (higher is better)
    //
    // These 4 counting stats also have NAIVE percentiles (higher raw = higher pct)
    // unlike Penalties/Comp.% which were pre-flipped at migration time.
    // We flip them here so all position board percentiles mean 1.0 = best.
    let pffScores = r.pff_scores ?? {};
    if (r.position_group === "IOL" || r.position_group === "OT") {
      const OL_RENAMES: Record<string, string> = {
        "Hits": "Hits Allowed",
        "Sacks": "Sacks Allowed",
        "Hurries": "Hurries Allowed",
        "Pressures": "Pressures Allowed",
      };
      const renamed: typeof pffScores = {};
      for (const [key, val] of Object.entries(pffScores)) {
        const newKey = OL_RENAMES[key] ?? key;
        if (OL_RENAMES[key] && typeof val === "object" && val !== null && "percentile" in val) {
          // Flip the naive percentile: 0 hits allowed should be 1.0 (best)
          const obj = val as { value: string | number; percentile: number | null };
          renamed[newKey] = { ...obj, percentile: obj.percentile != null ? 1 - obj.percentile : null };
        } else {
          renamed[newKey] = val;
        }
      }
      pffScores = renamed;
    }

    // From the birth date when there is one; else the player's age, then the age saved with the entry
    const age = playerAge({ dob: p.dob, age: p.age ?? r.age }, year);
    boards[r.position_group].push({
      name: p.name,
      slug: p.slug,
      position: p.position ?? "",
      school: p.college,
      pos_rank: r.pos_rank,
      height: r.height,
      weight: r.weight,
      age: age == null ? null : age.toFixed(1),
      projected_role: r.projected_role,
      projected_round: r.projected_round,
      grades: r.grades ?? {},
      pff_scores: pffScores,
      athletic_scores: r.athletic_scores ?? {},
      strengths: r.strengths,
      weaknesses: r.weaknesses,
      overall_rankings,
      pos_rankings,
    });
  }

  // Sort by pos_rank within each group
  for (const group of Object.keys(boards)) {
    boards[group].sort((a, b) => (a.pos_rank ?? 999) - (b.pos_rank ?? 999));
  }

  return boards;
}

// ─── Ages ───────────────────────────────────────────────────────────────────

export async function getAges(): Promise<Array<{ player: string; slug: string; age_final: string | number | null }>> {
  const rows = await fetchAll<{
    age_final: string | null;
    players: { slug: string; name: string };
  }>("ages", "age_final, players(slug, name)");

  return rows.map((r) => {
    const p = r.players as unknown as { slug: string; name: string };
    return {
      player: p.name,
      slug: p.slug,
      age_final: r.age_final,
    };
  });
}

// ─── Profile Count ──────────────────────────────────────────────────────────

export async function getProfileCount(): Promise<number> {
  const year = await getActiveDraftYear();
  const { count, error } = await supabase
    .from("players")
    .select("id", { count: "exact", head: true })
    .not("overview", "eq", "{}")
    .eq("draft_year", year);
  if (error) console.error("Failed to fetch profile count:", error.message);
  return count ?? 0;
}

// ─── User Boards ────────────────────────────────────────────────────────────

export async function getUserBoard(userId: string): Promise<BoardPlayer[]> {
  // Must use session-aware client so RLS auth.uid() matches.
  // A user has one board per class: show only the active class's players.
  const sb = await createSupabaseServer();
  const year = await getActiveDraftYear();
  const { data: rows, error } = await sb
    .from("user_boards")
    .select("id, rank, players!inner(slug, name, position, college, draft_year)")
    .eq("user_id", userId)
    .eq("players.draft_year", year)
    .order("rank");

  if (error) {
    console.error("getUserBoard error:", error.message);
    return [];
  }

  return (rows ?? []).map((r: any) => {
    const p = r.players as { slug: string; name: string; position: string | null; college: string | null };
    return {
      rank: r.rank,
      player: p.name,
      position: p.position ?? "",
      school: p.college ?? "",
      slug: p.slug,
    };
  });
}

export async function getUserPositionRanks(
  userId: string,
): Promise<Record<string, Array<{ player_id: string; slug: string; rank: number }>>> {
  // Must use session-aware client so RLS auth.uid() matches.
  // Only the active class's players.
  const sb = await createSupabaseServer();
  const year = await getActiveDraftYear();
  const { data: rows, error } = await sb
    .from("user_position_ranks")
    .select("player_id, position_group, rank, players!inner(slug, draft_year)")
    .eq("user_id", userId)
    .eq("players.draft_year", year)
    .order("rank");

  if (error) {
    console.error("getUserPositionRanks error:", error.message);
    return {};
  }

  const result: Record<string, Array<{ player_id: string; slug: string; rank: number }>> = {};
  for (const r of (rows ?? []) as any[]) {
    const p = r.players as { slug: string };
    if (!result[r.position_group]) result[r.position_group] = [];
    result[r.position_group].push({ player_id: r.player_id, slug: p.slug, rank: r.rank });
  }
  return result;
}

// ─── Site Updates ───────────────────────────────────────────────────────────

export interface SiteUpdate {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  created_at: string;
}

export async function getSiteUpdates(): Promise<SiteUpdate[]> {
  const { data, error } = await supabase
    .from("site_updates")
    .select("id, title, body, category, pinned, created_at")
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(`getSiteUpdates: ${error.message}`);
  return (data ?? []) as SiteUpdate[];
}

/** Returns the ISO timestamp of the most recent update, or null. */
export async function getLatestUpdateDate(): Promise<string | null> {
  const { data, error } = await supabase
    .from("site_updates")
    .select("created_at")
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  if (error || !data) return null;
  return data.created_at;
}

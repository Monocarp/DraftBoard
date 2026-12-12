// The consensus ranking formula, shared by the Rankings page (computed in the
// browser) and the board editor's "Rebuild from consensus" (computed on the
// server), so the board can be built from exactly what the Rankings page shows.
// No Next.js imports here.

import { SOURCE_WEIGHTS } from "./types";

/** Sources excluded from public display (legacy migration artifacts). */
export const HIDDEN_SOURCES = new Set(["Bleacher", "Con", "Premier Con."]);

/** The sources the Rankings page selects by default (Tier 1 and part of Tier 2). */
export const DEFAULT_CONSENSUS_SOURCES = [
  "PFF", "ESPN", "Brugler", "NFL.com", "Bleacher Report", "CBS", "Walter Football",
] as const;

type SourceRanks = Record<string, number | string | null | undefined>;

/** How many players each source ranks (its list size, for percentiles). */
export function rankListSizes(players: Array<{ source_rankings: SourceRanks }>): Record<string, number> {
  const sizes: Record<string, number> = {};
  for (const p of players) {
    for (const [src, v] of Object.entries(p.source_rankings)) {
      if (typeof v === "number") sizes[src] = (sizes[src] ?? 0) + 1;
    }
  }
  return sizes;
}

/**
 * Weighted-percentile consensus score for one player: each selected source's rank
 * becomes a percentile of that source's list (1 = its #1, 0 = its last), weighted
 * by the source's tier; sources that don't rank the player are skipped.
 * score is -1 when no selected source ranks the player.
 */
export function consensusScore(
  sourceRankings: SourceRanks,
  listSizes: Record<string, number>,
  selected: ReadonlySet<string>,
): { score: number; sourceCount: number } {
  let totalWeight = 0;
  let totalScore = 0;
  let sourceCount = 0;
  for (const [src, v] of Object.entries(sourceRankings)) {
    if (!selected.has(src) || typeof v !== "number") continue;
    const n = listSizes[src] ?? 1;
    const pct = n < 2 ? 1 : Math.max(0, Math.min(1, 1 - (v - 1) / (n - 1)));
    const w = SOURCE_WEIGHTS[src] ?? 0.5;
    totalWeight += w;
    totalScore += w * pct;
    sourceCount++;
  }
  return { score: totalWeight > 0 ? totalScore / totalWeight : -1, sourceCount };
}

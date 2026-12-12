"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import PositionBadge from "@/components/PositionBadge";
import { normalizePosition, ALL_POSITIONS } from "@/lib/types";
import { consensusScore, rankListSizes, DEFAULT_CONSENSUS_SOURCES } from "@/lib/consensus";
import type { RankingEntry } from "@/lib/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Rank tiers, best to worst, in the grade colours. */
function rankColor(rank: number): string {
  if (rank <= 15) return "text-grade-elite font-semibold";
  if (rank <= 50) return "text-grade-great";
  if (rank <= 100) return "text-grade-good";
  if (rank <= 200) return "text-grade-below";
  return "text-grade-poor";
}

const th = "label-caps pb-2.5 text-[11px] font-semibold text-muted";

/** Column headings on phones, where every source column is narrow. */
const SHORT_SOURCE: Record<string, string> = {
  "Bleacher Report": "BR", "Walter Football": "WF", "DraftBuzz": "Buzz", "NFL.com": "NFL",
  "Matt Miller": "Miller", "Brugler": "Brug", "Tankathon": "Tank", "DraftTek": "Tek",
};
const shortSource = (s: string) => SHORT_SOURCE[s] ?? (s.length > 5 ? s.slice(0, 4) : s);

/** On phones the rank and player columns stay put while the source columns scroll sideways. */
const pinRank = "sticky left-0 z-[1] w-10 bg-paper pr-2 sm:static sm:w-16 sm:bg-transparent sm:pr-3";
const pinPlayer = "sticky left-10 z-[1] min-w-[8.5rem] bg-paper pr-3 shadow-[1px_0_0_var(--color-rule)] sm:static sm:min-w-0 sm:bg-transparent sm:shadow-none";

export default function RankingsView({ rankings, sourceDates }: { rankings: RankingEntry[]; sourceDates: Record<string, string> }) {
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState("ALL");
  const [sortSource, setSortSource] = useState("Consensus");
  const [showAll, setShowAll] = useState(false);
  // Phones show the source list folded; wider screens always show it.
  const [sourcesOpen, setSourcesOpen] = useState(false);

  // Get all available sources
  const sources = useMemo(() => {
    const srcSet = new Set<string>();
    rankings.forEach((r) => Object.keys(r.source_rankings).forEach((s) => srcSet.add(s)));
    return Array.from(srcSet).sort();
  }, [rankings]);

  // Compute per-source list sizes (non-null entries) for percentile normalisation
  const listSizes = useMemo(() => rankListSizes(rankings), [rankings]);

  // Default: Tier 1 + Tier 2 sources checked; Tier 3 unchecked
  const defaultSources = useMemo(() => {
    return new Set<string>(DEFAULT_CONSENSUS_SOURCES.filter(s => sources.includes(s)));
  }, [sources]);

  const [selectedSources, setSelectedSources] = useState<Set<string>>(defaultSources);

  const toggleSource = (source: string) => {
    setSelectedSources((prev) => {
      const next = new Set(prev);
      if (next.has(source)) {
        next.delete(source);
      } else {
        next.add(source);
      }
      return next;
    });
  };

  const toggleAllSources = () => {
    if (selectedSources.size === sources.length) {
      setSelectedSources(new Set());
    } else {
      setSelectedSources(new Set(sources));
    }
  };

  // Format date from "2026-02-03 00:00:00" to "Feb 3, 2026" (some sources are from a previous year)
  const formatDate = (dateStr: string) => {
    if (!dateStr) return "";
    const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const month = MONTHS[parseInt(match[2], 10) - 1];
      const day = parseInt(match[3], 10);
      if (month) return `${month} ${day}, ${match[1]}`;
    }
    return dateStr;
  };

  // Compute consensus rank + sort
  const processed = useMemo(() => {
    // Step 1: compute weighted-percentile score for every player
    const withScores = rankings.map((r) => {
      const { score, sourceCount } = consensusScore(r.source_rankings, listSizes, selectedSources);
      return { ...r, consensusScore: score, sourceCount };
    });

    // Step 2: rank all players by score (before filtering) so rank numbers are stable
    const sorted = [...withScores].sort((a, b) => b.consensusScore - a.consensusScore);
    const rankMap = new Map<string, number>();
    let rank = 1;
    for (const p of sorted) {
      if (p.consensusScore >= 0) rankMap.set(p.slug, rank++);
    }

    // Step 3: attach consensus rank, filter, then sort for display
    return withScores
      .map((r) => ({ ...r, consensus: rankMap.get(r.slug) ?? null }))
      .filter((r) => {
        const matchesSearch =
          !search ||
          r.player.toLowerCase().includes(search.toLowerCase()) ||
          (r.school || "").toLowerCase().includes(search.toLowerCase());
        const matchesPos =
          posFilter === "ALL" || normalizePosition(r.position) === posFilter;
        return matchesSearch && matchesPos;
      })
      .sort((a, b) => {
        if (sortSource === "Consensus") {
          // unranked players sink to bottom
          if (a.consensus === null && b.consensus === null) return 0;
          if (a.consensus === null) return 1;
          if (b.consensus === null) return -1;
          return a.consensus - b.consensus; // lower rank number = better
        }
        const aVal = typeof a.source_rankings[sortSource] === "number" ? (a.source_rankings[sortSource] as number) : 9999;
        const bVal = typeof b.source_rankings[sortSource] === "number" ? (b.source_rankings[sortSource] as number) : 9999;
        return aVal - bVal;
      })
      .slice(0, showAll ? undefined : 300);
  }, [rankings, listSizes, search, posFilter, sortSource, selectedSources, showAll]);

  const presentPositions = new Set(rankings.map((r) => normalizePosition(r.position)));
  const visiblePositions = ALL_POSITIONS.filter((p) => p === "ALL" || presentPositions.has(p));

  // Only show selected sources in the table
  const displaySources = sources.filter((s) => selectedSources.has(s));
  
  // Add Consensus to sources dropdown
  const sortOptions = ["Consensus", ...sources];

  // Dynamic column width and truncation based on number of sources
  const getSourceDisplay = (source: string) => {
    const count = displaySources.length;
    if (count <= 4) return source;
    if (count <= 8) return source.length > 10 ? source.slice(0, 9) : source;
    if (count <= 12) return source.length > 7 ? source.slice(0, 6) : source;
    return source.length > 5 ? source.slice(0, 4) : source;
  };

  const getSourceWidth = () => {
    const count = displaySources.length;
    if (count <= 4) return "sm:w-20";
    if (count <= 8) return "sm:w-16";
    if (count <= 12) return "sm:w-14";
    return "sm:w-12";
  };

  return (
    <div>
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Multi-source rankings</p>
        <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
          Rankings
        </h1>
        <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-muted">
          {rankings.length} players tracked across {sources.length} ranking sources.
        </p>
      </header>

      {/* Source selector */}
      <section aria-labelledby="ranking-sources-heading" className="mb-6 border-t border-ink pt-3 sm:mb-8">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
          <h2 id="ranking-sources-heading" className="label-caps text-[13px] text-ink">
            <span className="hidden sm:inline">Sources</span>
            <button
              type="button"
              onClick={() => setSourcesOpen((o) => !o)}
              aria-expanded={sourcesOpen}
              aria-controls="ranking-sources-list"
              className="label-caps inline-flex items-center gap-2 py-1 text-[13px] text-ink sm:hidden"
            >
              Sources
              <span className="text-muted">· {selectedSources.size} of {sources.length}</span>
              <svg className={`h-3 w-3 transition-transform ${sourcesOpen ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
              </svg>
            </button>
          </h2>
          <button
            type="button"
            onClick={toggleAllSources}
            className={`label-caps text-xs text-ink underline decoration-rule underline-offset-4 transition-colors hover:text-accent hover:decoration-accent ${sourcesOpen ? "" : "hidden"} sm:inline`}
          >
            {selectedSources.size === sources.length ? "Deselect all" : "Select all"}
          </button>
        </div>
        <div
          id="ranking-sources-list"
          role="group"
          aria-labelledby="ranking-sources-heading"
          className={`mt-4 ${sourcesOpen ? "flex" : "hidden"} flex-wrap gap-x-7 gap-y-3.5 sm:flex`}
        >
          {sources.map((source) => (
            <label
              key={source}
              className="flex cursor-pointer items-start gap-2"
              title={sourceDates[source] ? `Updated: ${sourceDates[source]}` : undefined}
            >
              <input
                type="checkbox"
                checked={selectedSources.has(source)}
                onChange={() => toggleSource(source)}
                className="mt-[3px] h-4 w-4 shrink-0 cursor-pointer accent-ink"
              />
              <span className="flex flex-col leading-tight">
                <span className="font-serif text-base text-ink">{source}</span>
                {sourceDates[source] && (
                  <span className="mt-0.5 font-serif text-[13px] tabular-nums text-muted">{formatDate(sourceDates[source])}</span>
                )}
              </span>
            </label>
          ))}
        </div>
        <p className={`mt-4 font-serif text-[15px] italic text-muted ${sourcesOpen ? "" : "hidden"} sm:block`}>
          {selectedSources.size} of {sources.length} sources selected · Average calculated from selected sources.
        </p>
      </section>

      {/* Filters */}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div role="group" aria-label="Position" className="flex flex-wrap gap-0.5">
          {visiblePositions.map((pos) => (
            <button
              key={pos}
              type="button"
              aria-pressed={posFilter === pos}
              onClick={() => setPosFilter(pos)}
              className={`label-caps px-2.5 py-2 text-xs transition-colors ${
                posFilter === pos ? "bg-ink text-paper" : "text-ink hover:bg-paper-deep"
              }`}
            >
              {pos}
            </button>
          ))}
        </div>
        <div className="flex w-full flex-wrap items-end gap-x-6 gap-y-3 sm:w-auto">
          <label className="block w-full sm:w-64">
            <span className="sr-only">Search players or schools</span>
            <input
              type="search"
              placeholder="Search players or schools"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full border-0 border-b border-ink bg-transparent px-0.5 py-2 font-serif text-base italic text-ink placeholder:text-faint focus:border-accent focus:outline-none"
            />
          </label>
          {/* Sort by source */}
          <label className="flex items-center gap-2.5">
            <span className="label-caps text-[11px] text-muted">Sort by</span>
            <select
              value={sortSource}
              onChange={(e) => setSortSource(e.target.value)}
              className="border border-rule bg-paper-light px-3 py-2.5 font-serif text-base text-ink focus:border-ink focus:outline-none"
            >
              {sortOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Rankings table. "relative" keeps the headings' hidden screen-reader labels inside
          the scroll box; without it they widened the whole page on phones. */}
      <div className="relative overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">Rankings by source</caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th
                scope="col"
                aria-sort={sortSource === "Consensus" ? "ascending" : undefined}
                className={`${th} ${pinRank} text-left`}
              >
                Rank
              </th>
              <th scope="col" className={`${th} ${pinPlayer} text-left`}>Player</th>
              <th scope="col" className={`${th} hidden w-16 pr-3 text-left sm:table-cell`}>Pos</th>
              <th scope="col" className={`${th} hidden sm:table-cell pr-3 text-left`}>School</th>
              {displaySources.map((s) => {
                const label = getSourceDisplay(s);
                const sorted = sortSource === s;
                return (
                  <th
                    key={s}
                    scope="col"
                    aria-sort={sorted ? "ascending" : undefined}
                    className={`${th} w-11 ${getSourceWidth()} px-1 sm:px-2.5 text-right whitespace-nowrap`}
                  >
                    <button
                      type="button"
                      onClick={() => setSortSource(s)}
                      title={s}
                      className={`label-caps text-[11px] font-semibold transition-colors ${
                        sorted ? "text-ink underline decoration-[1.5px] underline-offset-4" : "text-muted hover:text-ink"
                      }`}
                    >
                      <span aria-hidden="true" className="sm:hidden">{shortSource(s)}</span>
                      <span aria-hidden="true" className="hidden sm:inline">{label}</span>
                      <span className="sr-only">{s}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {processed.map((r, i) => (
              <tr key={r.slug + i} className="board-row group border-b border-rule">
                <td className={`${pinRank} group-hover:bg-paper-deep py-2.5 text-xl sm:text-2xl leading-none ${r.consensus !== null ? rankColor(r.consensus) : ""}`}>
                  {r.consensus !== null ? r.consensus : <span className="text-muted">—</span>}
                </td>
                <th scope="row" className={`${pinPlayer} group-hover:bg-paper-deep py-2.5 text-left font-normal`}>
                  <Link
                    href={`/player/${r.slug}`}
                    className="block text-base sm:text-lg font-semibold leading-tight text-ink hover:text-accent transition-colors"
                  >
                    {r.player}
                  </Link>
                  {/* Phones: position and school under the name, in place of their own columns */}
                  {(r.position || r.school) && (
                    <span className="label-caps mt-0.5 block text-[11px] font-medium text-muted sm:hidden">
                      {[normalizePosition(r.position), r.school].filter(Boolean).join(" · ")}
                    </span>
                  )}
                </th>
                <td className="hidden py-2.5 pr-3 sm:table-cell">
                  <PositionBadge position={r.position} />
                </td>
                <td className="label-caps hidden sm:table-cell py-2.5 pr-3 text-xs font-medium text-muted">
                  {r.school || "—"}
                </td>
                {displaySources.map((s) => {
                  const val = r.source_rankings[s];
                  const num = typeof val === "number" ? val : null;
                  return (
                    <td key={s} className="px-1 sm:px-2.5 py-2.5 text-right text-[15px] sm:text-[17px]">
                      {num ? (
                        <span className={rankColor(num)}>{Math.round(num)}</span>
                      ) : val === "Unranked" ? (
                        <span className="text-muted" title="Unranked">NR</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        {processed.length === 0 && (
          <p className="py-12 text-center font-serif text-lg italic text-muted">
            No players match your search.
          </p>
        )}
      </div>

      <div className="mt-3.5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <p className="font-serif text-[15px] italic text-muted">Showing {processed.length} players.</p>
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="label-caps text-xs text-ink underline decoration-rule underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
        >
          {showAll ? "Show top 300" : `Show all ${rankings.length}`}
        </button>
      </div>
    </div>
  );
}

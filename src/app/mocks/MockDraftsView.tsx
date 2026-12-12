"use client";

import { useState } from "react";
import Link from "next/link";
import PositionBadge from "@/components/PositionBadge";
import type { MockPick } from "@/lib/types";

function formatDate(raw: string): string {
  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw;
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

type ViewMode = "single" | "compare" | "projection";

const VIEW_LABELS: Record<ViewMode, string> = {
  single: "Single Source",
  compare: "Compare",
  projection: "Pick Projection",
};

// Shared table / control classes (same as BoardTable)
const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";
const tbody = "[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink";
const empty = <span className="text-muted">—</span>;
const selectClass =
  "min-w-[12rem] border border-rule bg-paper-light px-3 py-2.5 font-serif text-base text-ink focus:border-ink focus:outline-none";

/** A mock source as a label-caps toggle, with its pick count / date as small muted text under the name. */
function SourceToggle({
  name,
  detail,
  active,
  onClick,
}: {
  name: string;
  detail?: string | null;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`label-caps flex flex-col items-start px-2.5 py-2 text-left text-xs transition-colors ${
        active ? "bg-ink text-paper" : "text-ink hover:bg-paper-deep"
      }`}
    >
      <span>{name}</span>
      {detail && (
        <span
          className={`mt-0.5 font-serif text-xs font-normal normal-case tracking-normal tabular-nums ${
            active ? "text-paper/70" : "text-muted"
          }`}
        >
          {detail}
        </span>
      )}
    </button>
  );
}

export default function MockDraftsView({
  mocks,
  mockDates,
}: {
  mocks: Record<string, MockPick[]>;
  mockDates: Record<string, string>;
}) {
  const sources = Object.keys(mocks).sort();
  const [selectedSource, setSelectedSource] = useState(sources[0] || "");
  const [viewMode, setViewMode] = useState<ViewMode>("single");
  const [compareSources, setCompareSources] = useState<string[]>(sources.slice(0, 3));

  const picks = mocks[selectedSource] || [];

  const tabClass = (active: boolean) =>
    `-mb-px border-b-2 py-2.5 font-serif text-lg transition-colors ${
      active ? "border-ink font-semibold text-ink" : "border-transparent text-muted hover:text-ink"
    }`;

  return (
    <div>
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">NFL Draft · Aggregated</p>
        <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
          Mock Drafts
        </h1>
        <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-muted">
          {sources.length} mock draft sources aggregated. Compare picks across analysts.
        </p>
      </header>

      {/* View mode tabs */}
      <div role="group" aria-label="View" className="flex flex-wrap gap-x-7 border-b border-rule">
        {(Object.keys(VIEW_LABELS) as ViewMode[]).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={viewMode === mode}
            onClick={() => setViewMode(mode)}
            className={tabClass(viewMode === mode)}
          >
            {VIEW_LABELS[mode]}
          </button>
        ))}
      </div>

      {viewMode === "single" ? (
        <>
          {/* Source selector */}
          <div role="group" aria-label="Mock draft source" className="mt-6 mb-6 flex flex-wrap gap-0.5">
            {sources.map((src) => {
              const count = mocks[src].length;
              const date = mockDates[src] ? formatDate(mockDates[src]) : null;
              return (
                <SourceToggle
                  key={src}
                  name={src}
                  detail={`${count} pick${count === 1 ? "" : "s"}${date ? ` · ${date}` : ""}`}
                  active={selectedSource === src}
                  onClick={() => setSelectedSource(src)}
                />
              );
            })}
          </div>

          {/* Single mock table */}
          <div className="max-w-4xl overflow-x-auto">
            <table className="w-full border-collapse font-serif tabular-nums">
              <caption className="sr-only">{selectedSource} mock draft</caption>
              <thead>
                <tr className="border-b-[1.5px] border-ink">
                  <th scope="col" className={`${th} w-12 sm:w-20 pr-3`}>Pick</th>
                  <th scope="col" className={`${th} pr-3 sm:w-56 sm:pr-6`}>Team</th>
                  <th scope="col" className={`${th} pr-3`}>Player</th>
                  <th scope="col" className={`${th} w-12 sm:w-16`}>Pos</th>
                </tr>
              </thead>
              <tbody className={tbody}>
                {picks.map((pk, i) => (
                  <tr key={i} className="board-row border-b border-rule">
                    <td className="py-3 pr-3 text-2xl sm:text-[30px] leading-none">
                      {pk.pick ?? empty}
                    </td>
                    <td className="py-3 pr-3 sm:pr-6 text-[17px] leading-tight">
                      {pk.team ?? empty}
                      {pk.tradeNote && (
                        <span className="block text-sm italic text-muted">{pk.tradeNote}</span>
                      )}
                    </td>
                    <th scope="row" className="py-3 pr-3 text-left font-normal">
                      {pk.slug ? (
                        <Link
                          href={`/player/${pk.slug}`}
                          className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                        >
                          {pk.player}
                        </Link>
                      ) : (
                        <span className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink">
                          {pk.player ?? empty}
                        </span>
                      )}
                      {pk.college && (
                        <span className="label-caps mt-0.5 block text-[11px] sm:text-xs text-muted">{pk.college}</span>
                      )}
                    </th>
                    <td className="py-3"><PositionBadge position={pk.position} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : viewMode === "compare" ? (
        /* Compare view */
        <CompareView mocks={mocks} sources={sources} compareSources={compareSources} setCompareSources={setCompareSources} mockDates={mockDates} />
      ) : (
        /* Pick Projection view */
        <PickProjectionView mocks={mocks} sources={sources} />
      )}
    </div>
  );
}

// ─── Pick Projection View ───────────────────────────────────────────────────

interface ProjectionCandidate {
  player: string;
  slug: string | null;
  position: string | null;
  count: number;
  percentage: number;
  sources: string[];
}

interface ProjectionRow {
  pickNum: number;
  tradeNote: string | null;
  top3: (ProjectionCandidate | null)[];
}

function PickProjectionView({
  mocks,
  sources,
}: {
  mocks: Record<string, MockPick[]>;
  sources: string[];
}) {
  // Collect all unique teams across every source
  const allTeams = Array.from(
    new Set(
      sources.flatMap((s) =>
        (mocks[s] || []).map((p) => p.team).filter(Boolean) as string[]
      )
    )
  ).sort();

  const [selectedTeam, setSelectedTeam] = useState<string>(allTeams[0] || "");

  // Build projection data for the selected team
  const rows: ProjectionRow[] = (() => {
    if (!selectedTeam) return [];

    // Gather all picks for this team across every source
    // pickNum → { player, slug, position, source }[]
    const pickMap = new Map<
      number,
      { player: string; slug: string | null; position: string | null; source: string; tradeNote: string | null }[]
    >();

    for (const src of sources) {
      for (const pk of mocks[src] || []) {
        if (pk.team !== selectedTeam || pk.pick == null || !pk.player) continue;
        if (!pickMap.has(pk.pick)) pickMap.set(pk.pick, []);
        pickMap.get(pk.pick)!.push({
          player: pk.player,
          slug: pk.slug,
          position: pk.position,
          source: src,
          tradeNote: pk.tradeNote,
        });
      }
    }

    // Sort by pick number
    const sortedPicks = Array.from(pickMap.keys()).sort((a, b) => a - b);

    return sortedPicks.map((pickNum) => {
      const entries = pickMap.get(pickNum)!;
      const totalSources = entries.length;
      const tradeNote = entries[0]?.tradeNote ?? null;

      // Count occurrences by player name
      const countMap = new Map<string, { count: number; slug: string | null; position: string | null; sources: string[] }>();
      for (const e of entries) {
        const existing = countMap.get(e.player);
        if (existing) {
          existing.count++;
          existing.sources.push(e.source);
          if (!existing.slug && e.slug) existing.slug = e.slug;
          if (!existing.position && e.position) existing.position = e.position;
        } else {
          countMap.set(e.player, { count: 1, slug: e.slug, position: e.position, sources: [e.source] });
        }
      }

      // Sort by count desc, take top 3
      const sorted = Array.from(countMap.entries())
        .sort((a, b) => b[1].count - a[1].count)
        .slice(0, 3);

      const top3: (ProjectionCandidate | null)[] = [];
      for (let i = 0; i < 3; i++) {
        if (sorted[i]) {
          const [player, data] = sorted[i];
          top3.push({
            player,
            slug: data.slug,
            position: data.position,
            count: data.count,
            percentage: Math.round((data.count / totalSources) * 100),
            sources: data.sources,
          });
        } else {
          top3.push(null);
        }
      }

      return { pickNum, tradeNote, top3 };
    });
  })();

  const totalSources = sources.length;

  return (
    <div>
      {/* Team selector */}
      <div className="mt-6 mb-6 flex flex-col sm:flex-row sm:items-center gap-x-6 gap-y-3">
        <label className="flex items-center gap-3">
          <span className="label-caps text-[11px] text-muted">Team</span>
          <select
            value={selectedTeam}
            onChange={(e) => setSelectedTeam(e.target.value)}
            className={selectClass}
          >
            {allTeams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
        <p className="font-serif text-[15px] italic text-muted">
          Aggregated from {totalSources} mock drafts — showing top 3 most projected players at each pick.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="border-y border-rule py-12 text-center font-serif text-lg italic text-muted">
          No mock draft data found for {selectedTeam}.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-serif tabular-nums">
            <caption className="sr-only">Pick projection for {selectedTeam}</caption>
            <thead>
              <tr className="border-b-[1.5px] border-ink">
                <th scope="col" className={`${th} w-14 sm:w-20 pr-3`}>Pick</th>
                <th scope="col" className={`${th} min-w-[170px] pr-4`}>Most Likely</th>
                <th scope="col" className={`${th} min-w-[170px] pr-4`}>2nd Most Likely</th>
                <th scope="col" className={`${th} min-w-[170px]`}>3rd Most Likely</th>
              </tr>
            </thead>
            <tbody className={tbody}>
              {rows.map((row) => (
                <tr key={row.pickNum} className="board-row border-b border-rule align-top">
                  <th scope="row" className="py-3 pr-3 text-left font-normal">
                    <span className="block text-2xl sm:text-[30px] leading-none">{row.pickNum}</span>
                    {row.tradeNote && (
                      <span className="mt-1 block text-sm italic leading-tight text-muted">{row.tradeNote}</span>
                    )}
                  </th>
                  {row.top3.map((candidate, i) => (
                    <td key={i} className={`py-3 ${i < 2 ? "pr-4" : ""}`}>
                      {candidate ? (
                        <div>
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            {candidate.slug ? (
                              <Link
                                href={`/player/${candidate.slug}`}
                                className="text-base sm:text-[17px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                              >
                                {candidate.player}
                              </Link>
                            ) : (
                              <span className="text-base sm:text-[17px] font-semibold leading-tight text-ink">
                                {candidate.player}
                              </span>
                            )}
                            <PositionBadge position={candidate.position} />
                          </div>
                          <div className="mt-0.5 flex items-baseline gap-2 text-sm">
                            <span className={`font-semibold ${
                              candidate.percentage >= 50
                                ? "text-grade-great"
                                : candidate.percentage >= 25
                                ? "text-grade-good"
                                : "text-muted"
                            }`}>
                              {candidate.percentage}%
                            </span>
                            <span className="text-muted">
                              ({candidate.count}/{totalSources} mocks)
                            </span>
                          </div>
                        </div>
                      ) : (
                        empty
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function CompareView({
  mocks,
  sources,
  compareSources,
  setCompareSources,
  mockDates,
}: {
  mocks: Record<string, MockPick[]>;
  sources: string[];
  compareSources: string[];
  setCompareSources: (s: string[]) => void;
  mockDates: Record<string, string>;
}) {
  const [teamFilter, setTeamFilter] = useState<string>("ALL");

  const maxSources = teamFilter === "ALL" ? 5 : 10;

  const toggleSource = (src: string) => {
    if (compareSources.includes(src)) {
      setCompareSources(compareSources.filter((s) => s !== src));
    } else if (compareSources.length < maxSources) {
      setCompareSources([...compareSources, src]);
    }
  };

  // Collect all unique teams from selected sources (normalized, no trade notes)
  const allTeams = Array.from(
    new Set(
      compareSources.flatMap((s) => (mocks[s] || []).map((p) => p.team).filter(Boolean) as string[])
    )
  ).sort();

  // Build the rows to display
  const rows: { pickNum: number; picks: Record<string, MockPick | undefined> }[] = [];

  if (teamFilter === "ALL") {
    // Default: show picks 1–32 by pick number
    const maxPicks = Math.min(
      32,
      Math.max(...compareSources.map((s) => mocks[s]?.length || 0))
    );
    for (let i = 0; i < maxPicks; i++) {
      const picks: Record<string, MockPick | undefined> = {};
      for (const src of compareSources) picks[src] = mocks[src]?.[i];
      rows.push({ pickNum: i + 1, picks });
    }
  } else {
    // Team filter: find all pick numbers where ANY selected source has this team
    const pickNums = new Set<number>();
    for (const src of compareSources) {
      for (const p of mocks[src] || []) {
        // Match on normalized team name (trade note is separate)
        if (p.team === teamFilter && p.pick != null) pickNums.add(p.pick);
      }
    }
    const sortedPicks = Array.from(pickNums).sort((a, b) => a - b);
    for (const num of sortedPicks) {
      const picks: Record<string, MockPick | undefined> = {};
      for (const src of compareSources) {
        picks[src] = (mocks[src] || []).find((p) => p.pick === num);
      }
      rows.push({ pickNum: num, picks });
    }
  }

  return (
    <div>
      <div role="group" aria-label="Sources to compare" className="mt-6 mb-6 flex flex-wrap gap-0.5">
        {sources.map((src) => (
          <SourceToggle
            key={src}
            name={src}
            detail={mockDates[src] ? formatDate(mockDates[src]) : null}
            active={compareSources.includes(src)}
            onClick={() => toggleSource(src)}
          />
        ))}
      </div>

      {/* Controls row: instructions + team filter */}
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-x-6 gap-y-3">
        <p className="font-serif text-[15px] italic text-muted">
          Select up to {maxSources} sources to compare{teamFilter === "ALL" ? " (first round)" : ""}.
        </p>
        <label className="flex items-center gap-3">
          <span className="label-caps text-[11px] text-muted">Team</span>
          <select
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className={selectClass}
          >
            <option value="ALL">All Teams</option>
            {allTeams.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </label>
      </div>

      {rows.length === 0 ? (
        <p className="border-y border-rule py-12 text-center font-serif text-lg italic text-muted">
          No picks found for {teamFilter}.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-serif tabular-nums">
            <caption className="sr-only">
              Mock drafts compared{teamFilter === "ALL" ? ", first round" : `, ${teamFilter} picks`}
            </caption>
            <thead>
              <tr className="border-b-[1.5px] border-ink align-bottom">
                <th scope="col" className={`${th} w-12 sm:w-16 pr-3`}>#</th>
                {compareSources.map((src) => (
                  <th key={src} scope="col" className={`${th} min-w-[140px] sm:min-w-[180px] pr-4`}>
                    <span className="block">{src}</span>
                    {mockDates[src] && (
                      <span className="mt-0.5 block font-serif text-xs font-normal normal-case tracking-normal text-muted">
                        {formatDate(mockDates[src])}
                      </span>
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={tbody}>
              {rows.map((row) => {
                const isTeamRow = teamFilter !== "ALL";
                return (
                  <tr key={row.pickNum} className="board-row border-b border-rule align-top">
                    <th scope="row" className="py-3 pr-3 text-left text-2xl font-normal leading-none">
                      {row.pickNum}
                    </th>
                    {compareSources.map((src) => {
                      const pick = row.picks[src];
                      const isMatch = isTeamRow && pick?.team === teamFilter;
                      // With a team filter on, this source's pick at that number went to another team: de-emphasise it.
                      const isOther = isTeamRow && !isMatch;
                      const nameClass = isMatch
                        ? "font-semibold text-accent"
                        : isOther
                        ? "text-muted"
                        : "font-semibold text-ink";
                      return (
                        <td key={src} className="py-3 pr-4">
                          {pick ? (
                            <div>
                              <div className="flex flex-wrap items-baseline gap-x-2">
                                {pick.slug ? (
                                  <Link
                                    href={`/player/${pick.slug}`}
                                    className={`text-base leading-tight transition-colors hover:text-accent ${nameClass} ${
                                      isMatch ? "underline-offset-2 hover:underline" : ""
                                    }`}
                                  >
                                    {pick.player}
                                  </Link>
                                ) : (
                                  <span className={`text-base leading-tight ${nameClass}`}>{pick.player}</span>
                                )}
                                <span className={isOther ? "[&>span]:text-muted" : undefined}>
                                  <PositionBadge position={pick.position} />
                                </span>
                              </div>
                              <p className="mt-0.5 text-sm leading-snug text-muted">
                                {pick.team}
                                {pick.tradeNote && <span className="ml-1 italic">{pick.tradeNote}</span>}
                              </p>
                            </div>
                          ) : (
                            empty
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

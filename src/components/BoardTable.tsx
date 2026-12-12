"use client";

import { useState } from "react";
import Link from "next/link";
import PositionBadge from "./PositionBadge";
import { normalizePosition, ALL_POSITIONS } from "@/lib/types";
import type { BoardPlayer } from "@/lib/types";

/** Boards disagreeing by more than this many spots are marked in red. */
const WIDE_RANGE = 10;

/** "1-2" → "Round 1–2", "Top-3" → "Top 3" */
export function formatProjection(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s || /^(tbd|n\/a|-)$/i.test(s)) return null;
  if (/^\d+(\s*-\s*\d+)?$/.test(s)) return `Round ${s.replace(/\s*-\s*/, "–")}`;
  return s.replace(/-/g, " ");
}

function RangeCell({ range }: { range: BoardPlayer["rankRange"] }) {
  if (!range) return <span className="text-muted">—</span>;
  const text = range.best === range.worst ? `${range.best}` : `${range.best}–${range.worst}`;
  const wide = range.worst - range.best > WIDE_RANGE;
  const boards = `${range.count} board${range.count === 1 ? "" : "s"}`;
  return (
    <span
      title={`Best and worst rank on ${boards}`}
      className={wide ? "font-semibold text-accent" : range.count === 1 ? "text-muted" : undefined}
    >
      {text}
    </span>
  );
}

const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";
const cell = "py-3 text-[17px]";

export default function BoardTable({
  players,
  title,
}: {
  players: BoardPlayer[];
  title: string;
}) {
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState("ALL");

  const filtered = players.filter((p) => {
    const matchesSearch =
      !search ||
      p.player.toLowerCase().includes(search.toLowerCase()) ||
      p.school.toLowerCase().includes(search.toLowerCase());
    const matchesPos =
      posFilter === "ALL" || normalizePosition(p.position) === posFilter;
    return matchesSearch && matchesPos;
  });

  // Get unique positions present in data
  const presentPositions = new Set(players.map((p) => normalizePosition(p.position)));
  const visiblePositions = ALL_POSITIONS.filter(
    (p) => p === "ALL" || presentPositions.has(p)
  );
  const hasRanges = players.some((p) => p.rankRange);

  return (
    <div>
      <div className="mt-4 mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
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
        <label className="block w-full sm:w-72">
          <span className="sr-only">Search players or schools</span>
          <input
            type="search"
            placeholder="Search players or schools"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full border-0 border-b border-ink bg-transparent px-0.5 py-2 font-serif text-base italic text-ink placeholder:text-faint focus:border-accent focus:outline-none"
          />
        </label>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} w-11 sm:w-16 pr-3`}>Rk</th>
              <th scope="col" className={`${th} pr-3`}>Player</th>
              <th scope="col" className={`${th} w-12 sm:w-16 pr-3`}>Pos</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Ht</th>
              <th scope="col" className={`${th} hidden md:table-cell w-14 pr-3 text-right`}>Wt</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Age</th>
              <th scope="col" className={`${th} hidden lg:table-cell w-24 pl-6 pr-3`}>Class</th>
              <th scope="col" className={`${th} hidden lg:table-cell w-32 pr-3`}>Projected</th>
              {hasRanges && <th scope="col" className={`${th} w-16 sm:w-36 text-right`}><span className="hidden sm:inline">Range across boards</span><span className="sm:hidden">Range</span></th>}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {filtered.map((p, idx) => (
              <tr key={p.slug + idx} className="board-row border-b border-rule">
                <td className="py-3 pr-3 text-2xl sm:text-[30px] leading-none">{p.rank}</td>
                <th scope="row" className="py-3 pr-3 text-left font-normal">
                  <Link
                    href={`/player/${p.slug}`}
                    className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                  >
                    {p.player}
                  </Link>
                  <span className="label-caps mt-0.5 block text-[11px] sm:text-xs font-medium text-muted">{p.school}</span>
                </th>
                <td className="py-3 pr-3"><PositionBadge position={p.position} /></td>
                <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.height ?? <span className="text-muted">—</span>}</td>
                <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.weight ?? <span className="text-muted">—</span>}</td>
                <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.age != null ? p.age.toFixed(1) : <span className="text-muted">—</span>}</td>
                <td className={`${cell} hidden lg:table-cell pl-6 pr-3`}>{p.year ?? <span className="text-muted">—</span>}</td>
                <td className={`${cell} hidden lg:table-cell pr-3 italic`}>{formatProjection(p.projected) ?? <span className="not-italic text-muted">—</span>}</td>
                {hasRanges && <td className={`${cell} text-right`}><RangeCell range={p.rankRange} /></td>}
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="py-12 text-center font-serif text-lg italic text-muted">
            No players match your search.
          </p>
        )}
      </div>
      <p className="mt-3.5 font-serif text-[15px] italic text-muted">
        Showing {filtered.length} of {players.length} players.
        {hasRanges && " Range is each player's best and worst spot across the boards in the consensus; in red where they differ by more than ten."}
      </p>
    </div>
  );
}

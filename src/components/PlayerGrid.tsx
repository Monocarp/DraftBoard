"use client";

import { useState } from "react";
import Link from "next/link";
import PositionBadge from "./PositionBadge";
import { formatProjection } from "./BoardTable";
import { normalizePosition, ALL_POSITIONS } from "@/lib/types";
import type { PlayerIndex } from "@/lib/types";

const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";
const cell = "py-3 text-[17px]";
const none = <span className="text-muted">—</span>;

export default function PlayerGrid({ players }: { players: PlayerIndex[] }) {
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState("ALL");

  const filtered = players.filter((p) => {
    const matchesSearch =
      !search ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      (p.college || "").toLowerCase().includes(search.toLowerCase());
    const matchesPos =
      posFilter === "ALL" || normalizePosition(p.position) === posFilter;
    return matchesSearch && matchesPos;
  });

  const presentPositions = new Set(players.map((p) => normalizePosition(p.position)));
  const visiblePositions = ALL_POSITIONS.filter(
    (p) => p === "ALL" || presentPositions.has(p)
  );

  return (
    <div>
      {/* Filters */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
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

      {/* Directory */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">All players</caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} pr-3`}>Player</th>
              <th scope="col" className={`${th} w-12 sm:w-16 pr-3`}>Pos</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Ht</th>
              <th scope="col" className={`${th} hidden md:table-cell w-14 pr-3 text-right`}>Wt</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Age</th>
              <th scope="col" className={`${th} hidden md:table-cell w-24 pl-6 pr-3`}>Class</th>
              <th scope="col" className={`${th} w-24 sm:w-32`}>
                <span className="hidden sm:inline">Projected</span>
                <span className="sm:hidden">Proj.</span>
              </th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {filtered.map((p) => {
              // Below md the Ht/Wt/Age/Class columns are hidden; show them under the name instead.
              const bio = [
                p.height,
                p.weight && `${p.weight} lbs`,
                p.age != null && `Age ${p.age.toFixed(1)}`,
                p.year,
              ].filter(Boolean).join(" · ");
              return (
                <tr key={p.slug} className="board-row border-b border-rule">
                  <th scope="row" className="py-3 pr-3 text-left font-normal">
                    <Link
                      href={`/player/${p.slug}`}
                      className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                    >
                      {p.name}
                    </Link>
                    {p.college && (
                      <span className="label-caps mt-0.5 block text-[11px] sm:text-xs font-medium text-muted">{p.college}</span>
                    )}
                    {bio && (
                      <span className="mt-1 block font-serif text-sm text-muted md:hidden">{bio}</span>
                    )}
                  </th>
                  <td className="py-3 pr-3"><PositionBadge position={p.position} /></td>
                  <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.height || none}</td>
                  <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.weight || none}</td>
                  <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.age != null ? p.age.toFixed(1) : none}</td>
                  <td className={`${cell} hidden md:table-cell pl-6 pr-3`}>{p.year || none}</td>
                  <td className={`${cell} italic`}>{formatProjection(p.projected_round) ?? <span className="not-italic text-muted">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <p className="py-12 text-center font-serif text-lg italic text-muted">
            No players match your filters.
          </p>
        )}
      </div>
      <p className="mt-3.5 font-serif text-[15px] italic text-muted">
        Showing {filtered.length} of {players.length} players.
      </p>
    </div>
  );
}

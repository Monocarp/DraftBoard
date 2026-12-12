"use client";

import React, { useState } from "react";
import Link from "next/link";
import PositionBadge from "./PositionBadge";
import { normalizePosition, ALL_POSITIONS } from "@/lib/types";
import type { ExpandedBoardPlayer } from "@/lib/types";
import { getGradeColor, parseGradeValue, PLAIN } from "@/lib/colors";

const th = "label-caps pb-2.5 text-[11px] font-semibold text-muted";
const cell = "py-3 text-[17px]";
const subhead = "label-caps mb-2 border-b border-rule pb-1.5 text-[11px] text-ink";

export default function ExpandedBoardTable({
  players,
  title,
}: {
  players: ExpandedBoardPlayer[];
  title: string;
}) {
  const [search, setSearch] = useState("");
  const [posFilter, setPosFilter] = useState("ALL");
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  const toggleRow = (slug: string) => {
    const newExpanded = new Set(expandedRows);
    if (newExpanded.has(slug)) {
      newExpanded.delete(slug);
    } else {
      newExpanded.add(slug);
    }
    setExpandedRows(newExpanded);
  };

  const expandAll = () => {
    setExpandedRows(new Set(filtered.map((p) => p.slug)));
  };
  const collapseAll = () => {
    setExpandedRows(new Set());
  };

  const filtered = players.filter((p) => {
    const matchesSearch =
      !search ||
      p.player.toLowerCase().includes(search.toLowerCase()) ||
      p.school.toLowerCase().includes(search.toLowerCase());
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
      <div className="mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        {/* Position filter */}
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

        {/* Search */}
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

      {/* Expand/Collapse All */}
      <div className="mb-4 flex gap-5">
        <button
          type="button"
          onClick={expandAll}
          className="label-caps text-xs text-ink underline decoration-rule underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
        >
          Expand all
        </button>
        <button
          type="button"
          onClick={collapseAll}
          className="label-caps text-xs text-ink underline decoration-rule underline-offset-4 transition-colors hover:text-accent hover:decoration-accent"
        >
          Collapse all
        </button>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} w-8 sm:w-10 pr-2 text-left`}>
                <span className="sr-only">Details</span>
              </th>
              <th scope="col" className={`${th} w-11 sm:w-16 pr-3 text-left`}>#</th>
              <th scope="col" className={`${th} pr-3 text-left`}>Player</th>
              <th scope="col" className={`${th} w-12 sm:w-16 pr-3 text-left`}>Pos</th>
              <th scope="col" className={`${th} hidden sm:table-cell pr-3 text-left`}>School</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Age</th>
              <th scope="col" className={`${th} hidden md:table-cell w-24 pl-6 text-left`}>Year</th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {filtered.map((p, idx) => {
              const isExpanded = expandedRows.has(p.slug);
              const detailId = `expanded-${p.slug}-${idx}`;
              return (
                <React.Fragment key={p.slug + idx}>
                  <tr className={`board-row border-b ${isExpanded ? "border-transparent bg-paper-deep" : "border-rule"}`}>
                    <td className="py-3 pr-2">
                      <button
                        type="button"
                        onClick={() => toggleRow(p.slug)}
                        className="-ml-1 p-1 text-muted hover:text-accent transition-colors"
                        aria-label={`${isExpanded ? "Collapse" : "Expand"} ${p.player}`}
                        aria-expanded={isExpanded}
                        aria-controls={isExpanded ? detailId : undefined}
                      >
                        <svg
                          className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-90" : ""}`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          aria-hidden="true"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 5l7 7-7 7" />
                        </svg>
                      </button>
                    </td>
                    <td className="py-3 pr-3 text-2xl sm:text-[30px] leading-none">{p.rank}</td>
                    <th scope="row" className="py-3 pr-3 text-left font-normal">
                      <Link
                        href={`/player/${p.slug}`}
                        className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                      >
                        {p.player}
                      </Link>
                      {p.school && (
                        <span className="label-caps mt-0.5 block text-[11px] font-medium text-muted sm:hidden">{p.school}</span>
                      )}
                    </th>
                    <td className="py-3 pr-3">
                      <PositionBadge position={p.position} />
                    </td>
                    <td className="label-caps hidden sm:table-cell py-3 pr-3 text-xs font-medium text-muted">
                      {p.school || "—"}
                    </td>
                    <td className={`${cell} hidden md:table-cell pr-3 text-right`}>
                      {p.age != null ? p.age.toFixed(1) : <span className="text-muted">—</span>}
                    </td>
                    <td className={`${cell} hidden md:table-cell pl-6`}>
                      {p.year ?? <span className="text-muted">—</span>}
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr key={`${p.slug}-expanded`} id={detailId} className="border-b border-rule">
                      <td colSpan={7} className="bg-paper-deep px-3 pb-5 pt-1 sm:px-10">
                        <div className="flex flex-col items-start gap-5 sm:flex-row sm:gap-10">
                          {/* Grades */}
                          {Object.keys(p.grades).length > 0 && (
                            <div className="w-full sm:w-auto sm:min-w-[150px]">
                              <h4 className={subhead}>Grades</h4>
                              <dl>
                                {Object.entries(p.grades).map(([source, grade]) => {
                                  const num = parseGradeValue(grade);
                                  const color = num != null ? getGradeColor(source, num) : PLAIN;
                                  return (
                                    <div key={source} className="flex items-baseline justify-between gap-6 py-0.5">
                                      <dt className="label-caps text-[11px] text-muted">{source}</dt>
                                      <dd className={`text-right text-base ${color}`}>
                                        {grade === "TBD" ? <span className="text-muted">—</span> : grade}
                                      </dd>
                                    </div>
                                  );
                                })}
                              </dl>
                            </div>
                          )}

                          {/* Ranks */}
                          {Object.keys(p.ranks).length > 0 && (
                            <div className="w-full sm:w-auto sm:min-w-[150px]">
                              <h4 className={subhead}>Rankings</h4>
                              <dl>
                                {Object.entries(p.ranks).map(([source, rank]) => (
                                  <div key={source} className="flex items-baseline justify-between gap-6 py-0.5">
                                    <dt className="label-caps text-[11px] text-muted">{source}</dt>
                                    <dd className="text-right text-base text-ink">#{rank}</dd>
                                  </div>
                                ))}
                              </dl>
                            </div>
                          )}

                          {/* Summary */}
                          {p.summary && (
                            <div className="w-full flex-1 sm:w-auto">
                              <h4 className={subhead}>Summary</h4>
                              <p className="max-w-prose font-serif text-base leading-relaxed text-ink">
                                {p.summary}
                              </p>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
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
      </p>
    </div>
  );
}

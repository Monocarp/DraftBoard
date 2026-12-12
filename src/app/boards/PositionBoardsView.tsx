"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { PositionBoardPlayer } from "@/lib/types";
import { getGradeColor, getPffColorByPercentile, parseGradeValue, PLAIN } from "@/lib/colors";
import { formatProjection } from "@/components/BoardTable";
import {
  setUserPositionRanks,
  clearUserPositionRanks,
} from "@/app/user-board/actions";

const BOARD_ORDER = ["CB", "DT", "ED", "LB", "IOL", "OT", "SAF", "TE", "WR"];

const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";
const cell = "py-3 text-[17px]";

type UserRanksMap = Record<string, Array<{ player_id: string; slug: string; rank: number }>> | null;

export default function PositionBoardsView({
  boards,
  userRanks,
  isLoggedIn,
}: {
  boards: Record<string, PositionBoardPlayer[]>;
  userRanks?: UserRanksMap;
  isLoggedIn?: boolean;
}) {
  const [activeBoard, setActiveBoard] = useState(BOARD_ORDER[0]);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [myMode, setMyMode] = useState(false);
  const [localUserOrder, setLocalUserOrder] = useState<Record<string, string[]>>(() => {
    // Initialise from server-provided userRanks
    if (!userRanks) return {};
    const out: Record<string, string[]> = {};
    for (const [group, entries] of Object.entries(userRanks)) {
      out[group] = entries.sort((a, b) => a.rank - b.rank).map((e) => e.slug);
    }
    return out;
  });
  const [isPending, startTransition] = useTransition();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const toggleRow = (slug: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(slug)) next.delete(slug);
      else next.add(slug);
      return next;
    });
  };

  const defaultPlayers = boards[activeBoard] || [];

  // Build ordered player list for "My Rankings" mode
  const getUserOrderedPlayers = (): PositionBoardPlayer[] => {
    const slugOrder = localUserOrder[activeBoard];
    if (!slugOrder || slugOrder.length === 0) return [];
    const bySlug = new Map(defaultPlayers.map((p) => [p.slug, p]));
    return slugOrder
      .map((slug) => bySlug.get(slug))
      .filter(Boolean) as PositionBoardPlayer[];
  };

  const players = myMode && isLoggedIn ? getUserOrderedPlayers() : defaultPlayers;
  const hasUserRanks = !!(localUserOrder[activeBoard]?.length);
  const isDraggable = !!(myMode && isLoggedIn && hasUserRanks);

  const toggleExpandAll = () => {
    if (expandedRows.size === players.length) {
      setExpandedRows(new Set());
    } else {
      setExpandedRows(new Set(players.map((p) => p.slug)));
    }
  };

  const allExpanded = expandedRows.size === players.length && players.length > 0;

  // ─── My Rankings: Copy from default ─────────────────────────────────────
  const handleCopyDefault = () => {
    const slugs = defaultPlayers.map((p) => p.slug);
    setLocalUserOrder((prev) => ({ ...prev, [activeBoard]: slugs }));
    startTransition(async () => {
      await setUserPositionRanks(activeBoard, slugs);
    });
  };

  // ─── My Rankings: Clear ─────────────────────────────────────────────────
  const handleClear = () => {
    setLocalUserOrder((prev) => ({ ...prev, [activeBoard]: [] }));
    startTransition(async () => {
      await clearUserPositionRanks(activeBoard);
    });
  };

  // ─── Drag & Drop for My Rankings ────────────────────────────────────────
  const handleDragStart = (idx: number) => setDragIdx(idx);

  const handleDragOver = (e: React.DragEvent, idx: number) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDrop = (dropIdx: number) => {
    if (dragIdx === null || dragIdx === dropIdx) {
      setDragIdx(null);
      setDragOverIdx(null);
      return;
    }

    const currentOrder = localUserOrder[activeBoard] || [];
    const next = [...currentOrder];
    const [moved] = next.splice(dragIdx, 1);
    next.splice(dropIdx, 0, moved);

    setLocalUserOrder((prev) => ({ ...prev, [activeBoard]: next }));
    setDragIdx(null);
    setDragOverIdx(null);

    startTransition(async () => {
      await setUserPositionRanks(activeBoard, next);
    });
  };

  const handleDragEnd = () => {
    setDragIdx(null);
    setDragOverIdx(null);
  };

  // ─── My Rankings: Remove player ─────────────────────────────────────────
  const handleRemoveFromRanks = (slug: string) => {
    const next = (localUserOrder[activeBoard] || []).filter((s) => s !== slug);
    setLocalUserOrder((prev) => ({ ...prev, [activeBoard]: next }));
    startTransition(async () => {
      await setUserPositionRanks(activeBoard, next);
    });
  };

  return (
    <div>
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Scouting</p>
        <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
          Position Boards
        </h1>
        <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-muted">
          Detailed positional scouting boards with grades, PFF scores, athletic data, and scouting notes.
        </p>
      </header>

      {/* Board selector */}
      <div className="mb-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div role="group" aria-label="Position group" className="flex flex-wrap gap-0.5">
          {BOARD_ORDER.filter((pos) => boards[pos]).map((pos) => {
            const active = activeBoard === pos;
            return (
              <button
                key={pos}
                type="button"
                aria-pressed={active}
                onClick={() => { setActiveBoard(pos); setExpandedRows(new Set()); }}
                className={`label-caps px-2.5 py-2 text-xs transition-colors ${
                  active ? "bg-ink text-paper" : "text-ink hover:bg-paper-deep"
                }`}
              >
                {pos}{" "}
                <span className={`ml-0.5 font-medium tabular-nums ${active ? "text-paper/70" : "text-muted"}`}>
                  {boards[pos].length}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={toggleExpandAll}
          className="label-caps py-2 text-xs text-muted transition-colors hover:text-ink"
        >
          {allExpanded ? "Collapse All" : "Expand All"}
        </button>
      </div>

      {/* My Rankings toggle + controls */}
      {isLoggedIn && (
        <div className="mb-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          <button
            type="button"
            aria-pressed={myMode}
            onClick={() => setMyMode((v) => !v)}
            className={`label-caps border border-ink px-4 py-2.5 text-[13px] transition-colors ${
              myMode ? "bg-ink text-paper" : "text-ink hover:bg-paper-deep"
            }`}
          >
            {myMode && <span aria-hidden="true">✓ </span>}My Rankings
          </button>

          {myMode && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <button
                type="button"
                onClick={handleCopyDefault}
                className="label-caps py-2 text-xs text-ink transition-colors hover:text-accent"
              >
                Copy Default Order
              </button>
              {hasUserRanks && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="label-caps py-2 text-xs text-accent transition-colors hover:text-ink"
                >
                  Clear My Ranks
                </button>
              )}
            </div>
          )}

          {isPending && (
            <span className="font-serif text-[15px] italic text-muted">Saving...</span>
          )}
        </div>
      )}

      {/* Empty state for My Rankings */}
      {myMode && isLoggedIn && !hasUserRanks && (
        <div className="mb-6 py-8 text-center">
          <p className="mb-4 font-serif text-lg italic text-muted">
            You haven&apos;t ranked {activeBoard} players yet.
          </p>
          <button
            type="button"
            onClick={handleCopyDefault}
            className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent"
          >
            Start from Default Order
          </button>
        </div>
      )}

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">
            {activeBoard} position board{myMode && isLoggedIn ? " (your ranking)" : ""}
          </caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              {isDraggable && (
                <th scope="col" className={`${th} w-7 pr-2`}><span className="sr-only">Drag to reorder</span></th>
              )}
              <th scope="col" className={`${th} w-8 pr-2`}><span className="sr-only">Details</span></th>
              <th scope="col" className={`${th} w-11 sm:w-14 pr-3`}>#</th>
              <th scope="col" className={`${th} pr-3`}>Player</th>
              <th scope="col" className={`${th} hidden md:table-cell pr-3 text-right`}>Ht / Wt</th>
              <th scope="col" className={`${th} hidden md:table-cell w-16 pr-3 text-right`}>Age</th>
              <th scope="col" className={`${th} hidden lg:table-cell w-36 pl-6 pr-3`}>Prj Round</th>
              <th scope="col" className={`${th} hidden lg:table-cell pr-3`}>Role</th>
              {isDraggable && (
                <th scope="col" className={`${th} w-8`}><span className="sr-only">Remove</span></th>
              )}
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {players.map((p, idx) => {
              const isExpanded = expandedRows.has(p.slug);
              const colSpan = isDraggable ? 9 : 7;
              return (
                <PlayerRow
                  key={p.slug + idx}
                  player={p}
                  rank={idx + 1}
                  isExpanded={isExpanded}
                  onToggle={() => toggleRow(p.slug)}
                  draggable={isDraggable}
                  isDragging={dragIdx === idx}
                  isDragOver={dragOverIdx === idx}
                  onDragStart={() => handleDragStart(idx)}
                  onDragOver={(e) => handleDragOver(e, idx)}
                  onDrop={() => handleDrop(idx)}
                  onDragEnd={handleDragEnd}
                  onRemove={isDraggable ? () => handleRemoveFromRanks(p.slug) : undefined}
                  colSpan={colSpan}
                />
              );
            })}
          </tbody>
        </table>
        {players.length === 0 && !myMode && (
          <p className="py-12 text-center font-serif text-lg italic text-muted">No players on this board.</p>
        )}
      </div>
      <p className="mt-3.5 font-serif text-[15px] italic text-muted">
        {players.length} players on the {activeBoard} board{myMode && isLoggedIn ? " (your ranking)" : ""}
      </p>
    </div>
  );
}

function PlayerRow({
  player: p,
  rank,
  isExpanded,
  onToggle,
  draggable,
  isDragging,
  isDragOver,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
  onRemove,
  colSpan,
}: {
  player: PositionBoardPlayer;
  rank: number;
  isExpanded: boolean;
  onToggle: () => void;
  draggable?: boolean;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStart?: () => void;
  onDragOver?: (e: React.DragEvent) => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onRemove?: () => void;
  colSpan?: number;
}) {
  return (
    <>
      <tr
        draggable={draggable}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDrop={onDrop}
        onDragEnd={onDragEnd}
        className={`board-row border-b border-rule ${
          draggable ? "cursor-grab active:cursor-grabbing" : ""
        } ${
          isDragging
            ? "opacity-40"
            : isDragOver
              ? "border-t-2 border-t-ink bg-paper-deep"
              : isExpanded
                ? "bg-paper-deep"
                : ""
        }`}
      >
        {draggable && (
          <td className="py-3 pr-2 text-muted">
            <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M4 8h16M4 16h16" />
            </svg>
          </td>
        )}
        <td className="py-3 pr-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={isExpanded}
            aria-label={`${isExpanded ? "Collapse" : "Expand"} ${p.name}`}
            className="-ml-1 p-1 text-muted transition-colors hover:text-accent"
          >
            <svg
              aria-hidden="true"
              className={`h-4 w-4 transition-transform ${isExpanded ? "rotate-90" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </td>
        <td className="py-3 pr-3 text-2xl sm:text-[30px] leading-none">{draggable ? rank : (p.pos_rank ?? rank)}</td>
        <th scope="row" className="py-3 pr-3 text-left font-normal">
          <Link
            href={`/player/${p.slug}`}
            className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink transition-colors hover:text-accent"
          >
            {p.name}
          </Link>
          {p.school && (
            <span className="label-caps mt-0.5 block text-[11px] sm:text-xs font-medium text-muted">{p.school}</span>
          )}
        </th>
        <td className={`${cell} hidden md:table-cell whitespace-nowrap pr-3 text-right`}>
          {p.height && p.weight ? `${p.height} / ${p.weight}` : p.height || p.weight || <span className="text-muted">—</span>}
        </td>
        <td className={`${cell} hidden md:table-cell pr-3 text-right`}>{p.age || <span className="text-muted">—</span>}</td>
        <td className={`${cell} hidden lg:table-cell pl-6 pr-3 italic`}>
          {formatProjection(p.projected_round) ?? <span className="not-italic text-muted">—</span>}
        </td>
        <td className={`${cell} hidden lg:table-cell pr-3`}>{p.projected_role || <span className="text-muted">—</span>}</td>
        {draggable && (
          <td className="py-3 text-right">
            <button
              type="button"
              onClick={onRemove}
              title="Remove from my rankings"
              aria-label={`Remove ${p.name} from my rankings`}
              className="p-1 text-muted transition-colors hover:text-accent"
            >
              <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </td>
        )}
      </tr>
      {isExpanded && (
        <tr className="border-b border-rule">
          <td colSpan={colSpan ?? 7} className="p-0">
            <ExpandedDetails player={p} />
          </td>
        </tr>
      )}
    </>
  );
}

/** Small label-caps heading over a block in the expanded row, with an ink rule under it. */
function SubHeading({ children, className = "text-ink" }: { children: React.ReactNode; className?: string }) {
  return <h4 className={`label-caps border-b border-ink pb-1.5 text-xs ${className}`}>{children}</h4>;
}

function StatBlock({
  title,
  data,
  mode,
}: {
  title: string;
  data: Record<string, unknown>;
  mode: "grades" | "pff" | "athletic";
}) {
  const entries = Object.entries(data).filter(([, v]) => v != null && v !== "TBD" && v !== "#N/A");
  if (entries.length === 0) return null;

  return (
    <div>
      <SubHeading>{title}</SubHeading>
      <dl className="divide-y divide-rule">
        {entries.map(([label, raw]) => {
          // Handle {value, percentile} objects from PFF scores
          const isObj = typeof raw === "object" && raw !== null && "value" in (raw as Record<string, unknown>);
          const displayVal = isObj ? (raw as { value: string | number }).value : raw;
          const percentile = isObj ? (raw as { percentile?: number }).percentile : undefined;

          let colorClass = PLAIN;

          if (mode === "pff" && percentile != null && !isNaN(percentile)) {
            // PFF scores: use within-board percentile (0–1, 1.0 = best)
            // Neutral stats get no color
            colorClass = getPffColorByPercentile(label, percentile);
          } else if (mode === "grades") {
            // Grades: detect scale from source name
            const num = parseGradeValue(displayVal);
            if (num != null) colorClass = getGradeColor(label, num);
          } else if (mode === "athletic") {
            // Athletic scores: no coloring (all TBD currently)
            colorClass = PLAIN;
          }

          return (
            <div key={label} className="flex items-baseline justify-between gap-2 py-1">
              <dt className="label-caps text-[11px] text-muted">{label}</dt>
              <dd className={`text-[15px] tabular-nums ${colorClass}`}>{String(displayVal)}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function RankingsBlock({
  title,
  data,
}: {
  title: string;
  data: Record<string, string | number>;
}) {
  const entries = Object.entries(data).filter(([, v]) => v != null && v !== "TBD" && v !== "#N/A");
  if (entries.length === 0) return null;

  // Show Avg first, then individual sources sorted alphabetically
  const avg = entries.find(([k]) => k === "Avg");
  const rest = entries.filter(([k]) => k !== "Avg").sort((a, b) => a[0].localeCompare(b[0]));

  return (
    <div className="w-full sm:w-28">
      <SubHeading className="whitespace-nowrap text-ink">{title}</SubHeading>
      <dl className="divide-y divide-rule">
        {avg && (
          <div className="flex items-baseline justify-between gap-2 py-1">
            <dt className="label-caps text-[11px] text-ink">Avg</dt>
            <dd className="text-[15px] font-bold tabular-nums text-ink">{typeof avg[1] === "number" ? avg[1].toFixed(1) : avg[1]}</dd>
          </div>
        )}
        {rest.map(([label, value]) => {
          const displayValue = typeof value === "number" ? Math.round(value) : value;
          return (
            <div key={label} className="flex items-baseline justify-between gap-2 py-1">
              <dt className="label-caps text-[11px] text-muted">{label}</dt>
              <dd className="text-[15px] tabular-nums text-ink">{displayValue}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

function BulletList({ title, text, variant }: { title: string; text: string; variant?: "strength" | "weakness" }) {
  // Text comes as "• Item 1\n• Item 2\n..."
  const items = text
    .split("\n")
    .map((s) => s.replace(/^[•\-]\s*/, "").trim())
    .filter(Boolean);

  const headingColor = variant === "strength" ? "text-grade-great" : variant === "weakness" ? "text-accent" : "text-ink";

  return (
    <div>
      <SubHeading className={headingColor}>{title}</SubHeading>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-[15px] leading-snug text-ink marker:text-muted">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function ExpandedDetails({ player: p }: { player: PositionBoardPlayer }) {
  return (
    <div className="bg-paper-deep px-4 py-5 sm:px-6 sm:py-6">
      <div className="grid grid-cols-1 gap-x-6 gap-y-6 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-8">
        {/* Grades */}
        <StatBlock title="Grades" data={p.grades} mode="grades" />

        {/* PFF Scores */}
        <StatBlock title="PFF Scores" data={p.pff_scores} mode="pff" />

        {/* Athletic Scores */}
        <StatBlock title="Athletic Scores" data={p.athletic_scores} mode="athletic" />

        {/* Strengths */}
        {p.strengths && <div className="lg:col-span-2"><BulletList title="Strengths" text={p.strengths} variant="strength" /></div>}

        {/* Weaknesses */}
        {p.weaknesses && <div className="lg:col-span-2"><BulletList title="Weaknesses" text={p.weaknesses} variant="weakness" /></div>}

        {/* Overall Rankings */}
        <RankingsBlock title="Overall Rank" data={p.overall_rankings} />

        {/* Positional Rankings */}
        <RankingsBlock title="POS Rank" data={p.pos_rankings} />
      </div>
    </div>
  );
}

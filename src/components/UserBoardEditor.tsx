"use client";

import { useState, useRef, useCallback, useTransition } from "react";
import Link from "next/link";
import PositionBadge from "./PositionBadge";
import type { BoardPlayer } from "@/lib/types";
import {
  addToUserBoard,
  removeFromUserBoard,
  reorderUserBoard,
  searchPlayersForBoard,
  populateUserBoard,
} from "@/app/user-board/actions";

type SearchResult = { slug: string; name: string; position: string | null; college: string | null };

export default function UserBoardEditor({
  initialPlayers,
  consensusBoard,
}: {
  initialPlayers: BoardPlayer[];
  consensusBoard?: BoardPlayer[];
}) {
  const [players, setPlayers] = useState(initialPlayers);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [isPending, startTransition] = useTransition();
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const searchTimeout = useRef<NodeJS.Timeout | null>(null);

  const handleCopyConsensus = () => {
    if (!consensusBoard?.length) return;
    setPlayers(consensusBoard.map((p, i) => ({ ...p, rank: i + 1 })));
    startTransition(async () => {
      await populateUserBoard(consensusBoard.map((p) => p.slug));
    });
  };

  const handleSearch = useCallback((value: string) => {
    setSearch(value);
    if (searchTimeout.current) clearTimeout(searchTimeout.current);

    if (value.length < 2) {
      setSearchResults([]);
      return;
    }

    setSearching(true);
    searchTimeout.current = setTimeout(async () => {
      const results = await searchPlayersForBoard(value);
      // Filter out players already on the board
      const slugsOnBoard = new Set(players.map((p) => p.slug));
      setSearchResults(results.filter((r) => !slugsOnBoard.has(r.slug)));
      setSearching(false);
    }, 300);
  }, [players]);

  const handleAdd = (result: SearchResult) => {
    // Optimistically add to local state
    const newPlayer: BoardPlayer = {
      rank: players.length + 1,
      player: result.name,
      position: result.position ?? "",
      school: result.college ?? "",
      slug: result.slug,
    };
    setPlayers((prev) => [...prev, newPlayer]);
    setSearch("");
    setSearchResults([]);
    setShowSearch(false);

    startTransition(async () => {
      const res = await addToUserBoard(result.slug);
      if (res.error) {
        // Revert on error
        setPlayers((prev) => prev.filter((p) => p.slug !== result.slug));
      }
    });
  };

  const handleRemove = (slug: string) => {
    const removed = players.find((p) => p.slug === slug);
    setPlayers((prev) => {
      const next = prev.filter((p) => p.slug !== slug);
      return next.map((p, i) => ({ ...p, rank: i + 1 }));
    });

    startTransition(async () => {
      const res = await removeFromUserBoard(slug);
      if (res.error && removed) {
        // Revert on error
        setPlayers((prev) => [...prev, removed].sort((a, b) => a.rank - b.rank));
      }
    });
  };

  // ─── Drag & Drop ──────────────────────────────────────────────────────────

  const handleDragStart = (idx: number) => {
    setDragIdx(idx);
  };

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

    setPlayers((prev) => {
      const next = [...prev];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(dropIdx, 0, moved);
      return next.map((p, i) => ({ ...p, rank: i + 1 }));
    });

    const reordered = (() => {
      const next = [...players];
      const [moved] = next.splice(dragIdx, 1);
      next.splice(dropIdx, 0, moved);
      return next;
    })();

    startTransition(async () => {
      const res = await reorderUserBoard(reordered.map((p) => p.slug));
      if (res?.error) {
        setSaveError("Failed to save order. Changes reverted.");
        setPlayers(players); // revert to pre-drag state
        setTimeout(() => setSaveError(null), 4000);
      }
    });

    setDragIdx(null);
    setDragOverIdx(null);
  };

  const handleDragEnd = () => {
    setDragIdx(null);
    setDragOverIdx(null);
  };

  const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";
  const primaryBtn =
    "label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
  const secondaryBtn =
    "label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep whitespace-nowrap";

  return (
    <div>
      {/* Toolbar */}
      <div className="mb-5 flex flex-col sm:flex-row sm:items-center gap-3">
        {/* Add player search */}
        <div className="relative flex-1">
          {showSearch ? (
            <div className="relative">
              <label className="block">
                <span className="sr-only">Search players to add</span>
                <input
                  type="text"
                  placeholder="Search players to add"
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  autoFocus
                  className="w-full border-0 border-b border-ink bg-transparent py-2 pl-0.5 pr-9 font-serif text-base italic text-ink placeholder:text-faint focus:border-accent focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => { setShowSearch(false); setSearch(""); setSearchResults([]); }}
                className="absolute right-0 top-1/2 -translate-y-1/2 px-2 py-1 font-serif text-xl leading-none text-muted hover:text-ink transition-colors"
              >
                <span aria-hidden="true">×</span>
                <span className="sr-only">Close search</span>
              </button>

              {/* Search results dropdown */}
              {(searchResults.length > 0 || searching) && (
                <div className="absolute top-full left-0 right-0 z-50 mt-1 max-h-60 overflow-y-auto border border-rule bg-paper-light">
                  {searching ? (
                    <p className="px-4 py-3 font-serif text-[15px] italic text-muted">Searching…</p>
                  ) : (
                    searchResults.map((r) => (
                      <button
                        key={r.slug}
                        type="button"
                        onClick={() => handleAdd(r)}
                        className="flex w-full items-center gap-3 border-b border-rule px-4 py-2.5 text-left transition-colors last:border-0 hover:bg-paper-deep"
                      >
                        <PositionBadge position={r.position} />
                        <span className="font-serif text-base font-semibold text-ink">{r.name}</span>
                        <span className="label-caps ml-auto text-[11px] text-muted">{r.college}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowSearch(true)}
              className={`${primaryBtn} w-full sm:w-auto`}
            >
              Add Player
            </button>
          )}
        </div>

        {consensusBoard && consensusBoard.length > 0 && (
          <button type="button" onClick={handleCopyConsensus} className={secondaryBtn}>
            Copy Consensus Board
          </button>
        )}

        {players.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setPlayers([]);
              startTransition(async () => {
                await populateUserBoard([]);
              });
            }}
            className="label-caps self-start sm:self-auto px-1 py-2.5 text-[13px] text-accent underline-offset-4 hover:underline whitespace-nowrap"
          >
            Clear Board
          </button>
        )}

        <p className="font-serif text-[15px] italic text-muted sm:self-center">
          {players.length} player{players.length !== 1 ? "s" : ""} · Drag to reorder
        </p>
      </div>

      {/* Board table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <caption className="sr-only">My board</caption>
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} w-7 sm:w-9`}><span className="sr-only">Drag handle</span></th>
              <th scope="col" className={`${th} w-10 sm:w-14 pr-3`}>#</th>
              <th scope="col" className={`${th} pr-3`}>Player</th>
              <th scope="col" className={`${th} w-12 sm:w-16 pr-3`}>Pos</th>
              <th scope="col" className={`${th} w-10`}><span className="sr-only">Remove</span></th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-b-ink">
            {players.map((p, idx) => (
              <tr
                key={p.slug}
                draggable
                onDragStart={() => handleDragStart(idx)}
                onDragOver={(e) => handleDragOver(e, idx)}
                onDrop={() => handleDrop(idx)}
                onDragEnd={handleDragEnd}
                className={`board-row border-b border-rule cursor-grab active:cursor-grabbing ${
                  dragIdx === idx
                    ? "opacity-40"
                    : dragOverIdx === idx
                      ? "bg-paper-deep border-t-2 border-t-ink"
                      : ""
                }`}
              >
                <td className="py-3 pr-2 align-middle">
                  <span aria-hidden="true" className="select-none text-lg leading-none text-muted">⠿</span>
                </td>
                <td className="py-3 pr-3 text-xl sm:text-2xl leading-none">{idx + 1}</td>
                <th scope="row" className="py-3 pr-3 text-left font-normal">
                  <Link
                    href={`/player/${p.slug}`}
                    className="block text-lg sm:text-[21px] font-semibold leading-tight text-ink hover:text-accent transition-colors"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {p.player}
                  </Link>
                  {p.school && (
                    <span className="label-caps mt-0.5 block text-[11px] sm:text-xs font-medium text-muted">{p.school}</span>
                  )}
                </th>
                <td className="py-3 pr-3">
                  <PositionBadge position={p.position} />
                </td>
                <td className="py-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleRemove(p.slug)}
                    className="px-2 py-1 font-serif text-xl leading-none text-muted hover:text-accent transition-colors"
                    title="Remove from board"
                  >
                    <span aria-hidden="true">×</span>
                    <span className="sr-only">Remove {p.player} from board</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {players.length === 0 && (
          <div className="border-b-[1.5px] border-ink py-14 text-center">
            <p className="font-serif text-lg italic text-muted">Your board is empty.</p>
            <p className="mt-1 font-serif text-[15px] italic text-muted">
              Click &ldquo;Add Player&rdquo; above to start building your personal big board.
            </p>
            {consensusBoard && consensusBoard.length > 0 && (
              <button type="button" onClick={handleCopyConsensus} className={`${primaryBtn} mt-5`}>
                Start from Consensus Board
              </button>
            )}
          </div>
        )}
      </div>

      <div aria-live="polite">
        {isPending && (
          <p className="mt-2.5 font-serif text-sm italic text-muted animate-pulse">Saving…</p>
        )}
        {saveError && (
          <p className="mt-2.5 font-serif text-sm text-accent">{saveError}</p>
        )}
      </div>
    </div>
  );
}

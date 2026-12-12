"use client";

import { useState, useCallback } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  useSortable,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { searchPlayers } from "./actions";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface BoardEntry {
  id: string;
  rank: number;
  playerName: string;
  position: string | null;
  college: string | null;
  slug: string;
}

interface SearchResult {
  slug: string;
  name: string;
  position: string | null;
  college: string | null;
}

// ─── Sortable Row ───────────────────────────────────────────────────────────

function SortableRow({
  entry,
  index,
  onRemove,
  removing,
}: {
  entry: BoardEntry;
  index: number;
  onRemove: (id: string) => void;
  removing: string | null;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    isOver,
  } = useSortable({ id: entry.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
    zIndex: isDragging ? 50 : undefined,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      className={`border-b border-rule ${
        isDragging
          ? "bg-paper-deep"
          : isOver
            ? "bg-paper-deep border-t-2 border-t-ink"
            : "board-row"
      }`}
    >
      {/* Drag handle */}
      <td className="w-10 py-2 pr-2">
        <button
          {...attributes}
          {...listeners}
          className="cursor-grab active:cursor-grabbing p-1 text-muted hover:text-ink touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
          title="Drag to reorder"
        >
          <span className="sr-only">Drag to reorder {entry.playerName}</span>
          <svg aria-hidden="true" className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
            <circle cx="9" cy="6" r="1.5" />
            <circle cx="15" cy="6" r="1.5" />
            <circle cx="9" cy="12" r="1.5" />
            <circle cx="15" cy="12" r="1.5" />
            <circle cx="9" cy="18" r="1.5" />
            <circle cx="15" cy="18" r="1.5" />
          </svg>
        </button>
      </td>
      <td className="w-12 py-2 pr-3 text-center text-[15px] text-muted">
        {index + 1}
      </td>
      <td className="py-2 pr-3">
        <a
          href={`/player/${entry.slug}`}
          target="_blank"
          className="text-[15px] font-semibold text-ink hover:text-accent transition-colors"
        >
          {entry.playerName}
        </a>
      </td>
      <td className="py-2 pr-3"><span className="label-caps text-[13px] text-ink">{entry.position ?? <span className="text-muted">—</span>}</span></td>
      <td className="label-caps hidden py-2 pr-3 text-[11px] text-muted sm:table-cell">{entry.college ?? "—"}</td>
      <td className="w-16 py-2 text-right">
        <button
          type="button"
          onClick={() => onRemove(entry.id)}
          disabled={removing === entry.id}
          className="p-1 text-muted hover:text-accent transition-colors disabled:cursor-not-allowed disabled:opacity-30"
          title="Remove from board"
        >
          <span className="sr-only">Remove {entry.playerName} from board</span>
          <svg aria-hidden="true" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
          </svg>
        </button>
      </td>
    </tr>
  );
}

// ─── Player Search ──────────────────────────────────────────────────────────

function PlayerSearch({
  onAdd,
  adding,
  draftYear,
}: {
  onAdd: (slug: string) => void;
  adding: boolean;
  draftYear: number;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);

  const handleSearch = useCallback(async (q: string) => {
    setQuery(q);
    if (q.length < 2) {
      setResults([]);
      setOpen(false);
      return;
    }
    setSearching(true);
    const res = await searchPlayers(q, draftYear);
    setResults(res);
    setOpen(true);
    setSearching(false);
  }, [draftYear]);

  return (
    <div className="relative">
      <div className="flex gap-2">
        <label className="relative block flex-1">
          <span className="sr-only">Search player to add</span>
          <input
            type="text"
            placeholder="Search player to add…"
            value={query}
            onChange={(e) => handleSearch(e.target.value)}
            onFocus={() => results.length > 0 && setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 200)}
            className="w-full border-0 border-b border-ink bg-transparent py-2 pl-0.5 pr-8 font-serif text-base italic text-ink placeholder:text-faint transition-colors focus:border-accent focus:outline-none"
          />
          {searching && (
            <span className="absolute right-1 top-1/2 -translate-y-1/2 font-serif text-sm text-muted">
              …
            </span>
          )}
        </label>
      </div>

      {/* Dropdown */}
      {open && results.length > 0 && (
        <div className="absolute z-40 mt-1 w-full max-h-60 overflow-y-auto border border-rule bg-paper-light">
          {results.map((p) => (
            <button
              key={p.slug}
              type="button"
              disabled={adding}
              onClick={() => {
                onAdd(p.slug);
                setQuery("");
                setResults([]);
                setOpen(false);
              }}
              className="flex w-full items-center justify-between gap-3 border-b border-rule px-4 py-2.5 text-left transition-colors last:border-0 hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>
                <span className="font-serif text-[15px] font-semibold text-ink">{p.name}</span>
                {p.position && <span className="label-caps ml-2 text-[12px] text-ink">{p.position}</span>}
              </span>
              <span className="label-caps text-[11px] text-muted">{p.college}</span>
            </button>
          ))}
        </div>
      )}

      {open && query.length >= 2 && results.length === 0 && !searching && (
        <div className="absolute z-40 mt-1 w-full border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] italic text-muted">
          No players found
        </div>
      )}
    </div>
  );
}

// ─── Main Board Editor ──────────────────────────────────────────────────────

export function SortableBoardEditor({
  initialEntries,
  boardLabel,
  draftYear,
  onReorder,
  onAdd,
  onRemove,
}: {
  initialEntries: BoardEntry[];
  boardLabel: string;
  /** Class being edited: the add-player search only finds players in it. */
  draftYear: number;
  onReorder: (orderedIds: string[]) => Promise<void>;
  onAdd: (playerSlug: string) => Promise<{ error?: string; success?: boolean }>;
  onRemove: (entryId: string) => Promise<{ error?: string; success?: boolean }>;
}) {
  const [entries, setEntries] = useState(initialEntries);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; message: string } | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  async function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = entries.findIndex((e) => e.id === active.id);
    const newIndex = entries.findIndex((e) => e.id === over.id);
    const reordered = arrayMove(entries, oldIndex, newIndex);

    // Optimistic update
    setEntries(reordered);
    setSaving(true);

    try {
      await onReorder(reordered.map((e) => e.id));
    } catch {
      setEntries(entries); // rollback
    }
    setSaving(false);
  }

  async function handleAdd(playerSlug: string) {
    setAdding(true);
    setFeedback(null);
    const result = await onAdd(playerSlug);
    if (result?.error) {
      setFeedback({ type: "error", message: result.error });
    } else {
      setFeedback({ type: "success", message: "Player added" });
      // Refresh the page to get updated data
      window.location.reload();
    }
    setAdding(false);
  }

  async function handleRemove(entryId: string) {
    setRemoving(entryId);
    setFeedback(null);
    // Optimistic remove
    const prev = entries;
    setEntries(entries.filter((e) => e.id !== entryId));

    const result = await onRemove(entryId);
    if (result?.error) {
      setEntries(prev);
      setFeedback({ type: "error", message: result.error });
    }
    setRemoving(null);
  }

  const th = "label-caps pb-2.5 text-left text-[11px] font-semibold text-muted";

  return (
    <div>
      <div className="mb-4 flex items-center justify-between border-t border-ink pt-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="font-serif text-2xl font-semibold text-ink">{boardLabel}</h2>
          <span className="font-serif text-[15px] italic tabular-nums text-muted">{entries.length} players</span>
          <span aria-live="polite">
            {saving && <span className="font-serif text-sm italic text-muted animate-pulse">Saving…</span>}
          </span>
        </div>
      </div>

      {/* Add player */}
      <div className="mb-4">
        <PlayerSearch onAdd={handleAdd} adding={adding} draftYear={draftYear} />
      </div>

      <div aria-live="polite">
        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : undefined}
            className="mb-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink"
          >
            <span
              className={`label-caps mr-2 text-[11px] ${
                feedback.type === "error" ? "text-accent" : "text-grade-great"
              }`}
            >
              {feedback.type === "error" ? "Error" : "Done"}
            </span>
            {feedback.message}
          </div>
        )}
      </div>

      {/* Board table */}
      <div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-serif tabular-nums">
            <caption className="sr-only">{boardLabel}</caption>
            <thead>
              <tr className="border-b-[1.5px] border-ink">
                <th scope="col" className={`${th} w-10 pr-2`}><span className="sr-only">Drag handle</span></th>
                <th scope="col" className={`${th} w-12 pr-3 text-center`}>#</th>
                <th scope="col" className={`${th} pr-3`}>Player</th>
                <th scope="col" className={`${th} pr-3`}>Pos</th>
                <th scope="col" className={`${th} hidden pr-3 sm:table-cell`}>School</th>
                <th scope="col" className={`${th} w-16`}><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={entries.map((e) => e.id)}
                strategy={verticalListSortingStrategy}
              >
                <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-b-ink">
                  {entries.map((entry, i) => (
                    <SortableRow
                      key={entry.id}
                      entry={entry}
                      index={i}
                      onRemove={handleRemove}
                      removing={removing}
                    />
                  ))}
                </tbody>
              </SortableContext>
            </DndContext>
          </table>
        </div>

        {entries.length === 0 && (
          <div className="border-b-[1.5px] border-ink px-4 py-10 text-center font-serif text-[15px] italic text-muted">
            No players on this board yet. Use the search above to add players.
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useState, useMemo, useTransition } from "react";
import {
  mapPendingPlayer,
  createPlayerFromPending,
  skipPendingPlayer,
  skipAllFromSource,
  type PendingPlayer,
  type PlayerOption,
} from "./actions";

// ─── Levenshtein distance for fuzzy matching ────────────────────────────────

function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = a[i - 1] === b[j - 1]
        ? dp[i - 1][j - 1]
        : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function compact(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function topSuggestions(variant: string, players: PlayerOption[], n = 10): PlayerOption[] {
  const key = compact(variant);
  return [...players]
    .map((p) => ({ p, dist: levenshtein(key, compact(p.name)) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, n)
    .map((x) => x.p);
}

// ─── Row component ──────────────────────────────────────────────────────────

function PendingRow({
  entry,
  players,
  onResolved,
}: {
  entry: PendingPlayer;
  players: PlayerOption[];
  onResolved: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const suggestions = useMemo(() => topSuggestions(entry.variant_name, players, 10), [entry.variant_name, players]);

  async function handleMap() {
    if (!selectedId) return;
    setError(null);
    startTransition(async () => {
      const res = await mapPendingPlayer(entry.id, selectedId);
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  async function handleCreate() {
    setError(null);
    startTransition(async () => {
      const res = await createPlayerFromPending(entry.id);
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  async function handleSkip() {
    startTransition(async () => {
      await skipPendingPlayer(entry.id);
      onResolved(entry.id);
    });
  }

  return (
    <div className="border-b border-rule">
      {/* Header row */}
      <div className="flex flex-wrap items-center gap-3 py-3">
        <div className="flex-1 min-w-0">
          <span className="font-serif text-base font-semibold text-ink">{entry.variant_name}</span>
          {entry.position && <span className="label-caps ml-2 text-[11px] text-ink">{entry.position}</span>}
          {entry.college && <span className="label-caps ml-1 text-[11px] text-muted">· {entry.college}</span>}
          {entry.source && (
            <span className="label-caps ml-2 inline-flex items-center border border-rule px-1.5 py-0.5 text-[11px] text-grade-elite">
              {entry.source}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setExpanded((e) => !e)}
            aria-expanded={expanded}
            className="label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep"
          >
            {expanded ? "▲ collapse" : "▼ resolve"}
          </button>
          <button
            type="button"
            onClick={handleSkip}
            disabled={isPending}
            className="label-caps px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            skip
          </button>
        </div>
      </div>

      {/* Expanded resolution panel */}
      {expanded && (
        <div className="mb-3 space-y-4 bg-paper-deep px-4 py-4">
          {error && (
            <p role="alert" className="font-serif text-sm text-accent">{error}</p>
          )}

          {/* Map to existing */}
          <div>
            <p className="label-caps mb-2 text-[11px] text-muted">Map to existing player</p>
            <div className="flex gap-2 flex-wrap">
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                aria-label="Existing player"
                className="flex-1 min-w-0 border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none"
              >
                <option value="">— Top 10 closest matches —</option>
                {suggestions.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}{p.position ? ` · ${p.position}` : ""}{p.college ? ` · ${p.college}` : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleMap}
                disabled={!selectedId || isPending}
                className="label-caps whitespace-nowrap bg-ink px-4 py-2 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-ink"
              >
                {isPending ? "Saving…" : "Map → name_corrections"}
              </button>
            </div>
          </div>

          {/* Create new */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3">
            <p className="font-serif text-sm italic text-muted">
              Not in the DB? Create a new player row for <span className="font-semibold not-italic text-ink">{entry.variant_name}</span>.
            </p>
            <button
              type="button"
              onClick={handleCreate}
              disabled={isPending}
              className="label-caps whitespace-nowrap border border-ink px-4 py-2 text-[13px] text-ink transition-colors hover:bg-paper-light disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isPending ? "Creating…" : "Create new player"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main component ──────────────────────────────────────────────────────────

export function PendingPlayersManager({
  initialPending,
  players,
}: {
  initialPending: PendingPlayer[];
  players: PlayerOption[];
}) {
  const [pending, setPending] = useState<PendingPlayer[]>(initialPending);
  const [isPending, startTransition] = useTransition();

  const sources = useMemo(
    () => [...new Set(pending.map((p) => p.source).filter(Boolean) as string[])],
    [pending]
  );

  function handleResolved(id: string) {
    setPending((prev) => prev.filter((p) => p.id !== id));
  }

  function handleSkipSource(source: string) {
    startTransition(async () => {
      await skipAllFromSource(source);
      setPending((prev) => prev.filter((p) => p.source !== source));
    });
  }

  if (pending.length === 0) {
    return (
      <div className="border-y border-rule py-12 text-center">
        <p className="font-serif text-lg italic text-muted">No pending players — all uploads resolved cleanly.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Bulk actions */}
      {sources.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="label-caps text-[11px] text-muted">Skip all from source:</span>
          {sources.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => handleSkipSource(s)}
              disabled={isPending}
              className="label-caps border border-rule px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
            >
              {s} ({pending.filter((p) => p.source === s).length})
            </button>
          ))}
        </div>
      )}

      {/* Rows */}
      <div className="border-t-[1.5px] border-ink [&>div:last-child]:border-b-[1.5px] [&>div:last-child]:border-b-ink">
        {pending.map((entry) => (
          <PendingRow
            key={entry.id}
            entry={entry}
            players={players}
            onResolved={handleResolved}
          />
        ))}
      </div>
    </div>
  );
}

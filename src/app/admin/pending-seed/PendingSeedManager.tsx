"use client";

import { useState, useMemo, useTransition } from "react";
import {
  createSeedPlayer,
  mapSeedPlayer,
  dismissSeedPlayer,
  type PendingSeedPlayer,
  type SeedPlayerOption,
} from "./actions";

// ─── Fuzzy helpers (same as PendingPlayersManager) ───────────────────────────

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

function topSuggestions(name: string, players: SeedPlayerOption[], n = 10): SeedPlayerOption[] {
  const key = compact(name);
  return [...players]
    .map((p) => ({ p, dist: levenshtein(key, compact(p.name)) }))
    .sort((a, b) => a.dist - b.dist)
    .slice(0, n)
    .map((x) => x.p);
}

// ─── Row ─────────────────────────────────────────────────────────────────────

function SeedRow({
  entry,
  players,
  onResolved,
}: {
  entry: PendingSeedPlayer;
  players: SeedPlayerOption[];
  onResolved: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [overrideName, setOverrideName] = useState(entry.name);
  const [overrideSlug, setOverrideSlug] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const derivedSlug = overrideSlug.trim()
    ? overrideSlug.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    : overrideName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

  const suggestions = useMemo(
    () => topSuggestions(entry.name, players, 10),
    [entry.name, players]
  );

  function handleCreate() {
    setError(null);
    startTransition(async () => {
      const res = await createSeedPlayer(
        entry.id,
        overrideName !== entry.name ? overrideName : undefined,
        overrideSlug.trim() || undefined,
      );
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  function handleMap() {
    if (!selectedId) return;
    setError(null);
    startTransition(async () => {
      const res = await mapSeedPlayer(entry.id, selectedId);
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  function handleDismiss() {
    startTransition(async () => {
      await dismissSeedPlayer(entry.id);
      onResolved(entry.id);
    });
  }

  return (
    <div className="border-b border-rule">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 py-3">
        <div className="flex-1 min-w-0">
          <span className="font-serif text-base font-semibold text-ink">{entry.name}</span>
          {entry.position && (
            <span className="label-caps ml-2 text-[11px] text-ink">{entry.position}</span>
          )}
          {entry.college && (
            <span className="label-caps ml-1 text-[11px] text-muted">· {entry.college}</span>
          )}
          {entry.conflict_reason && (
            <span className="label-caps ml-2 inline-flex items-center border border-current px-1.5 py-0.5 text-[11px] text-grade-good">
              {entry.conflict_reason}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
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
            onClick={handleDismiss}
            disabled={isPending}
            className="label-caps px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-40"
          >
            dismiss
          </button>
        </div>
      </div>

      {/* Resolution panel */}
      {expanded && (
        <div className="mb-3 space-y-4 bg-paper-deep px-4 py-4">
          {error && <p role="alert" className="font-serif text-sm text-accent">{error}</p>}

          {/* Option A: Create as new player (with optional name override) */}
          <div>
            <p className="label-caps mb-2 text-[11px] text-muted">
              Create as new 2027 player
            </p>
            <div className="flex gap-2 flex-wrap">
              <input
                type="text"
                value={overrideName}
                onChange={(e) => setOverrideName(e.target.value)}
                placeholder="Display name"
                aria-label="Display name"
                className="flex-1 min-w-0 border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none"
              />
              <input
                type="text"
                value={overrideSlug}
                onChange={(e) => setOverrideSlug(e.target.value)}
                placeholder={`Slug (default: ${overrideName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")})`}
                aria-label="Slug"
                className="flex-1 min-w-0 border border-rule bg-paper-light px-3 py-2 font-mono text-[12.5px] text-ink placeholder:text-faint focus:border-ink focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCreate}
                disabled={isPending || !overrideName.trim()}
                className="label-caps whitespace-nowrap bg-ink px-4 py-2 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-ink"
              >
                {isPending ? "Creating…" : "Create player"}
              </button>
            </div>
            <p className="mt-1 font-serif text-sm italic text-muted">
              Slug: <span className="font-mono text-[12.5px] not-italic text-ink">{derivedSlug}</span>
            </p>
          </div>

          {/* Option B: Map to existing 2027 player */}
          <div className="border-t border-rule pt-3">
            <p className="label-caps mb-2 text-[11px] text-muted">
              Map to existing 2027 player
            </p>
            <div className="flex gap-2 flex-wrap">
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(e.target.value)}
                disabled={isPending}
                aria-label="Existing 2027 player"
                className="flex-1 min-w-0 border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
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
                disabled={isPending || !selectedId}
                className="label-caps whitespace-nowrap border border-ink px-4 py-2 text-[13px] text-ink transition-colors hover:bg-paper-light disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isPending ? "Saving…" : "Map → name correction"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function PendingSeedManager({
  initialPending,
  players,
}: {
  initialPending: PendingSeedPlayer[];
  players: SeedPlayerOption[];
}) {
  const [pending, setPending] = useState(initialPending);

  function handleResolved(id: string) {
    setPending((prev) => prev.filter((p) => p.id !== id));
  }

  if (pending.length === 0) {
    return (
      <div className="border-y border-rule py-12 text-center">
        <p className="font-serif text-lg italic text-muted">No pending seed players — all entries resolved.</p>
      </div>
    );
  }

  return (
    <div className="border-t-[1.5px] border-ink [&>div:last-child]:border-b-[1.5px] [&>div:last-child]:border-b-ink">
      {pending.map((entry) => (
        <SeedRow
          key={entry.id}
          entry={entry}
          players={players}
          onResolved={handleResolved}
        />
      ))}
    </div>
  );
}

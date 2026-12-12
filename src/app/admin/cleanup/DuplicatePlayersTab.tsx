"use client";

import { useState } from "react";
import {
  auditDuplicatePlayers,
  mergeDuplicatePlayers,
  type DuplicatePair,
  type DuplicatePlayer,
} from "./actions";

function dataTotal(counts: Record<string, number>) {
  return Object.values(counts).reduce((s, n) => s + n, 0);
}

function PlayerCard({
  player,
  isKeep,
  onMerge,
  acting,
}: {
  player: DuplicatePlayer;
  isKeep: boolean;
  onMerge: () => void;
  acting: boolean;
}) {
  const total = dataTotal(player.dataCounts);
  const tables = Object.entries(player.dataCounts);

  return (
    <div
      className={`flex-1 border p-4 ${
        isKeep ? "border-grade-great bg-paper-deep" : "border-rule bg-paper-light"
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <div>
          <p className="font-serif text-base font-semibold text-ink">{player.name}</p>
          <p className="font-mono text-[12.5px] text-muted">{player.slug}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          {player.hasProfile && (
            <span className="label-caps border border-current px-1.5 py-0.5 text-[11px] text-grade-elite">
              Has Profile
            </span>
          )}
          <span className="font-serif text-sm tabular-nums text-muted">{player.draftYear}</span>
        </div>
      </div>

      <div className="mb-3 space-y-0.5 font-serif text-sm text-ink">
        <p>
          <span className="label-caps text-[11px] text-muted">Pos:</span> {player.position ?? <span className="text-accent">—</span>}
          <span className="label-caps ml-3 text-[11px] text-muted">College:</span> {player.college ?? <span className="text-accent">—</span>}
        </p>
        {tables.length > 0 ? (
          <p>
            <span className="label-caps text-[11px] text-muted">Data:</span>{" "}
            {tables.map(([t, c]) => `${t.replace(/_/g, " ")} (${c})`).join(", ")}
            <span className="ml-1 font-semibold text-ink tabular-nums">— {total} rows</span>
          </p>
        ) : (
          <p className="italic text-muted">No related data</p>
        )}
      </div>

      <button
        type="button"
        onClick={onMerge}
        disabled={acting}
        className="label-caps w-full border border-ink py-1.5 text-[11px] text-ink transition-colors hover:bg-ink hover:text-paper disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent disabled:hover:text-ink"
      >
        {acting ? "Merging…" : "Keep this one →"}
      </button>
    </div>
  );
}

export function DuplicatePlayersTab() {
  const [loading, setLoading] = useState(false);
  const [pairs, setPairs] = useState<DuplicatePair[] | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [merged, setMerged] = useState<Set<string>>(new Set());
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runAudit() {
    setLoading(true);
    setError(null);
    setPairs(null);
    setDismissed(new Set());
    setMerged(new Set());
    try {
      const result = await auditDuplicatePlayers();
      setPairs(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Audit failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleMerge(
    pair: DuplicatePair,
    keep: DuplicatePlayer,
    del: DuplicatePlayer,
  ) {
    setActing(pair.pairKey);
    setError(null);
    try {
      const result = await mergeDuplicatePlayers(keep.id, keep.slug, del.id, del.slug);
      if (result.error) {
        setError(result.error);
      } else {
        setMerged((prev) => new Set(prev).add(pair.pairKey));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Merge failed");
    } finally {
      setActing(null);
    }
  }

  const visiblePairs = pairs?.filter(
    (p) => !dismissed.has(p.pairKey) && !merged.has(p.pairKey),
  ) ?? [];

  const resolvedCount = (dismissed.size + merged.size);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-ink">Duplicate Players</h2>
          <p className="mt-0.5 font-serif text-sm italic text-muted">
            Finds players whose names match when stripped of punctuation and spacing.
          </p>
        </div>
        <button
          type="button"
          onClick={runAudit}
          disabled={loading}
          className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
        >
          {loading ? "Scanning…" : pairs === null ? "Run Audit" : "Re-run Audit"}
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-4 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {pairs !== null && (
        <div aria-live="polite" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 font-serif text-[15px] text-muted tabular-nums">
          <span>
            <span className="font-semibold text-ink">{pairs.length}</span> potential duplicate pair{pairs.length !== 1 ? "s" : ""} found
          </span>
          {resolvedCount > 0 && (
            <span>
              <span className="font-semibold text-grade-great">{merged.size}</span> merged,{" "}
              <span className="font-semibold text-ink">{dismissed.size}</span> dismissed
            </span>
          )}
        </div>
      )}

      {visiblePairs.length === 0 && pairs !== null && (
        <div className="py-12 text-center font-serif text-lg italic text-muted">
          {pairs.length === 0
            ? "✓ No duplicate players found."
            : "All duplicates resolved."}
        </div>
      )}

      <div className="space-y-8">
        {visiblePairs.map((pair) => (
          <div
            key={pair.pairKey}
            className="border-t border-ink pt-3"
          >
            <div className="flex items-center justify-between gap-3 mb-3">
              <span className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-grade-good">
                {pair.reason}
              </span>
              <button
                type="button"
                onClick={() => setDismissed((prev) => new Set(prev).add(pair.pairKey))}
                className="label-caps px-1 py-1 text-[11px] text-muted transition-colors hover:text-ink"
              >
                Dismiss
              </button>
            </div>

            <div className="flex gap-3 flex-col sm:flex-row">
              <PlayerCard
                player={pair.playerA}
                isKeep={false}
                onMerge={() => handleMerge(pair, pair.playerA, pair.playerB)}
                acting={acting === pair.pairKey}
              />
              <div aria-hidden="true" className="flex items-center justify-center font-serif text-lg text-muted sm:flex-col">
                ↔
              </div>
              <PlayerCard
                player={pair.playerB}
                isKeep={false}
                onMerge={() => handleMerge(pair, pair.playerB, pair.playerA)}
                acting={acting === pair.pairKey}
              />
            </div>

            {merged.has(pair.pairKey) && (
              <p className="mt-2 font-serif text-sm text-grade-great">✓ Merged successfully</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

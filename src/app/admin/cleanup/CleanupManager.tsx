"use client";

import { useState } from "react";
import {
  auditIncompletePlayers,
  removeIncompletePlayer,
  type IncompletPlayer,
} from "./actions";

export function CleanupManager() {
  const [loading, setLoading] = useState(false);
  const [players, setPlayers] = useState<IncompletPlayer[] | null>(null);
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [acting, setActing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function runAudit() {
    setLoading(true);
    setError(null);
    setPlayers(null);
    setRemoved(new Set());
    setSkipped(new Set());
    try {
      const result = await auditIncompletePlayers();
      setPlayers(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Audit failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleRemove(p: IncompletPlayer) {
    setActing(p.id);
    try {
      const result = await removeIncompletePlayer(p.id, p.slug);
      if (result.success) {
        setRemoved((prev) => new Set(prev).add(p.id));
      } else {
        setError(result.error ?? "Delete failed");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setActing(null);
    }
  }

  function handleSkip(id: string) {
    setSkipped((prev) => new Set(prev).add(id));
  }

  const pending = players?.filter(
    (p) => !removed.has(p.id) && !skipped.has(p.id),
  );
  const totalData = (p: IncompletPlayer) =>
    Object.values(p.dataCounts).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-6">
      {/* Run Audit Button */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={runAudit}
          disabled={loading}
          className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
        >
          {loading ? "Scanning…" : "Run Audit"}
        </button>
        {players && (
          <span aria-live="polite" className="font-serif text-[15px] italic text-muted">
            Found {players.length} incomplete player{players.length !== 1 ? "s" : ""}
            {removed.size > 0 && (
              <span className="not-italic text-accent"> · {removed.size} removed</span>
            )}
            {skipped.size > 0 && (
              <span> · {skipped.size} skipped</span>
            )}
          </span>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {/* No results */}
      {players && players.length === 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-great">✓ Done</span>
          All players have valid position and college data. Nothing to clean up.
        </div>
      )}

      {/* All resolved */}
      {players && players.length > 0 && pending?.length === 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-great">✓ Done</span>
          All {players.length} players reviewed — {removed.size} removed, {skipped.size} skipped.
        </div>
      )}

      {/* Player rows */}
      {pending && pending.length > 0 && (
        <ul className="border-y-[1.5px] border-ink divide-y divide-rule">
          {pending.map((p) => {
            const dataCount = totalData(p);
            const isActing = acting === p.id;

            return (
              <li
                key={p.id}
                className="board-row py-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  {/* Player info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-serif text-base font-semibold text-ink">
                        {p.name}
                      </span>
                      {p.hasProfile && (
                        <span className="label-caps border border-current px-1.5 py-0.5 text-[11px] text-grade-elite">
                          HAS PROFILE
                        </span>
                      )}
                    </div>

                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-serif text-sm">
                      <span className={p.position && !new Set(["", "TBD", "tbd", "N/A", "—"]).has(p.position.trim()) ? "text-muted" : "text-accent font-semibold"}>
                        Position: {p.position || "—"}
                      </span>
                      <span className={p.college && !new Set(["", "TBD", "tbd", "N/A", "—"]).has(p.college.trim()) ? "text-muted" : "text-accent font-semibold"}>
                        School: {p.college || "—"}
                      </span>
                    </div>

                    {/* Data counts */}
                    {dataCount > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {Object.entries(p.dataCounts).map(([table, count]) => (
                          <span
                            key={table}
                            className="label-caps inline-block border border-rule px-1.5 py-0.5 text-[11px] text-grade-good"
                          >
                            {table}: {count}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-1.5 font-serif text-sm italic text-muted">
                        No related data in any table
                      </p>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleSkip(p.id)}
                      disabled={isActing}
                      className="label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Keep
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemove(p)}
                      disabled={isActing}
                      className="label-caps border border-accent px-2.5 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isActing ? "Deleting…" : "Remove"}
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Legend */}
      {players === null && !loading && (
        <div className="max-w-3xl space-y-1 border-t border-rule pt-3 font-serif text-sm text-muted">
          <p>
            <strong className="font-semibold text-ink">What this does:</strong> Scans for players with missing or
            &quot;TBD&quot; position or college fields.
          </p>
          <p>
            Each result shows the player&apos;s data footprint across all tables.
            Players with existing data (rankings, mocks, etc.) will have that data deleted too.
          </p>
          <p>
            Use <strong className="font-semibold text-grade-great">Keep</strong> to skip a player or{" "}
            <strong className="font-semibold text-accent">Remove</strong> to delete them and all their related data.
          </p>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState } from "react";
import {
  auditPositions,
  fixPosition,
  fixAllPositions,
} from "./actions";
import type { PositionAuditResult, PositionMismatch } from "./actions";

export function PositionAudit() {
  const [auditing, setAuditing] = useState(false);
  const [result, setResult] = useState<PositionAuditResult | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [fixingAll, setFixingAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; msg: string } | null>(null);

  // Editable overrides per raw position (in case user wants to change the target)
  const [overrides, setOverrides] = useState<Record<string, string>>({});

  const handleAudit = async () => {
    setAuditing(true);
    setResult(null);
    setFeedback(null);
    setOverrides({});
    try {
      const r = await auditPositions();
      setResult(r);
    } catch (err) {
      setFeedback({ type: "error", msg: String(err) });
    }
    setAuditing(false);
  };

  const handleFixOne = async (m: PositionMismatch) => {
    const target = overrides[m.raw] || m.canonical;
    if (target.startsWith("⚠")) {
      setFeedback({ type: "error", msg: `Cannot auto-fix "${m.raw}" — no known canonical position. Set one manually.` });
      return;
    }
    setFixing(m.raw);
    setFeedback(null);
    try {
      const res = await fixPosition(m.raw, target);
      if (res.success) {
        setFeedback({ type: "success", msg: `Fixed "${m.raw}" → "${target}" (${res.updated} players)` });
        // Remove from results
        setResult((prev) =>
          prev
            ? {
                ...prev,
                mismatches: prev.mismatches.filter((x) => x.raw !== m.raw),
                nonCanonicalCount: prev.nonCanonicalCount - m.count,
              }
            : null,
        );
      } else {
        setFeedback({ type: "error", msg: res.error || "Failed" });
      }
    } catch (err) {
      setFeedback({ type: "error", msg: String(err) });
    }
    setFixing(null);
  };

  const handleFixAll = async () => {
    setFixingAll(true);
    setFeedback(null);
    try {
      const res = await fixAllPositions();
      setFeedback({
        type: res.errors.length > 0 ? "error" : "success",
        msg: `Fixed ${res.fixed} position label${res.fixed !== 1 ? "s" : ""}, updated ${res.totalUpdated} player${res.totalUpdated !== 1 ? "s" : ""}` +
          (res.errors.length > 0 ? `. Errors: ${res.errors.join("; ")}` : ""),
      });
      // Re-audit to refresh
      const r = await auditPositions();
      setResult(r);
    } catch (err) {
      setFeedback({ type: "error", msg: String(err) });
    }
    setFixingAll(false);
  };

  const th = "label-caps pb-2.5 pr-4 text-left text-[11px] font-semibold text-muted";

  return (
    <div className="space-y-6">
      {/* Header + Audit button */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="max-w-3xl font-serif text-base italic text-muted">
            Scan all players for non-canonical position labels and fix them.
          </p>
        </div>
        <button
          type="button"
          onClick={handleAudit}
          disabled={auditing}
          className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
        >
          {auditing ? "Scanning..." : "Run Audit"}
        </button>
      </div>

      {/* Feedback */}
      <div aria-live="polite">
        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : undefined}
            className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink"
          >
            <span
              className={`label-caps mr-2 text-[11px] ${
                feedback.type === "success" ? "text-grade-great" : "text-accent"
              }`}
            >
              {feedback.type === "success" ? "Done" : "Error"}
            </span>
            {feedback.msg}
          </div>
        )}
      </div>

      {/* Results */}
      {result && (
        <div className="space-y-4">
          {/* Summary */}
          <dl className="flex flex-wrap gap-x-8 gap-y-3 border-y border-rule py-3">
            <div>
              <dt className="label-caps text-[11px] text-muted">Total players:</dt>
              <dd className="font-serif text-xl tabular-nums text-ink">{result.totalPlayers}</dd>
            </div>
            <div>
              <dt className="label-caps text-[11px] text-muted">Non-canonical:</dt>
              <dd className={`font-serif text-xl font-semibold tabular-nums ${result.nonCanonicalCount > 0 ? "text-grade-good" : "text-grade-great"}`}>
                {result.nonCanonicalCount}
              </dd>
            </div>
            <div>
              <dt className="label-caps text-[11px] text-muted">No position:</dt>
              <dd className="font-serif text-xl tabular-nums text-muted">{result.nullCount}</dd>
            </div>
          </dl>

          {result.mismatches.length === 0 ? (
            <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <span className="label-caps mr-2 text-[11px] text-grade-great">✓ Done</span>
              All player positions use canonical labels.
            </div>
          ) : (
            <>
              {/* Fix All button */}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleFixAll}
                  disabled={fixingAll || !!fixing}
                  className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
                >
                  {fixingAll ? "Fixing All..." : `Fix All (${result.mismatches.length} labels)`}
                </button>
              </div>

              {/* Mismatch table */}
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse font-serif tabular-nums">
                  <caption className="sr-only">Non-canonical position labels</caption>
                  <thead>
                    <tr className="border-b-[1.5px] border-ink">
                      <th scope="col" className={th}>Current</th>
                      <th scope="col" className={th}><span aria-hidden="true">→</span><span className="sr-only">Maps to</span></th>
                      <th scope="col" className={th}>Canonical</th>
                      <th scope="col" className={`${th} text-right`}>Players</th>
                      <th scope="col" className={th}>Examples</th>
                      <th scope="col" className={`${th} w-24 pr-0 text-right`}><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
                    {result.mismatches.map((m) => (
                      <tr key={m.raw} className="board-row border-b border-rule">
                        <td className="py-2 pr-4">
                          <span className="font-mono text-[12.5px] text-accent">
                            {m.raw}
                          </span>
                        </td>
                        <td className="py-2 pr-4 text-muted"><span aria-hidden="true">→</span></td>
                        <td className="py-2 pr-4">
                          {m.canonical.startsWith("⚠") ? (
                            <input
                              type="text"
                              value={overrides[m.raw] || ""}
                              onChange={(e) =>
                                setOverrides((prev) => ({ ...prev, [m.raw]: e.target.value.toUpperCase() }))
                              }
                              placeholder="Enter position..."
                              aria-label={`Canonical position for ${m.raw}`}
                              className="w-28 border border-grade-good bg-paper-light px-2 py-1 font-serif text-sm text-ink placeholder:text-faint focus:border-ink focus:outline-none"
                            />
                          ) : (
                            <span className="font-mono text-[12.5px] font-semibold text-grade-great">
                              {overrides[m.raw] || m.canonical}
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-4 text-right text-[15px] font-semibold text-ink">
                          {m.count}
                        </td>
                        <td className="py-2 pr-4 max-w-xs truncate text-sm text-muted">
                          {m.examples.join(", ")}
                        </td>
                        <td className="py-2 text-right">
                          <button
                            type="button"
                            onClick={() => handleFixOne(m)}
                            disabled={fixing === m.raw || fixingAll}
                            className="label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {fixing === m.raw ? "Fixing..." : "Fix"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* Info box */}
      <section className="border-t border-ink pt-4">
        <h3 className="label-caps mb-2 text-[13px] text-ink">Canonical Positions</h3>
        <div className="flex flex-wrap gap-1.5">
          {["QB", "RB", "WR", "TE", "OT", "OG", "C", "ED", "DT", "LB", "CB", "SAF", "K", "P"].map(
            (pos) => (
              <span
                key={pos}
                className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-ink"
              >
                {pos}
              </span>
            ),
          )}
        </div>
        <div className="mt-3 space-y-1 font-serif text-sm text-muted">
          <p><strong className="label-caps text-[11px] font-semibold text-ink">Auto-mapped aliases:</strong></p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-0.5 ml-2">
            <span>EDGE, DE, DE/ED, DL/ED, LB/ED → ED</span>
            <span>IDL, DI, DL, NT → DT</span>
            <span>HB, FB → RB</span>
            <span>T → OT</span>
            <span>G, IOL → OG</span>
            <span>ILB, MLB → LB</span>
            <span>S, FS, SS → SAF</span>
            <span>OC → C</span>
          </div>
        </div>
      </section>
    </div>
  );
}

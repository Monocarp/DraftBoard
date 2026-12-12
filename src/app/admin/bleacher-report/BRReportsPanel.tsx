"use client";

import { useRef, useState } from "react";
import type { ReportStepResult, ReportTarget } from "@/lib/bleacherReport/reportImport";
import { fetchBRReportTargets, finishBRReportsImport, importBRReportsStep, type BRReportTargets } from "./actions";

/** Reports per server call (REPORTS_PER_STEP in reportImport.ts). */
const STEP = 6;

type Totals = ReportStepResult & { stopped: boolean };

export function BRReportsPanel({ url }: { url: string }) {
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState<BRReportTargets | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [totals, setTotals] = useState<Totals | null>(null);
  const stop = useRef(false);

  async function handleFind() {
    setLoading(true);
    setError(null);
    setFound(null);
    setTotals(null);
    try {
      setFound(await fetchBRReportTargets(url));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setLoading(false);
    }
  }

  async function run(targets: ReportTarget[], draftYear: number) {
    if (!targets.length) return;
    setRunning(true);
    stop.current = false;
    setProgress({ done: 0, total: targets.length });
    const t: Totals = { loaded: 0, reports: 0, comps: 0, rounds: 0, failed: [], errors: [], stopped: false };
    setTotals({ ...t });
    for (let i = 0; i < targets.length; i += STEP) {
      if (stop.current) { t.stopped = true; break; }
      const batch = targets.slice(i, i + STEP);
      // A whole step can fail (a dropped connection, a server timeout) even when its
      // reports were saved; try it once more before counting its players as failed.
      // Writing a report twice is harmless.
      let res: ReportStepResult | null = null;
      let stepError = "";
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 3000));
        try {
          res = await importBRReportsStep(batch, draftYear);
        } catch (e) {
          stepError = e instanceof Error ? e.message : "Import failed";
        }
      }
      if (res) {
        t.loaded += res.loaded; t.reports += res.reports; t.comps += res.comps; t.rounds += res.rounds;
        t.failed.push(...res.failed);
        t.errors.push(...res.errors);
      } else {
        t.failed.push(...batch.map((b) => ({ playerId: b.playerId, name: b.name, error: `The import step failed: ${stepError}` })));
      }
      setProgress({ done: Math.min(i + STEP, targets.length), total: targets.length });
      setTotals({ ...t, failed: [...t.failed], errors: [...t.errors] });
    }
    try {
      await finishBRReportsImport();
    } catch { /* only refreshes cached pages */ }
    setTotals({ ...t, failed: [...t.failed], errors: [...t.errors] });
    setRunning(false);
  }

  const targets = found?.targets ?? [];
  const failedTargets = totals ? targets.filter((x) => totals.failed.some((f) => f.playerId === x.playerId)) : [];

  return (
    <section className="space-y-4 border-t border-ink pt-4">
      <div>
        <h2 className="label-caps text-[13px] text-ink">Scouting reports, comps and rounds</h2>
        <p className="mt-1 max-w-3xl font-serif text-sm italic text-muted">
          Reads the B/R scouting report of every player on your board whose report is linked from the big board, and
          saves it as Bleacher Report commentary: Overview, Positives, Negatives, and the grade and play-style
          archetype (without the report&apos;s overall and position rank, which date from when it was written; the
          board&apos;s ranks are current). Also saves the projected round when the grade gives one (the 2027 grades
          give a tier, not a round) and, in older reports, the pro comparison; the 2027 comps come from the board
          import. Reports are about 2 MB each, so a full run takes a few minutes; you can stop it and run it again.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleFind}
          disabled={loading || running || !url.trim()}
          className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
        >
          {loading ? "Reading B/R's board…" : "1. Find B/R reports"}
        </button>
        {found && targets.length > 0 && !running && (
          <button
            type="button"
            onClick={() => run(targets, found.draftYear)}
            disabled={loading}
            className="label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink"
          >
            2. Import {targets.length} reports into {found.draftYear}
          </button>
        )}
        {running && (
          <>
            <span aria-live="polite" className="font-serif text-[15px] italic text-ink tabular-nums">Importing… {progress.done} of {progress.total}</span>
            <button
              type="button"
              onClick={() => { stop.current = true; }}
              className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep"
            >
              Stop
            </button>
          </>
        )}
        {found && !running && failedTargets.length > 0 && (
          <button
            type="button"
            onClick={() => run(failedTargets, found.draftYear)}
            className="label-caps border border-grade-good px-4 py-2.5 text-[13px] text-grade-good transition-colors hover:bg-paper-deep"
          >
            Retry {failedTargets.length} failed
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {found && (
        <div className="space-y-4">
          {found.summary && (
            <div className="border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">{found.summary}</div>
          )}
          {found.problems.length > 0 && (
            <div className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className="label-caps text-[11px] text-grade-good">Warning</p>
              {found.problems.map((p) => <p key={p}>{p}</p>)}
            </div>
          )}

          {totals && (
            <div aria-live="polite" className="space-y-2 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className={`label-caps text-[11px] ${totals.failed.length || totals.errors.length ? "text-grade-good" : "text-grade-great"}`}>
                {running ? "Importing…" : totals.stopped ? "Stopped" : "Import complete"}
              </p>
              <p className="text-grade-great tabular-nums">
                ✓ {totals.loaded} reports read · {totals.reports} saved as commentary · {totals.comps} comps · {totals.rounds} projected rounds
              </p>
              {totals.failed.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-grade-good hover:underline">{totals.failed.length} reports didn&apos;t load (nothing changed for them)</summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                    {totals.failed.map((f) => <li key={f.playerId}>· {f.name}: {f.error}</li>)}
                  </ul>
                </details>
              )}
              {totals.errors.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-accent hover:underline">{totals.errors.length} errors</summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                    {totals.errors.map((e, i) => <li key={i}>· {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

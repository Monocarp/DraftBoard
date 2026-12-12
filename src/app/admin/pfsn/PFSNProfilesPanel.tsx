"use client";

import { useRef, useState } from "react";
import type { ProfileStepResult, ProfileTarget } from "@/lib/pfsnRankings/profileImport";
import { fetchPFSNProfileTargets, finishPFSNProfilesImport, importPFSNProfilesStep, type PFSNProfileTargets } from "./actions";

/** Profiles per server call (PROFILES_PER_STEP in profileImport.ts). */
const STEP = 6;

type Totals = Omit<ProfileStepResult, "failed"> & { failed: ProfileStepResult["failed"]; stopped: boolean };

export function PFSNProfilesPanel() {
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState<PFSNProfileTargets | null>(null);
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
      setFound(await fetchPFSNProfileTargets());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setLoading(false);
    }
  }

  async function run(targets: ProfileTarget[]) {
    if (!targets.length) return;
    setRunning(true);
    stop.current = false;
    setProgress({ done: 0, total: targets.length });
    const t: Totals = { loaded: 0, reports: 0, traits: 0, rounds: 0, comps: 0, failed: [], errors: [], stopped: false };
    setTotals({ ...t });
    for (let i = 0; i < targets.length; i += STEP) {
      if (stop.current) { t.stopped = true; break; }
      const batch = targets.slice(i, i + STEP);
      // A whole step can fail (a dropped connection, a server timeout) even when its
      // profiles were saved; try it once more before counting its players as failed.
      // Writing a profile twice is harmless.
      let res: ProfileStepResult | null = null;
      let stepError = "";
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        if (attempt) await new Promise((r) => setTimeout(r, 3000));
        try {
          res = await importPFSNProfilesStep(batch);
        } catch (e) {
          stepError = e instanceof Error ? e.message : "Import failed";
        }
      }
      if (res) {
        t.loaded += res.loaded; t.reports += res.reports; t.traits += res.traits; t.rounds += res.rounds; t.comps += res.comps;
        t.failed.push(...res.failed);
        t.errors.push(...res.errors);
      } else {
        t.failed.push(...batch.map((b) => ({ playerId: b.playerId, name: b.name, error: `The import step failed: ${stepError}` })));
      }
      setProgress({ done: Math.min(i + STEP, targets.length), total: targets.length });
      setTotals({ ...t, failed: [...t.failed], errors: [...t.errors] });
    }
    try {
      await finishPFSNProfilesImport();
    } catch { /* only refreshes cached pages */ }
    setTotals({ ...t, failed: [...t.failed], errors: [...t.errors] });
    setRunning(false);
  }

  const targets = found?.targets ?? [];
  const failedTargets = totals ? targets.filter((x) => totals.failed.some((f) => f.playerId === x.playerId)) : [];

  return (
    <section className="space-y-4 border-t border-ink pt-4">
      <div>
        <h2 className="label-caps text-[13px] text-ink">Player profiles: scouting reports, trait grades, rounds and comps</h2>
        <p className="mt-1 max-w-3xl font-serif text-sm italic text-muted">
          Reads the PFN draft profile of every player on your board who is on PFN&apos;s big board and saves, under
          PFSN: the written scouting report and the trait grades as PFSN commentary, the projected round, and the NFL
          comparison. Only some players have a written report, trait grades or a comparison; every profile has a
          projected round. Each import makes these match PFN&apos;s profile as it is now. Profiles are large (1–4 MB
          each), so a full run takes a few minutes; you can stop it and run it again.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleFind}
          disabled={loading || running}
          className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Reading PFN's board…" : "1. Find PFN profiles"}
        </button>
        {targets.length > 0 && !running && (
          <button
            onClick={() => run(targets)}
            disabled={loading}
            className="label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink"
          >
            2. Import {targets.length} profiles into {found?.draftYear}
          </button>
        )}
        {running && (
          <>
            <span aria-live="polite" className="font-serif text-[15px] italic text-ink tabular-nums">Importing… {progress.done} of {progress.total}</span>
            <button
              onClick={() => { stop.current = true; }}
              className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep"
            >
              Stop
            </button>
          </>
        )}
        {!running && failedTargets.length > 0 && (
          <button
            onClick={() => run(failedTargets)}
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
                ✓ {totals.loaded} profiles read · {totals.reports} scouting reports · {totals.traits} trait grades ·{" "}
                {totals.rounds} projected rounds · {totals.comps} comps
              </p>
              {totals.failed.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-grade-good hover:underline">{totals.failed.length} profiles didn&apos;t load (nothing changed for them)</summary>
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

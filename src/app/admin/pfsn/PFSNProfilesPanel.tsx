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
    <div className="rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Player profiles: scouting reports, trait grades, rounds and comps</h2>
        <p className="text-xs text-gray-500 mt-1">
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
          className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {loading ? "Reading PFN's board…" : "1. Find PFN profiles"}
        </button>
        {targets.length > 0 && !running && (
          <button
            onClick={() => run(targets)}
            disabled={loading}
            className="rounded-lg bg-orange-500 px-5 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-50 transition-colors"
          >
            2. Import {targets.length} profiles into {found?.draftYear}
          </button>
        )}
        {running && (
          <>
            <span className="text-sm text-gray-300">Importing… {progress.done} of {progress.total}</span>
            <button
              onClick={() => { stop.current = true; }}
              className="rounded-lg border border-[#2a3a4e] px-4 py-2 text-sm text-gray-300 hover:bg-[#2a3a4e] transition-colors"
            >
              Stop
            </button>
          </>
        )}
        {!running && failedTargets.length > 0 && (
          <button
            onClick={() => run(failedTargets)}
            className="rounded-lg border border-yellow-500/40 px-4 py-2 text-sm text-yellow-300 hover:bg-yellow-500/10 transition-colors"
          >
            Retry {failedTargets.length} failed
          </button>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}

      {found && (
        <div className="space-y-3">
          {found.summary && (
            <div className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] px-4 py-3 text-xs text-gray-400 font-mono">{found.summary}</div>
          )}
          {found.problems.length > 0 && (
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-xs text-yellow-300 space-y-1">
              {found.problems.map((p) => <p key={p}>{p}</p>)}
            </div>
          )}

          {totals && (
            <div className={`rounded-xl border p-4 space-y-2 text-sm ${totals.failed.length || totals.errors.length ? "border-yellow-500/30 bg-yellow-500/10" : "border-green-500/30 bg-green-500/10"}`}>
              <p className="font-semibold text-white">
                {running ? "Importing…" : totals.stopped ? "Stopped" : "Import complete"}
              </p>
              <p className="text-green-400">
                ✓ {totals.loaded} profiles read · {totals.reports} scouting reports · {totals.traits} trait grades ·{" "}
                {totals.rounds} projected rounds · {totals.comps} comps
              </p>
              {totals.failed.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-yellow-300">{totals.failed.length} profiles didn&apos;t load (nothing changed for them)</summary>
                  <ul className="mt-2 space-y-0.5 text-gray-400 max-h-40 overflow-y-auto">
                    {totals.failed.map((f) => <li key={f.playerId}>· {f.name}: {f.error}</li>)}
                  </ul>
                </details>
              )}
              {totals.errors.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-red-400">{totals.errors.length} errors</summary>
                  <ul className="mt-2 space-y-0.5 text-gray-400 max-h-40 overflow-y-auto">
                    {totals.errors.map((e, i) => <li key={i}>· {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

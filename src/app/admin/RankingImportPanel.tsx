"use client";

// Fetch → preview → import panel for a site's ranked prospect list (CBS, PFSN).
// The page passes in that site's server actions; see src/lib/rankingImport.ts.

import { useEffect, useRef, useState } from "react";
import type { RankImportItem, RankingPreview, StepResult } from "@/lib/rankingImport";

/** Players per server call: three rank writes each plus one bio update per batch. */
const STEP = 25;

interface Props {
  /** Short site name for buttons and messages: "CBS", "PFSN". */
  label: string;
  /** What the panel imports, shown under its heading. */
  description: string;
  fetchPreview: () => Promise<RankingPreview>;
  /** Run the fetch as soon as the panel appears (the data is already in hand). */
  autoFetch?: boolean;
  importStep: (items: RankImportItem[], draftYear: number) => Promise<StepResult>;
  finish: (draftYear: number, importedIds: string[], clearStale: boolean, updated: string | null) => Promise<{ cleared: number }>;
}

export function RankingImportPanel({ label, description, fetchPreview, autoFetch, importStep, finish }: Props) {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<RankingPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<{ written: number; errors: string[]; cleared: number | null } | null>(null);

  async function handleFetch() {
    setLoading(true);
    setError(null);
    setPreview(null);
    setResult(null);
    try {
      setPreview(await fetchPreview());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    if (!preview || !preview.items.length) return;
    setImporting(true);
    setResult(null);
    setDone(0);
    const total = { written: 0, errors: [] as string[], cleared: null as number | null };
    let failedStep = false;
    for (let i = 0; i < preview.items.length; i += STEP) {
      const batch = preview.items.slice(i, i + STEP);
      try {
        const res = await importStep(batch, preview.draftYear);
        total.written += res.written;
        total.errors.push(...res.errors);
      } catch (e) {
        failedStep = true;
        total.errors.push(`Players ${i + 1}–${i + batch.length}: ${e instanceof Error ? e.message : "Import failed"}`);
      }
      setDone(Math.min(i + STEP, preview.items.length));
    }
    try {
      // Removing ranks the site no longer lists needs the whole list and every batch.
      const clear = preview.complete && !failedStep;
      const fin = await finish(preview.draftYear, preview.items.map((it) => it.playerId), clear, preview.updated);
      total.cleared = clear ? fin.cleared : null;
    } catch (e) {
      total.errors.push(`Finishing: ${e instanceof Error ? e.message : "failed"}`);
    }
    setResult(total);
    setImporting(false);
  }

  const started = useRef(false);
  useEffect(() => {
    if (autoFetch && !started.current) { started.current = true; void handleFetch(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once, when the panel appears
  }, [autoFetch]);

  const items = preview?.items ?? [];

  return (
    <div className="rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Rankings, position ranks, height, weight and class year</h2>
        <p className="text-xs text-gray-500 mt-1">{description}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleFetch}
          disabled={loading || importing}
          className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {loading ? "Fetching rankings…" : `1. Fetch ${label} rankings`}
        </button>
        {preview && items.length > 0 && (
          <button
            onClick={handleImport}
            disabled={importing || loading}
            className="rounded-lg bg-orange-500 px-5 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-50 transition-colors"
          >
            {importing ? `Importing… ${done} of ${items.length}` : `2. Import ${items.length} players into ${preview.draftYear}`}
          </button>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}

      {preview && (
        <div className="space-y-3">
          {preview.summary && (
            <div className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] px-4 py-3 text-xs text-gray-400 font-mono">{preview.summary}</div>
          )}
          {preview.problems.length > 0 && (
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-xs text-yellow-300 space-y-1">
              {preview.problems.map((p) => <p key={p}>{p}</p>)}
              <p className="text-yellow-500">The page may have changed, so the import won&apos;t remove {label} ranks from players missing from this fetch.</p>
            </div>
          )}

          {result && (
            <div className={`rounded-xl border p-4 space-y-2 text-sm ${result.errors.length ? "border-yellow-500/30 bg-yellow-500/10" : "border-green-500/30 bg-green-500/10"}`}>
              <p className="font-semibold text-white">Import complete</p>
              <p className="text-green-400">✓ {result.written} players updated</p>
              <p className="text-gray-400">
                {result.cleared == null
                  ? `Old ${label} ranks were left as they are (the list didn't parse cleanly, or a batch failed).`
                  : `${result.cleared} players ${label} no longer ranks lost their old ${label} ranks.`}
              </p>
              {result.errors.length > 0 && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-red-400">{result.errors.length} errors</summary>
                  <ul className="mt-2 space-y-0.5 text-gray-400 max-h-40 overflow-y-auto">
                    {result.errors.map((e, i) => <li key={i}>· {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}

          {items.length > 0 && (
            <details className="rounded-xl border border-[#2a3a4e]">
              <summary className="cursor-pointer px-4 py-2 text-sm text-gray-300">
                {items.length} players to import
                <span className="text-gray-500">
                  {" · "}{items.filter((i) => i.matchKind !== "exact" && i.matchKind !== "correction").length} matched by a similar name
                </span>
              </summary>
              <div className="max-h-[480px] overflow-y-auto divide-y divide-[#2a3a4e] text-xs">
                <div className="grid grid-cols-[50px_1fr_1fr_90px_80px_90px] gap-2 px-4 py-2 bg-[#0d1320] text-gray-500 uppercase tracking-wide sticky top-0">
                  <span>Rank</span><span>Player</span><span>School</span><span>Pos. rank</span><span>Year</span><span>Ht / Wt</span>
                </div>
                {items.map((it) => (
                  <div key={it.playerId} className="grid grid-cols-[50px_1fr_1fr_90px_80px_90px] gap-2 px-4 py-1.5 items-center">
                    <span className="text-gray-300">{it.overallRank}</span>
                    <span className="text-white truncate">
                      {it.name}
                      {it.siteName && <span className="text-gray-500"> ({label}: {it.siteName})</span>}
                    </span>
                    <span className="text-gray-400 truncate">{it.school}</span>
                    <span className="text-gray-300">
                      {it.sitePosition} {it.positionalRank ?? "—"}
                      {it.boardPosition && it.boardPosition !== it.sitePosition && <span className="text-gray-500"> ({it.boardPosition})</span>}
                    </span>
                    <span className="text-gray-400 truncate">{it.year || "—"}</span>
                    <span className="text-gray-500">{[it.height, it.weight].filter(Boolean).join(" / ") || "—"}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {preview.unmatched.length > 0 && (
            <details className="rounded-xl border border-[#2a3a4e]">
              <summary className="cursor-pointer px-4 py-2 text-sm text-yellow-400">
                {preview.unmatched.length} {label} players not matched to your board (not imported)
              </summary>
              <ul className="max-h-[360px] overflow-y-auto divide-y divide-[#2a3a4e] text-xs">
                {preview.unmatched.map((u) => (
                  <li key={`${u.rank}-${u.name}`} className="px-4 py-1.5 text-gray-400">
                    <span className="text-gray-500">{u.rank}.</span> <span className="text-white">{u.name}</span>, {u.school} · {u.position}
                    {u.otherClass && <span className="text-blue-300"> · in your {u.otherClass} class</span>}
                    {u.reason !== "Not on your board." && <span className="text-gray-500"> · {u.reason}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

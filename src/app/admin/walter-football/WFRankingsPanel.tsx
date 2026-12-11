"use client";

import { useState } from "react";
import { fetchWFRankingsPreview, finishWFRankingsImport, importWFRankingsStep, type WFRankingsPreview } from "./rankingsActions";

/** Players per server call: each is a handful of writes plus a bio update. */
const STEP = 25;

export function WFRankingsPanel({ draftYear }: { draftYear: number }) {
  const [loading, setLoading] = useState(false);
  const [preview, setPreview] = useState<WFRankingsPreview | null>(null);
  const [previewYear, setPreviewYear] = useState<number | null>(null);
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
      const res = await fetchWFRankingsPreview(draftYear);
      setPreview(res);
      setPreviewYear(draftYear);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setLoading(false);
    }
  }

  async function handleImport() {
    if (!preview || previewYear == null || !preview.items.length) return;
    setImporting(true);
    setResult(null);
    setDone(0);
    const total = { written: 0, errors: [] as string[], cleared: null as number | null };
    let failedStep = false;
    for (let i = 0; i < preview.items.length; i += STEP) {
      const batch = preview.items.slice(i, i + STEP);
      try {
        const res = await importWFRankingsStep(batch, previewYear);
        total.written += res.written;
        total.errors.push(...res.errors);
      } catch (e) {
        failedStep = true;
        total.errors.push(`Players ${i + 1}–${i + batch.length}: ${e instanceof Error ? e.message : "Import failed"}`);
      }
      setDone(Math.min(i + STEP, preview.items.length));
    }
    try {
      // Removing ranks WF no longer lists needs every page and every batch.
      const clear = preview.complete && !failedStep;
      const fin = await finishWFRankingsImport(previewYear, preview.items.map((it) => it.playerId), preview.boardDate, clear);
      total.cleared = clear ? fin.cleared : null;
    } catch (e) {
      total.errors.push(`Finishing: ${e instanceof Error ? e.message : "failed"}`);
    }
    setResult(total);
    setImporting(false);
  }

  const items = preview?.items ?? [];
  const stale = preview && previewYear !== draftYear;

  return (
    <div className="rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-white">Rankings: Big Board and position pages</h2>
        <p className="text-xs text-gray-500 mt-1">
          Reads WF&apos;s {draftYear} Big Board (overall top 100) and every position page. Saves the Big Board rank as
          WF&apos;s overall rank, the rank on the page for each player&apos;s board position as WF&apos;s position rank,
          height, weight and projected round as WF bio data, and the dated notes as &ldquo;Big Board&rdquo; and
          &ldquo;Position Rankings&rdquo; sections of the player&apos;s Walter Football commentary. WF says its position
          order is where it expects players to be drafted. Players not on your board are listed, not added.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleFetch}
          disabled={loading || importing}
          className="rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
        >
          {loading ? "Fetching rankings…" : `1. Fetch ${draftYear} WF rankings`}
        </button>
        {preview && !stale && items.length > 0 && (
          <button
            onClick={handleImport}
            disabled={importing || loading}
            className="rounded-lg bg-orange-500 px-5 py-2 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-50 transition-colors"
          >
            {importing ? `Importing… ${done} of ${items.length}` : `2. Import ${items.length} players`}
          </button>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}
      {stale && <p className="text-xs text-yellow-400">These rankings are for {previewYear}. Fetch again for {draftYear}.</p>}

      {preview && (
        <div className="space-y-3">
          {preview.summary && (
            <div className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] px-4 py-3 text-xs text-gray-400 font-mono">{preview.summary}</div>
          )}
          {preview.problems.length > 0 && (
            <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-xs text-yellow-300 space-y-1">
              {preview.problems.map((p) => <p key={p}>{p}</p>)}
              <p className="text-yellow-500">Some pages didn&apos;t load, so the import won&apos;t remove WF ranks from players missing from this fetch.</p>
            </div>
          )}

          {result && (
            <div className={`rounded-xl border p-4 space-y-2 text-sm ${result.errors.length ? "border-yellow-500/30 bg-yellow-500/10" : "border-green-500/30 bg-green-500/10"}`}>
              <p className="font-semibold text-white">Import complete</p>
              <p className="text-green-400">✓ {result.written} players updated</p>
              <p className="text-gray-400">
                {result.cleared == null
                  ? "Old WF ranks were left as they are (not every page loaded, or a batch failed)."
                  : `${result.cleared} players WF no longer ranks lost their old WF ranks.`}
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
                  {" · "}{items.filter((i) => i.overallRank != null).length} on the Big Board
                  {" · "}{items.filter((i) => i.matchKind !== "exact" && i.matchKind !== "correction").length} matched by a similar name
                </span>
              </summary>
              <div className="max-h-[480px] overflow-y-auto divide-y divide-[#2a3a4e] text-xs">
                <div className="grid grid-cols-[1fr_60px_90px_1fr_60px_80px] gap-2 px-4 py-2 bg-[#0d1320] text-gray-500 uppercase tracking-wide sticky top-0">
                  <span>Player</span><span>Board</span><span>Pos. rank</span><span>WF pages</span><span>Round</span><span>Ht / Wt</span>
                </div>
                {items.map((it) => (
                  <div key={it.playerId} className="grid grid-cols-[1fr_60px_90px_1fr_60px_80px] gap-2 px-4 py-1.5 items-center">
                    <span className="text-white truncate">
                      {it.name}
                      {it.wfName && <span className="text-gray-500"> (WF: {it.wfName})</span>}
                    </span>
                    <span className="text-gray-300">{it.overallRank ?? "—"}</span>
                    <span className={it.positionalRank == null ? "text-yellow-500" : "text-gray-300"}>
                      {it.positionalRank == null ? "none at his position" : `${it.positionalPage} ${it.positionalRank}`}
                    </span>
                    <span className="text-gray-500 truncate">{it.pages || "Big Board only"}</span>
                    <span className="text-gray-400">{it.projectedRound || "—"}</span>
                    <span className="text-gray-500">{[it.height, it.weight].filter(Boolean).join(" / ") || "—"}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {preview.unmatched.length > 0 && (
            <details className="rounded-xl border border-[#2a3a4e]">
              <summary className="cursor-pointer px-4 py-2 text-sm text-yellow-400">
                {preview.unmatched.length} WF players not matched to your board (not imported)
              </summary>
              <ul className="max-h-[360px] overflow-y-auto divide-y divide-[#2a3a4e] text-xs">
                {preview.unmatched.map((u, i) => (
                  <li key={`${u.name}-${u.school}-${i}`} className="px-4 py-1.5 text-gray-400">
                    <span className="text-white">{u.name}</span>, {u.school} · {u.positions}
                    {u.boardRank != null && <> · Big Board {u.boardRank}</>}
                    {u.projectedRound && <> · round {u.projectedRound}</>}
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

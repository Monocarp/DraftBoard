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

  const th = "label-caps sticky top-0 z-10 border-b-[1.5px] border-ink bg-paper pb-2 pt-1 pr-3 text-left text-[11px] font-semibold text-muted";
  const td = "border-b border-rule py-1.5 pr-3";

  return (
    <section className="space-y-4 border-t border-ink pt-4">
      <div>
        <h2 className="label-caps text-[13px] text-ink">Rankings: Big Board and position pages</h2>
        <p className="mt-1 max-w-3xl font-serif text-sm italic text-muted">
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
          className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Fetching rankings…" : `1. Fetch ${draftYear} WF rankings`}
        </button>
        {preview && !stale && items.length > 0 && (
          <button
            onClick={handleImport}
            disabled={importing || loading}
            className="label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink"
          >
            {importing ? `Importing… ${done} of ${items.length}` : `2. Import ${items.length} players`}
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}
      {stale && <p className="font-serif text-sm italic text-grade-good">These rankings are for {previewYear}. Fetch again for {draftYear}.</p>}

      {preview && (
        <div className="space-y-4">
          {preview.summary && (
            <div className="border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">{preview.summary}</div>
          )}
          {preview.problems.length > 0 && (
            <div className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className="label-caps text-[11px] text-grade-good">Warning</p>
              {preview.problems.map((p) => <p key={p}>{p}</p>)}
              <p className="italic text-muted">Some pages didn&apos;t load, so the import won&apos;t remove WF ranks from players missing from this fetch.</p>
            </div>
          )}

          {result && (
            <div aria-live="polite" className="space-y-2 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className={`label-caps text-[11px] ${result.errors.length ? "text-grade-good" : "text-grade-great"}`}>Import complete</p>
              <p className="font-semibold text-grade-great tabular-nums">✓ {result.written} players updated</p>
              <p className="text-muted">
                {result.cleared == null
                  ? "Old WF ranks were left as they are (not every page loaded, or a batch failed)."
                  : `${result.cleared} players WF no longer ranks lost their old WF ranks.`}
              </p>
              {result.errors.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-accent hover:underline">{result.errors.length} errors</summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                    {result.errors.map((e, i) => <li key={i}>· {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}

          {items.length > 0 && (
            <details className="border-t border-rule pt-2">
              <summary className="cursor-pointer py-1 font-serif text-[15px] text-ink hover:text-accent">
                {items.length} players to import
                <span className="text-muted">
                  {" · "}{items.filter((i) => i.overallRank != null).length} on the Big Board
                  {" · "}{items.filter((i) => i.matchKind !== "exact" && i.matchKind !== "correction").length} matched by a similar name
                </span>
              </summary>
              <div className="mt-2 max-h-[480px] overflow-auto">
                <table className="w-full min-w-[640px] border-separate border-spacing-0 font-serif text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th scope="col" className={th}>Player</th>
                      <th scope="col" className={`${th} w-[60px]`}>Board</th>
                      <th scope="col" className={`${th} w-[110px]`}>Pos. rank</th>
                      <th scope="col" className={th}>WF pages</th>
                      <th scope="col" className={`${th} w-[60px]`}>Round</th>
                      <th scope="col" className={`${th} w-[90px]`}>Ht / Wt</th>
                    </tr>
                  </thead>
                  <tbody className="[&>tr:last-child>td]:border-b-[1.5px] [&>tr:last-child>td]:border-ink">
                    {items.map((it) => (
                      <tr key={it.playerId} className="board-row">
                        <td className={td}>
                          <span className="font-semibold text-ink">{it.name}</span>
                          {it.wfName && <span className="text-muted"> (WF: {it.wfName})</span>}
                        </td>
                        <td className={`${td} text-ink`}>{it.overallRank ?? <span className="text-muted">—</span>}</td>
                        <td className={`${td} ${it.positionalRank == null ? "italic text-grade-good" : "text-ink"}`}>
                          {it.positionalRank == null ? "none at his position" : `${it.positionalPage} ${it.positionalRank}`}
                        </td>
                        <td className={`${td} text-muted`}>{it.pages || "Big Board only"}</td>
                        <td className={`${td} text-ink`}>{it.projectedRound || <span className="text-muted">—</span>}</td>
                        <td className={`${td} whitespace-nowrap text-muted`}>{[it.height, it.weight].filter(Boolean).join(" / ") || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}

          {preview.unmatched.length > 0 && (
            <details className="border-t border-rule pt-2">
              <summary className="cursor-pointer py-1 font-serif text-[15px] text-grade-good hover:underline">
                {preview.unmatched.length} WF players not matched to your board (not imported)
              </summary>
              <ul className="mt-2 max-h-[360px] divide-y divide-rule overflow-y-auto border-y border-rule font-serif text-sm">
                {preview.unmatched.map((u, i) => (
                  <li key={`${u.name}-${u.school}-${i}`} className="py-1.5 text-muted">
                    <span className="font-semibold text-ink">{u.name}</span>, {u.school} · {u.positions}
                    {u.boardRank != null && <> · Big Board {u.boardRank}</>}
                    {u.projectedRound && <> · round {u.projectedRound}</>}
                    {u.otherClass && <span className="text-grade-elite"> · in your {u.otherClass} class</span>}
                    {u.reason !== "Not on your board." && <span className="italic"> · {u.reason}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  );
}

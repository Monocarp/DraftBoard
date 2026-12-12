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
  /** The panel's heading, when it imports less than the usual set. */
  heading?: string;
  /** What the panel imports, shown under its heading. */
  description: string;
  fetchPreview: () => Promise<RankingPreview>;
  /** Run the fetch as soon as the panel appears (the data is already in hand). */
  autoFetch?: boolean;
  importStep: (items: RankImportItem[], draftYear: number) => Promise<StepResult>;
  finish: (draftYear: number, importedIds: string[], clearStale: boolean, updated: string | null) => Promise<{ cleared: number }>;
}

export function RankingImportPanel({
  label, heading = "Rankings, position ranks, height, weight and class year", description, fetchPreview, autoFetch, importStep, finish,
}: Props) {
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
    <section className="space-y-4 border-t border-ink pt-4">
      <div>
        <h2 className="label-caps text-[13px] text-ink">{heading}</h2>
        <p className="mt-1 max-w-3xl font-serif text-sm italic leading-relaxed text-muted">{description}</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={handleFetch}
          disabled={loading || importing}
          className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
        >
          {loading ? "Fetching rankings…" : `1. Fetch ${label} rankings`}
        </button>
        {preview && items.length > 0 && (
          <button
            type="button"
            onClick={handleImport}
            disabled={importing || loading}
            className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
          >
            {importing ? `Importing… ${done} of ${items.length}` : `2. Import ${items.length} players into ${preview.draftYear}`}
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </div>
      )}

      {preview && (
        <div className="space-y-3">
          {preview.summary && (
            <div className="border border-rule bg-paper-light px-4 py-3 font-mono text-[12.5px] leading-relaxed text-ink">{preview.summary}</div>
          )}
          {preview.problems.length > 0 && (
            <div className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className="label-caps text-[11px] text-grade-good">Warning</p>
              {preview.problems.map((p) => <p key={p}>{p}</p>)}
              <p className="italic text-muted">The page may have changed, so the import won&apos;t remove {label} ranks from players missing from this fetch.</p>
            </div>
          )}

          {result && (
            <div aria-live="polite" className="space-y-1.5 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <p className="font-semibold">
                <span className={`label-caps mr-2 text-[11px] ${result.errors.length ? "text-grade-good" : "text-grade-great"}`}>
                  {result.errors.length ? "Warning" : "Done"}
                </span>
                Import complete
              </p>
              <p className="text-grade-great">✓ {result.written} players updated</p>
              <p className="text-muted">
                {result.cleared == null
                  ? `Old ${label} ranks were left as they are (the list didn't parse cleanly, or a batch failed).`
                  : `${result.cleared} players ${label} no longer ranks lost their old ${label} ranks.`}
              </p>
              {result.errors.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-accent">{result.errors.length} errors</summary>
                  <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto font-mono text-[12.5px] leading-relaxed text-ink">
                    {result.errors.map((e, i) => <li key={i}>· {e}</li>)}
                  </ul>
                </details>
              )}
            </div>
          )}

          {items.length > 0 && (
            <details className="border border-rule bg-paper-light">
              <summary className="cursor-pointer px-4 py-2.5 font-serif text-[15px] text-ink transition-colors hover:text-accent">
                {items.length} players to import
                <span className="text-muted">
                  {" · "}{items.filter((i) => i.matchKind !== "exact" && i.matchKind !== "correction").length} matched by a similar name
                </span>
              </summary>
              <div className="max-h-[480px] overflow-y-auto border-t border-rule font-serif text-sm tabular-nums">
                <div className="label-caps sticky top-0 grid grid-cols-[50px_1fr_1fr_90px_80px_90px] gap-2 border-b border-ink bg-paper-light px-4 py-2 text-[11px] text-muted">
                  <span>Rank</span><span>Player</span><span>School</span><span>Pos. rank</span><span>Year</span><span>Ht / Wt</span>
                </div>
                {items.map((it) => (
                  <div key={it.playerId} className="grid grid-cols-[50px_1fr_1fr_90px_80px_90px] items-center gap-2 border-b border-rule px-4 py-1.5 last:border-b-0">
                    <span className="text-ink">{it.overallRank}</span>
                    <span className="truncate font-semibold text-ink">
                      {it.name}
                      {it.siteName && <span className="font-normal text-muted"> ({label}: {it.siteName})</span>}
                    </span>
                    <span className="truncate text-muted">{it.school}</span>
                    <span className="text-ink">
                      {it.sitePosition} {it.positionalRank ?? "—"}
                      {it.boardPosition && it.boardPosition !== it.sitePosition && <span className="text-muted"> ({it.boardPosition})</span>}
                    </span>
                    <span className="truncate text-muted">{it.year || "—"}</span>
                    <span className="text-muted">{[it.height, it.weight].filter(Boolean).join(" / ") || "—"}</span>
                  </div>
                ))}
              </div>
            </details>
          )}

          {preview.unmatched.length > 0 && (
            <details className="border border-rule bg-paper-light">
              <summary className="cursor-pointer px-4 py-2.5 font-serif text-[15px] text-grade-good transition-colors hover:text-ink">
                {preview.unmatched.length} {label} players not matched to your board (not imported)
              </summary>
              <ul className="max-h-[360px] overflow-y-auto border-t border-rule font-serif text-sm">
                {preview.unmatched.map((u) => (
                  <li key={`${u.rank}-${u.name}`} className="border-b border-rule px-4 py-1.5 text-muted last:border-b-0">
                    <span className="tabular-nums">{u.rank}.</span> <span className="font-semibold text-ink">{u.name}</span>, {u.school} · {u.position}
                    {u.otherClass && <span className="text-grade-elite"> · in your {u.otherClass} class</span>}
                    {u.reason !== "Not on your board." && <span> · {u.reason}</span>}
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

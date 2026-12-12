"use client";

import { Fragment, useState } from "react";
import { WFRankingsPanel } from "./WFRankingsPanel";
import { fetchWFPlayerList, importWFProfiles, previewWFProfile, type WFPlayerEntry, type WFImportResult, type WFProfilePreview } from "./actions";

/** Draft classes the WF index currently publishes reports for. Newest first. */
const WF_DRAFT_YEARS = [2027, 2026];

/** Reports per server call: each one is a page fetch plus a few writes. */
const IMPORT_BATCH = 10;

export function WalterFootballManager() {
  const [cutoff, setCutoff] = useState("2025-10-01");
  const [draftYear, setDraftYear] = useState<number>(WF_DRAFT_YEARS[0]);
  const [fetching, setFetching] = useState(false);
  const [importing, setImporting] = useState(false);
  const [players, setPlayers] = useState<WFPlayerEntry[] | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [fetchDebug, setFetchDebug] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<WFImportResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<WFProfilePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importDone, setImportDone] = useState(0);

  async function handleFetch() {
    setFetching(true);
    setFetchError(null);
    setFetchDebug(null);
    setPlayers(null);
    setImportResult(null);
    try {
      const res = await fetchWFPlayerList(cutoff, draftYear);
      if (res.debug) setFetchDebug(res.debug);
      if (res.error) {
        setFetchError(res.error);
      } else {
        setPlayers(res.players);
      }
    } catch (e) {
      setFetchError(e instanceof Error ? e.message : "Fetch failed");
    } finally {
      setFetching(false);
    }
  }

  async function handleImport() {
    if (!players || players.length === 0) return;
    setImporting(true);
    setImportResult(null);
    setImportDone(0);
    // In batches, so 50+ reports can't run one server call past its time limit,
    // and a failed batch doesn't lose the ones before it.
    const total: WFImportResult = { success: true, imported: 0, skipped: 0, unmatched: [], errors: [] };
    for (let i = 0; i < players.length; i += IMPORT_BATCH) {
      const batch = players.slice(i, i + IMPORT_BATCH);
      try {
        const res = await importWFProfiles(batch);
        total.imported += res.imported;
        total.skipped += res.skipped;
        total.unmatched.push(...res.unmatched);
        total.errors.push(...res.errors);
        if (!res.success) total.success = false;
      } catch (e) {
        total.success = false;
        total.skipped += batch.length;
        total.errors.push(`Reports ${i + 1}–${i + batch.length}: ${e instanceof Error ? e.message : "Import failed"}`);
      }
      setImportDone(Math.min(i + IMPORT_BATCH, players.length));
    }
    setImportResult(total);
    setImporting(false);
  }

  async function handlePreview(url: string) {
    if (previewUrl === url) {
      setPreviewUrl(null);
      setPreviewData(null);
      return;
    }
    setPreviewUrl(url);
    setPreviewData(null);
    setPreviewLoading(true);
    try {
      const data = await previewWFProfile(url);
      setPreviewData(data);
    } finally {
      setPreviewLoading(false);
    }
  }

  const field = "border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none";
  const th = "label-caps sticky top-0 z-10 border-b-[1.5px] border-ink bg-paper pb-2 pt-1 text-left text-[11px] font-semibold text-muted";
  const td = "border-b border-rule py-2";

  return (
    <div className="space-y-10">

      {/* Controls */}
      <section className="space-y-4 border-t border-ink pt-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="wf-draft-year" className="label-caps mb-1.5 block text-[11px] text-muted">
              Draft class
            </label>
            <select
              id="wf-draft-year"
              value={draftYear}
              onChange={(e) => { setDraftYear(Number(e.target.value)); setPlayers(null); setImportResult(null); }}
              className={field}
            >
              {WF_DRAFT_YEARS.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="wf-cutoff" className="label-caps mb-1.5 block text-[11px] text-muted">
              Cutoff date — only profiles updated on or after this date
            </label>
            <input
              id="wf-cutoff"
              type="date"
              value={cutoff}
              onChange={(e) => setCutoff(e.target.value)}
              className={`${field} tabular-nums`}
            />
          </div>

          <button
            onClick={handleFetch}
            disabled={fetching || importing}
            className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50"
          >
            {fetching ? "Fetching list…" : "1. Fetch Player List"}
          </button>

          {players && players.length > 0 && (
            <button
              onClick={handleImport}
              disabled={importing || fetching}
              className="label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink"
            >
              {importing
                ? `Importing… ${importDone} of ${players.length}`
                : `2. Import ${players.length} Profiles`}
            </button>
          )}
        </div>

        <div className="max-w-3xl space-y-1.5">
          <p className="font-serif text-sm italic text-muted">
            Step 1 fetches the Walter Football scouting report index, keeps only the
            selected draft class, and filters by date. Step 2 visits each player URL,
            scrapes their profile, and saves it to Supabase.
          </p>
          <p className="font-serif text-sm italic text-muted">
            The WF index lists several draft classes on one page. Reports are matched
            against players in the same class, so pick the class that matches the
            prospects you want to update.
          </p>
        </div>
      </section>

      <WFRankingsPanel draftYear={draftYear} />

      {/* Fetch error */}
      {fetchError && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {fetchError}
        </div>
      )}

      {/* Debug info */}
      {fetchDebug && (
        <div className="border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-muted">
          {fetchDebug}
        </div>
      )}

      {/* Import result */}
      {importResult && (
        <div aria-live="polite" className="space-y-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <p className={`label-caps text-[11px] ${importResult.errors.length === 0 ? "text-grade-great" : "text-grade-good"}`}>
            Import complete
          </p>
          <div className="flex flex-wrap gap-x-6 gap-y-1 tabular-nums">
            <span className="font-semibold text-grade-great">✓ {importResult.imported} imported</span>
            <span className="text-muted">{importResult.skipped} skipped</span>
            {importResult.unmatched.length > 0 && (
              <span className="text-grade-good">{importResult.unmatched.length} unmatched</span>
            )}
            {importResult.errors.length > 0 && (
              <span className="text-accent">{importResult.errors.length} errors</span>
            )}
          </div>
          {importResult.unmatched.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-grade-good hover:underline">
                Unmatched players (not found in DB)
              </summary>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                {importResult.unmatched.map((n) => <li key={n}>· {n}</li>)}
              </ul>
            </details>
          )}
          {importResult.errors.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-accent hover:underline">
                Errors
              </summary>
              <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto text-muted">
                {importResult.errors.map((e, i) => <li key={i}>· {e}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* Player list preview */}
      {players && (
        <div className="space-y-3">
          <p className="font-serif text-[15px] text-ink">
            {players.length === 0
              ? `No ${draftYear} profiles found on or after ${cutoff}.`
              : `${players.length} profiles in the ${draftYear} class — updated on or after ${cutoff}`}
            {players.some((p) => p.kind) && (
              <span className="text-muted">
                {" · "}{players.filter((p) => p.kind === "report").length} full reports,{" "}
                {players.filter((p) => p.kind === "preview").length} prospect previews (one paragraph each)
              </span>
            )}
          </p>

          {players.length > 0 && (
            <div className="max-h-[600px] overflow-auto">
              <table className="w-full min-w-[560px] border-separate border-spacing-0 font-serif text-[15px] tabular-nums">
                <thead>
                  <tr>
                    <th scope="col" className={`${th} pr-3`}>Player</th>
                    <th scope="col" className={`${th} pr-4 text-right`}>Pos</th>
                    <th scope="col" className={`${th} pr-4 text-right`}>School</th>
                    <th scope="col" className={th}>Last Updated</th>
                  </tr>
                </thead>
                <tbody className="[&>tr:last-child>td]:border-b-[1.5px] [&>tr:last-child>td]:border-ink">
                  {players.map((p) => (
                    <Fragment key={p.url}>
                      <tr className={previewUrl === p.url ? "bg-paper-deep" : "board-row"}>
                        <td className={`${td} pr-3`}>
                          <a
                            href={p.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-semibold text-ink transition-colors hover:text-accent"
                          >
                            {p.name}
                          </a>
                          {p.kind === "preview" && <span className="label-caps ml-2 text-[11px] text-muted">preview</span>}
                        </td>
                        <td className={`${td} whitespace-nowrap pr-4 text-right`}>
                          <span className="label-caps text-[13px] text-ink">{p.position}</span>
                        </td>
                        <td className={`${td} whitespace-nowrap pr-4 text-right text-muted`}>{p.school}</td>
                        <td className={td}>
                          <div className="flex items-center gap-3">
                            <span className="whitespace-nowrap text-muted">{p.last_updated}</span>
                            <button
                              onClick={() => handlePreview(p.url)}
                              aria-expanded={previewUrl === p.url}
                              className="label-caps whitespace-nowrap text-[11px] text-ink transition-colors hover:text-accent"
                            >
                              {previewUrl === p.url ? "▲ hide" : "▼ preview"}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Inline preview panel */}
                      {previewUrl === p.url && (
                        <tr>
                          <td colSpan={4} className="border-b border-rule bg-paper-deep px-4 pb-4">
                            <div className="max-w-3xl space-y-3 text-[15px] text-ink">
                              {previewLoading ? (
                                <p className="py-3 italic text-muted">Loading preview…</p>
                              ) : previewData?.error ? (
                                <p className="py-3 text-accent">{previewData.error}</p>
                              ) : previewData ? (
                                <>
                                  <p className="pt-3 font-semibold text-ink">
                                    {previewData.name}
                                    {previewData.position && <span className="ml-2 font-normal text-muted">· {previewData.position}</span>}
                                    {previewData.school && <span className="ml-2 font-normal text-muted">· {previewData.school}</span>}
                                  </p>
                                  {previewData.summary && (
                                    <div>
                                      <p className="label-caps mb-1 text-[11px] text-muted">Overview</p>
                                      <p className="whitespace-pre-wrap leading-relaxed">{previewData.summary}</p>
                                    </div>
                                  )}
                                  {previewData.strengths && (
                                    <div>
                                      <p className="label-caps mb-1 text-[11px] text-grade-great">Strengths</p>
                                      <p className="whitespace-pre-wrap leading-relaxed">{previewData.strengths}</p>
                                    </div>
                                  )}
                                  {previewData.weaknesses && (
                                    <div>
                                      <p className="label-caps mb-1 text-[11px] text-grade-poor">Weaknesses</p>
                                      <p className="whitespace-pre-wrap leading-relaxed">{previewData.weaknesses}</p>
                                    </div>
                                  )}
                                  {previewData.playerComp && (
                                    <div>
                                      <p className="label-caps mb-1 text-[11px] text-grade-elite">Player Comp</p>
                                      <p className="whitespace-pre-wrap leading-relaxed">{previewData.playerComp}</p>
                                    </div>
                                  )}
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

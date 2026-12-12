"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { defaultDraftYear } from "@/lib/draftbuzz/mapping";
import { RankingImportPanel } from "../RankingImportPanel";
import {
  createRun, deleteRun, finishRankingsImport, getRankingsPreview, getRunDetail, getRuns, importRankingsStep, importRunStep,
  type ImportCounts, type RunDetail, type RunMode, type RunSummary,
} from "./actions";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pct = (filled: number, of: number) => (of ? Math.round((filled / of) * 100) : 0);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

const panel = "border-t border-ink pt-4";
const h2 = "label-caps text-[13px] text-ink";
const h3 = "label-caps mb-2 text-[11px] text-muted";
const btn = "label-caps px-4 py-2.5 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary = `${btn} bg-ink text-paper hover:bg-accent disabled:hover:bg-ink`;
const btnGhost = `${btn} border border-ink text-ink hover:bg-paper-deep disabled:hover:bg-transparent`;
const summaryCls = "cursor-pointer font-serif text-sm text-muted transition-colors hover:text-ink";
const link = "text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent";

// ─── Bookmarklet ────────────────────────────────────────────────────────────

/** Loads the latest collector from this site each time the bookmark is clicked. */
function bookmarkletCode(): string {
  const src = `${window.location.origin}/draftbuzz-collector.js`;
  return (
    "javascript:(function(){" +
    "if(!/(^|\\.)nfldraftbuzz\\.com$/i.test(location.hostname)){alert('Open nfldraftbuzz.com first, then click this bookmark.');return;}" +
    `var s=document.createElement('script');s.src='${src}?t='+Date.now();document.head.appendChild(s);` +
    "})();"
  );
}

function Bookmarklet() {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // React blocks javascript: URLs in href, so set it directly on the element.
    linkRef.current?.setAttribute("href", bookmarkletCode());
  }, []);

  return (
    <section className={`${panel} space-y-3`}>
      <h2 className={h2}>One-time setup: the collector bookmark</h2>
      <p className="max-w-3xl font-serif text-[15px] leading-relaxed text-muted">
        Drag this button onto your Chrome bookmarks bar (press Ctrl+Shift+B if the bar is hidden). Works from any
        computer — the collector runs in whichever browser you click it in.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {/* Plain serif label (no label-caps) so the text on the button is exactly the bookmark's name. */}
        <a
          ref={linkRef}
          onClick={(e) => { e.preventDefault(); alert("Drag this button to your bookmarks bar, then click it while you're on nfldraftbuzz.com."); }}
          className="inline-flex cursor-grab items-center border-[1.5px] border-ink bg-paper-light px-4 py-2 font-serif text-base font-semibold text-ink transition-colors hover:bg-paper-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:cursor-grabbing"
        >
          ⤓ DraftBuzz collector
        </a>
        <button
          className={btnGhost}
          onClick={async () => { await navigator.clipboard.writeText(bookmarkletCode()); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
        >
          {copied ? "Copied" : "Copy bookmark code instead"}
        </button>
      </div>
    </section>
  );
}

// ─── Report ─────────────────────────────────────────────────────────────────

function FillBar({ filled, of }: { filled: number; of: number }) {
  const p = pct(filled, of);
  const color = p >= 90 ? "bg-grade-great" : p >= 50 ? "bg-grade-good" : "bg-grade-poor";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 shrink-0 overflow-hidden bg-rule"><div className={`h-full ${color}`} style={{ width: `${p}%` }} /></div>
      <span className="min-w-20 whitespace-nowrap font-serif text-[13px] tabular-nums text-muted">{filled}/{of} · {p}%</span>
    </div>
  );
}

function Report({ detail }: { detail: RunDetail }) {
  const { report, counts, problems } = detail;
  const unknownLabels = Object.entries(report.unknownGradeLabels);
  const gradeGroups = [...new Set(report.gradeFill.map((g) => g.group))];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[15px] tabular-nums">
        <span className="font-semibold text-ink">{report.total} of {report.expected || "?"} profiles collected</span>
        {Object.entries(report.byGroup).map(([g, n]) => <span key={g} className="text-muted">{g} {n}</span>)}
      </div>

      {(unknownLabels.length > 0 || report.unrecognized.length > 0) && (
        <div className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <p className="label-caps text-[11px] text-grade-good">Warning</p>
          {unknownLabels.length > 0 && (
            <p>
              New grade labels DraftBuzz is showing that aren&apos;t mapped yet: {unknownLabels.map(([l, n]) => `${l} (${n})`).join(", ")}.
              These values won&apos;t be imported until the mapping is updated.
            </p>
          )}
          {report.unrecognized.length > 0 && (
            <p>
              {report.unrecognized.length} profile{report.unrecognized.length === 1 ? "" : "s"} with an unrecognized grades layout will be skipped:{" "}
              {report.unrecognized.slice(0, 8).map((u) => `${u.name} (${u.code || "?"})`).join(", ")}{report.unrecognized.length > 8 ? "…" : ""}
            </p>
          )}
        </div>
      )}

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <div className="border-t border-rule pt-3">
          <h3 className={h3}>Profile fields</h3>
          <table className="w-full border-collapse font-serif text-[15px]">
            <tbody>
              {report.fillRates.map((f) => (
                <tr key={f.field}><td className="py-1 pr-3 text-ink">{f.field}</td><td className="py-1"><FillBar filled={f.filled} of={f.of} /></td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 font-serif text-sm italic text-muted">
            Some fields (Age, ESPN rating, ...) are blank on DraftBuzz for many players. A field dropping sharply
            versus earlier runs is the sign the site changed.
          </p>
        </div>

        <div className="border-t border-rule pt-3">
          <h3 className={h3}>Grades by position group</h3>
          <div className="space-y-3">
            {gradeGroups.map((g) => (
              <div key={g}>
                <h4 className="label-caps text-[11px] text-ink">{g}</h4>
                <table className="w-full border-collapse font-serif text-[15px]">
                  <tbody>
                    {report.gradeFill.filter((x) => x.group === g).map((x) => (
                      <tr key={x.header}><td className="py-1 pr-3 text-ink">{x.header.replace(/_/g, " ")}</td><td className="py-1"><FillBar filled={x.filled} of={x.of} /></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className="font-serif text-sm text-muted">
        Position codes on DraftBuzz&apos;s list: {Object.entries(report.listCodes).map(([c, n]) => `${c} ${n}`).join(" · ")}
      </p>

      {(counts.imported + counts.unmatched + counts.error + counts.skipped) > 0 && (
        <div className="space-y-2 border-t border-rule pt-3 font-serif text-[15px]">
          <div className="flex flex-wrap gap-x-6 tabular-nums">
            <span className="text-grade-great">{counts.imported} imported</span>
            <span className="text-grade-good">{counts.unmatched} unmatched</span>
            <span className="text-accent">{counts.error} errors</span>
            <span className="text-muted">{counts.skipped} skipped</span>
            {counts.pending > 0 && <span className="text-muted">{counts.pending} not yet imported</span>}
          </div>
          {counts.unmatched > 0 && (
            <p className="text-sm text-muted">
              Unmatched names were added to <Link href="/admin/pending-players" className={link}>Pending players</Link>, just like a spreadsheet upload.
            </p>
          )}
          {problems.length > 0 && (
            <details>
              <summary className={summaryCls}>Show {problems.length} not imported</summary>
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-sm text-muted">
                {problems.map((p, i) => <li key={i}>· {p.name} — {p.status}{p.note ? `: ${p.note}` : ""}</li>)}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Manager ────────────────────────────────────────────────────────────────

export function DraftBuzzManager() {
  const thisYear = new Date().getFullYear();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState(() => defaultDraftYear());
  const [newCode, setNewCode] = useState<{ code: string; runId: string; mode: RunMode } | null>(null);
  const [creating, setCreating] = useState<RunMode | null>(null);
  const [codeCopied, setCodeCopied] = useState(false);

  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [includeCommentary, setIncludeCommentary] = useState(true);
  const [importing, setImporting] = useState<ImportCounts | null>(null);

  const loadRuns = useCallback(async () => {
    try { setRuns(await getRuns()); } catch (e) { setError(errText(e)); }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await getRunDetail(id)); } catch (e) { setError(errText(e)); }
  }, []);

  useEffect(() => { loadRuns(); }, [loadRuns]);

  // While a collection is in progress, refresh every 5 s so the count moves.
  const collecting = runs?.some((r) => r.status === "collecting" && !r.expired);
  const selectedIsRankings = runs?.find((r) => r.id === selected)?.mode === "rankings";
  useEffect(() => {
    if (!collecting || importing) return;
    const t = setInterval(() => { loadRuns(); if (selected && !selectedIsRankings) loadDetail(selected); }, 5000);
    return () => clearInterval(t);
  }, [collecting, importing, selected, selectedIsRankings, loadRuns, loadDetail]);

  async function create(mode: RunMode) {
    setCreating(mode);
    setError(null);
    try {
      const { run, code } = await createRun(year, mode);
      setNewCode({ code, runId: run.id, mode });
      setSelected(run.id);
      setDetail(null);
      await loadRuns();
      if (mode === "full") await loadDetail(run.id);
    } catch (e) { setError(errText(e)); } finally { setCreating(null); }
  }

  async function runImport(runId: string) {
    setError(null);
    setImporting({ imported: 0, unmatched: 0, error: 0, skipped: 0, pending: 1 });
    try {
      for (;;) {
        const step = await importRunStep(runId, includeCommentary);
        setImporting(step.counts);
        if (step.done || step.processed === 0) break;
      }
    } catch (e) { setError(errText(e)); } finally {
      setImporting(null);
      await loadRuns();
      await loadDetail(runId);
    }
  }

  const run = runs?.find((r) => r.id === selected) ?? null;
  const importTotal = importing ? importing.imported + importing.unmatched + importing.error + importing.skipped + importing.pending : 0;

  return (
    <div className="space-y-10">
      {error && (
        <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>{error}
        </div>
      )}

      <Bookmarklet />

      {/* New run */}
      <section className={`${panel} space-y-4`}>
        <h2 className={h2}>Collect</h2>
        <dl className="max-w-3xl space-y-1 font-serif text-[15px] leading-relaxed text-muted">
          <div><dt className="inline font-semibold text-ink">Full collection: </dt><dd className="inline">every profile, for grades, bio and scouting text (10–15 minutes).</dd></div>
          <div><dt className="inline font-semibold text-ink">Rankings only: </dt><dd className="inline">just DraftBuzz&apos;s overall list, for its overall and position ranks (about a minute).</dd></div>
        </dl>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="draftbuzz-year" className="label-caps mb-1.5 block text-[11px] text-muted">Draft class</label>
            <select id="draftbuzz-year" value={year} onChange={(e) => setYear(Number(e.target.value))}
              className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none">
              {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <button className={btnPrimary} onClick={() => create("full")} disabled={!!creating}>{creating === "full" ? "Creating…" : "Full collection code"}</button>
          <button className={btnGhost} onClick={() => create("rankings")} disabled={!!creating}>{creating === "rankings" ? "Creating…" : "Rankings-only code"}</button>
        </div>

        {newCode && (
          <div className="space-y-3 border border-rule bg-paper-light p-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="label-caps text-[11px] text-muted">{newCode.mode === "rankings" ? "Rankings-only code" : "Full collection code"}</span>
              <code className="border border-ink bg-paper px-3 py-1.5 font-mono text-lg font-bold tracking-widest text-ink">{newCode.code}</code>
              <button className={btnGhost} onClick={async () => { await navigator.clipboard.writeText(newCode.code); setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000); }}>
                {codeCopied ? "Copied" : "Copy code"}
              </button>
            </div>
            <ol className="list-decimal space-y-0.5 pl-5 font-serif text-[15px] text-ink">
              <li>Open <a href="https://www.nfldraftbuzz.com/" target="_blank" rel="noreferrer" className={link}>nfldraftbuzz.com</a> in Chrome (complete the &quot;verify you&apos;re human&quot; check if it asks).</li>
              <li>Click the <b>DraftBuzz collector</b> bookmark, paste this code, and press Start.</li>
              <li>
                {newCode.mode === "rankings"
                  ? "Keep that tab open for about a minute while it reads the list. The rankings appear below when it's done."
                  : "Keep that tab open and in front for 10–15 minutes. Progress shows below."}
              </li>
            </ol>
            <p className="font-serif text-sm italic text-muted">The code works for 24 hours and is only shown now. If a run stops, click the bookmark again with the same code to resume.</p>
          </div>
        )}
      </section>

      {/* Runs */}
      {runs && runs.length > 0 && (
        <section className={`${panel} space-y-3`}>
          <h2 className={h2}>Runs</h2>
          <div className="divide-y divide-rule border-y border-rule">
            {runs.map((r) => (
              <button key={r.id} aria-pressed={selected === r.id} onClick={() => { setSelected(r.id); setDetail(null); if (r.mode === "full") loadDetail(r.id); }}
                className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-left font-serif text-[15px] tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${selected === r.id ? "bg-paper-deep" : "hover:bg-paper-deep"}`}>
                <span className="font-semibold text-ink">{r.draftYear} class</span>
                <span className="label-caps text-[11px] text-ink">{r.mode === "rankings" ? "Rankings only" : "Full"}</span>
                <span className="text-muted">{when(r.createdAt)}</span>
                <span className={`label-caps text-[11px] ${r.status === "imported" ? "text-grade-great" : r.status === "collected" ? "text-grade-good" : r.expired ? "text-muted" : "text-grade-elite"}`}>
                  {r.status === "collecting" ? (r.expired ? "expired" : "collecting") : r.status}
                </span>
                <span className="ml-auto text-muted">
                  {r.mode === "rankings" ? (r.expected ? `${r.expected} players listed` : "no list yet") : `${r.received}/${r.expected || "?"} profiles`}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Selected rankings run */}
      {run && run.mode === "rankings" && (
        <section className={`${panel} space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={h2}>{run.draftYear} rankings run · {run.status === "collecting" && run.expired ? "expired" : run.status}</h2>
            <button className={btnGhost}
              onClick={async () => {
                if (!window.confirm("Delete this run and its collected list? Rankings already imported are not affected.")) return;
                try { await deleteRun(run.id); setSelected(null); if (newCode?.runId === run.id) setNewCode(null); await loadRuns(); } catch (e) { setError(errText(e)); }
              }}>
              Delete run
            </button>
          </div>
          {run.status === "collecting" ? (
            <p className="font-serif text-[15px] italic text-muted">
              {run.expired
                ? "This run expired before the list was collected."
                : run.expected
                  ? `${run.expected} players listed; waiting for the collector to finish…`
                  : "Nothing collected yet — waiting for the bookmark to start on nfldraftbuzz.com."}
            </p>
          ) : (
            <RankingImportPanel
              key={run.id}
              label="DraftBuzz"
              heading="DraftBuzz overall and position ranks"
              description={`DraftBuzz's overall list as collected ${when(run.collectedAt)}. Its "#" is the overall rank; the position rank is the player's place among DraftBuzz's group (QB, RB, WR, TE, OL, DL, LB, DB), as on its position pages and profiles. Nothing else on the player is changed.`}
              autoFetch
              fetchPreview={() => getRankingsPreview(run.id)}
              importStep={importRankingsStep}
              finish={async (draftYear, ids, clearStale, updated) => {
                const res = await finishRankingsImport(run.id, draftYear, ids, clearStale, updated);
                await loadRuns();
                return res;
              }}
            />
          )}
        </section>
      )}

      {/* Selected run */}
      {run && run.mode === "full" && (
        <section className={`${panel} space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={h2}>{run.draftYear} run · {run.status}</h2>
            <div className="flex flex-wrap items-center gap-3">
              {run.status !== "imported" && run.received > 0 && (
                <>
                  <label className="flex items-center gap-2 font-serif text-[15px] text-ink">
                    <input type="checkbox" className="h-4 w-4 accent-ink" checked={includeCommentary} onChange={(e) => setIncludeCommentary(e.target.checked)} disabled={!!importing} />
                    Also update DraftBuzz scouting text
                  </label>
                  <button className={btnPrimary} disabled={!!importing}
                    onClick={() => {
                      const partial = run.status === "collecting" ? `Collection hasn't finished (${run.received} of ${run.expected || "?"}). ` : "";
                      if (window.confirm(`${partial}Import ${run.received} profiles into player records now?`)) runImport(run.id);
                    }}>
                    {importing ? `Importing… ${importTotal - importing.pending}/${importTotal}` : `Import ${run.received} profiles`}
                  </button>
                </>
              )}
              <button className={btnGhost} disabled={!!importing}
                onClick={async () => {
                  if (!window.confirm("Delete this run and its collected data? Player records that were already imported are not affected.")) return;
                  try { await deleteRun(run.id); setSelected(null); setDetail(null); if (newCode?.runId === run.id) setNewCode(null); await loadRuns(); } catch (e) { setError(errText(e)); }
                }}>
                Delete run
              </button>
            </div>
          </div>

          {detail ? (
            detail.report.total > 0
              ? <Report detail={detail} />
              : <p className="font-serif text-[15px] italic text-muted">{run.expired ? "This run expired before anything was collected." : "Nothing collected yet — waiting for the bookmark to start on nfldraftbuzz.com."}</p>
          ) : <p className="font-serif text-[15px] italic text-muted">Loading…</p>}
        </section>
      )}
    </div>
  );
}

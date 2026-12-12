"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { defaultDraftYear } from "@/lib/draftbuzz/mapping";
import {
  createRun, deleteRun, getRunDetail, getRuns, importRunStep,
  type ImportCounts, type RunDetail, type RunSummary,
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

const HOW: Record<string, string> = { pff_id: "PFF id", exact: "name", suffix: "name w/o suffix", fuzzy: "similar name", created: "added" };

// ─── Bookmarklet ────────────────────────────────────────────────────────────

/** Loads the latest collector from this site each time the bookmark is clicked. */
function bookmarkletCode(): string {
  const src = `${window.location.origin}/pff-board-collector.js`;
  return (
    "javascript:(function(){" +
    "if(!/(^|\\.)pff\\.com$/i.test(location.hostname)){alert('Open pff.com first (signed in), then click this bookmark.');return;}" +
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
        Drag this button onto your Chrome bookmarks bar (press Ctrl+Shift+B if the bar is hidden). It runs in
        whichever browser you click it in, using that browser&apos;s PFF sign-in.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        {/* Plain serif label (no label-caps) so the text on the button is exactly the bookmark's name. */}
        <a
          ref={linkRef}
          onClick={(e) => { e.preventDefault(); alert("Drag this button to your bookmarks bar, then click it while you're on pff.com."); }}
          className="inline-flex cursor-grab items-center border-[1.5px] border-ink bg-paper-light px-4 py-2 font-serif text-base font-semibold text-ink transition-colors hover:bg-paper-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink active:cursor-grabbing"
        >
          ⤓ PFF Big Board collector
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
  const color = p >= 90 ? "bg-grade-great" : p >= 40 ? "bg-grade-good" : "bg-grade-poor";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 shrink-0 overflow-hidden bg-rule"><div className={`h-full ${color}`} style={{ width: `${p}%` }} /></div>
      <span className="min-w-20 whitespace-nowrap font-serif text-[13px] tabular-nums text-muted">{filled}/{of} · {p}%</span>
    </div>
  );
}

function Report({ detail }: { detail: RunDetail }) {
  const { report, counts, players } = detail;
  const unmatched = players.filter((p) => !p.boardName);
  const done = counts.imported + counts.unmatched + counts.error + counts.skipped;
  const problems = players.filter((p) => p.status && p.status !== "imported");
  const n = report.received;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[15px] tabular-nums">
        <span className="font-semibold text-ink">{n} of {report.expected || "?"} players collected</span>
        <span className="text-muted">{detail.matched} matched to your board</span>
        {detail.run.boardUpdatedAt && <span className="text-muted">PFF board updated {when(detail.run.boardUpdatedAt)}</span>}
      </div>

      {n > 0 && report.noDeepAnalysis > n / 2 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-good">Warning</span>
          {report.noDeepAnalysis} of {n} players came back without a scouting report. That usually means the tab
          wasn&apos;t signed in to PFF+ — ranks and bios will still import, and existing PFF scouting text is only
          replaced for players who have some. Delete this run and collect again while signed in for the full reports.
        </div>
      )}

      <div className="grid gap-x-8 gap-y-6 lg:grid-cols-2">
        <div className="border-t border-rule pt-3">
          <h3 className={h3}>Scouting report</h3>
          <table className="w-full border-collapse font-serif text-[15px]">
            <tbody>
              {([
                ["Bottom Line", report.withBottomLine], ["Summary", report.withSummary], ["Pros", report.withPros],
                ["Cons", report.withCons], ["Shades Of (comp)", report.withComp],
              ] as const).map(([label, filled]) => (
                <tr key={label}><td className="py-1 pr-3 text-ink">{label}</td><td className="py-1"><FillBar filled={filled} of={n} /></td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 font-serif text-sm italic text-muted">
            PFF writes full reports for the top of the board only, so these won&apos;t reach 100%.
          </p>
          {report.keys.length > 0 && (
            <details className="mt-2">
              <summary className={summaryCls}>Fields PFF sent ({report.keys.length})</summary>
              <p className="mt-1 font-serif text-sm text-muted">{report.keys.map((k) => `${k.key} (${k.count})`).join(" · ")}</p>
            </details>
          )}
        </div>

        <div className="space-y-2 border-t border-rule pt-3 font-serif text-[15px]">
          <h3 className={h3}>Matching</h3>
          <p className="text-ink">
            {detail.matched} of {n} PFF players match a {detail.run.draftYear} board player.
            {detail.toCreate > 0 && <> {detail.toCreate} more aren&apos;t in your {detail.run.draftYear} class yet and can be added to it on import.</>}
          </p>
          {detail.otherClass.length > 0 && (
            <p className="text-grade-good">
              Of those, these names already belong to a player in another class — each will get a separate {detail.run.draftYear} record
              (with a &quot;-{detail.run.draftYear}&quot; slug), the same as 2027 seeding:{" "}
              {detail.otherClass.map((o) => `${o.name} (${o.draftYear})`).join(", ")}
            </p>
          )}
          {detail.staleRanks > 0 && (
            <p className="text-muted">
              {detail.staleRanks} board player{detail.staleRanks === 1 ? " has" : "s have"} an older PFF rank but{" "}
              {detail.staleRanks === 1 ? "isn't" : "aren't"} on PFF&apos;s current board.{" "}
              {detail.run.received >= detail.run.expected
                ? "Importing removes those ranks, since this run has PFF's whole board."
                : "This run doesn't have PFF's whole board, so importing leaves those ranks as they are."}
            </p>
          )}
          {detail.ambiguous.length > 0 && (
            <p className="text-grade-good">
              Not matched because more than one PFF player fits: {detail.ambiguous.map((a) => `${a.name} (${a.candidates.join(" / ")})`).join("; ")}
            </p>
          )}
          {unmatched.length > 0 && (
            <details>
              <summary className={summaryCls}>{unmatched.length} PFF players not in your class</summary>
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-sm text-muted">
                {unmatched.map((p, i) => <li key={i}>#{p.rank} {p.name} — {p.position}, {p.college}</li>)}
              </ul>
            </details>
          )}
        </div>
      </div>

      <p className="font-serif text-sm text-muted">
        Positions: {Object.entries(report.positions).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c} ${k}`).join(" · ")}
      </p>

      {done > 0 && (
        <div className="space-y-2 border-t border-rule pt-3 font-serif text-[15px]">
          <div className="flex flex-wrap gap-x-6 tabular-nums">
            <span className="text-grade-great">{counts.imported} imported</span>
            {players.some((p) => p.how === "created") && <span className="text-grade-elite">{players.filter((p) => p.how === "created").length} added to your board</span>}
            <span className="text-grade-good">{counts.unmatched} not added</span>
            <span className="text-accent">{counts.error} errors</span>
            {counts.pending > 0 && <span className="text-muted">{counts.pending} not yet imported</span>}
          </div>
          {problems.some((p) => p.status === "error") && (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto text-sm text-accent">
              {problems.filter((p) => p.status === "error").map((p, i) => <li key={i}>· {p.name}: {p.note}</li>)}
            </ul>
          )}
        </div>
      )}

      <details>
        <summary className={summaryCls}>All {n} players</summary>
        <div className="mt-2 max-h-96 overflow-y-auto border border-rule bg-paper-light">
          <table className="w-full border-separate border-spacing-0 font-serif text-sm tabular-nums">
            <thead className="sticky top-0 bg-paper-light text-left">
              <tr>
                <th scope="col" className="label-caps border-b-[1.5px] border-ink px-3 py-2 text-[11px] font-semibold text-muted">#</th>
                <th scope="col" className="label-caps border-b-[1.5px] border-ink px-3 py-2 text-[11px] font-semibold text-muted">PFF</th>
                <th scope="col" className="label-caps border-b-[1.5px] border-ink px-3 py-2 text-[11px] font-semibold text-muted">Your board</th>
                <th scope="col" className="label-caps border-b-[1.5px] border-ink px-3 py-2 text-[11px] font-semibold text-muted">Status</th>
              </tr>
            </thead>
            <tbody className="[&_td]:border-b [&_td]:border-rule [&>tr:last-child_td]:border-b-0">
              {players.map((p, i) => (
                <tr key={i} className="board-row">
                  <td className="px-3 py-1.5 text-muted">{p.rank}</td>
                  <td className="px-3 py-1.5 text-ink">{p.name} <span className="text-muted">{p.position} · {p.college}</span></td>
                  <td className="px-3 py-1.5 text-ink">
                    {p.boardName ? <>{p.boardName} <span className="text-muted">by {HOW[p.how ?? ""] ?? p.how}</span></> : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className={`label-caps text-[11px] ${p.status === "imported" ? "text-grade-great" : p.status === "error" ? "text-accent" : "text-muted"}`}>{p.status ?? ""}</span>
                    {p.note ? <span className="text-muted"> · {p.note}</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

// ─── Manager ────────────────────────────────────────────────────────────────

export function PffBoardManager() {
  const thisYear = new Date().getFullYear();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, setYear] = useState(() => defaultDraftYear());
  const [newCode, setNewCode] = useState<{ code: string; runId: string } | null>(null);
  const [creating, setCreating] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);

  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [importing, setImporting] = useState<ImportCounts | null>(null);
  const [createMissing, setCreateMissing] = useState(true);

  const loadRuns = useCallback(async () => {
    try { setRuns(await getRuns()); } catch (e) { setError(errText(e)); }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    try { setDetail(await getRunDetail(id)); } catch (e) { setError(errText(e)); }
  }, []);

  useEffect(() => { loadRuns(); }, [loadRuns]);

  // While a collection is in progress, refresh every 5 s so the count moves.
  const collecting = runs?.some((r) => r.status === "collecting" && !r.expired);
  useEffect(() => {
    if (!collecting || importing) return;
    const t = setInterval(() => { loadRuns(); if (selected) loadDetail(selected); }, 5000);
    return () => clearInterval(t);
  }, [collecting, importing, selected, loadRuns, loadDetail]);

  async function create() {
    setCreating(true);
    setError(null);
    try {
      const { run, code } = await createRun(year);
      setNewCode({ code, runId: run.id });
      setSelected(run.id);
      setDetail(null);
      await loadRuns();
      await loadDetail(run.id);
    } catch (e) { setError(errText(e)); } finally { setCreating(false); }
  }

  async function runImport(runId: string) {
    setError(null);
    setImporting({ imported: 0, unmatched: 0, error: 0, skipped: 0, pending: 1 });
    try {
      for (;;) {
        const step = await importRunStep(runId, createMissing);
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
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label htmlFor="pff-board-year" className="label-caps mb-1.5 block text-[11px] text-muted">Draft class</label>
            <select id="pff-board-year" value={year} onChange={(e) => setYear(Number(e.target.value))}
              className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none">
              {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <button className={btnPrimary} onClick={create} disabled={creating}>{creating ? "Creating…" : "Create run code"}</button>
        </div>

        {newCode && (
          <div className="space-y-3 border border-rule bg-paper-light p-4">
            <div className="flex flex-wrap items-center gap-3">
              <code className="border border-ink bg-paper px-3 py-1.5 font-mono text-lg font-bold tracking-widest text-ink">{newCode.code}</code>
              <button className={btnGhost} onClick={async () => { await navigator.clipboard.writeText(newCode.code); setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000); }}>
                {codeCopied ? "Copied" : "Copy code"}
              </button>
            </div>
            <ol className="list-decimal space-y-0.5 pl-5 font-serif text-[15px] text-ink">
              <li>Open <a href="https://www.pff.com/draft/big-board" target="_blank" rel="noreferrer" className={link}>pff.com/draft/big-board</a> in Chrome, signed in to your PFF+ account.</li>
              <li>Click the <b>PFF Big Board collector</b> bookmark, paste this code, and press Start.</li>
              <li>Keep that tab open and in front for about 5 minutes. Progress shows below.</li>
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
              <button key={r.id} aria-pressed={selected === r.id} onClick={() => { setSelected(r.id); setDetail(null); loadDetail(r.id); }}
                className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 text-left font-serif text-[15px] tabular-nums transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink ${selected === r.id ? "bg-paper-deep" : "hover:bg-paper-deep"}`}>
                <span className="font-semibold text-ink">{r.draftYear} class</span>
                <span className="text-muted">{when(r.createdAt)}</span>
                <span className={`label-caps text-[11px] ${r.status === "imported" ? "text-grade-great" : r.status === "collected" ? "text-grade-good" : r.expired ? "text-muted" : "text-grade-elite"}`}>
                  {r.status === "collecting" ? (r.expired ? "expired" : "collecting") : r.status}
                </span>
                <span className="ml-auto text-muted">{r.received}/{r.expected || "?"} players</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Selected run */}
      {run && (
        <section className={`${panel} space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className={h2}>{run.draftYear} run · {run.status}</h2>
            <div className="flex flex-wrap items-center gap-3">
              {run.status !== "imported" && run.received > 0 && (
                <>
                  {(detail?.toCreate ?? 0) > 0 && (
                    <label className="flex items-center gap-2 font-serif text-[15px] text-ink">
                      <input type="checkbox" className="h-4 w-4 accent-ink" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} disabled={!!importing} />
                      Add the {detail?.toCreate} new players to the {run.draftYear} class
                    </label>
                  )}
                  <button className={btnPrimary} disabled={!!importing || !detail}
                    onClick={() => {
                      const partial = run.status === "collecting" ? `Collection hasn't finished (${run.received} of ${run.expected || "?"}). ` : "";
                      const added = createMissing ? detail?.toCreate ?? 0 : 0;
                      const total = (detail?.matched ?? 0) + added;
                      const what = added ? ` (${added} of them new to your ${run.draftYear} class)` : "";
                      if (window.confirm(`${partial}Import ${total} players${what}? This updates their PFF rank, bio, PFF scouting text and PFF comp.`)) runImport(run.id);
                    }}>
                    {importing ? `Importing… ${importTotal - importing.pending}/${importTotal}` : `Import ${detail ? detail.matched + (createMissing ? detail.toCreate : 0) : "…"} players`}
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
            detail.report.received > 0
              ? <Report detail={detail} />
              : <p className="font-serif text-[15px] italic text-muted">{run.expired ? "This run expired before anything was collected." : "Nothing collected yet — waiting for the bookmark to start on pff.com."}</p>
          ) : <p className="font-serif text-[15px] italic text-muted">Loading…</p>}
        </section>
      )}
    </div>
  );
}

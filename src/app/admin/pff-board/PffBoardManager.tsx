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

const card = "rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5";
const btn = "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-40";
const btnPrimary = `${btn} bg-orange-500 text-white hover:bg-orange-600`;
const btnGhost = `${btn} border border-[#2a3a4e] text-gray-300 hover:text-white hover:bg-white/5`;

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
    <div className={`${card} space-y-3`}>
      <p className="text-sm font-semibold text-white">One-time setup: the collector bookmark</p>
      <p className="text-sm text-gray-400">
        Drag this button onto your Chrome bookmarks bar (press Ctrl+Shift+B if the bar is hidden). It runs in
        whichever browser you click it in, using that browser&apos;s PFF sign-in.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <a
          ref={linkRef}
          onClick={(e) => { e.preventDefault(); alert("Drag this button to your bookmarks bar, then click it while you're on pff.com."); }}
          className="cursor-grab rounded-lg bg-orange-500/15 border border-orange-500/40 px-4 py-2 text-sm font-semibold text-orange-300"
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
    </div>
  );
}

// ─── Report ─────────────────────────────────────────────────────────────────

function FillBar({ filled, of }: { filled: number; of: number }) {
  const p = pct(filled, of);
  const color = p >= 90 ? "bg-green-500" : p >= 40 ? "bg-yellow-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-24 overflow-hidden rounded-full bg-[#0d1320]"><div className={`h-full ${color}`} style={{ width: `${p}%` }} /></div>
      <span className="w-20 text-xs text-gray-400">{filled}/{of} · {p}%</span>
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
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className="text-white">{n} of {report.expected || "?"} players collected</span>
        <span className="text-gray-400">{detail.matched} matched to your board</span>
        {detail.run.boardUpdatedAt && <span className="text-gray-400">PFF board updated {when(detail.run.boardUpdatedAt)}</span>}
      </div>

      {n > 0 && report.noDeepAnalysis > n / 2 && (
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm text-yellow-300">
          {report.noDeepAnalysis} of {n} players came back without a scouting report. That usually means the tab
          wasn&apos;t signed in to PFF+ — ranks and bios will still import, and existing PFF scouting text is only
          replaced for players who have some. Delete this run and collect again while signed in for the full reports.
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-[#2a3a4e] p-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Scouting report</p>
          <table className="w-full text-sm">
            <tbody>
              {([
                ["Bottom Line", report.withBottomLine], ["Summary", report.withSummary], ["Pros", report.withPros],
                ["Cons", report.withCons], ["Shades Of (comp)", report.withComp],
              ] as const).map(([label, filled]) => (
                <tr key={label}><td className="py-0.5 pr-3 text-gray-300">{label}</td><td><FillBar filled={filled} of={n} /></td></tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-gray-500">
            PFF writes full reports for the top of the board only, so these won&apos;t reach 100%.
          </p>
          {report.keys.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer text-xs text-gray-400 hover:text-white">Fields PFF sent ({report.keys.length})</summary>
              <p className="mt-1 text-xs text-gray-500">{report.keys.map((k) => `${k.key} (${k.count})`).join(" · ")}</p>
            </details>
          )}
        </div>

        <div className="rounded-lg border border-[#2a3a4e] p-4 space-y-2 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Matching</p>
          <p className="text-gray-300">
            {detail.matched} of {n} PFF players match a {detail.run.draftYear} board player.
            {detail.toCreate > 0 && <> {detail.toCreate} more aren&apos;t in your {detail.run.draftYear} class yet and can be added to it on import.</>}
          </p>
          {detail.otherClass.length > 0 && (
            <p className="text-yellow-300">
              Of those, these names already belong to a player in another class — each will get a separate {detail.run.draftYear} record
              (with a &quot;-{detail.run.draftYear}&quot; slug), the same as 2027 seeding:{" "}
              {detail.otherClass.map((o) => `${o.name} (${o.draftYear})`).join(", ")}
            </p>
          )}
          {detail.staleRanks > 0 && (
            <p className="text-gray-400">
              {detail.staleRanks} board player{detail.staleRanks === 1 ? " has" : "s have"} an older PFF rank but{" "}
              {detail.staleRanks === 1 ? "isn't" : "aren't"} on PFF&apos;s current board.{" "}
              {detail.run.received >= detail.run.expected
                ? "Importing removes those ranks, since this run has PFF's whole board."
                : "This run doesn't have PFF's whole board, so importing leaves those ranks as they are."}
            </p>
          )}
          {detail.ambiguous.length > 0 && (
            <p className="text-yellow-300">
              Not matched because more than one PFF player fits: {detail.ambiguous.map((a) => `${a.name} (${a.candidates.join(" / ")})`).join("; ")}
            </p>
          )}
          {unmatched.length > 0 && (
            <details>
              <summary className="cursor-pointer text-xs text-gray-400 hover:text-white">{unmatched.length} PFF players not in your class</summary>
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto text-xs text-gray-400">
                {unmatched.map((p, i) => <li key={i}>#{p.rank} {p.name} — {p.position}, {p.college}</li>)}
              </ul>
            </details>
          )}
        </div>
      </div>

      <p className="text-xs text-gray-500">
        Positions: {Object.entries(report.positions).sort((a, b) => b[1] - a[1]).map(([c, k]) => `${c} ${k}`).join(" · ")}
      </p>

      {done > 0 && (
        <div className="rounded-lg border border-[#2a3a4e] p-4 text-sm space-y-2">
          <div className="flex flex-wrap gap-x-6">
            <span className="text-green-400">{counts.imported} imported</span>
            {players.some((p) => p.how === "created") && <span className="text-orange-300">{players.filter((p) => p.how === "created").length} added to your board</span>}
            <span className="text-yellow-400">{counts.unmatched} not added</span>
            <span className="text-red-400">{counts.error} errors</span>
            {counts.pending > 0 && <span className="text-gray-400">{counts.pending} not yet imported</span>}
          </div>
          {problems.some((p) => p.status === "error") && (
            <ul className="max-h-48 space-y-0.5 overflow-y-auto text-xs text-red-300">
              {problems.filter((p) => p.status === "error").map((p, i) => <li key={i}>· {p.name}: {p.note}</li>)}
            </ul>
          )}
        </div>
      )}

      <details>
        <summary className="cursor-pointer text-xs text-gray-400 hover:text-white">All {n} players</summary>
        <div className="mt-2 max-h-96 overflow-y-auto rounded-lg border border-[#2a3a4e]">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-[#1a2332] text-left text-gray-500">
              <tr><th className="px-3 py-1.5">#</th><th className="px-3 py-1.5">PFF</th><th className="px-3 py-1.5">Your board</th><th className="px-3 py-1.5">Status</th></tr>
            </thead>
            <tbody className="divide-y divide-[#2a3a4e]">
              {players.map((p, i) => (
                <tr key={i}>
                  <td className="px-3 py-1 text-gray-500">{p.rank}</td>
                  <td className="px-3 py-1 text-gray-300">{p.name} <span className="text-gray-500">{p.position} · {p.college}</span></td>
                  <td className="px-3 py-1 text-gray-300">
                    {p.boardName ? <>{p.boardName} <span className="text-gray-500">by {HOW[p.how ?? ""] ?? p.how}</span></> : <span className="text-gray-500">—</span>}
                  </td>
                  <td className={`px-3 py-1 ${p.status === "imported" ? "text-green-400" : p.status === "error" ? "text-red-400" : "text-gray-500"}`}>
                    {p.status ?? ""}{p.note ? ` · ${p.note}` : ""}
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
    <div className="space-y-6">
      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-400">{error}</div>}

      <Bookmarklet />

      {/* New run */}
      <div className={`${card} space-y-3`}>
        <p className="text-sm font-semibold text-white">Collect</p>
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs text-gray-400">Draft class</label>
            <select value={year} onChange={(e) => setYear(Number(e.target.value))}
              className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none">
              {[thisYear - 1, thisYear, thisYear + 1, thisYear + 2].map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <button className={btnPrimary} onClick={create} disabled={creating}>{creating ? "Creating…" : "Create run code"}</button>
        </div>

        {newCode && (
          <div className="rounded-lg border border-orange-500/30 bg-orange-500/5 p-4 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <code className="rounded-md bg-[#0d1320] px-3 py-1.5 text-lg font-bold tracking-widest text-white">{newCode.code}</code>
              <button className={btnGhost} onClick={async () => { await navigator.clipboard.writeText(newCode.code); setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000); }}>
                {codeCopied ? "Copied" : "Copy code"}
              </button>
            </div>
            <ol className="list-decimal space-y-0.5 pl-5 text-sm text-gray-300">
              <li>Open <a href="https://www.pff.com/draft/big-board" target="_blank" rel="noreferrer" className="text-orange-400 hover:underline">pff.com/draft/big-board</a> in Chrome, signed in to your PFF+ account.</li>
              <li>Click the <b>PFF Big Board collector</b> bookmark, paste this code, and press Start.</li>
              <li>Keep that tab open and in front for about 5 minutes. Progress shows below.</li>
            </ol>
            <p className="text-xs text-gray-500">The code works for 24 hours and is only shown now. If a run stops, click the bookmark again with the same code to resume.</p>
          </div>
        )}
      </div>

      {/* Runs */}
      {runs && runs.length > 0 && (
        <div className={`${card} space-y-3`}>
          <p className="text-sm font-semibold text-white">Runs</p>
          <div className="divide-y divide-[#2a3a4e] rounded-lg border border-[#2a3a4e]">
            {runs.map((r) => (
              <button key={r.id} onClick={() => { setSelected(r.id); setDetail(null); loadDetail(r.id); }}
                className={`flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-left text-sm ${selected === r.id ? "bg-orange-500/5" : "hover:bg-white/[0.03]"}`}>
                <span className="text-white">{r.draftYear} class</span>
                <span className="text-gray-400">{when(r.createdAt)}</span>
                <span className={r.status === "imported" ? "text-green-400" : r.status === "collected" ? "text-orange-400" : r.expired ? "text-gray-500" : "text-blue-400"}>
                  {r.status === "collecting" ? (r.expired ? "expired" : "collecting") : r.status}
                </span>
                <span className="ml-auto text-gray-400">{r.received}/{r.expected || "?"} players</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Selected run */}
      {run && (
        <div className={`${card} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-white">{run.draftYear} run · {run.status}</p>
            <div className="flex flex-wrap items-center gap-3">
              {run.status !== "imported" && run.received > 0 && (
                <>
                  {(detail?.toCreate ?? 0) > 0 && (
                    <label className="flex items-center gap-2 text-sm text-gray-300">
                      <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} disabled={!!importing} />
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
              : <p className="text-sm text-gray-400">{run.expired ? "This run expired before anything was collected." : "Nothing collected yet — waiting for the bookmark to start on pff.com."}</p>
          ) : <p className="text-sm text-gray-500">Loading…</p>}
        </div>
      )}
    </div>
  );
}

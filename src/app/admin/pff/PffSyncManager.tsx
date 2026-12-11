"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyRun, createRun, deleteRun, getPreview, listRuns, rejectMatch, retryFailed, runStep,
  type ApplyResult, type Preview, type PreviewPlayer, type RunSummary,
} from "./actions";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

const card = "rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5";
const btn = "rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-40";
const btnPrimary = `${btn} bg-orange-500 text-white hover:bg-orange-600`;
const btnGhost = `${btn} border border-[#2a3a4e] text-gray-300 hover:text-white hover:bg-white/5`;
const pill = "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap";

const KIND_LABEL: Record<PreviewPlayer["kind"], { text: string; cls: string }> = {
  pff_id: { text: "Linked", cls: "bg-green-500/15 text-green-400" },
  exact: { text: "Exact name", cls: "bg-green-500/15 text-green-400" },
  suffix: { text: "Name ± suffix", cls: "bg-yellow-500/15 text-yellow-400" },
  fuzzy: { text: "Similar name", cls: "bg-orange-500/15 text-orange-400" },
};

function TaskGrid({ run }: { run: RunSummary }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {run.tasks.map((t) => {
        const cls = t.status === "done" ? "bg-green-500/15 text-green-400"
          : t.status === "failed" ? "bg-red-500/15 text-red-400"
          : t.attempts > 0 ? "bg-yellow-500/15 text-yellow-400" : "bg-white/5 text-gray-500";
        const title = t.status === "done" ? `${t.rows} rows from PFF, ${t.matched} matched to the board` : t.error ?? "Not fetched yet";
        return <span key={t.key} title={title} className={`${pill} ${cls}`}>{t.report} {t.season}</span>;
      })}
    </div>
  );
}

function ResultLine({ r }: { r: ApplyResult }) {
  return (
    <p className="text-sm text-gray-300">
      Updated {r.updated} players ({r.newlyLinked} newly linked to a PFF id) · {r.unmatched} board players not found on PFF
      {r.skippedNoTemplate ? ` · ${r.skippedNoTemplate} skipped (no position template)` : ""}
      {r.errors.length ? <span className="text-red-400"> · {r.errors.length} errors: {r.errors.slice(0, 3).join("; ")}</span> : null}
    </p>
  );
}

function PreviewPanel({ run, preview, busy, onReject }: {
  run: RunSummary; preview: Preview; busy: boolean; onReject: (playerId: string, name: string) => void;
}) {
  const [show, setShow] = useState<"review" | "all" | "unmatched">("review");
  const needsLook = preview.matched.filter((m) => m.kind === "suffix" || m.kind === "fuzzy");
  const list = show === "review" ? needsLook : preview.matched;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <span className="text-white">{preview.matched.length} of {preview.boardTotal} board players matched</span>
        <span className="text-gray-400">{preview.matched.filter((m) => m.kind === "pff_id").length} already linked</span>
        <span className="text-gray-400">{preview.matched.filter((m) => m.kind === "exact").length} exact name</span>
        <span className="text-yellow-400">{needsLook.length} to check</span>
        <span className="text-gray-400">{preview.unmatched.length} not found</span>
      </div>

      {(preview.failedTasks.length > 0 || preview.conflicts.length > 0 || preview.noTemplate.length > 0 || preview.ambiguous.length > 0) && (
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 px-4 py-3 text-sm space-y-1 text-yellow-300">
          {preview.failedTasks.length > 0 && (
            <p>{preview.failedTasks.length} report{preview.failedTasks.length === 1 ? "" : "s"} could not be fetched, so the metrics from {preview.failedTasks.length === 1 ? "it" : "them"} will be missing: {preview.failedTasks.join(" · ")}</p>
          )}
          {preview.ambiguous.map((a) => (
            <p key={a.playerId}>{a.name}: more than one PFF player fits — {a.candidates.join(" / ")}. Left out.</p>
          ))}
          {preview.conflicts.map((c) => (
            <p key={c.name}>{c.name} matched PFF player {c.pffId}, which is already {c.heldBy}. Left out.</p>
          ))}
          {preview.noTemplate.length > 0 && <p>No position template, skipped: {preview.noTemplate.join(", ")}</p>}
        </div>
      )}

      <div className="flex gap-2">
        {(["review", "all", "unmatched"] as const).map((s) => (
          <button key={s} onClick={() => setShow(s)} className={show === s ? `${btn} bg-white/10 text-white` : btnGhost}>
            {s === "review" ? `To check (${needsLook.length})` : s === "all" ? `All matches (${preview.matched.length})` : `Not found (${preview.unmatched.length})`}
          </button>
        ))}
      </div>

      {show === "unmatched" ? (
        <div className="rounded-lg border border-[#2a3a4e] p-4 text-sm">
          <p className="mb-2 text-xs text-gray-500">
            Board players with no PFF college row this class, usually a name spelled differently or a player PFF lists under another position.
            Rename the player on the board (or fix the name in PFF&apos;s spelling) and sync again.
          </p>
          <div className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2 lg:grid-cols-3">
            {preview.unmatched.map((u) => (
              <span key={u.playerId} className="text-gray-300">{u.name} <span className="text-gray-500">{u.position} · {u.college}</span></span>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#2a3a4e]">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wider text-gray-500">
                <th className="px-3 py-2">Board player</th><th className="px-3 py-2">PFF player</th><th className="px-3 py-2">Match</th><th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {list.length === 0 && (
                <tr><td colSpan={4} className="px-3 py-4 text-gray-500">{show === "review" ? "Every match is an exact name or an existing link." : "No matches."}</td></tr>
              )}
              {list.map((m) => (
                <tr key={m.playerId} className="border-t border-[#2a3a4e]">
                  <td className="px-3 py-1.5 text-white">{m.name} <span className="text-gray-500">{m.position} · {m.college}</span></td>
                  <td className="px-3 py-1.5 text-gray-300">{m.pffName} <span className="text-gray-500">{m.pffPosition} · {m.pffTeam} · #{m.pffId}</span></td>
                  <td className="px-3 py-1.5"><span className={`${pill} ${KIND_LABEL[m.kind].cls}`}>{KIND_LABEL[m.kind].text}</span></td>
                  <td className="px-3 py-1.5 text-right">
                    {run.status === "ready" && (
                      <button disabled={busy} onClick={() => onReject(m.playerId, m.name)} className="text-xs text-gray-400 hover:text-red-400 disabled:opacity-40">
                        Not this player
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function PffSyncManager() {
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draftYear, setDraftYear] = useState(2027);

  const [active, setActive] = useState<RunSummary | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fetching, setFetching] = useState(false);
  const stopRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const r = await listRuns();
      setRuns(r);
      setLoadError(null);
      return r;
    } catch (e) {
      setLoadError(errText(e));
      return [];
    }
  }, []);

  const openRun = useCallback(async (run: RunSummary) => {
    setActive(run);
    setPreview(null);
    setError(null);
    if (run.status === "ready") {
      try { setPreview(await getPreview(run.id)); } catch (e) { setError(errText(e)); }
    }
  }, []);

  useEffect(() => {
    load().then((r) => { const open = r.find((x) => x.status !== "applied"); if (open) openRun(open); });
  }, [load, openRun]);

  async function fetchAll(run: RunSummary) {
    setFetching(true);
    setError(null);
    setPreview(null);
    stopRef.current = false;
    try {
      // Each call fetches a few reports and saves progress, so stopping (or
      // closing the tab) loses at most the reports in flight.
      let current = run;
      while (current.status === "fetching" && !stopRef.current) {
        const r = await runStep(current.id);
        current = r.run;
        setActive(current);
        setLog((l) => [...l, r.message].slice(-6));
      }
      if (current.status === "ready") setPreview(await getPreview(current.id));
    } catch (e) {
      setError(errText(e));
    } finally {
      setFetching(false);
      load();
    }
  }

  async function act(fn: () => Promise<unknown>, after?: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await fn(); if (after) await after(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  const start = () => act(async () => {
    const run = await createRun(draftYear);
    setLog([]);
    setActive(run);
    await load();
    fetchAll(run);
  });

  const done = active ? active.tasks.filter((t) => t.status !== "pending").length : 0;
  const total = active?.tasks.length ?? 0;
  const failed = active?.tasks.filter((t) => t.status === "failed").length ?? 0;

  return (
    <div className="space-y-6">
      {loadError && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{loadError}</div>}

      <div className={`${card} flex flex-wrap items-center gap-3`}>
        <select
          value={draftYear}
          onChange={(e) => setDraftYear(Number(e.target.value))}
          disabled={busy || fetching}
          className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] px-3 py-2 text-sm text-white focus:border-orange-500 focus:outline-none"
        >
          <option value={2027}>2027 class (2026 season latest)</option>
          <option value={2026}>2026 class (2025 season latest)</option>
        </select>
        <button className={btnPrimary} disabled={busy || fetching} onClick={start}>Start sync</button>
        <p className="text-xs text-gray-500">
          About 29 PFF reports, three at a time — expect 10–15 minutes. Nothing changes on the site until you apply.
        </p>
      </div>

      {error && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>}

      {active && (
        <div className={`${card} space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-white">{active.draftYear} class sync · started {when(active.createdAt)}</p>
              <p className="text-xs text-gray-400">
                {active.status === "fetching" && `Fetching reports: ${done} of ${total}${failed ? `, ${failed} failed` : ""}`}
                {active.status === "ready" && `All reports fetched${failed ? ` (${failed} failed)` : ""} — check the matches, then apply`}
                {active.status === "applied" && `Applied ${when(active.appliedAt)}`}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {active.status === "fetching" && (fetching
                ? <button className={btnGhost} onClick={() => { stopRef.current = true; }}>Stop after this step</button>
                : <button className={btnPrimary} disabled={busy} onClick={() => fetchAll(active)}>Resume fetching</button>)}
              {active.status === "ready" && failed > 0 && (
                <button className={btnGhost} disabled={busy || fetching} onClick={() => act(() => retryFailed(active.id), async () => {
                  const r = (await load()).find((x) => x.id === active.id);
                  if (r) fetchAll(r);
                })}>Retry failed reports</button>
              )}
              {active.status === "ready" && (
                <button className={btnPrimary} disabled={busy || fetching || !preview} onClick={() => {
                  if (!window.confirm(`Write PFF grades and alignments to ${preview?.matched.length ?? 0} players on the ${active.draftYear} board?`)) return;
                  act(async () => {
                    const result = await applyRun(active.id);
                    const r = (await load()).find((x) => x.id === active.id);
                    setActive(r ?? { ...active, status: "applied", result });
                    setPreview(null);
                  });
                }}>Apply to {preview?.matched.length ?? "…"} players</button>
              )}
              {active.status !== "applied" && !fetching && (
                <button className={btnGhost} disabled={busy} onClick={() => {
                  if (!window.confirm("Delete this sync and everything it fetched? Player profiles are not affected.")) return;
                  act(() => deleteRun(active.id), async () => { setActive(null); setPreview(null); await load(); });
                }}>Delete</button>
              )}
            </div>
          </div>

          <TaskGrid run={active} />
          {fetching && log.length > 0 && <div className="text-xs text-gray-500 space-y-0.5">{log.map((l, i) => <p key={i}>{l}</p>)}</div>}
          {active.status === "applied" && active.result && <ResultLine r={active.result} />}
          {active.status === "ready" && !preview && !error && <p className="text-sm text-gray-500">Loading matches…</p>}
          {preview && (
            <PreviewPanel
              run={active}
              preview={preview}
              busy={busy}
              onReject={(playerId, name) => act(() => rejectMatch(active.id, playerId), async () => {
                setPreview(await getPreview(active.id));
                setLog((l) => [...l, `Removed the match for ${name}`]);
              })}
            />
          )}
        </div>
      )}

      {runs && runs.length > 0 && (
        <div className={card}>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-500">Recent syncs</p>
          <table className="w-full text-sm">
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="border-t border-[#2a3a4e] first:border-0">
                  <td className="py-1.5 text-gray-300">{when(r.createdAt)}</td>
                  <td className="py-1.5 text-gray-400">{r.draftYear} class</td>
                  <td className="py-1.5 text-gray-400">{r.status}{r.result ? ` · ${r.result.updated} updated` : ""}</td>
                  <td className="py-1.5 text-right">
                    {active?.id !== r.id && <button className="text-xs text-orange-400 hover:text-orange-300" disabled={fetching} onClick={() => openRun(r)}>Open</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

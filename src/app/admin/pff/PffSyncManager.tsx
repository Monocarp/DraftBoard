"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  applyRun, createRun, deleteRun, getPreview, listRuns, rejectMatch, retryFailed, runStep,
  type ApplyResult, type Preview, type PreviewPlayer, type RunSummary,
} from "./actions";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

const panel = "border-t border-ink pt-4";
const h2 = "label-caps text-[13px] text-ink";
const btn = "label-caps px-4 py-2.5 text-[13px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50";
const btnPrimary = `${btn} bg-ink text-paper hover:bg-accent disabled:hover:bg-ink`;
const btnGhost = `${btn} border border-ink text-ink hover:bg-paper-deep disabled:hover:bg-transparent`;
const chip = "label-caps inline-flex items-center whitespace-nowrap text-[11px]";
const th = "label-caps py-2 pr-4 text-left text-[11px] font-semibold text-muted";

const KIND_LABEL: Record<PreviewPlayer["kind"], { text: string; cls: string }> = {
  pff_id: { text: "Linked", cls: "text-grade-great" },
  exact: { text: "Exact name", cls: "text-grade-great" },
  suffix: { text: "Name ± suffix", cls: "text-grade-good" },
  fuzzy: { text: "Similar name", cls: "text-grade-below" },
};

function ErrorMessage({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
      <span className="label-caps mr-2 text-[11px] text-accent">Error</span>{children}
    </div>
  );
}

function TaskGrid({ run }: { run: RunSummary }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {run.tasks.map((t) => {
        const cls = t.status === "done" ? "text-grade-great"
          : t.status === "failed" ? "text-accent"
          : t.attempts > 0 ? "text-grade-good" : "text-muted";
        const title = t.status === "done" ? `${t.rows} rows from PFF, ${t.matched} matched to the board` : t.error ?? "Not fetched yet";
        return <span key={t.key} title={title} className={`${chip} border border-current px-1.5 py-0.5 ${cls}`}>{t.report} {t.season}</span>;
      })}
    </div>
  );
}

function ResultLine({ r }: { r: ApplyResult }) {
  return (
    <p className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
      <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
      Updated {r.updated} players ({r.newlyLinked} newly linked to a PFF id) · {r.unmatched} board players not found on PFF
      {r.skippedNoTemplate ? ` · ${r.skippedNoTemplate} skipped (no position template)` : ""}
      {r.errors.length ? <span className="text-accent"> · {r.errors.length} errors: {r.errors.slice(0, 3).join("; ")}</span> : null}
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
    <div className="space-y-5">
      <div className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[15px] tabular-nums">
        <span className="font-semibold text-ink">{preview.matched.length} of {preview.boardTotal} board players matched</span>
        <span className="text-muted">{preview.matched.filter((m) => m.kind === "pff_id").length} already linked</span>
        <span className="text-muted">{preview.matched.filter((m) => m.kind === "exact").length} exact name</span>
        <span className="text-grade-good">{needsLook.length} to check</span>
        <span className="text-muted">{preview.unmatched.length} not found</span>
      </div>

      {(preview.failedTasks.length > 0 || preview.conflicts.length > 0 || preview.noTemplate.length > 0 || preview.ambiguous.length > 0) && (
        <div className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <p className="label-caps text-[11px] text-grade-good">Warning</p>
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

      <div role="group" aria-label="Show" className="flex flex-wrap gap-0.5">
        {(["review", "all", "unmatched"] as const).map((s) => (
          <button
            key={s}
            onClick={() => setShow(s)}
            aria-pressed={show === s}
            className={`label-caps px-2.5 py-2 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${show === s ? "bg-ink text-paper" : "text-ink hover:bg-paper-deep"}`}
          >
            {s === "review" ? `To check (${needsLook.length})` : s === "all" ? `All matches (${preview.matched.length})` : `Not found (${preview.unmatched.length})`}
          </button>
        ))}
      </div>

      {show === "unmatched" ? (
        <div className="space-y-3 font-serif text-[15px]">
          <p className="max-w-3xl text-sm italic text-muted">
            Board players with no PFF college row this class, usually a name spelled differently or a player PFF lists under another position.
            Rename the player on the board (or fix the name in PFF&apos;s spelling) and sync again.
          </p>
          <div className="grid gap-x-6 gap-y-1 border-t border-rule pt-3 sm:grid-cols-2 lg:grid-cols-3">
            {preview.unmatched.map((u) => (
              <span key={u.playerId} className="text-ink">{u.name} <span className="label-caps text-[11px] text-muted">{u.position} · {u.college}</span></span>
            ))}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse font-serif text-[15px] tabular-nums">
            <thead>
              <tr className="border-b-[1.5px] border-ink">
                <th scope="col" className={th}>Board player</th>
                <th scope="col" className={th}>PFF player</th>
                <th scope="col" className={th}>Match</th>
                <th scope="col" className={th}><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
              {list.length === 0 && (
                <tr><td colSpan={4} className="py-4 italic text-muted">{show === "review" ? "Every match is an exact name or an existing link." : "No matches."}</td></tr>
              )}
              {list.map((m) => (
                <tr key={m.playerId} className="board-row border-b border-rule">
                  <td className="py-2 pr-4">
                    <span className="font-semibold text-ink">{m.name}</span>{" "}
                    <span className="label-caps whitespace-nowrap text-[11px] text-muted">{m.position} · {m.college}</span>
                  </td>
                  <td className="py-2 pr-4">
                    <span className="text-ink">{m.pffName}</span>{" "}
                    <span className="label-caps whitespace-nowrap text-[11px] text-muted">{m.pffPosition} · {m.pffTeam} · #{m.pffId}</span>
                  </td>
                  <td className="py-2 pr-4"><span className={`${chip} ${KIND_LABEL[m.kind].cls}`}>{KIND_LABEL[m.kind].text}</span></td>
                  <td className="py-2 text-right">
                    {run.status === "ready" && (
                      <button disabled={busy} onClick={() => onReject(m.playerId, m.name)} className="label-caps whitespace-nowrap px-2.5 py-1.5 text-[11px] text-muted transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50">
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
    <div className="space-y-10">
      {loadError && <ErrorMessage>{loadError}</ErrorMessage>}

      <section className={`${panel} flex flex-wrap items-center gap-3`}>
        <select
          value={draftYear}
          onChange={(e) => setDraftYear(Number(e.target.value))}
          disabled={busy || fetching}
          aria-label="Draft class"
          className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value={2027}>2027 class (2026 season latest)</option>
          <option value={2026}>2026 class (2025 season latest)</option>
        </select>
        <button className={btnPrimary} disabled={busy || fetching} onClick={start}>Start sync</button>
        <p className="font-serif text-sm italic text-muted">
          About 29 PFF reports, three at a time — expect 10–15 minutes. Nothing changes on the site until you apply.
        </p>
      </section>

      {error && <ErrorMessage>{error}</ErrorMessage>}

      {active && (
        <section className={`${panel} space-y-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className={h2}>{active.draftYear} class sync · started {when(active.createdAt)}</h2>
              <p aria-live="polite" className="mt-1 font-serif text-sm italic text-muted">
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
          {fetching && log.length > 0 && (
            <div className="space-y-0.5 border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">
              {log.map((l, i) => <p key={i}>{l}</p>)}
            </div>
          )}
          {active.status === "applied" && active.result && <ResultLine r={active.result} />}
          {active.status === "ready" && !preview && !error && <p className="font-serif text-[15px] italic text-muted">Loading matches…</p>}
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
        </section>
      )}

      {runs && runs.length > 0 && (
        <section className={panel}>
          <h2 className={`${h2} mb-2`}>Recent syncs</h2>
          <table className="w-full border-collapse font-serif text-[15px] tabular-nums">
            <tbody>
              {runs.map((r) => (
                <tr key={r.id} className="board-row border-t border-rule first:border-t-0">
                  <td className="py-2 pr-4 text-ink">{when(r.createdAt)}</td>
                  <td className="py-2 pr-4 text-muted">{r.draftYear} class</td>
                  <td className="py-2 pr-4 text-muted">{r.status}{r.result ? ` · ${r.result.updated} updated` : ""}</td>
                  <td className="py-2 text-right">
                    {active?.id !== r.id && (
                      <button
                        className="label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
                        disabled={fetching}
                        onClick={() => openRun(r)}
                      >
                        Open
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

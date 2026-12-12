"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getEpisodesView, startEpisode, runEpisodeStep, reprocessEpisode, restartTranscription,
  type EpisodeListItem, type StepResult,
} from "./actions";

const PODCAST_FILTERS = [
  { id: "all", label: "All podcasts" },
  { id: "first-draft", label: "First Draft" },
  { id: "nflse", label: "NFL Stock Exchange" },
  { id: "mcshay", label: "The McShay Show" },
];

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const btnPrimary =
  "label-caps border border-ink bg-ink px-4 py-2 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink";
const btnSecondary =
  "label-caps border border-ink px-4 py-2 text-[13px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
const btnPrimarySm =
  "label-caps border border-ink bg-ink px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink";
const btnSecondarySm =
  "label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
const messageBox = "border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink";

function StatusBadge({ ep }: { ep: EpisodeListItem }) {
  const base = "label-caps inline-flex items-center whitespace-nowrap border border-current px-1.5 py-0.5 text-[11px] tabular-nums";
  if (ep.error) return <span className={`${base} text-accent`}>Needs attention</span>;
  switch (ep.status) {
    case null: return <span className={`${base} text-ink`}>New</span>;
    case "transcribing": return <span className={`${base} text-grade-elite`}>Transcribing {ep.chunksTotal ? `${ep.chunksDone}/${ep.chunksTotal}` : ""}</span>;
    case "extracting": return <span className={`${base} text-grade-elite`}>Extracting {ep.playersTotal ? `${ep.playersDone}/${ep.playersTotal}` : ""}</span>;
    case "review": return <span className={`${base} text-grade-good`}>Ready for review</span>;
    case "published": return <span className={`${base} text-grade-great`}>Published</span>;
  }
}

/** Transcription fills the first half of the bar, extraction the second. */
function progressPct(r: StepResult): number {
  if (r.status === "review" || r.status === "published") return 100;
  if (r.status === "transcribing") return r.chunksTotal ? Math.round((r.chunksDone / r.chunksTotal) * 50) : 2;
  return 50 + (r.playersTotal ? Math.round((r.playersDone / r.playersTotal) * 50) : 2);
}

export function EpisodesTab({ onGoToReview }: { onGoToReview: () => void }) {
  const [episodes, setEpisodes] = useState<EpisodeListItem[] | null>(null);
  const [feedErrors, setFeedErrors] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("all");

  const [runningGuid, setRunningGuid] = useState<string | null>(null);
  const [runTitle, setRunTitle] = useState("");
  const [step, setStep] = useState<StepResult | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [runError, setRunError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false); // read inside the loop; `stopping` drives the label

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getEpisodesView();
      setEpisodes(res.episodes);
      setFeedErrors(res.feedErrors);
    } catch (e) {
      setLoadError(errText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function run(ep: EpisodeListItem, prepare?: (id: string) => Promise<void>) {
    setRunningGuid(ep.guid);
    setRunTitle(ep.title);
    setStep(null);
    setLog([]);
    setRunError(null);
    setStopping(false);
    stopRef.current = false;
    try {
      const id = ep.id ?? (await startEpisode(ep.podcastSlug, ep.guid)).id;
      if (prepare) await prepare(id);
      // Each call advances the episode a bounded amount and saves progress, so
      // stopping (or closing the tab) loses at most the step in flight.
      for (;;) {
        const r = await runEpisodeStep(id);
        setStep(r);
        setLog((l) => [...l, r.message].slice(-8));
        if (r.error || r.status === "review" || r.status === "published" || stopRef.current) break;
      }
    } catch (e) {
      setRunError(errText(e));
    } finally {
      setRunningGuid(null);
      load();
    }
  }

  function confirmThen(message: string, fn: () => void) {
    if (window.confirm(message)) fn();
  }

  const shown = (episodes ?? []).filter((e) => filter === "all" || e.podcastSlug === filter);
  const busy = runningGuid !== null;
  const runFailed = !!(runError || step?.error);
  const pct = step ? progressPct(step) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          aria-label="Podcast"
          className="border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none"
        >
          {PODCAST_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <button
          type="button"
          onClick={load}
          disabled={loading || busy}
          className={btnSecondary}
        >
          {loading ? "Loading feeds…" : "Refresh feeds"}
        </button>
      </div>

      {loadError && (
        <div role="alert" className={messageBox}>
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {loadError}
        </div>
      )}
      {feedErrors.map((e) => (
        <div key={e} className={messageBox}>
          <span className="label-caps mr-2 text-[11px] text-grade-good">Feed unavailable</span>
          {e}
        </div>
      ))}

      {/* Processing panel */}
      {(busy || step || runError) && (
        <section aria-live="polite" className="space-y-3 border-t border-ink pt-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className={`label-caps text-[13px] ${busy ? "text-accent" : "text-ink"}`}>{busy ? "Processing" : "Last run"}</h2>
              <p className="mt-0.5 truncate font-serif text-lg font-semibold text-ink">{runTitle}</p>
            </div>
            {busy && (
              <button
                type="button"
                onClick={() => { stopRef.current = true; setStopping(true); }}
                disabled={stopping}
                className={`shrink-0 ${btnSecondarySm}`}
              >
                {stopping ? "Stopping after this step…" : "Stop"}
              </button>
            )}
          </div>

          {step && (
            <div className="h-1.5 w-full overflow-hidden bg-rule">
              <div
                className={`h-full transition-all ${runFailed ? "bg-accent" : pct >= 100 ? "bg-grade-great" : "bg-ink"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}

          {(log.length > 0 || busy) && (
            <ul className="space-y-0.5 border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">
              {log.map((line, i) => <li key={i}>· {line}</li>)}
              {busy && <li className="text-muted">· working…</li>}
            </ul>
          )}

          {runFailed && (
            <p role="alert" className="font-serif text-[15px] text-accent">{runError ?? step?.error} — progress so far is saved; use Resume to continue.</p>
          )}

          {step?.summary && !busy && (
            <div className="space-y-2 border-t border-rule pt-3">
              <div className="flex flex-wrap gap-x-6 gap-y-1 font-serif text-[15px] tabular-nums">
                <span className="text-grade-great">{step.summary.matched} ready for review</span>
                <span className="text-grade-good">{step.summary.unmatched} unmatched</span>
                <span className="text-muted">{step.summary.tooShort} too brief to keep</span>
                {step.summary.keptReviewed > 0 && <span className="text-muted">{step.summary.keptReviewed} already reviewed (kept)</span>}
                {step.summary.failed > 0 && <span className="text-accent">{step.summary.failed} failed</span>}
                <span className="text-muted">AI cost ${step.summary.costUsd.toFixed(3)} + transcription</span>
              </div>
              {step.summary.failures.length > 0 && (
                <ul className="space-y-0.5 font-serif text-sm text-accent">{step.summary.failures.map((f) => <li key={f}>· {f}</li>)}</ul>
              )}
              {step.summary.matched > 0 && (
                <button type="button" onClick={onGoToReview} className={btnPrimary}>
                  Go to review →
                </button>
              )}
              {step.summary.unmatched > 0 && (
                <p className="font-serif text-sm italic text-muted">Unmatched names are in the Reconcile Unmatched tab.</p>
              )}
            </div>
          )}
        </section>
      )}

      {/* Episode list */}
      {episodes && (
        <div className="divide-y divide-rule border-y border-ink">
          {shown.length === 0 && <p className="px-3 py-6 font-serif italic text-muted">No episodes.</p>}
          {shown.map((ep) => {
            const inProgress = ep.status === "transcribing" || ep.status === "extracting";
            return (
              <div key={ep.guid} className={`px-3 py-3 ${runningGuid === ep.guid ? "bg-paper-deep" : "board-row"}`}>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-serif text-[15px] font-semibold leading-snug text-ink">{ep.title}</p>
                    <p className="font-serif text-sm tabular-nums text-muted">
                      {ep.date} · {ep.podcastName}{ep.duration ? ` · ${ep.duration}` : ""}{!ep.inFeed ? " · no longer in recent feed" : ""}
                    </p>
                  </div>
                  <StatusBadge ep={ep} />
                  <div className="flex flex-wrap items-center gap-2">
                    {ep.status === null && (
                      <button type="button" disabled={busy} onClick={() => run(ep)} className={btnPrimarySm}>
                        Process
                      </button>
                    )}
                    {inProgress && (
                      <button type="button" disabled={busy} onClick={() => run(ep)} className={btnPrimarySm}>
                        Resume
                      </button>
                    )}
                    {ep.status === "review" && (
                      <button type="button" disabled={busy} onClick={onGoToReview} className={btnPrimarySm}>
                        Review
                      </button>
                    )}
                    {ep.id && (ep.status === "review" || ep.status === "published" || ep.status === "extracting") && (
                      <button type="button" disabled={busy}
                        onClick={() => confirmThen(
                          "Re-process runs player extraction again (spends API credits). Pending extracts for this " +
                          "episode are replaced; approved and published ones are kept. If no transcript is saved " +
                          "(episodes published before the move to admin), the audio is transcribed again first.",
                          () => run(ep, reprocessEpisode),
                        )}
                        className={btnSecondarySm}>
                        Re-process
                      </button>
                    )}
                    {ep.id && ep.status === "transcribing" && ep.error && (
                      <button type="button" disabled={busy}
                        onClick={() => confirmThen(
                          "Discard transcription progress and download the audio again?",
                          () => run(ep, restartTranscription),
                        )}
                        className={btnSecondarySm}>
                        Restart transcription
                      </button>
                    )}
                  </div>
                </div>
                {ep.error && runningGuid !== ep.guid && <p className="mt-1.5 font-serif text-sm text-accent">{ep.error}</p>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

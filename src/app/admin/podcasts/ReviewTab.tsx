"use client";

import { useCallback, useEffect, useState } from "react";
import {
  getReviewData, setExtractStatus, setEpisodeExtractsStatus, saveExtractText, deleteExtract,
  markEpisodeDone, publishApproved,
  type ReviewEpisode, type ReviewExtract, type PublishResult,
} from "./actions";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

const VIA_NOTE: Record<string, string> = {
  "ai-fuzzy": "Name matched from a transcript misspelling — confirm it's the right player",
  "name-scan": "Found by full-name scan, not the AI pass — confirm the discussion is substantive",
};

const btnPrimary =
  "label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink";
const btnPrimarySm =
  "label-caps border border-ink bg-ink px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink";
const btnSecondarySm =
  "label-caps border border-ink px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
const btnDangerSm =
  "label-caps border border-accent px-2.5 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
const messageBox = "border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink";
const summaryClass = "label-caps cursor-pointer text-[11px] text-muted transition-colors hover:text-ink";

function ErrorMessage({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className={messageBox}>
      <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
      {children}
    </div>
  );
}

function ExtractCard({ x, onChanged, setError }: {
  x: ReviewExtract;
  onChanged: () => void;
  setError: (e: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(x.text);
  const [busy, setBusy] = useState(false);
  const approved = x.status === "approved";

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try { await fn(); onChanged(); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  return (
    <article className="space-y-3 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-serif text-lg font-semibold leading-snug text-ink">
            <span aria-hidden="true" className={approved ? "text-grade-great" : "text-muted"}>{approved ? "✓" : "○"}</span>
            <span className="sr-only">{approved ? "Approved:" : "Pending:"}</span> {x.name}
          </h3>
          <p className="font-serif text-sm tabular-nums text-muted">{x.slug} · ~{words(x.text)} words</p>
          {x.via && VIA_NOTE[x.via] && <p className="mt-1 font-serif text-sm italic text-grade-good">{VIA_NOTE[x.via]}</p>}
          {!x.hasPlayer && <p className="mt-1 font-serif text-sm text-accent">Player is no longer on the board — this extract can&apos;t be published.</p>}
        </div>
        {!editing && (
          <div className="flex flex-wrap gap-2">
            {approved ? (
              <button type="button" disabled={busy} onClick={() => act(() => setExtractStatus(x.id, false))}
                className={btnSecondarySm}>Un-approve</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => act(() => setExtractStatus(x.id, true))}
                className={btnPrimarySm}>Approve</button>
            )}
            <button type="button" disabled={busy} onClick={() => { setDraft(x.text); setEditing(true); }}
              className={btnSecondarySm}>Edit</button>
            <button type="button" disabled={busy}
              onClick={() => { if (window.confirm(`Delete the extract for ${x.name}?`)) act(() => deleteExtract(x.id)); }}
              className={btnDangerSm}>Delete</button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={12}
            aria-label={`Extract for ${x.name}`}
            className="w-full border border-rule bg-paper-light p-3 font-serif text-[15px] leading-relaxed text-ink focus:border-ink focus:outline-none"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !draft.trim()} onClick={() => act(async () => { await saveExtractText(x.id, draft); setEditing(false); })}
              className={btnPrimarySm}>Save &amp; approve</button>
            <button type="button" disabled={busy} onClick={() => setEditing(false)}
              className={btnSecondarySm}>Cancel</button>
          </div>
        </div>
      ) : (
        <>
          <details open={!approved}>
            <summary className={summaryClass}>Extract (what gets published)</summary>
            <p className="mt-2 max-w-3xl whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-ink">{x.text}</p>
          </details>
          {x.rawText && x.rawText !== x.text && (
            <details>
              <summary className={summaryClass}>Original before the GM filter (~{words(x.rawText)} words)</summary>
              <p className="mt-1 font-serif text-sm italic text-muted">If something important was cut, use Edit to add it back.</p>
              <p className="mt-2 max-w-3xl whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-muted">{x.rawText}</p>
            </details>
          )}
        </>
      )}
    </article>
  );
}

export function ReviewTab() {
  const [data, setData] = useState<ReviewEpisode[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [publishResult, setPublishResult] = useState<PublishResult | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await getReviewData();
      setData(d);
      setSelected((cur) => (cur && d.some((e) => e.id === cur) ? cur : d[0]?.id ?? null));
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (error && !data) return <ErrorMessage>{error}</ErrorMessage>;
  if (!data) return <p className="font-serif italic text-muted">Loading…</p>;

  const approvedTotal = data.reduce((n, e) => n + e.extracts.filter((x) => x.status === "approved").length, 0);
  const ep = data.find((e) => e.id === selected) ?? null;
  const pending = ep?.extracts.filter((x) => x.status === "pending") ?? [];
  const approved = ep?.extracts.filter((x) => x.status === "approved") ?? [];

  async function bulk(fn: () => Promise<void>) {
    setBulkBusy(true);
    setError(null);
    try { await fn(); await load(); } catch (e) { setError(errText(e)); } finally { setBulkBusy(false); }
  }

  async function publish() {
    setPublishing(true);
    setError(null);
    setPublishResult(null);
    try { setPublishResult(await publishApproved()); await load(); } catch (e) { setError(errText(e)); } finally { setPublishing(false); }
  }

  return (
    <div className="space-y-6">
      {/* Publish */}
      <section className="flex flex-wrap items-center justify-between gap-4 border-t border-ink pt-4">
        <div className="min-w-0">
          <p className="font-serif text-lg font-semibold tabular-nums text-ink">{approvedTotal} approved extract{approvedTotal === 1 ? "" : "s"} ready to publish</p>
          <p className="max-w-3xl font-serif text-sm italic text-muted">Appends each one to the player&apos;s commentary for that podcast. Safe to run twice — an episode already on a profile is skipped.</p>
        </div>
        <button type="button" onClick={publish} disabled={publishing || approvedTotal === 0} className={btnPrimary}>
          {publishing ? "Publishing…" : "Publish all approved"}
        </button>
      </section>

      {publishResult && (
        <div role="status" className={`${messageBox} space-y-1`}>
          <p>
            <span className={`label-caps mr-2 text-[11px] ${publishResult.errors.length ? "text-grade-good" : "text-grade-great"}`}>
              {publishResult.errors.length ? "Warning" : "Done"}
            </span>
            Published {publishResult.written} new
            {publishResult.existed > 0 && `, ${publishResult.existed} were already on profiles`}
            {publishResult.episodesCompleted > 0 && ` · ${publishResult.episodesCompleted} episode${publishResult.episodesCompleted === 1 ? "" : "s"} finished`}
          </p>
          {publishResult.skipped.map((s) => <p key={s} className="text-sm text-grade-good">Skipped: {s}</p>)}
          {publishResult.errors.map((s) => <p key={s} className="text-sm text-accent">Failed: {s}</p>)}
        </div>
      )}

      {error && <ErrorMessage>{error}</ErrorMessage>}

      {data.length === 0 ? (
        <p className="font-serif italic text-muted">Nothing to review. Process an episode on the Episodes tab.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <select value={selected ?? ""} onChange={(e) => setSelected(e.target.value)}
              aria-label="Episode to review"
              className="min-w-0 max-w-full border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none">
              {data.map((e) => (
                <option key={e.id} value={e.id}>
                  [{e.date}] {e.podcastName} — {e.title.slice(0, 60)} ({e.extracts.filter((x) => x.status === "pending").length} pending)
                </option>
              ))}
            </select>
          </div>

          {ep && (
            <>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                <span className="label-caps text-xs tabular-nums text-muted">{ep.extracts.length} extracts</span>
                <span className="label-caps text-xs tabular-nums text-grade-good">{pending.length} pending</span>
                <span className="label-caps text-xs tabular-nums text-grade-great">{approved.length} approved</span>
                <div className="ml-auto flex flex-wrap gap-2">
                  {pending.length > 0 && (
                    <button type="button" disabled={bulkBusy} onClick={() => bulk(() => setEpisodeExtractsStatus(ep.id, true))}
                      className={btnPrimarySm}>Approve all pending</button>
                  )}
                  {approved.length > 0 && (
                    <button type="button" disabled={bulkBusy} onClick={() => bulk(() => setEpisodeExtractsStatus(ep.id, false))}
                      className={btnSecondarySm}>Un-approve all</button>
                  )}
                </div>
              </div>

              {ep.extracts.length === 0 ? (
                <div className="space-y-3 border-t border-ink pt-4">
                  <p className="max-w-3xl font-serif text-[15px] italic text-muted">No player extracts in this episode — either nothing substantive was discussed, or everything went to the unmatched queue.</p>
                  <button type="button" disabled={bulkBusy} onClick={() => bulk(() => markEpisodeDone(ep.id))}
                    className={btnSecondarySm}>Mark episode done</button>
                </div>
              ) : (
                <div className="divide-y divide-rule border-y border-ink">
                  {[...pending, ...approved].map((x) => (
                    <ExtractCard key={`${x.id}:${x.status}:${x.text.length}`} x={x} onChanged={load} setError={setError} />
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}

"use client";

// "Rebuild from consensus": preview the top N of the consensus rankings for the
// class, then replace the class's consensus board with them. The number and
// sources used are saved with the board; the panel starts from them next time.

import { useState } from "react";
import type { BigBoardBuild, ConsensusBoardPreview, RebuiltEntry } from "@/lib/consensusBoard";
import { previewConsensusBoard, rebuildConsensusBoard } from "./consensusActions";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** "PFF, ESPN and CBS" */
const listOf = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** "Top 150 from PFF, ESPN and CBS · built Dec 12, 2026" */
function describeBuild(b: BigBoardBuild): string {
  const day = b.builtAt ? new Date(b.builtAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  return `Top ${b.count} from ${listOf(b.sources)}${b.minSources > 1 ? `, ranked by at least ${b.minSources} of them` : ""}${day ? ` · built ${day}` : ""}`;
}

export function ConsensusRebuildPanel({
  draftYear,
  saved: savedBuild = null,
  onRebuilt,
}: {
  draftYear: number;
  /** How this class's board was last built, if it was built here since builds were saved. */
  saved?: BigBoardBuild | null;
  onRebuilt: (entries: RebuiltEntry[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<BigBoardBuild | null>(savedBuild);
  // Start from the last build; without one, 150 from the Rankings page's defaults.
  const [count, setCount] = useState(savedBuild?.count ?? 150);
  const [minSources, setMinSources] = useState(savedBuild?.minSources ?? 1);
  const [sources, setSources] = useState<string[] | null>(savedBuild?.sources ?? null); // null: the Rankings page's defaults
  const [preview, setPreview] = useState<ConsensusBoardPreview | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"preview" | "rebuild" | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const change = () => { setDirty(true); setConfirming(false); setDone(null); };

  const runPreview = async () => {
    setBusy("preview"); setError(null); setDone(null); setConfirming(false);
    try {
      const p = await previewConsensusBoard(draftYear, count, sources, minSources);
      setPreview(p);
      setSources(p.sources.filter((s) => s.selected).map((s) => s.source));
      setDirty(false);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const runRebuild = async () => {
    if (!preview) return;
    setBusy("rebuild"); setError(null);
    try {
      const used = preview.sources.filter((s) => (sources ?? []).includes(s.source)).map((s) => s.source);
      const res = await rebuildConsensusBoard(draftYear, preview.picks.map((p) => p.playerId), { sources: used, minSources: preview.minSources });
      onRebuilt(res.entries);
      if (res.build) setSaved(res.build);
      setDone(
        `Replaced the ${draftYear} consensus board: ${res.removed} entries out, ${res.entries.length} in.`
        + (res.buildError ? ` The sources couldn't be saved for the Big Board's description (${res.buildError}).` : ""),
      );
      setPreview(null);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  };

  const toggleSource = (source: string) => {
    const current = new Set(sources ?? []);
    if (current.has(source)) current.delete(source);
    else current.add(source);
    setSources([...current]);
    change();
  };

  if (!open) {
    return (
      <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="label-caps border border-ink px-3 py-2 text-[12px] text-ink transition-colors hover:bg-paper-deep"
        >
          Rebuild: choose number and sources…
        </button>
        {!done && (
          <span className="font-serif text-[15px] text-muted">
            {saved ? <><span className="text-ink">{describeBuild(saved)}</span>.</> : "No build saved for this class yet; the Big Board lists the Rankings page's default sources."}
          </span>
        )}
        {done && (
          <span aria-live="polite" className="font-serif text-[15px] text-ink">
            <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
            {done}
          </span>
        )}
      </div>
    );
  }

  const singleSource = preview ? preview.picks.filter((p) => p.sourceCount === 1).length : 0;
  const added = preview ? preview.picks.filter((p) => !p.onBoard).length : 0;
  const selectedCount = preview ? preview.sources.filter((s) => (sources ?? []).includes(s.source)).length : 0;

  return (
    <section className="mb-10 border-t border-ink pt-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="label-caps text-[13px] text-ink">Rebuild the {draftYear} consensus board from the consensus rankings</h2>
          <p className="mt-1 max-w-3xl font-serif text-sm italic text-muted">
            Uses the Rankings page&apos;s consensus formula (each source&apos;s rank as a percentile of its list, weighted by
            tier). Preview first; nothing changes until you replace the board. The number and sources you use are saved
            with it: the Big Board&apos;s <code className="font-mono text-[13px] not-italic">{"{sources}"}</code> and its
            rank ranges follow them.
          </p>
          {saved && <p className="mt-1 font-serif text-sm text-ink">Last build: {describeBuild(saved)}.</p>}
        </div>
        <button type="button" onClick={() => { setOpen(false); setConfirming(false); }} className="label-caps shrink-0 px-1 py-1 text-[11px] text-muted transition-colors hover:text-ink">
          Close
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-4">
        <label className="label-caps text-[11px] text-muted">
          Top
          <input
            type="number"
            min={1}
            max={500}
            value={count}
            onChange={(e) => { setCount(Math.max(1, Math.min(500, Number(e.target.value) || 1))); change(); }}
            className="ml-2 w-20 border border-rule bg-paper-light px-2 py-1 font-serif text-[15px] text-ink focus:border-ink focus:outline-none tabular-nums"
          />
        </label>
        <label className="label-caps text-[11px] text-muted">
          Ranked by at least
          <select
            value={minSources}
            onChange={(e) => { setMinSources(Number(e.target.value)); change(); }}
            className="ml-2 border border-rule bg-paper-light px-2 py-1 font-serif text-[15px] text-ink focus:border-ink focus:outline-none"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n} selected source{n > 1 ? "s" : ""}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={runPreview}
          disabled={busy !== null}
          className="label-caps bg-ink px-4 py-2 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
        >
          {busy === "preview" ? "Working…" : preview ? "Preview again" : "Preview"}
        </button>
      </div>

      {preview && (
        <div className="mt-3">
          <div className="mb-1.5 font-serif text-sm italic text-muted">
            Sources ({selectedCount} selected; {saved ? "your last build's" : "the Rankings page's defaults"} are checked first time):
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1.5">
            {preview.sources.map((s) => (
              <label key={s.source} className="flex items-center gap-1.5 font-serif text-sm text-ink">
                <input
                  type="checkbox"
                  className="accent-ink"
                  checked={(sources ?? []).includes(s.source)}
                  onChange={() => toggleSource(s.source)}
                />
                {s.source}
                <span className="italic tabular-nums text-muted">{s.players} ranked · weight {s.weight}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </p>
      )}
      {done && (
        <p aria-live="polite" className="mt-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
          {done}
        </p>
      )}

      {preview && (
        <div className="mt-4">
          {dirty && <p className="mb-2 font-serif text-sm text-grade-good">Settings changed: preview again before replacing the board.</p>}
          <p className="font-serif text-[15px] text-ink">
            {preview.picks.length} players (of {preview.eligible} with a consensus rank).{" "}
            {singleSource > 0 && <>{singleSource} are ranked by only one selected source. </>}
            {added} aren&apos;t on the board now.{" "}
            {preview.current > 0 && (
              <>
                {preview.leaving.length} of the {preview.current} on the board now would leave
                {preview.leaving.length > 0 && <span className="text-muted">: {preview.leaving.join(", ")}</span>}.
              </>
            )}
          </p>

          <div className="mt-3 max-h-96 overflow-y-auto border border-rule bg-paper-light">
            <table className="w-full border-separate border-spacing-0 font-serif tabular-nums">
              <caption className="sr-only">Consensus board preview</caption>
              <thead>
                <tr>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted w-12 text-left">#</th>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted text-left">Player</th>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted text-left">Pos</th>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted text-left">School</th>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted text-right">Score</th>
                  <th scope="col" className="label-caps sticky top-0 border-b-[1.5px] border-ink bg-paper-light px-2 py-1.5 text-[11px] font-semibold text-muted text-right">Sources</th>
                </tr>
              </thead>
              <tbody className="[&>tr:last-child>td]:border-b-0">
                {preview.picks.map((p, i) => (
                  <tr key={p.playerId} className="board-row">
                    <td className="border-b border-rule px-2 py-1.5 text-sm text-muted">{i + 1}</td>
                    <td className="border-b border-rule px-2 py-1.5 text-[15px] font-semibold text-ink">
                      {p.name}
                      {!p.onBoard && <span className="label-caps ml-2 text-[11px] font-semibold text-grade-great">new</span>}
                    </td>
                    <td className="label-caps border-b border-rule px-2 py-1.5 text-[12px] text-ink">{p.position ?? ""}</td>
                    <td className="label-caps border-b border-rule px-2 py-1.5 text-[11px] text-muted">{p.college ?? ""}</td>
                    <td className="border-b border-rule px-2 py-1.5 text-right text-[15px] text-ink">{(p.score * 100).toFixed(1)}</td>
                    <td className={`border-b border-rule px-2 py-1.5 text-right text-[15px] ${p.sourceCount === 1 ? "font-semibold text-grade-good" : "text-ink"}`}>{p.sourceCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {!confirming ? (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                disabled={busy !== null || dirty || preview.picks.length === 0}
                className="label-caps border border-accent px-4 py-2 text-[13px] text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
              >
                Replace the {draftYear} consensus board…
              </button>
            ) : (
              <>
                <span className="font-serif text-[15px] text-ink">
                  Replace all {preview.current} entries with these {preview.picks.length}? This can&apos;t be undone here.
                </span>
                <button
                  type="button"
                  onClick={runRebuild}
                  disabled={busy !== null}
                  className="label-caps bg-accent px-4 py-2 text-[13px] text-paper transition-colors hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-accent"
                >
                  {busy === "rebuild" ? "Replacing…" : "Yes, replace it"}
                </button>
                <button type="button" onClick={() => setConfirming(false)} className="label-caps px-1 py-2 text-[13px] text-muted transition-colors hover:text-ink">
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

"use client";

// "Rebuild from consensus": preview the top N of the consensus rankings for the
// class, then replace the class's consensus board with them.

import { useState } from "react";
import type { ConsensusBoardPreview, RebuiltEntry } from "@/lib/consensusBoard";
import { previewConsensusBoard, rebuildConsensusBoard } from "./consensusActions";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ConsensusRebuildPanel({
  draftYear,
  onRebuilt,
}: {
  draftYear: number;
  onRebuilt: (entries: RebuiltEntry[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(150);
  const [minSources, setMinSources] = useState(1);
  const [sources, setSources] = useState<string[] | null>(null); // null: the Rankings page's defaults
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
      const res = await rebuildConsensusBoard(draftYear, preview.picks.map((p) => p.playerId));
      onRebuilt(res.entries);
      setDone(`Replaced the ${draftYear} consensus board: ${res.removed} entries out, ${res.entries.length} in.`);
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
      <div className="mb-4 flex items-center gap-3">
        <button
          onClick={() => setOpen(true)}
          className="rounded-md border border-[#2a3a4e] bg-[#0d1320] px-3 py-1.5 text-sm text-gray-300 hover:text-white hover:border-orange-500/50 transition-colors"
        >
          Rebuild from consensus rankings…
        </button>
        {done && <span className="text-sm text-green-400">{done}</span>}
      </div>
    );
  }

  const singleSource = preview ? preview.picks.filter((p) => p.sourceCount === 1).length : 0;
  const added = preview ? preview.picks.filter((p) => !p.onBoard).length : 0;
  const selectedCount = preview ? preview.sources.filter((s) => (sources ?? []).includes(s.source)).length : 0;

  return (
    <div className="mb-6 rounded-lg border border-[#2a3a4e] bg-[#0d1320] p-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-white">Rebuild the {draftYear} consensus board from the consensus rankings</h2>
          <p className="mt-1 text-xs text-gray-500">
            Uses the Rankings page&apos;s consensus formula (each source&apos;s rank as a percentile of its list, weighted by
            tier). Preview first; nothing changes until you replace the board.
          </p>
        </div>
        <button onClick={() => { setOpen(false); setConfirming(false); }} className="text-xs text-gray-500 hover:text-white">
          Close
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-xs text-gray-400">
          Top
          <input
            type="number"
            min={1}
            max={500}
            value={count}
            onChange={(e) => { setCount(Math.max(1, Math.min(500, Number(e.target.value) || 1))); change(); }}
            className="ml-2 w-20 rounded border border-[#2a3a4e] bg-[#111827] px-2 py-1 text-sm text-white"
          />
        </label>
        <label className="text-xs text-gray-400">
          Ranked by at least
          <select
            value={minSources}
            onChange={(e) => { setMinSources(Number(e.target.value)); change(); }}
            className="ml-2 rounded border border-[#2a3a4e] bg-[#111827] px-2 py-1 text-sm text-white"
          >
            {[1, 2, 3, 4].map((n) => (
              <option key={n} value={n}>{n} selected source{n > 1 ? "s" : ""}</option>
            ))}
          </select>
        </label>
        <button
          onClick={runPreview}
          disabled={busy !== null}
          className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
        >
          {busy === "preview" ? "Working…" : preview ? "Preview again" : "Preview"}
        </button>
      </div>

      {preview && (
        <div className="mt-3">
          <div className="text-xs text-gray-400 mb-1">
            Sources ({selectedCount} selected; the Rankings page&apos;s defaults are checked first time):
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {preview.sources.map((s) => (
              <label key={s.source} className="flex items-center gap-1.5 text-xs text-gray-300">
                <input
                  type="checkbox"
                  checked={(sources ?? []).includes(s.source)}
                  onChange={() => toggleSource(s.source)}
                />
                {s.source}
                <span className="text-gray-600">{s.players} ranked · weight {s.weight}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
      {done && <p className="mt-3 text-sm text-green-400">{done}</p>}

      {preview && (
        <div className="mt-4">
          {dirty && <p className="mb-2 text-xs text-yellow-400">Settings changed: preview again before replacing the board.</p>}
          <p className="text-sm text-gray-300">
            {preview.picks.length} players (of {preview.eligible} with a consensus rank).{" "}
            {singleSource > 0 && <>{singleSource} are ranked by only one selected source. </>}
            {added} aren&apos;t on the board now.{" "}
            {preview.current > 0 && (
              <>
                {preview.leaving.length} of the {preview.current} on the board now would leave
                {preview.leaving.length > 0 && <span className="text-gray-500">: {preview.leaving.join(", ")}</span>}.
              </>
            )}
          </p>

          <div className="mt-3 max-h-96 overflow-y-auto rounded border border-[#2a3a4e]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-[#111827] text-xs text-gray-500">
                <tr>
                  <th className="px-2 py-1.5 text-left w-12">#</th>
                  <th className="px-2 py-1.5 text-left">Player</th>
                  <th className="px-2 py-1.5 text-left">Pos</th>
                  <th className="px-2 py-1.5 text-left">School</th>
                  <th className="px-2 py-1.5 text-right">Score</th>
                  <th className="px-2 py-1.5 text-right">Sources</th>
                </tr>
              </thead>
              <tbody>
                {preview.picks.map((p, i) => (
                  <tr key={p.playerId} className="border-t border-[#1f2b3d]">
                    <td className="px-2 py-1 text-gray-500">{i + 1}</td>
                    <td className="px-2 py-1 text-white">
                      {p.name}
                      {!p.onBoard && <span className="ml-2 text-[10px] uppercase text-green-400">new</span>}
                    </td>
                    <td className="px-2 py-1 text-gray-400">{p.position ?? ""}</td>
                    <td className="px-2 py-1 text-gray-400">{p.college ?? ""}</td>
                    <td className="px-2 py-1 text-right text-gray-300">{(p.score * 100).toFixed(1)}</td>
                    <td className={`px-2 py-1 text-right ${p.sourceCount === 1 ? "text-yellow-400" : "text-gray-300"}`}>{p.sourceCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            {!confirming ? (
              <button
                onClick={() => setConfirming(true)}
                disabled={busy !== null || dirty || preview.picks.length === 0}
                className="rounded-md border border-orange-500/60 px-3 py-1.5 text-sm font-semibold text-orange-400 hover:bg-orange-500/10 disabled:opacity-50"
              >
                Replace the {draftYear} consensus board…
              </button>
            ) : (
              <>
                <span className="text-sm text-gray-300">
                  Replace all {preview.current} entries with these {preview.picks.length}? This can&apos;t be undone here.
                </span>
                <button
                  onClick={runRebuild}
                  disabled={busy !== null}
                  className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {busy === "rebuild" ? "Replacing…" : "Yes, replace it"}
                </button>
                <button onClick={() => setConfirming(false)} className="text-sm text-gray-400 hover:text-white">
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

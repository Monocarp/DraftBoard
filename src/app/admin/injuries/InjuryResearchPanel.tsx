"use client";

// Pick players, press Research: each player's injury history is looked up
// (three at a time) and saved as it finishes. A result that would change or
// remove injuries already on the site waits for a click: in testing, a
// leaner setup invented a suspension and would have deleted a real injury.
// Every save can be undone.

import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import type { InjuryResearch, InjuryRow } from "@/lib/injuries/research";
import { researchPlayerInjuries, saveInjuries } from "./actions";

export interface InjuryCandidate {
  id: string;
  name: string;
  slug: string;
  position: string | null;
  college: string | null;
  boardRank: number | null;
  injuries: InjuryRow[];
}

// Which players were researched before, kept in this browser: players with no
// injuries found have no rows to show it. Read through useSyncExternalStore so
// the server render (nothing stored) and the browser's agree.
const storeListeners = new Set<() => void>();
function subscribeStore(cb: () => void) {
  storeListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => { storeListeners.delete(cb); window.removeEventListener("storage", cb); };
}
function readStore(key: string): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(key) ?? "{}"); } catch { return {}; }
}

const PARALLEL = 3;
const COST_EACH = 0.1; // a test run cost about 8¢, mostly web searches
const SECONDS_EACH = 85; // the same test took 83 seconds

type Saved = "saved" | "unchanged" | "review" | "undone" | "not saved";
interface Result {
  id: string;
  status: "running" | "done" | "error";
  before: InjuryRow[];
  research?: InjuryResearch;
  saved?: Saved;
  error?: string;
}

const rowKey = (r: InjuryRow) => [r.detail, r.recovery_time ?? "", r.year ?? ""].map((s) => s.trim().toLowerCase()).join("|");
const sameRows = (a: InjuryRow[], b: InjuryRow[]) => JSON.stringify(a.map(rowKey).sort()) === JSON.stringify(b.map(rowKey).sort());
const siteRows = (r: InjuryResearch): InjuryRow[] => r.injuries.map(({ detail, recovery_time, year }) => ({ detail, recovery_time, year }));
const money = (n: number) => `$${n < 10 ? n.toFixed(2) : n.toFixed(0)}`;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } };

/** How many of the site's injuries saving would change or remove (only additions save on their own). */
function changesExisting(before: InjuryRow[], r: InjuryResearch): number {
  const after = new Set(siteRows(r).map(rowKey));
  return before.filter((b) => !after.has(rowKey(b))).length;
}

const btn = "label-caps border border-ink px-3 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-50";
const verdictColor: Record<string, string> = { confirmed: "text-ink", corrected: "text-accent", "not found": "text-muted", "not an injury": "text-accent" };

function ResultCard({ p, r, onSave, onUndo, busy }: {
  p: InjuryCandidate; r: Result; busy: boolean;
  onSave: () => void; onUndo: () => void;
}) {
  const res = r.research;
  const status =
    r.status === "running" ? "Researching…"
    : r.status === "error" ? `Error: ${r.error}`
    : !res ? ""
    : r.saved === "unchanged" ? (res.injuries.length ? "Confirmed, no change" : "No injuries found")
    : r.saved === "saved" ? `Saved ${res.injuries.length} injur${res.injuries.length === 1 ? "y" : "ies"}`
    : r.saved === "undone" ? "Undone: back to what the site had"
    : r.saved === "review" ? `Not saved: it would change or remove ${changesExisting(r.before, res)} of the site's injuries. Check, then save`
    : "Not saved";
  return (
    <li className="border-b border-rule py-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Link href={`/player/${p.slug}`} target="_blank" className="font-serif text-[17px] font-semibold text-ink hover:text-accent">
          {p.name}
        </Link>
        <span className="label-caps text-[11px] text-muted">{[p.position, p.college].filter(Boolean).join(" · ")}</span>
        <span className={`font-serif text-[15px] ${r.status === "error" || r.saved === "review" ? "text-accent" : "text-muted"}`}>{status}</span>
        {res && (r.saved === "review" || r.saved === "not saved" || r.saved === "undone") && !sameRows(r.before, siteRows(res)) && (
          <button type="button" className={btn} disabled={busy} onClick={onSave}>Save these</button>
        )}
        {res && r.saved === "saved" && (
          <button type="button" className={btn} disabled={busy} onClick={onUndo}>Undo</button>
        )}
      </div>

      {res && res.injuries.length > 0 && (
        <ul className="mt-2 space-y-1 font-serif text-[15px]">
          {res.injuries.map((i, k) => (
            <li key={k} className="text-ink">
              <span className="font-semibold">{i.detail}</span>
              <span className="text-muted"> · {i.recovery_time ?? "?"} · {i.year ?? "?"}</span>
              {i.missed && <span className="text-muted"> · {i.missed}</span>}
              <span className={`label-caps ml-2 text-[10px] ${i.confidence === "High" ? "text-ink" : "text-muted"}`}>{i.confidence}</span>
              {i.sources.map((s) => (
                <a key={s} href={s} target="_blank" rel="noreferrer" className="ml-2 text-sm text-muted underline decoration-rule underline-offset-2 hover:text-accent">
                  {host(s)}
                </a>
              ))}
            </li>
          ))}
        </ul>
      )}
      {res && r.before.length > 0 && !sameRows(r.before, siteRows(res)) && (
        <p className="mt-1 font-serif text-sm text-muted">
          The site had: {r.before.map((b) => `${b.detail} (${[b.recovery_time, b.year].filter(Boolean).join(", ")})`).join("; ")}
        </p>
      )}
      {res && res.siteCheck.length > 0 && (
        <ul className="mt-1 font-serif text-sm">
          {res.siteCheck.map((c, k) => (
            <li key={k} className="text-muted">
              Site&apos;s {c.detail} ({c.year}): <span className={verdictColor[c.verdict]}>{c.verdict}</span>{c.note && `. ${c.note}`}
            </li>
          ))}
        </ul>
      )}
      {res && res.leftOut.length > 0 && (
        <details className="mt-1 font-serif text-sm text-muted">
          <summary className="cursor-pointer">Left out ({res.leftOut.length})</summary>
          <ul className="ml-4 list-disc">{res.leftOut.map((l, k) => <li key={k}>{l}</li>)}</ul>
        </details>
      )}
    </li>
  );
}

export function InjuryResearchPanel({ draftYear, players }: { draftYear: number; players: InjuryCandidate[] }) {
  const storageKey = `injury-research-${draftYear}`;
  const [scope, setScope] = useState<"board" | "class">("board");
  const [limit, setLimit] = useState("");
  const [skipHasInjuries, setSkipHasInjuries] = useState(true);
  const [skipResearched, setSkipResearched] = useState(true);
  const [autoSave, setAutoSave] = useState(true);
  const [injuries, setInjuries] = useState<Record<string, InjuryRow[]>>(() => Object.fromEntries(players.map((p) => [p.id, p.injuries])));
  const [results, setResults] = useState<Record<string, Result>>({});
  const [order, setOrder] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [spent, setSpent] = useState(0);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const stop = useRef(false);

  const researchedRaw = useSyncExternalStore(subscribeStore, () => localStorage.getItem(storageKey) ?? "{}", () => "{}");
  const researched = useMemo<Record<string, string>>(() => {
    try { return JSON.parse(researchedRaw); } catch { return {}; }
  }, [researchedRaw]);
  const markResearched = (id: string) => {
    const next = { ...readStore(storageKey), [id]: new Date().toISOString().slice(0, 10) };
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* storage full or blocked */ }
    storeListeners.forEach((l) => l());
  };

  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const inScope = useMemo(() => players.filter((p) => scope === "class" || p.boardRank != null), [players, scope]);
  const queue = useMemo(() => {
    const n = Number(limit);
    const list = inScope.filter((p) =>
      !(skipHasInjuries && (injuries[p.id]?.length ?? 0) > 0) && !(skipResearched && researched[p.id]));
    return n > 0 ? list.slice(0, n) : list;
  }, [inScope, limit, skipHasInjuries, skipResearched, injuries, researched]);
  const boardCount = players.filter((p) => p.boardRank != null).length;
  const withInjuries = inScope.filter((p) => (injuries[p.id]?.length ?? 0) > 0).length;
  const researchedCount = inScope.filter((p) => researched[p.id]).length;

  const update = (id: string, patch: Partial<Result>) =>
    setResults((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  async function researchOne(p: InjuryCandidate) {
    setOrder((prev) => [p.id, ...prev.filter((x) => x !== p.id)]);
    setResults((prev) => ({ ...prev, [p.id]: { id: p.id, status: "running", before: injuries[p.id] ?? [] } }));
    const res = await researchPlayerInjuries(p.id);
    if ("error" in res) {
      update(p.id, { status: "error", error: res.error });
      return;
    }
    const { research, current } = res;
    setSpent((s) => s + research.costUsd);
    markResearched(p.id);
    const rows = siteRows(research);
    let saved: Saved;
    if (sameRows(current, rows)) saved = "unchanged";
    else if (!autoSave) saved = "not saved";
    else if (changesExisting(current, research) > 0) saved = "review";
    else {
      const s = await saveInjuries(p.id, rows);
      if ("error" in s) {
        update(p.id, { status: "error", before: current, research, error: `Couldn't save: ${s.error}` });
        return;
      }
      saved = "saved";
      setInjuries((prev) => ({ ...prev, [p.id]: rows }));
    }
    update(p.id, { status: "done", before: current, research, saved });
  }

  async function run() {
    const list = [...queue];
    stop.current = false;
    setRunning(true);
    setProgress({ done: 0, total: list.length });
    const worker = async () => {
      while (!stop.current) {
        const p = list.shift();
        if (!p) return;
        await researchOne(p).catch((e) => update(p.id, { status: "error", error: e instanceof Error ? e.message : String(e) }));
        setProgress((g) => ({ ...g, done: g.done + 1 }));
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setRunning(false);
  }

  async function saveRows(id: string, rows: InjuryRow[], saved: Saved) {
    setBusy(id);
    const s = await saveInjuries(id, rows);
    setBusy(null);
    if ("error" in s) return update(id, { error: s.error, status: "error" });
    setInjuries((prev) => ({ ...prev, [id]: rows }));
    update(id, { saved });
  }

  const savedCount = Object.values(results).filter((r) => r.saved === "saved").length;
  const reviewCount = Object.values(results).filter((r) => r.saved === "review").length;

  return (
    <section>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-y-[1.5px] border-ink py-4">
        <fieldset className="flex gap-4 font-serif text-[15px] text-ink" disabled={running}>
          <legend className="label-caps mb-1 text-[11px] text-muted">Players</legend>
          <label className="flex items-center gap-1.5">
            <input type="radio" className="accent-ink" checked={scope === "board"} onChange={() => setScope("board")} />
            Big Board ({boardCount})
          </label>
          <label className="flex items-center gap-1.5">
            <input type="radio" className="accent-ink" checked={scope === "class"} onChange={() => setScope("class")} />
            Whole {draftYear} class ({players.length})
          </label>
        </fieldset>
        <label className="label-caps text-[11px] text-muted">
          At most
          <input
            type="number"
            min={1}
            value={limit}
            placeholder="all"
            disabled={running}
            onChange={(e) => setLimit(e.target.value.replace(/\D/g, ""))}
            className="ml-2 w-20 border border-rule bg-paper-light px-2 py-1 font-serif text-[15px] text-ink focus:border-ink focus:outline-none tabular-nums"
          />
        </label>
        <div className="flex flex-col gap-1 font-serif text-[15px] text-ink">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="accent-ink" checked={skipHasInjuries} disabled={running} onChange={(e) => setSkipHasInjuries(e.target.checked)} />
            Skip players who already have injuries listed ({withInjuries})
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="accent-ink" checked={skipResearched} disabled={running} onChange={(e) => setSkipResearched(e.target.checked)} />
            Skip players researched before on this device ({researchedCount})
          </label>
          <label className="flex items-center gap-1.5">
            <input type="checkbox" className="accent-ink" checked={autoSave} disabled={running} onChange={(e) => setAutoSave(e.target.checked)} />
            Save each player&apos;s injuries as soon as they&apos;re found
          </label>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-4">
        {running ? (
          <button type="button" onClick={() => { stop.current = true; }} className="label-caps border border-ink px-4 py-2 text-[13px] text-ink transition-colors hover:bg-paper-deep">
            Stop after the current players
          </button>
        ) : (
          <button
            type="button"
            onClick={run}
            disabled={!queue.length}
            className="label-caps bg-accent px-4 py-2 text-[13px] text-paper transition-colors hover:bg-ink disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-accent"
          >
            Research {queue.length} player{queue.length === 1 ? "" : "s"}
          </button>
        )}
        <span className="font-serif text-[15px] text-muted">
          {running || progress.total
            ? <>Done {progress.done} of {progress.total} · {savedCount} saved{reviewCount ? ` · ${reviewCount} to look at` : ""} · about {money(spent)} spent</>
            : <>About {money(queue.length * COST_EACH)} ({Math.round(COST_EACH * 100)}¢ a player), roughly {Math.max(1, Math.round((queue.length * SECONDS_EACH) / PARALLEL / 60))} min.</>}
        </span>
      </div>

      {order.length > 0 && (
        <ul className="mt-4">
          {order.map((id) => {
            const p = byId.get(id);
            const r = results[id];
            if (!p || !r) return null;
            return (
              <ResultCard
                key={id}
                p={p}
                r={r}
                busy={busy === id}
                onSave={() => r.research && saveRows(id, siteRows(r.research), "saved")}
                onUndo={() => saveRows(id, r.before, "undone")}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

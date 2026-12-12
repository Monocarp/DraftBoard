"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getReconcileData, reconcileRows, dismissRows, type UnmatchedRow, type BoardPlayer } from "./actions";

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

const btnPrimary =
  "label-caps border border-ink bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:border-accent hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-ink disabled:hover:bg-ink";
const btnDanger =
  "label-caps border border-accent px-4 py-2.5 text-[13px] text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
const messageBox = "border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink";

function ErrorMessage({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" className={messageBox}>
      <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
      {children}
    </div>
  );
}

interface Group { slug: string; name: string; rows: UnmatchedRow[] }

function ManualGroup({ group, players, onDone, setError }: {
  group: Group;
  players: BoardPlayer[];
  onDone: (msg: string) => void;
  setError: (e: string | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<BoardPlayer | null>(null);
  const [busy, setBusy] = useState(false);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return players.filter((p) => p.name.toLowerCase().includes(q) || p.slug.includes(q)).slice(0, 8);
  }, [search, players]);

  async function act(fn: () => Promise<string>) {
    setBusy(true);
    setError(null);
    try { onDone(await fn()); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  }

  const ids = group.rows.map((r) => r.id);

  return (
    <article className="space-y-3 py-4">
      <div>
        <h3 className="font-serif text-lg font-semibold leading-snug text-ink">{group.name}</h3>
        <p className="font-serif text-sm tabular-nums text-muted">
          Heard as <code className="font-mono text-[12.5px] text-ink">{group.slug}</code> · {group.rows.length} episode{group.rows.length === 1 ? "" : "s"} · ~{group.rows.reduce((n, r) => n + words(r.text), 0)} words
        </p>
      </div>

      {group.rows.map((r) => (
        <details key={r.id}>
          <summary className="cursor-pointer font-serif text-sm text-muted transition-colors hover:text-ink">{r.episodeDate} — {r.episodeTitle} ({r.source})</summary>
          <p className="mt-2 max-w-3xl whitespace-pre-wrap font-serif text-[15px] leading-relaxed text-ink">{r.text}</p>
        </details>
      ))}

      <div className="flex flex-wrap items-start gap-2">
        <div className="relative min-w-[16rem] flex-1">
          <input
            value={picked ? `${picked.name} (${picked.position ?? "?"})` : search}
            onChange={(e) => { setPicked(null); setSearch(e.target.value); }}
            placeholder="Search the board for the right player…"
            aria-label={`Board player to match ${group.name} to`}
            className="w-full border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none"
          />
          {!picked && matches.length > 0 && (
            <ul className="absolute z-10 mt-1 w-full divide-y divide-rule border border-rule bg-paper-light">
              {matches.map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => setPicked(p)} className="w-full px-3 py-2 text-left font-serif text-[15px] text-ink transition-colors hover:bg-paper-deep">
                    {p.name} <span className="text-muted">· {p.position ?? "?"} · {p.slug}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button type="button" disabled={busy || !picked}
          onClick={() => picked && act(async () => {
            const r = await reconcileRows(ids, picked.id);
            return `Matched ${group.name} → ${picked.name}: ${r.written} published${r.existed ? `, ${r.existed} already there` : ""}`;
          })}
          className={btnPrimary}>
          {busy ? "Working…" : "Match & publish"}
        </button>
        <button type="button" disabled={busy}
          onClick={() => { if (window.confirm(`Dismiss ${group.name}? The commentary is deleted, not published.`)) act(async () => { await dismissRows(ids); return `Dismissed ${group.name}`; }); }}
          className={btnDanger}>
          Dismiss
        </button>
      </div>
    </article>
  );
}

export function ReconcileTab() {
  const [rows, setRows] = useState<UnmatchedRow[] | null>(null);
  const [players, setPlayers] = useState<BoardPlayer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [autoProgress, setAutoProgress] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await getReconcileData();
      setRows(d.rows);
      setPlayers(d.players);
    } catch (e) {
      setError(errText(e));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const bySlug = useMemo(() => new Map(players.map((p) => [p.slug, p])), [players]);
  const groups = useMemo(() => {
    const m = new Map<string, Group>();
    for (const r of rows ?? []) {
      const g = m.get(r.slug) ?? { slug: r.slug, name: r.name, rows: [] };
      g.rows.push(r);
      m.set(r.slug, g);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  if (error && !rows) return <ErrorMessage>{error}</ErrorMessage>;
  if (!rows) return <p className="font-serif italic text-muted">Loading…</p>;

  // Slugs that now exist on the board (player added after the episode was processed).
  const auto = groups.filter((g) => bySlug.has(g.slug));
  const manual = groups.filter((g) => !bySlug.has(g.slug));

  async function reconcileAllAuto() {
    setError(null);
    let written = 0;
    try {
      for (let i = 0; i < auto.length; i++) {
        setAutoProgress(`Filtering and publishing ${auto[i].name} (${i + 1}/${auto.length})…`);
        const r = await reconcileRows(auto[i].rows.map((x) => x.id), bySlug.get(auto[i].slug)!.id);
        written += r.written;
      }
      setNotice(`Reconciled ${auto.length} player${auto.length === 1 ? "" : "s"}, ${written} section${written === 1 ? "" : "s"} published`);
    } catch (e) {
      setError(errText(e));
    } finally {
      setAutoProgress(null);
      load();
    }
  }

  return (
    <div className="space-y-6">
      <p className="max-w-3xl font-serif text-[15px] italic text-muted">
        Players discussed on a podcast who didn&apos;t match anyone on the board. Match them to the right player
        (the text is GM-filtered and published), or dismiss them.
      </p>

      {notice && (
        <div role="status" className={messageBox}>
          <span className="label-caps mr-2 text-[11px] text-grade-great">Done</span>
          {notice}
        </div>
      )}
      {error && <ErrorMessage>{error}</ErrorMessage>}

      {groups.length === 0 && <p className="font-serif italic text-muted">Nothing unmatched — everything is accounted for.</p>}

      {auto.length > 0 && (
        <section className="space-y-3 border-t border-ink pt-4">
          <h2 className="label-caps text-[13px] tabular-nums text-ink">{auto.length} now on the board</h2>
          <p className="max-w-3xl font-serif text-[15px] text-ink">{auto.map((g) => g.name).join(", ")}</p>
          <button type="button" disabled={!!autoProgress} onClick={reconcileAllAuto} className={btnPrimary}>
            {autoProgress ?? "Reconcile all"}
          </button>
        </section>
      )}

      {manual.length > 0 && (
        <section className="border-t border-ink pt-4">
          <h2 className="label-caps text-[13px] tabular-nums text-ink">{manual.length} need a manual match</h2>
          <div className="mt-1 divide-y divide-rule">
            {manual.map((g) => (
              <ManualGroup key={g.slug} group={g} players={players} setError={setError}
                onDone={(msg) => { setNotice(msg); load(); }} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

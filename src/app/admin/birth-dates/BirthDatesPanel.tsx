"use client";

// Look up the class on Wikidata, review, then add birth dates for players who
// have none. Players whose birth date differs from Wikidata's are listed, not changed.

import { useState } from "react";
import type { BirthDateMatch, BirthDatePreview } from "@/lib/wikidata/birthDates";
import { finishBirthDatesImport, importBirthDatesStep, previewBirthDates } from "./actions";

const STEP = 50;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function WikidataLink({ qid }: { qid: string }) {
  return (
    <a
      href={`https://www.wikidata.org/wiki/${qid}`}
      target="_blank"
      rel="noreferrer"
      className="text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
    >
      {qid}
    </a>
  );
}

const th = "label-caps sticky top-0 z-10 border-b-[1.5px] border-ink bg-paper px-2 pb-2 pt-1 text-left text-[11px] font-semibold text-muted";
const td = "border-b border-rule px-2 py-2";

function MatchTable({ rows, showSite }: { rows: BirthDateMatch[]; showSite?: boolean }) {
  return (
    <div className="max-h-96 overflow-auto">
      <table className="w-full min-w-[640px] border-separate border-spacing-0 font-serif text-[15px] tabular-nums">
        <thead>
          <tr>
            <th scope="col" className={th}>Player</th>
            <th scope="col" className={th}>Pos</th>
            <th scope="col" className={th}>School</th>
            {showSite && <th scope="col" className={th}>Site&apos;s birth date</th>}
            <th scope="col" className={th}>Wikidata birth date</th>
            <th scope="col" className={`${th} text-right`}>Age</th>
            <th scope="col" className={th}>Wikidata</th>
          </tr>
        </thead>
        <tbody className="[&>tr:last-child>td]:border-b-[1.5px] [&>tr:last-child>td]:border-ink">
          {rows.map((r) => (
            <tr key={r.playerId} className="board-row">
              <td className={td}>
                <span className="font-semibold text-ink">{r.name}</span>
                {r.wikidataLabel !== r.name && <span className="ml-1 text-sm italic text-muted">({r.wikidataLabel})</span>}
              </td>
              <td className={td}><span className="label-caps text-[13px] text-ink">{r.position ?? ""}</span></td>
              <td className={`${td} text-muted`}>{r.college ?? ""}</td>
              {showSite && (
                <td className={`${td} whitespace-nowrap text-ink`}>
                  {r.siteDob} <span className="text-sm text-muted">({r.siteSource})</span>
                </td>
              )}
              <td className={`${td} whitespace-nowrap text-ink`}>{r.dob}</td>
              <td className={`${td} text-right text-ink`}>{r.age.toFixed(1)}</td>
              <td className={td}><WikidataLink qid={r.qid} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BirthDatesPanel({ draftYear }: { draftYear: number }) {
  const [preview, setPreview] = useState<BirthDatePreview | null>(null);
  const [busy, setBusy] = useState<"lookup" | "import" | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ added: number; skipped: string[]; errors: string[] } | null>(null);

  const lookup = async () => {
    setBusy("lookup"); setError(null); setResult(null); setProgress(null);
    try {
      setPreview(await previewBirthDates(draftYear));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };

  const fresh = preview?.found.filter((f) => f.status === "new") ?? [];
  const same = preview?.found.filter((f) => f.status === "same") ?? [];
  const differs = preview?.found.filter((f) => f.status === "differs") ?? [];

  const runImport = async () => {
    setBusy("import"); setError(null);
    const total = { added: 0, skipped: [] as string[], errors: [] as string[] };
    try {
      for (let i = 0; i < fresh.length; i += STEP) {
        setProgress(`Adding birth dates: ${Math.min(i + STEP, fresh.length)} of ${fresh.length}…`);
        const step = fresh.slice(i, i + STEP).map((f) => ({ playerId: f.playerId, dob: f.dob }));
        const res = await importBirthDatesStep(draftYear, step);
        total.added += res.added;
        total.skipped.push(...res.skipped);
        total.errors.push(...res.errors);
      }
      await finishBirthDatesImport();
      setResult(total);
      setPreview(null);
    } catch (e) {
      setError(`${message(e)} (${total.added} added before this)`);
      setResult(total);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const primary = "label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink";

  return (
    <div className="space-y-10">
      <section className="space-y-4 border-t border-ink pt-4">
        <p className="max-w-3xl font-serif text-[15px] leading-relaxed text-ink">
          Looks up every {draftYear} player by name among Wikidata&apos;s American football players. Only exact
          birth dates are used; when Wikidata has more than one player with the name, the school decides, and if it
          can&apos;t, the player is skipped. Only players with no birth date get one. Where the site already has a
          different date, the player is listed below and nothing changes. Edit the player to use Wikidata&apos;s date.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={lookup}
            disabled={busy !== null}
            className={primary}
          >
            {busy === "lookup" ? "Looking up… (about 15 seconds)" : preview ? "Look up again" : "Look up birth dates on Wikidata"}
          </button>
          {progress && <span aria-live="polite" className="font-serif text-[15px] italic text-muted tabular-nums">{progress}</span>}
        </div>
        {error && (
          <div role="alert" className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
            <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
            {error}
          </div>
        )}
        {result && (
          <div aria-live="polite" className="space-y-1 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
            <p>
              <span className={`label-caps mr-2 text-[11px] ${result.errors.length ? "text-grade-good" : "text-grade-great"}`}>Done</span>
              <span className="font-semibold text-grade-great">Added {result.added} birth dates.</span>
            </p>
            {result.skipped.length > 0 && <p className="text-muted">Skipped: {result.skipped.join("; ")}</p>}
            {result.errors.length > 0 && <p className="text-accent">Errors: {result.errors.join("; ")}</p>}
          </div>
        )}
      </section>

      {preview && (
        <>
          <div className="space-y-2">
            <p className="max-w-3xl font-serif text-[15px] leading-relaxed text-ink">
              {preview.players} players in the {preview.draftYear} class, {preview.withBirthDate} with a birth date.
              Wikidata has {preview.found.length} of them: <span className="font-semibold text-grade-great">{fresh.length} new</span>,{" "}
              {same.length} matching the site, <span className="font-semibold text-grade-good">{differs.length} different</span>.{" "}
              {preview.ambiguous.length} skipped as unclear; {preview.notFound} aren&apos;t on Wikidata.
            </p>
            {preview.errors.length > 0 && (
              <p className="max-w-3xl font-serif text-[15px] text-accent">
                Some lookups failed, so a few players may be missing: {preview.errors.join("; ")}
              </p>
            )}
          </div>

          {fresh.length > 0 && (
            <section className="border-t border-ink pt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 className="label-caps text-[13px] text-ink">New birth dates ({fresh.length})</h2>
                <button
                  onClick={runImport}
                  disabled={busy !== null}
                  className={primary}
                >
                  {busy === "import" ? "Adding…" : `Add ${fresh.length} birth dates`}
                </button>
              </div>
              <MatchTable rows={fresh} />
            </section>
          )}

          {differs.length > 0 && (
            <section className="border-t border-ink pt-4">
              <h2 className="label-caps text-[13px] text-ink">Different from the site ({differs.length}): not changed</h2>
              <p className="mb-3 mt-1 font-serif text-sm italic text-muted">Check the Wikidata entry; edit the player to change the birth date.</p>
              <MatchTable rows={differs} showSite />
            </section>
          )}

          {preview.ambiguous.length > 0 && (
            <section className="border-t border-ink pt-4">
              <h2 className="label-caps mb-2 text-[13px] text-ink">Skipped as unclear ({preview.ambiguous.length})</h2>
              <ul className="divide-y divide-rule font-serif text-[15px] text-muted">
                {preview.ambiguous.map((a, i) => <li key={`${a.name}-${i}`} className="py-1.5"><span className="text-ink">{a.name}</span>: {a.reason}</li>)}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

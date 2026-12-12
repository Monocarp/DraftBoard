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
    <a href={`https://www.wikidata.org/wiki/${qid}`} target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">
      {qid}
    </a>
  );
}

function MatchTable({ rows, showSite }: { rows: BirthDateMatch[]; showSite?: boolean }) {
  return (
    <div className="max-h-96 overflow-y-auto rounded border border-[#2a3a4e]">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-[#111827] text-xs text-gray-500">
          <tr>
            <th className="px-2 py-1.5 text-left">Player</th>
            <th className="px-2 py-1.5 text-left">Pos</th>
            <th className="px-2 py-1.5 text-left">School</th>
            {showSite && <th className="px-2 py-1.5 text-left">Site&apos;s birth date</th>}
            <th className="px-2 py-1.5 text-left">Wikidata birth date</th>
            <th className="px-2 py-1.5 text-right">Age</th>
            <th className="px-2 py-1.5 text-left">Wikidata</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.playerId} className="border-t border-[#1f2b3d]">
              <td className="px-2 py-1 text-white">
                {r.name}
                {r.wikidataLabel !== r.name && <span className="ml-1 text-xs text-gray-500">({r.wikidataLabel})</span>}
              </td>
              <td className="px-2 py-1 text-gray-400">{r.position ?? ""}</td>
              <td className="px-2 py-1 text-gray-400">{r.college ?? ""}</td>
              {showSite && (
                <td className="px-2 py-1 text-gray-300">
                  {r.siteDob} <span className="text-xs text-gray-500">({r.siteSource})</span>
                </td>
              )}
              <td className="px-2 py-1 text-gray-300">{r.dob}</td>
              <td className="px-2 py-1 text-right text-gray-300">{r.age.toFixed(1)}</td>
              <td className="px-2 py-1"><WikidataLink qid={r.qid} /></td>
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

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#2a3a4e] bg-[#0d1320] p-4">
        <p className="text-sm text-gray-300">
          Looks up every {draftYear} player by name among Wikidata&apos;s American football players. Only exact
          birth dates are used; when Wikidata has more than one player with the name, the school decides, and if it
          can&apos;t, the player is skipped. Only players with no birth date get one. Where the site already has a
          different date, the player is listed below and nothing changes. Edit the player to use Wikidata&apos;s date.
        </p>
        <div className="mt-3 flex items-center gap-3">
          <button
            onClick={lookup}
            disabled={busy !== null}
            className="rounded-md bg-orange-500 px-3 py-1.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
          >
            {busy === "lookup" ? "Looking up… (about 15 seconds)" : preview ? "Look up again" : "Look up birth dates on Wikidata"}
          </button>
          {progress && <span className="text-sm text-gray-400">{progress}</span>}
        </div>
        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}
        {result && (
          <div className="mt-3 text-sm">
            <p className="text-green-400">Added {result.added} birth dates.</p>
            {result.skipped.length > 0 && <p className="text-gray-400">Skipped: {result.skipped.join("; ")}</p>}
            {result.errors.length > 0 && <p className="text-red-400">Errors: {result.errors.join("; ")}</p>}
          </div>
        )}
      </div>

      {preview && (
        <>
          <p className="text-sm text-gray-300">
            {preview.players} players in the {preview.draftYear} class, {preview.withBirthDate} with a birth date.
            Wikidata has {preview.found.length} of them: <span className="text-green-400">{fresh.length} new</span>,{" "}
            {same.length} matching the site, <span className="text-yellow-400">{differs.length} different</span>.{" "}
            {preview.ambiguous.length} skipped as unclear; {preview.notFound} aren&apos;t on Wikidata.
          </p>
          {preview.errors.length > 0 && (
            <p className="text-sm text-red-400">
              Some lookups failed, so a few players may be missing: {preview.errors.join("; ")}
            </p>
          )}

          {fresh.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-3">
                <h2 className="text-sm font-semibold text-white">New birth dates ({fresh.length})</h2>
                <button
                  onClick={runImport}
                  disabled={busy !== null}
                  className="rounded-md bg-orange-500 px-3 py-1 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-50"
                >
                  {busy === "import" ? "Adding…" : `Add ${fresh.length} birth dates`}
                </button>
              </div>
              <MatchTable rows={fresh} />
            </div>
          )}

          {differs.length > 0 && (
            <div>
              <h2 className="mb-1 text-sm font-semibold text-white">Different from the site ({differs.length}): not changed</h2>
              <p className="mb-2 text-xs text-gray-500">Check the Wikidata entry; edit the player to change the birth date.</p>
              <MatchTable rows={differs} showSite />
            </div>
          )}

          {preview.ambiguous.length > 0 && (
            <div>
              <h2 className="mb-1 text-sm font-semibold text-white">Skipped as unclear ({preview.ambiguous.length})</h2>
              <ul className="text-sm text-gray-400">
                {preview.ambiguous.map((a, i) => <li key={`${a.name}-${i}`}>{a.name}: {a.reason}</li>)}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}

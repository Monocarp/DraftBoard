"use client";

import { useEffect, useRef, useState } from "react";
import { collectorBookmarklet } from "@/lib/espnRankings/bookmarklet";
import { ESPN_ORIGIN, MESSAGE_TYPE, READY_TYPE, RECEIVED_TYPE } from "@/lib/espnRankings/collect";
import { RankingImportPanel } from "../RankingImportPanel";
import { finishESPNRankingsImport, importESPNRankingsStep, previewESPNRankings } from "./actions";

interface Collected {
  rows: unknown[];
  classYear?: unknown;
  pages?: unknown;
  problems?: unknown;
}

const isCollected = (v: unknown): v is Collected =>
  !!v && typeof v === "object" && Array.isArray((v as Collected).rows);

type Row = Record<string, unknown>;
const rankOf = (r: Row) => parseInt(String(r.rank ?? ""), 10);

/**
 * The preview gets the rows without their grade and analysis (all of them at once
 * could pass the 1 MB server-call limit); each import batch carries its own
 * players' grade and analysis instead.
 */
function splitDetails(data: Collected) {
  const details = new Map<number, { grade: string; analysis: string }>();
  const rows = data.rows.map((raw) => {
    const r = (raw && typeof raw === "object" ? raw : {}) as Row;
    // The first row with a rank wins, as in sanitizeCollection.
    if (!details.has(rankOf(r))) details.set(rankOf(r), { grade: String(r.grade ?? ""), analysis: String(r.analysis ?? "") });
    return { ...r, grade: "", analysis: "" };
  });
  return { lean: { ...data, rows }, details };
}

export function ESPNCollector() {
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [href, setHref] = useState("");
  const [copied, setCopied] = useState(false);
  const [collected, setCollected] = useState<{ data: Collected; at: number } | null>(null);
  const [pasted, setPasted] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const received = useRef<string>("");

  useEffect(() => {
    const code = collectorBookmarklet(window.location.origin);
    setHref(code);
    // React blocks javascript: URLs in href, so set it on the element directly.
    linkRef.current?.setAttribute("href", code);

    // Rows from the bookmarklet on ESPN's page; it resends until we confirm.
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== ESPN_ORIGIN || !e.data || e.data.type !== MESSAGE_TYPE || !isCollected(e.data.payload)) return;
      const data = e.data.payload as Collected;
      (e.source as Window | null)?.postMessage({ type: RECEIVED_TYPE, count: data.rows.length }, { targetOrigin: ESPN_ORIGIN });
      const key = `${data.rows.length}:${JSON.stringify(data.rows[0] ?? "")}`;
      if (received.current === key) return;
      received.current = key;
      setCollected({ data, at: Date.now() });
    };
    window.addEventListener("message", onMessage);
    window.opener?.postMessage({ type: READY_TYPE }, ESPN_ORIGIN);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  function usePasted() {
    setPasteError(null);
    try {
      const data = JSON.parse(pasted);
      if (!isCollected(data)) throw new Error("That isn't the data the bookmarklet copies.");
      setCollected({ data, at: Date.now() });
      setPasted("");
    } catch (e) {
      setPasteError(e instanceof Error ? e.message : "Couldn't read that.");
    }
  }

  const rows = collected?.data.rows.length ?? 0;
  const split = collected ? splitDetails(collected.data) : null;
  const analysed = split ? [...split.details.values()].filter((d) => d.analysis).length : 0;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#2a3a4e] bg-[#1a2332] p-5 space-y-3 text-sm text-gray-300">
        <h2 className="text-lg font-semibold text-white">Collect from ESPN</h2>
        <p className="text-xs text-gray-500">
          ESPN blocks requests from servers, so the list is read in your own browser. Drag the button below to your
          bookmarks bar once. Then open{" "}
          <a href="https://www.espn.com/nfl/draft/bestavailable" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">
            ESPN&apos;s best available page
          </a>{" "}
          and click the bookmark. A box on ESPN&apos;s page reads every page of the list and each player&apos;s pre-draft analysis (under a minute), then &quot;Send to
          draft board&quot; opens this page and fills in the import below. If that doesn&apos;t arrive, use &quot;Copy
          data&quot; there and paste it here.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a
            ref={linkRef}
            onClick={(e) => e.preventDefault()}
            className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white cursor-grab"
            title="Drag me to your bookmarks bar"
          >
            ESPN → Draft board
          </a>
          <button
            onClick={async () => { await navigator.clipboard.writeText(href); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
            disabled={!href}
            className="rounded-lg border border-[#2a3a4e] px-3 py-2 text-xs text-gray-300 hover:bg-[#2a3a4e] transition-colors"
          >
            {copied ? "Copied" : "Copy bookmarklet code"}
          </button>
        </div>

        <details className="text-xs">
          <summary className="cursor-pointer text-gray-400">Paste copied data instead</summary>
          <div className="mt-2 space-y-2">
            <textarea
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              rows={3}
              placeholder="Paste what “Copy data” copied on ESPN's page"
              className="w-full rounded-lg border border-[#2a3a4e] bg-[#0d1320] p-2 font-mono text-[11px] text-gray-300"
            />
            <button
              onClick={usePasted}
              disabled={!pasted.trim()}
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-50"
            >
              Use pasted data
            </button>
            {pasteError && <p className="text-red-400">{pasteError}</p>}
          </div>
        </details>
      </div>

      {collected ? (
        <div className="space-y-2">
          <p className="text-xs text-gray-500">
            Received {rows} players from ESPN{typeof collected.data.pages === "number" ? ` (${collected.data.pages} pages)` : ""},
            {" "}{analysed} with pre-draft analysis.
          </p>
          <RankingImportPanel
            key={collected.at}
            label="ESPN"
            autoFetch
            description={
              "Matches ESPN's best available list to your board for its class. Saves ESPN's rank as the ESPN overall "
              + "rank, its position rank as the ESPN position rank, height and weight as ESPN bio data, the pre-draft "
              + "analysis as ESPN commentary, and a grade (when ESPN shows one) as ESPN's rating: the same places the "
              + "\"ESPN Profiles\" upload uses. "
              + "Players not on your board are listed, not added. A new import replaces the last one: players ESPN no "
              + "longer lists lose their ESPN ranks (only when every page came through)."
            }
            fetchPreview={() => previewESPNRankings(split!.lean)}
            importStep={(items, year) => importESPNRankingsStep(
              items.map((it) => ({ ...it, ...split!.details.get(it.overallRank) })),
              year,
            )}
            finish={finishESPNRankingsImport}
          />
        </div>
      ) : (
        <p className="text-xs text-gray-500">Waiting for data from ESPN&apos;s page…</p>
      )}
    </div>
  );
}

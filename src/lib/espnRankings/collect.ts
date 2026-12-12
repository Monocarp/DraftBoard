// ESPN's "best available" prospect list (espn.com/nfl/draft/bestavailable) can't
// be fetched from the server: ESPN puts its pages behind a bot check. Instead the
// admin runs a bookmarklet on ESPN's page in their own browser
// (./bookmarklet.ts); it reads every page there and hands the rows to the admin
// page (/admin/espn) with window.postMessage. This file checks what arrives.
// No Next.js imports here.

import type { RankedProspect } from "../rankingImport";

export const ESPN_ORIGIN = "https://www.espn.com";
export const MESSAGE_TYPE = "draftboard-espn-best-available";
export const READY_TYPE = "draftboard-espn-ready";
export const RECEIVED_TYPE = "draftboard-espn-received";

export interface ESPNProspect extends RankedProspect {
  /** ESPN's grade, e.g. "93". */
  grade: string;
  /** ESPN's pre-draft analysis. */
  analysis: string;
  url: string;
}

export interface ESPNCollection {
  /** The draft class the page is for, when it says. */
  classYear: number | null;
  prospects: ESPNProspect[];
  /** Pages the bookmarklet read, and anything that went wrong there. */
  pages: number;
  problems: string[];
}

const clip = (v: unknown, max: number): string =>
  (typeof v === "string" || typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim().slice(0, max);

const int = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : parseInt(clip(v, 12).replace(/^#/, ""), 10);
  return Number.isFinite(n) && n > 0 && n < 100_000 ? Math.trunc(n) : null;
};

/** Check and tidy what the bookmarklet sent; anything malformed is dropped, not trusted. */
export function sanitizeCollection(raw: unknown): ESPNCollection {
  const problems: string[] = [];
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const year = int(r.classYear);
  const classYear = year && year >= 2020 && year <= 2100 ? year : null;
  if (!classYear) problems.push("The page didn't say which draft class it shows.");
  const pages = int(r.pages) ?? 0;
  if (Array.isArray(r.problems)) problems.push(...r.problems.slice(0, 20).map((p) => clip(p, 300)).filter(Boolean));

  const rows = Array.isArray(r.rows) ? r.rows.slice(0, 2000) : [];
  const prospects: ESPNProspect[] = [];
  const seen = new Set<number>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const x = raw as Record<string, unknown>;
    const rank = int(x.rank);
    const name = clip(x.name, 80);
    if (rank == null || !name || seen.has(rank)) continue;
    seen.add(rank);
    const url = clip(x.url, 300);
    prospects.push({
      rank,
      name,
      school: clip(x.school, 80),
      year: "",
      position: clip(x.position, 12).toUpperCase(),
      posRank: int(x.posRank),
      height: clip(x.height, 12),
      weight: clip(x.weight, 12).replace(/\s*lbs?\.?$/i, ""),
      grade: clip(x.grade, 12),
      analysis: (typeof x.analysis === "string" ? x.analysis : "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000),
      url: url.startsWith(`${ESPN_ORIGIN}/`) ? url : "",
    });
  }
  prospects.sort((a, b) => a.rank - b.rank);

  if (prospects.length < 25) problems.push(`Only ${prospects.length} players arrived.`);
  else if (prospects.some((p, i) => p.rank !== i + 1)) problems.push("The overall ranks skip or repeat numbers (a page may not have loaded).");
  return { classYear, prospects, pages, problems };
}

// Pro Football Network's big board (https://www.profootballnetwork.com/nfl-draft-hq/big-board).
// The page is a Next.js app: the table shows the first 100 players, but the
// whole board (overall rank, name, school, class year, position, position rank,
// height, weight...) is in the React data embedded in the page
// (self.__next_f.push(...) scripts), as a "rows" array. Next to it, a "paths" map
// gives each player's profile address, which isn't always his board slug
// ("anthony-smith" → "anthony-smith-jsyd/draft", "dom-nichols" →
// "dominic-nichols/draft"); a player missing from it has no profile.
// No Next.js imports here.

export const PFSN_BOARD_URL = "https://www.profootballnetwork.com/nfl-draft-hq/big-board";

export interface PFSNProspect {
  rank: number;
  name: string;
  school: string;
  /** Class year as PFSN shows it: "Senior", "RS Junior"... */
  year: string;
  /** PFSN's position label: QB, RB, WR, TE, OT, OG, OC, OL, EDGE, DT, LB, CB, NB, SAF, "OG/OC"... */
  position: string;
  /** Rank within PFSN's position group. */
  posRank: number | null;
  /** 6'4" */
  height: string;
  /** "222" (PFSN shows "222 lbs") */
  weight: string;
  /** PFN's board id for him; his profile address can differ (see `url`). */
  pfsnSlug: string;
  /** His PFN draft profile, or "" when PFN has none. */
  url: string;
}

export interface PFSNBoard {
  /** The draft class ("2027 NFL Draft Big Board"). */
  classYear: number | null;
  /** The board's "last updated" date as YYYY-MM-DD, when the page states it. */
  updated: string | null;
  prospects: PFSNProspect[];
  /** Anything that suggests the page changed shape; the import won't remove old ranks then. */
  problems: string[];
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** The text React's streamed payload carries, in order. */
function flightPayload(html: string): string {
  let out = "";
  for (const m of html.matchAll(/self\.__next_f\.push\((\[[\s\S]*?\])\)<\/script>/g)) {
    try {
      const chunk = JSON.parse(m[1]);
      if (typeof chunk[1] === "string") out += chunk[1];
    } catch { /* not a data chunk */ }
  }
  return out;
}

/** The JSON array or object starting at `start` (a "[" or "{"), by bracket matching outside strings. */
function jsonAt<T>(text: string, start: number): T | null {
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
      }
    }
  }
  return null;
}

/** React data strings: "$undefined" is a missing value, and a leading "$$" is an escaped "$". */
function str(v: unknown): string {
  if (typeof v === "number") return String(v);
  if (typeof v !== "string" || v === "$undefined") return "";
  return (v.startsWith("$$") ? v.slice(1) : v).trim();
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : parseInt(str(v), 10);
  return Number.isFinite(n) ? n : null;
}

export function parsePFSNBoard(html: string): PFSNBoard {
  const problems: string[] = [];
  const title = html.match(/<title>[^<]*?(\d{4}) NFL Draft Big Board/i);
  const classYear = title ? Number(title[1]) : null;
  if (!classYear) problems.push("Couldn't read the draft class from the page title.");

  const lastUpdated = html.match(/last updated on ([A-Z][a-z]+) (\d{1,2}), (\d{4})/);
  let updated: string | null = null;
  if (lastUpdated) {
    const month = MONTHS.indexOf(lastUpdated[1].toLowerCase());
    if (month >= 0) updated = `${lastUpdated[3]}-${String(month + 1).padStart(2, "0")}-${lastUpdated[2].padStart(2, "0")}`;
  }

  const payload = flightPayload(html);
  const at = payload.indexOf('"rows":[{"id":');
  const rows = at >= 0 ? jsonAt<unknown[]>(payload, payload.indexOf("[", at)) : null;
  // Profile addresses: {"jeremiah-smith":"jeremiah-smith/draft", ...}
  const pathsAt = payload.indexOf('"paths":{"');
  const paths = pathsAt >= 0 ? jsonAt<Record<string, unknown>>(payload, payload.indexOf("{", pathsAt)) : null;
  // Without the map (the page changed), fall back to the board slug: right for all but a few players.
  if (!rows) {
    return { classYear, updated, prospects: [], problems: [...problems, "Couldn't find the board's player data on the page."] };
  }

  const prospects: PFSNProspect[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const rank = num(r.rank);
    const name = str(r.name);
    if (rank == null || !name) continue;
    const slug = str(r.slug);
    // With the paths map, a player missing from it has no profile; without it, guess the board slug.
    const path = paths ? str(paths[slug]) : slug ? `${slug}/draft` : "";
    prospects.push({
      rank,
      name,
      school: str(r.school),
      year: str(r.classYear),
      position: str(r.position).toUpperCase(),
      posRank: num(r.positionRank),
      height: str(r.height),
      weight: str(r.weight).replace(/\s*lbs?\.?$/i, ""),
      pfsnSlug: slug,
      url: /^[a-z0-9][a-z0-9-]*\/draft$/.test(path) ? `https://www.profootballnetwork.com/players/${path}` : "",
    });
  }
  prospects.sort((a, b) => a.rank - b.rank);

  if (prospects.length < 50) problems.push(`Only ${prospects.length} players found on the page.`);
  else if (prospects.some((p, i) => p.rank !== i + 1)) problems.push("The overall ranks skip or repeat numbers.");
  return { classYear, updated, prospects, problems };
}

export async function fetchPFSNBoard(): Promise<PFSNBoard> {
  const res = await fetch(PFSN_BOARD_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      Accept: "text/html",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`Pro Football Network returned ${res.status} for the big board page.`);
  return parsePFSNBoard(await res.text());
}

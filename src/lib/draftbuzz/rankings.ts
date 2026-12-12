// DraftBuzz overall and position ranks from its overall list alone
// (nfldraftbuzz.com/positions/ALL/<page>/<year>), without opening profiles.
//
// The collector (public/draftbuzz-collector.js) stores each list row's "#",
// name, position code and school in the run's manifest. The "#" is DraftBuzz's
// overall rank. Its position rank (the "#3 (DB)" on a profile, and the order of
// its QB, OL, LB... pages) is the player's place among his position group in
// that same order, so it is counted here rather than read from other pages.
// The list's "AVG POS RANK" / "AVG OVR RANK" columns average other boards and
// are not used.

import type { RankedProspect } from "../rankingImport";

export const DRAFTBUZZ_SOURCE = "DraftBuzz";

/** One row of DraftBuzz's overall list, as the collector stores it. */
export interface ListedPlayer {
  url: string;
  code: string;
  name: string;
  rank?: number;
  school?: string;
}

/**
 * DraftBuzz's position groups, keyed by the first part of its position code
 * ("LB/ED" counts as LB, "DE/ED" as DL). Checked against the "Position rank"
 * on 670 DraftBuzz profiles (Dec 2026).
 */
const GROUP: Record<string, string> = {
  QB: "QB", RB: "RB", HB: "RB", FB: "RB", WR: "WR", TE: "TE",
  OT: "OL", OG: "OL", C: "OL", OL: "OL", IOL: "OL", G: "OL", T: "OL",
  DT: "DL", DE: "DL", DL: "DL", NT: "DL", IDL: "DL",
  LB: "LB", ILB: "LB", MLB: "LB", OLB: "LB",
  CB: "DB", S: "DB", DB: "DB", FS: "DB", SS: "DB", SAF: "DB",
  K: "PK", PK: "PK", P: "P", LS: "LS",
};

export function draftBuzzGroup(code: string): string | null {
  return GROUP[code.toUpperCase().split("/")[0].trim()] ?? null;
}

/** The list as ranked prospects, best first, with DraftBuzz's position ranks counted in. */
export function rankedFromList(entries: ListedPlayer[]): { prospects: RankedProspect[]; problems: string[] } {
  const problems: string[] = [];
  const ranked = entries
    .filter((e) => typeof e.rank === "number" && Number.isInteger(e.rank) && e.rank > 0)
    .sort((a, b) => a.rank! - b.rank!);

  if (ranked.length < entries.length) {
    problems.push(`${entries.length - ranked.length} of the ${entries.length} players on DraftBuzz's list had no rank number. Collect the list again with a new rankings code.`);
  }
  // DraftBuzz numbers its list 1, 2, 3… across pages; anything else means pages were missed.
  const outOfStep = ranked.filter((e, i) => e.rank !== i + 1).length;
  if (ranked.length && outOfStep) {
    problems.push(`DraftBuzz's rank numbers skip or repeat (${ranked.length} players, numbered up to ${ranked[ranked.length - 1].rank}), so some list pages may be missing.`);
  }

  const counts = new Map<string, number>();
  const unknown = new Map<string, number>();
  const prospects: RankedProspect[] = ranked.map((e) => {
    const code = e.code.trim();
    let group = code ? draftBuzzGroup(code) : null;
    if (code && !group) {
      unknown.set(code, (unknown.get(code) ?? 0) + 1);
      group = code;
    }
    let posRank: number | null = null;
    if (group) {
      posRank = (counts.get(group) ?? 0) + 1;
      counts.set(group, posRank);
    }
    return {
      rank: e.rank!,
      name: e.name,
      school: e.school ?? "",
      year: "",
      position: code,
      posRank,
      height: "",
      weight: "",
      url: `https://www.nfldraftbuzz.com${e.url}`,
    };
  });

  if (unknown.size) {
    problems.push(
      `Position codes DraftBuzz doesn't usually use: ${[...unknown].map(([c, n]) => `${c} (${n})`).join(", ")}. ` +
      "Those players' position ranks count only among players with the same code.",
    );
  }
  return { prospects, problems };
}

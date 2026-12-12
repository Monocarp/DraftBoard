// CBS Sports prospect rankings (https://www.cbssports.com/nfl/draft/prospect-rankings/):
// one server-rendered table of the current class's top prospects with overall
// rank, name, school, class year, position, position rank, height and weight.
// No Next.js imports here.

export const CBS_RANKINGS_URL = "https://www.cbssports.com/nfl/draft/prospect-rankings/";

export interface CBSProspect {
  rank: number;
  name: string;
  school: string;
  /** Class year as CBS shows it: "Sr", "Jr", "Soph". */
  year: string;
  /** CBS's position label: QB, RB, WR, TE, OT, IOL, OL, EDGE, DE, DL, DT, LB, CB, S, DB... */
  position: string;
  /** Rank among CBS's players with the same position label. */
  posRank: number | null;
  /** "6-4" */
  height: string;
  weight: string;
  cbsId: string;
  url: string;
}

export interface CBSRankings {
  /** The draft class in the page title ("NFL Draft Prospect Rankings 2027"). */
  classYear: number | null;
  prospects: CBSProspect[];
  /** Anything that suggests the page changed shape; the import won't remove old ranks then. */
  problems: string[];
}

const EXPECTED_COLUMNS = ["Rk", "Player", "School", "Year", "Pos", "Pos Rk", "HT", "WT"];

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[‘’]/g, "'");
}

function text(html: string): string {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

export function parseCBSRankings(html: string): CBSRankings {
  const problems: string[] = [];
  const title = html.match(/<title>[^<]*?Prospect Rankings\s+(\d{4})/i);
  const classYear = title ? Number(title[1]) : null;
  if (!classYear) problems.push("Couldn't read the draft class from the page title.");

  // The rankings table is the one whose header has a "Pos Rk" column.
  const headerAt = html.indexOf("Pos Rk");
  const theadStart = headerAt >= 0 ? html.lastIndexOf("<thead", headerAt) : -1;
  const theadEnd = headerAt >= 0 ? html.indexOf("</thead>", headerAt) : -1;
  if (theadStart < 0 || theadEnd < 0) {
    return { classYear, prospects: [], problems: [...problems, "Couldn't find the rankings table on the page."] };
  }
  const columns = [...html.slice(theadStart, theadEnd).matchAll(/<th[^>]*>([\s\S]*?)<\/th>/g)]
    .map((m) => text(m[1].replace(/<svg[\s\S]*?<\/svg>/g, ""))).filter(Boolean);
  if (EXPECTED_COLUMNS.some((c, i) => columns[i] !== c)) {
    problems.push(`The table's columns changed (now: ${columns.join(", ")}).`);
  }
  // Each prospect row is followed by an expandable stats row holding its own
  // nested <table>, so the first </table> isn't the end of the rankings. Rank
  // rows are the ones with a "cell-rank" cell; the stats rows have none.
  const body = html.slice(theadEnd);

  const prospects: CBSProspect[] = [];
  for (const row of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
    if (!row[1].includes("cell-rank")) continue;
    const cells = [...row[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
    if (cells.length < 8) continue;
    const link = cells[1].match(/href="\s*([^"]*\/players\/(\d+)\/[^"]*)"/);
    const rank = parseInt(text(cells[0]), 10);
    const name = text(cells[1]);
    if (!Number.isFinite(rank) || !name) continue;
    const posRank = parseInt(text(cells[5]), 10);
    prospects.push({
      rank,
      name,
      school: text(cells[2]),
      year: text(cells[3]),
      position: text(cells[4]).toUpperCase(),
      posRank: Number.isFinite(posRank) ? posRank : null,
      height: text(cells[6]),
      weight: text(cells[7]),
      cbsId: link?.[2] ?? "",
      url: link ? new URL(link[1].trim(), CBS_RANKINGS_URL).toString() : "",
    });
  }

  if (prospects.length < 50) problems.push(`Only ${prospects.length} players found on the page.`);
  else if (prospects.some((p, i) => p.rank !== i + 1)) problems.push("The overall ranks skip or repeat numbers.");
  return { classYear, prospects, problems };
}

export async function fetchCBSRankings(): Promise<CBSRankings> {
  const res = await fetch(CBS_RANKINGS_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
      Accept: "text/html",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`CBS Sports returned ${res.status} for the rankings page.`);
  return parseCBSRankings(await res.text());
}

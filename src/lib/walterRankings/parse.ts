// Walter Football's ranking pages for one draft class:
//   - the Big Board (nfldraftbigboard2027.php): an overall top 100, each with a
//     previous rank and dated notes ("12/08/26: ...");
//   - the position pages (QBRankings2027.php, DE3-4Rankings2027.php, ...): every
//     prospect WF tracks at that position, with height, weight, projected 40,
//     projected round and dated notes. WF says this order is where they expect
//     players to be drafted, not their own grade.
// A player can sit on several position pages (G and C, DE and 3-4 OLB, DT, NT
// and 3-4 DE). The "*" / "**" after a name marks an underclassman, not another
// class: Arch Manning* is projected for 2027's first round.
// No Next.js imports here.

export interface WFRankedPlayer {
  /** As WF writes it, with "*" marks removed and entities decoded. */
  name: string;
  /** "*" or "**" after the name on WF's pages; "" for none. */
  underclass: "" | "*" | "**";
  /** WF's position as listed on the page ("QB", "G/C", "3-4OLB"). */
  position: string;
  school: string;
  /** Link to WF's scouting report, when the name is linked. */
  reportUrl: string;
  /** Dated notes, newest first, one paragraph per line. */
  notes: string;
}

export interface WFPositionEntry extends WFRankedPlayer {
  rank: number;
  height: string;
  weight: string;
  forty: string;
  projectedRound: string;
}

export interface WFBoardEntry extends WFRankedPlayer {
  rank: number;
  previousRank: number | null;
}

export interface WFPositionPage {
  /** WF's label for the page: "QB", "G", "3-4 OLB", ... */
  label: string;
  url: string;
  /** ISO date from "This page was last updated Dec. 8, 2026", or "". */
  updated: string;
  entries: WFPositionEntry[];
}

export interface WFBigBoard {
  url: string;
  updated: string;
  entries: WFBoardEntry[];
}

const SITE = "https://walterfootball.com";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&ndash;/g, "–").replace(/&mdash;/g, "—")
    .replace(/[‘’]/g, "'");
}

function text(html: string): string {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/** "Dec. 8, 2026" / "December 8, 2026" → "2026-12-08". */
export function parseLongDate(raw: string): string {
  const m = raw.match(/([A-Za-z]+)\.?\s+(\d{1,2}),\s*(\d{4})/);
  if (!m) return "";
  const month = MONTHS[m[1].toLowerCase().slice(0, m[1].toLowerCase().startsWith("sept") ? 4 : 3)];
  if (!month) return "";
  return `${m[3]}-${String(month).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

function splitName(raw: string): { name: string; underclass: "" | "*" | "**" } {
  const t = text(raw);
  const stars = t.match(/(\*+)\s*$/)?.[1] ?? "";
  return { name: t.replace(/\*+\s*$/, "").trim(), underclass: stars === "**" ? "**" : stars === "*" ? "*" : "" };
}

function absolute(href: string): string {
  if (!href) return "";
  return href.startsWith("http") ? href : `${SITE}${href.startsWith("/") ? "" : "/"}${href}`;
}

/** The position pages of one class, from the "2027 NFL Draft Position Rankings:" links on any of them. */
export function listPositionPages(html: string, draftYear: number): { label: string; url: string }[] {
  const start = html.indexOf(`${draftYear} NFL Draft Position Rankings`);
  if (start < 0) return [];
  const seg = html.slice(start, start + 4000);
  const out: { label: string; url: string }[] = [];
  const re = new RegExp(`href="([^"]*Rankings${draftYear}\\.php)"[^>]*>([^<]+)<`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(seg)) !== null) {
    const url = absolute(m[1]);
    if (!out.some((p) => p.url === url)) out.push({ label: text(m[2]), url });
  }
  return out;
}

export function parsePositionPage(html: string, label: string, url: string): WFPositionPage {
  const updated = parseLongDate(text(html).match(/last updated\s+([A-Za-z]+\.?\s+\d{1,2},\s*\d{4})/i)?.[1] ?? "");
  const entries: WFPositionEntry[] = [];
  for (const slot of html.split(/<div class="panel" id="prpSlot_/).slice(1)) {
    const rank = Number(slot.match(/class="pick-number">\s*(\d+)\./)?.[1]);
    const head = slot.match(/<b>\s*(?:<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>|([^<,]+?))\s*,\s*([^,<]+?)\s*,\s*([^<]+?)\s*<br/);
    if (!rank || !head) continue;
    const { name, underclass } = splitName(head[2] ?? head[3] ?? "");
    if (!name) continue;
    const bio = text(slot.slice(slot.indexOf("<b>"), slot.indexOf("</b>", slot.indexOf("<b>") + 3)));
    const body = slot.match(/<div class="panel-body">([\s\S]*?)<\/div>/)?.[1] ?? "";
    entries.push({
      rank,
      name,
      underclass,
      position: text(head[4]),
      school: text(head[5]),
      reportUrl: absolute(head[1] ?? ""),
      height: bio.match(/Height:\s*(\d+-\d+)/)?.[1] ?? "",
      weight: bio.match(/Weight:\s*(\d+)/)?.[1] ?? "",
      forty: bio.match(/Projected 40 Time:\s*(\d+\.\d+)/)?.[1] ?? "",
      projectedRound: (bio.match(/Projected Round \(\d{4}\):\s*([0-9A-Za-z-]+)/)?.[1] ?? "").replace(/\.$/, ""),
      notes: [...body.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => text(m[1])).filter(Boolean).join("\n"),
    });
  }
  return { label, url, updated, entries };
}

export function parseBigBoard(html: string, url: string): WFBigBoard {
  const all = text(html);
  const updated = parseLongDate(all.match(/Updated\s+([A-Za-z]+\.?\s+\d{1,2},\s*\d{4})/)?.[1] ?? "");
  const entries: WFBoardEntry[] = [];
  // Ranks 1-25 sit in <div class="divPlayerRanking">, 26-100 add a style attribute.
  const blocks = html.split(/<div class="divPlayerRanking"[^>]*>/).slice(1);
  for (const block of blocks) {
    const rank = Number(block.match(/<div class="cellDiv">\s*<b>(\d+)\.<\/b>/)?.[1]);
    const head = block.match(/<b>\s*(?:<a href="([^"]*)"[^>]*>([\s\S]*?)<\/a>|([^<,]+?))\s*,\s*([^,<]+?),\s*([^<]+?)\.?\s*<\/b>/);
    if (!rank || !head) continue;
    const { name, underclass } = splitName(head[2] ?? head[3] ?? "");
    if (!name) continue;
    const prev = block.match(/Previously:\s*(\d+)/)?.[1];
    // Notes: "<i>12/08/26:</i> text <br/>" repeated after the rank box.
    const after = block.slice(block.indexOf("</span>") >= 0 ? block.indexOf("</span>") : 0);
    const notes: string[] = [];
    const re = /<i>\s*(\d{1,2}\/\d{1,2}\/\d{2,4}):\s*<\/i>([\s\S]*?)(?=<i>\s*\d{1,2}\/\d{1,2}\/\d{2,4}:|$)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(after)) !== null) {
      const t = text(m[2]);
      if (t) notes.push(`${m[1]}: ${t}`);
    }
    entries.push({
      rank,
      name,
      underclass,
      position: text(head[4]),
      school: text(head[5]).replace(/\.$/, ""),
      reportUrl: absolute(head[1] ?? ""),
      previousRank: prev ? Number(prev) : null,
      notes: notes.join("\n"),
    });
  }
  return { url, updated, entries };
}

class PageMissing extends Error {}

async function getPage(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" }, cache: "no-store" });
  if (res.status === 404) throw new PageMissing("not published");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

export interface WFRankingsFetch {
  board: WFBigBoard | null;
  pages: WFPositionPage[];
  /** Pages that failed to load or held no players: "CB: HTTP 503". */
  problems: string[];
  /** Pages the site links to but hasn't published (404), e.g. FB and P early on. */
  unpublished: string[];
}

/** Fetch and parse the Big Board and every position page of the class. */
export async function fetchWFRankings(draftYear: number): Promise<WFRankingsFetch> {
  const problems: string[] = [];
  const unpublished: string[] = [];
  const boardUrl = `${SITE}/nfldraftbigboard${draftYear}.php`;
  const qbUrl = `${SITE}/QBRankings${draftYear}.php`;

  const [boardHtml, qbHtml] = await Promise.allSettled([getPage(boardUrl), getPage(qbUrl)]);
  let board: WFBigBoard | null = null;
  if (boardHtml.status === "fulfilled") {
    board = parseBigBoard(boardHtml.value, boardUrl);
    if (!board.entries.length) { problems.push("Big Board: no players found on the page"); board = null; }
  } else problems.push(`Big Board: ${boardHtml.reason instanceof Error ? boardHtml.reason.message : boardHtml.reason}`);

  if (qbHtml.status !== "fulfilled") {
    problems.push(`Position pages: ${qbHtml.reason instanceof Error ? qbHtml.reason.message : qbHtml.reason}`);
    return { board, pages: [], problems, unpublished };
  }
  const list = listPositionPages(qbHtml.value, draftYear);
  if (!list.length) problems.push("Position pages: the list of pages wasn't found on the QB page");

  const pages: WFPositionPage[] = [];
  for (let i = 0; i < list.length; i += 4) {
    const chunk = list.slice(i, i + 4);
    const loaded = await Promise.allSettled(chunk.map((p) => (p.url === qbUrl ? Promise.resolve(qbHtml.value) : getPage(p.url))));
    loaded.forEach((r, j) => {
      const p = chunk[j];
      if (r.status === "rejected") {
        if (r.reason instanceof PageMissing) unpublished.push(p.label);
        else problems.push(`${p.label}: ${r.reason instanceof Error ? r.reason.message : r.reason}`);
        return;
      }
      const page = parsePositionPage(r.value, p.label, p.url);
      if (!page.entries.length) problems.push(`${p.label}: no players found on the page`);
      pages.push(page);
    });
  }
  return { board, pages, problems, unpublished };
}

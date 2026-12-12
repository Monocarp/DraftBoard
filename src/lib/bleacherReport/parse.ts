// Bleacher Report: the B/R NFL Scouting Dept.'s big board and its scouting
// reports (replaces Site Data Procurement/BR_Rank_Selenium.py and
// BR_Reports_Selenium.py). No Next.js imports here.
//
// B/R's pages are server-rendered Next.js: the article body arrives as data in
// the page's self.__next_f.push(...) scripts, not as rendered HTML, so it is
// read from there. The big board itself comes one of two ways:
//   - an embedded widget (an <iframe>) whose page holds the whole list as a
//     script array, `var D=[[rank, name, pos, school, class, jersey, ht, wt,
//     grade, scout, report URL, archetype, previous rank, grade history], …]`
//     (the 2027 boards);
//   - a plain list in the article, one "Rank. Pos Name, School (Grade)" line per
//     player with the name linked to his report (the 2026 boards).

import { compact, lastName } from "../boardMatch";
import { siteBoardPositions, type RankedProspect } from "../rankingImport";

const USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET a page as text. A timeout, network error, 429 or 5xx is retried twice; a 404 is not. */
async function getPage(url: string, what: string): Promise<string> {
  const waits = [2_000, 5_000];
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "text/html" },
        cache: "no-store",
        signal: AbortSignal.timeout(30_000),
      });
    } catch (e) {
      if (attempt < waits.length) { await sleep(waits[attempt]); continue; }
      throw new Error(`Couldn't reach ${what} (${e instanceof Error ? e.message : String(e)}).`);
    }
    if (res.ok) return res.text();
    if (res.status === 404) throw new Error(`${what} was not found (404).`);
    if ((res.status === 429 || res.status >= 500) && attempt < waits.length) {
      const after = Number(res.headers.get("retry-after"));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 10_000) : waits[attempt]);
      continue;
    }
    throw new Error(`${what} returned ${res.status}.`);
  }
}

// ─── URLs ──────────────────────────────────────────────────────────────────

/** A bleacherreport.com article URL in canonical form, or null if it isn't one. */
export function articleUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim(), "https://bleacherreport.com"); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !/^(www\.)?bleacherreport\.com$/i.test(u.hostname)) return null;
  if (!/^\/articles\/\d+[\w-]*\/?$/.test(u.pathname)) return null;
  return `https://bleacherreport.com${u.pathname.replace(/\/$/, "")}`;
}

/** An iframe address worth loading for the board: https, a real host name. */
function widgetUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || !/\.[a-z]{2,}$/i.test(u.hostname) || /^(localhost|[\d.]+)$/i.test(u.hostname)) return null;
  return u.toString();
}

// ─── Page data ─────────────────────────────────────────────────────────────

/** The text of the page's Next.js data scripts, joined. */
function flightText(html: string): string {
  const parts: string[] = [];
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { parts.push(JSON.parse(m[1]) as string); } catch { /* not a text chunk */ }
  }
  return parts.join("");
}

/** Parse the JSON array or object that starts at `start`, or undefined. */
function jsonValueAt(text: string, start: number): unknown {
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let j = start; j < text.length; j++) {
    const c = text[j];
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
        try { return JSON.parse(text.slice(start, j + 1)); } catch { return undefined; }
      }
    }
  }
  return undefined;
}

interface BRElement { contentType: string; html: string; url: string }
interface BRSlide { title: string; elements: BRElement[] }

/**
 * Long strings are sent as separate text rows ("29:T953,<p>…", the length in
 * UTF-8 bytes, hex) and the element's html is just "$29": map row id → text.
 */
function textRows(f: string): Map<string, string> {
  const rows = new Map<string, string>();
  for (const m of f.matchAll(/(?:^|\n)([0-9a-f]+):T([0-9a-f]+),/g)) {
    const start = (m.index ?? 0) + m[0].length;
    const bytes = parseInt(m[2], 16);
    let end = start;
    for (let n = 0; end < f.length && n < bytes;) {
      const cp = f.codePointAt(end) ?? 0;
      n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      end += cp >= 0x10000 ? 2 : 1;
    }
    rows.set(m[1], f.slice(start, end));
  }
  return rows;
}

function toElements(raw: unknown, rows: Map<string, string>): BRElement[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((e) => {
    const el = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    const c = (el.content && typeof el.content === "object" ? el.content : {}) as Record<string, unknown>;
    let html = typeof c.html === "string" ? c.html : "";
    if (/^\$[0-9a-f]+$/.test(html)) html = rows.get(html.slice(1)) ?? "";
    // Some paragraphs were saved with their HTML escaped ("&lt;p&gt;1. S&nbsp;&lt;a href=…").
    if (!/<[a-z]/i.test(html) && /&lt;\/?[a-z]/i.test(html)) {
      html = html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, "&");
    }
    return {
      contentType: typeof el.contentType === "string" ? el.contentType : "",
      html,
      url: typeof c.url === "string" ? c.url : "",
    };
  });
}

/** The article body: its slides (a report has five), each a title and a list of elements. */
function articleSlides(html: string): BRSlide[] {
  const f = flightText(html);
  const rows = textRows(f);
  const k = f.indexOf('"slides":[');
  if (k !== -1) {
    const raw = jsonValueAt(f, k + '"slides":'.length);
    if (Array.isArray(raw) && raw.length) {
      return raw.map((s) => {
        const sl = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
        return { title: typeof sl.title === "string" ? sl.title : "", elements: toElements(sl.elements, rows) };
      });
    }
  }
  const out: BRSlide[] = [];
  for (let i = f.indexOf('"elements":['); i !== -1; i = f.indexOf('"elements":[', i + 1)) {
    const els = toElements(jsonValueAt(f, i + '"elements":'.length), rows);
    if (els.length) out.push({ title: "", elements: els });
  }
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", mdash: "—", ndash: "–", hellip: "…",
};

/** Plain text of an element's HTML; <br> becomes a line break. */
export function htmlText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    })
    .replace(/[ \t ]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}

const pageTitle = (html: string) => htmlText(html.match(/<title>([^<]*)<\/title>/i)?.[1] ?? "");
const classYearIn = (text: string) => Number(text.match(/\b(20\d{2})\s+NFL\s+Draft\b|\bNFL\s+Draft\s+(20\d{2})\b/i)?.slice(1).find(Boolean) ?? 0) || null;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
/** "Nov. 30, 2026" or "Sept. 1, 2026" → "2026-11-30"; null if it isn't a date. */
function isoDate(text: string): string | null {
  const m = text.match(/([A-Za-z]{3,})\.?\s+(\d{1,2}),\s*(\d{4})/);
  const month = m ? MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) : -1;
  return m && month >= 0 ? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

/** B/R's "rJr." / "rSr." → "RS Jr." / "RS Sr.", the form other sources use. */
function classYear(text: string): string {
  return text.trim().replace(/^r(?=[A-Z])/, "RS ");
}

/** B/R shows grades to one decimal, truncated (so no prospect shows in a higher tier than his grade). */
function shownGrade(g: number): string {
  return (Math.floor(g * 10 + 1e-6) / 10).toFixed(1);
}

// ─── Big board ─────────────────────────────────────────────────────────────

export interface BRBoard {
  classYear: number | null;
  /** The board's own "updated" date (YYYY-MM-DD), when it gives one. */
  updated: string | null;
  /** In rank order; `url` is the player's B/R scouting report ("" when he has none). */
  prospects: RankedProspect[];
  problems: string[];
}

/** Position ranks within B/R's own labels, by board order. */
function withPositionRanks(list: RankedProspect[]): RankedProspect[] {
  const seen = new Map<string, number>();
  return [...list].sort((a, b) => a.rank - b.rank).map((p) => {
    const key = p.position.toUpperCase();
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return { ...p, posRank: n };
  });
}

/** Rank gaps and repeats mean the list didn't read cleanly. */
function rankProblems(list: RankedProspect[]): string[] {
  const ranks = list.map((p) => p.rank).sort((a, b) => a - b);
  const dupes = ranks.filter((r, i) => i > 0 && r === ranks[i - 1]);
  const missing = ranks.length ? ranks[ranks.length - 1] - new Set(ranks).size : 0;
  return [
    ...(dupes.length ? [`Rank${dupes.length > 1 ? "s" : ""} listed twice: ${[...new Set(dupes)].join(", ")}.`] : []),
    ...(missing > 0 ? [`${missing} rank${missing > 1 ? "s are" : " is"} missing between 1 and ${ranks[ranks.length - 1]}.`] : []),
  ];
}

/** The big board in an embedded widget's page (`var D=[…]`), or null if this page has none. */
export function parseBoardWidget(html: string): BRBoard | null {
  const at = html.search(/\bvar\s+D\s*=\s*\[/);
  if (at === -1) return null;
  const rows = jsonValueAt(html, html.indexOf("[", at));
  if (!Array.isArray(rows)) return { classYear: null, updated: null, prospects: [], problems: ["The board's player list didn't parse."] };

  const problems: string[] = [];
  const only = html.match(/\bvar\s+ONLY\s*=\s*"([^"]+)"/)?.[1];
  if (only) problems.push(`This is B/R's ${only}-only board, not the full board.`);

  const prospects: RankedProspect[] = [];
  let bad = 0;
  for (const r of rows) {
    if (!Array.isArray(r) || typeof r[0] !== "number" || typeof r[1] !== "string" || !r[1].trim() || typeof r[2] !== "string") { bad++; continue; }
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
    const report = typeof r[10] === "string" ? articleUrl(r[10]) : null;
    // "Stand-up pass-rushing outside linebacker (comps: T.J. Watt, Josh Uche)"
    const comp = str(r[11]).match(/\(comps?:\s*([^()]+)\)\s*$/i)?.[1]?.trim();
    prospects.push({
      rank: r[0],
      name: r[1].trim(),
      position: r[2].trim(),
      school: str(r[3]),
      year: classYear(str(r[4])),
      posRank: null,
      height: str(r[6]),
      weight: str(r[7]),
      ...(typeof r[8] === "number" && r[8] > 0 ? { grade: shownGrade(r[8]) } : {}),
      ...(comp ? { comp } : {}),
      url: report ?? "",
    });
  }
  if (bad) problems.push(`${bad} row${bad > 1 ? "s" : ""} of the board didn't read as a player.`);
  problems.push(...rankProblems(prospects));

  const updatedText = html.match(/\bUPDATED\s*=\s*"([^"]*)"/)?.[1] ?? "";
  return { classYear: classYearIn(pageTitle(html)), updated: isoDate(updatedText), prospects: withPositionRanks(prospects), problems };
}

/**
 * The 2026-style list: "12. Edge Name, School (8.1)" lines in one paragraph, names
 * linked to reports. The article also has per-position lists without the
 * position ("1. Name, School (8.6)"); only lines that start with a position
 * count, and the longest such list is the board.
 */
function parseTextList(slides: BRSlide[]): RankedProspect[] {
  let best: RankedProspect[] = [];
  for (const s of slides) {
    for (const e of s.elements) {
      if (e.contentType !== "paragraph" || !/<br\s*\/?>/i.test(e.html)) continue;
      const out: RankedProspect[] = [];
      for (const entry of e.html.split(/<br\s*\/?>/i)) {
        const href = entry.match(/href="([^"]+)"/)?.[1] ?? "";
        const m = htmlText(entry).match(/^(\d+)\.\s*(\S+)\s+(.+),\s*([^,]+?)\s*(?:\((\d+(?:\.\d+)?)\))?$/);
        if (!m || !siteBoardPositions(m[2]).length) continue;
        out.push({
          rank: Number(m[1]),
          position: m[2],
          name: m[3].trim(),
          school: m[4].trim(),
          year: "",
          posRank: null,
          height: "",
          weight: "",
          ...(m[5] ? { grade: m[5] } : {}),
          url: (href && articleUrl(href)) ?? "",
        });
      }
      if (out.length > best.length) best = out;
    }
  }
  return best;
}

/** Read B/R's big board from a big board article. */
export async function fetchBRBoard(rawUrl: string): Promise<BRBoard> {
  const url = articleUrl(rawUrl);
  if (!url) throw new Error("That isn't a bleacherreport.com article link (https://bleacherreport.com/articles/…).");
  const html = await getPage(url, "Bleacher Report's article");
  const slides = articleSlides(html);
  const articleYear = classYearIn(pageTitle(html));
  if (!slides.length) {
    return { classYear: articleYear, updated: null, prospects: [], problems: ["Couldn't read the article's body: B/R's page layout may have changed."] };
  }

  // The 2027 boards: an embedded widget.
  const frames = [...new Set(slides.flatMap((s) => s.elements)
    .filter((e) => e.contentType === "iframe")
    .map((e) => widgetUrl(e.url || (e.html.match(/<iframe[^>]+src="([^"]+)"/i)?.[1] ?? "")))
    .filter((u): u is string => !!u))];
  const frameErrors: string[] = [];
  for (const frame of frames.slice(0, 3)) {
    let page: string;
    try {
      page = await getPage(frame, "The article's big board widget");
    } catch (e) {
      frameErrors.push(e instanceof Error ? e.message : String(e));
      continue;
    }
    const board = parseBoardWidget(page);
    if (board) return { ...board, classYear: board.classYear ?? articleYear };
  }

  // The 2026 boards: a ranked list in the article.
  const list = parseTextList(slides);
  if (list.length) {
    return { classYear: articleYear, updated: null, prospects: withPositionRanks(list), problems: rankProblems(list) };
  }
  return {
    classYear: articleYear,
    updated: null,
    prospects: [],
    problems: [frameErrors[0] ?? "Couldn't find a ranked list in this article: is it B/R's big board?"],
  };
}

// ─── Scouting reports ──────────────────────────────────────────────────────

export interface BRReport {
  /** "NFL Draft 2027 Scouting Report for Texas Edge Colin Simmons" */
  title: string;
  classYear: number | null;
  /** The commentary sections, in the order B/R gives them. */
  sections: { title: string; text: string }[];
  /** "1st Round" when the grade line gives a round (the 2026 reports), else null. */
  round: string | null;
  /** The "PRO COMPARISON:" line (the 2026 reports), else null. The 2027 comps come from the board. */
  comp: string | null;
}

const paragraphs = (s: BRSlide | undefined) =>
  (s?.elements ?? []).filter((e) => e.contentType === "paragraph").map((e) => htmlText(e.html)).filter(Boolean);

/**
 * The scout's bio closes the opening slide: "Dan has covered the Kansas City
 * Chiefs…", "Brandon is the author of the Trench Warfare newsletter…". Usually
 * after a spacer, but not always.
 */
const SCOUT_BIO = /\b(has covered|has been (a )?part of|is the author of|newsletter|co-hosts?|host of|contribut(es|ing|or)|Scouting Department for|Scouting Academy|writes about|podcast|YouTube)\b/i;

/** The grade slide's rank lines are the ranks when the report was written; the board's are current. */
const RANK_LINE = /^(OVERALL|POSITION(AL)?) RANK:/i;

/** `playerName`, when given, keeps a closing paragraph that is about him rather than the scout. */
export function parseBRReport(html: string, playerName?: string): BRReport {
  const slides = articleSlides(html);
  if (!slides.length) throw new Error("Couldn't read the report: B/R's page layout may have changed.");
  const title = slides[0].title || pageTitle(html);

  // Overview: the opening slide up to the spacer, less the scout's bio.
  const overview: string[] = [];
  for (const e of slides[0].elements) {
    if (e.contentType === "spacer") break;
    if (e.contentType !== "paragraph") continue;
    const t = htmlText(e.html);
    if (t) overview.push(t);
  }
  const player = playerName ? lastName(playerName) : "";
  while (overview.length > 1) {
    const last = overview[overview.length - 1];
    if (!SCOUT_BIO.test(last) || (player && compact(last).includes(player))) break;
    overview.pop();
  }

  const find = (re: RegExp) => slides.slice(1).find((s) => re.test(s.title));
  const wins = paragraphs(find(/where he wins|strengths/i));
  const improve = paragraphs(find(/areas of improvement|weaknesses|concerns/i));
  const gradeLines = paragraphs(find(/\bgrade\b/i));
  const measurables = paragraphs(find(/measurables|testing/i)).filter((t) => !/will be added at a later date/i.test(t));

  const line = (label: RegExp) => gradeLines.map((l) => l.match(label)?.[1]?.trim()).find(Boolean) ?? null;
  const gradeLine = line(/^GRADE:\s*(.+)$/i) ?? "";
  const roundMatch = gradeLine.match(/\b([1-7])(?:st|nd|rd|th)[\s-]*Round\b/i);
  const round = roundMatch ? `${roundMatch[1]}${["st", "nd", "rd"][Number(roundMatch[1]) - 1] ?? "th"} Round` : null;
  const comp = line(/^PRO COMPARISON:\s*(.+)$/i);

  const gradeText = gradeLines.filter((l) => !RANK_LINE.test(l));
  const sections: { title: string; text: string }[] = [];
  if (overview.length) sections.push({ title: "Overview", text: overview.join("\n\n") });
  if (wins.length) sections.push({ title: "Positives", text: wins.join("\n\n") });
  if (improve.length) sections.push({ title: "Negatives", text: improve.join("\n\n") });
  if (gradeText.length) sections.push({ title: "Grade and Archetype", text: gradeText.join("\n") });
  // Height and weight alone are already bio data; keep the section once B/R adds testing numbers.
  if (measurables.some((t) => !/^(height|weight):/i.test(t))) {
    sections.push({ title: "Measurables and Testing Data", text: measurables.join("\n") });
  }

  return { title, classYear: classYearIn(title), sections, round, comp: comp && comp !== "N/A" ? comp : null };
}

export async function fetchBRReport(rawUrl: string, playerName?: string): Promise<BRReport> {
  const url = articleUrl(rawUrl);
  if (!url) throw new Error(`Not a bleacherreport.com report link: ${rawUrl}`);
  return parseBRReport(await getPage(url, "The B/R report"), playerName);
}

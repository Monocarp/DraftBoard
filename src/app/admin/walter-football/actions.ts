"use server";

import { createSupabaseServer } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { buildCaches, resolvePlayerId, type ImportCaches } from "../upload/actions";
import { PREVIEW_SECTION, RANKING_SECTIONS } from "@/lib/walterRankings/importStep";

// ─── Types ─────────────────────────────────────────────────────────────────
// NOTE: this module is "use server" — it may only export async functions and
// types. Runtime constants (e.g. the draft-year list) live in the client component.

export interface WFPlayerEntry {
  name: string;
  position: string;
  school: string;
  url: string;
  last_updated: string;
  last_updated_date: string; // ISO "2026-03-15" for easy comparison
  /** From the site's post body: a full report or a one-paragraph "Prospect Preview". Unknown for index-only entries. */
  kind?: "report" | "preview";
  draft_year: number;        // parsed from the report URL — drives cache scoping
}

export interface WFFetchResult {
  players: WFPlayerEntry[];
  debug?: string;
  error?: string;
}

export interface WFImportResult {
  success: boolean;
  imported: number;
  skipped: number;
  unmatched: string[];
  errors: string[];
}

// ─── Step 1: Fetch & parse player list from WF index ──────────────────────

export async function fetchWFPlayerList(
  cutoffDate: string,
  draftYear: number,
): Promise<WFFetchResult> {
  // Auth check
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");

  try {
    const res = await fetch("https://walterfootball.com/scoutingreports.php", {
      headers: { "User-Agent": "Mozilla/5.0" },
      next: { revalidate: 0 },
    });
    console.log("[WF] HTTP status:", res.status);
    if (!res.ok) throw new Error(`HTTP ${res.status} from walterfootball.com`);

    const html = await res.text();
    console.log("[WF] Page length:", html.length);

    // Search the full page; we no longer use a STOP marker since it was matching the page title too early
    const searchHtml = html;

    // HTML structure (verified against the live page):
    //   <b><a href="/scoutingreports2027ccarr.php"> C.J. Carr, QB, Notre Dame</a></b>
    //    - 8/31/2026        <br>
    // NOTE: a NEWLINE sits between </b> and the date. The previous pattern captured
    // the tail with [^<\n]* which cannot cross that newline, so every date parsed as
    // "" and the cutoff filter silently never fired. \s* below is what fixes it.
    const boldRegex =
      /<b>\s*<a[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a><\/b>\s*((?:&#8211;|&ndash;|&mdash;|[-–—])\s*\d{1,2}\/\d{1,2}\/\d{4})?/gi;
    const players: WFPlayerEntry[] = [];
    let match: RegExpExecArray | null;
    let totalMatches = 0;
    let filteredOut = 0;
    let wrongYear = 0;
    const yearTally: Record<string, number> = {};
    const indexEntries = new Map<string, { name: string; position: string; school: string }>();

    while ((match = boldRegex.exec(searchHtml)) !== null) {
      totalMatches++;
      const href = match[1];
      const fullText = match[2].trim();
      // Index page format: "Drew Allar, QB, Penn State" — position here is already
      // an abbreviation, unlike the profile page which spells it out ("Quarterback").
      const parts = fullText.split(",").map((s) => s.trim());
      const name = parts[0] ?? "";
      const position = parts[1] ?? "";
      const school = parts.slice(2).join(",").trim();
      const rawDate = (match[3] ?? "")
        .replace(/&#8211;|&ndash;|&mdash;/g, "")
        .replace(/â€"/g, "")
        .replace(/[–—\-]/g, "")
        .replace(/\s+/g, " ")
        .trim();

      // Only keep real scouting-report URLs, and capture the draft year from the
      // filename. Anchoring to a path segment avoids matching redirect query strings.
      const yearMatch = href.match(/(?:^|\/)scoutingreports(\d{4})[a-z0-9._-]*\.php/i);
      if (!name || !yearMatch) continue;

      const entryYear = parseInt(yearMatch[1], 10);
      yearTally[entryYear] = (yearTally[entryYear] ?? 0) + 1;

      // The index mixes multiple draft classes (2025/2026/2027 all appear together).
      // Only keep the class we're importing — the player cache is scoped to one year.
      if (entryYear !== draftYear) {
        wrongYear++;
        continue;
      }

      const url = href.startsWith("http")
        ? href
        : `https://walterfootball.com${href}`;

      const last_updated_date = parseDateToISO(rawDate);
      indexEntries.set(reportKey(url), { name, position, school });

      // Filter by cutoff
      if (cutoffDate && last_updated_date && last_updated_date < cutoffDate) {
        filteredOut++;
        continue;
      }

      players.push({
        name, position, school, url,
        last_updated: rawDate, last_updated_date,
        draft_year: entryYear,
      });
    }

    const tally = Object.entries(yearTally).sort().map(([y, n]) => `${y}:${n}`).join(" ");
    const fromIndex = players.length;

    // The index is a hand-kept list that lags behind: new reports are published
    // as WordPress posts and reach it weeks later, if ever (Dec 2026: 35 of the
    // 2027 reports on the index, 50 published since Oct 1). The site's public
    // WordPress API lists the posts themselves, with their last-edit dates.
    let apiNote: string;
    try {
      const posts = await fetchWPReports(draftYear, cutoffDate);
      const byUrl = new Map(players.map((p) => [reportKey(p.url), p]));
      let added = 0, redated = 0;
      for (const post of posts) {
        const known = byUrl.get(reportKey(post.url));
        if (known) {
          known.kind = post.kind;
          if (!known.position) known.position = post.position;
          if (!known.school) known.school = post.school;
          if (post.modified > known.last_updated_date) {
            known.last_updated_date = post.modified;
            known.last_updated = isoToDisplay(post.modified);
            redated++;
          }
          continue;
        }
        // An index entry dated before the cutoff can still have been edited since.
        const indexed = indexEntries.get(reportKey(post.url));
        const entry: WFPlayerEntry = {
          name: indexed?.name ?? post.name,
          position: indexed?.position || post.position,
          school: indexed?.school || post.school,
          kind: post.kind,
          url: post.url,
          last_updated: isoToDisplay(post.modified),
          last_updated_date: post.modified,
          draft_year: draftYear,
        };
        players.push(entry);
        byUrl.set(reportKey(post.url), entry);
        added++;
      }
      players.sort((a, b) => b.last_updated_date.localeCompare(a.last_updated_date));
      apiNote = `${posts.length} ${draftYear} reports ${cutoffDate ? "edited since the cutoff " : ""}on the site · ${added} not on the index${redated ? ` · ${redated} newer than the index says` : ""}`;
    } catch (e) {
      apiNote = `site report list unavailable (${e instanceof Error ? e.message : String(e)}), index only`;
    }

    console.log(`[WF] matches=${totalMatches} byYear=[${tally}] wrongYear=${wrongYear} beforeCutoff=${filteredOut} index=${fromIndex} kept=${players.length}`);

    const debug = `HTTP OK · ${totalMatches} reports on index · by year [${tally}] · ${wrongYear} other classes skipped · ${filteredOut} before cutoff · ${fromIndex} from the index · ${apiNote} · ${players.length} kept for ${draftYear}`;
    return { players, debug };
  } catch (err) {
    console.error("[WF] fetchWFPlayerList error:", err);
    return { players: [], error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ─── Step 2: Scrape profiles + upsert into Supabase ───────────────────────

export async function importWFProfiles(
  players: WFPlayerEntry[],
): Promise<WFImportResult> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");

  const SOURCE = "Walter Football";

  // The player cache is scoped to a single draft_year. The WF index mixes classes,
  // so build one cache per year present in the batch and match each report against
  // its own class — a 2027 report can never resolve against a 2026-only cache.
  const cachesByYear = new Map<number, ImportCaches>();
  async function cacheFor(year: number): Promise<ImportCaches> {
    let c = cachesByYear.get(year);
    if (!c) {
      c = await buildCaches(supabase, year);
      cachesByYear.set(year, c);
    }
    return c;
  }

  const result: WFImportResult = {
    success: true,
    imported: 0,
    skipped: 0,
    unmatched: [],
    errors: [],
  };

  for (const player of players) {
    try {
      // Fetch individual profile page
      const res = await fetch(player.url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        next: { revalidate: 0 },
      });
      if (!res.ok) {
        result.errors.push(`${player.name}: HTTP ${res.status}`);
        result.skipped++;
        continue;
      }

      const html = await res.text();

      // Parse name/position/school from card-bio-data <ul>
      const bioMatch = html.match(/<ul[^>]*class="card-bio-data"[^>]*>([\s\S]*?)<\/ul>/i);
      let parsedName = player.name;
      let position = "";
      let school = "";

      if (bioMatch) {
        const liMatches = [...bioMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)];
        if (liMatches[0]) parsedName = stripTags(liMatches[0][1]).replace(BIO_SIZE, "").trim() || player.name;
        if (liMatches[1]) position = stripTags(liMatches[1][1]).trim();
        if (liMatches[2]) school = stripTags(liMatches[2][1]).trim();
      }

      // Resolve player in DB, scoped to this report's own draft class.
      // Position: the index gives an abbreviation ("QB") but the profile page spells
      // it out ("Quarterback"). normalizePosition() only knows abbreviation aliases,
      // so a full word scores 0 in extrasScore() and silently disables the position
      // signal that fuzzy matching requires. Prefer the index value, map the word as
      // a fallback.
      // Scheme codes ("3-4DE", "3-4 Outside Linebacker") go through the word map too.
      const resolvedPos =
        normalizeWFPositionWord(player.position) || player.position?.trim() ||
        normalizeWFPositionWord(position) || undefined;

      const caches = await cacheFor(player.draft_year);
      const playerId = await resolvePlayerId(supabase, caches, parsedName, {
        position: resolvedPos,
        college: school || player.school || undefined,
        source: SOURCE,
      });

      if (!playerId) {
        result.unmatched.push(player.name);
        result.skipped++;
        continue;
      }

      // Parse scouting sections
      const strengths = parseDivSection(html, "SR-Strengths replace-break", "li");
      const weaknesses = parseDivSection(html, "SR-Weaknesses replace-break", "li");
      const summary = parseDivSection(html, "SR-Prospect-Sum replace-break", "p");
      const playerComp = parseDivSection(html, "SR-Prospect-Comp replace-break", "p");

      // ── Upsert player_comps ────────────────────────────────────────────
      // The comp paragraph reads "Joe Flacco. In terms of skill set, Allar reminds
      // me of Flacco." — the whole sentence was previously stored as the comp, so
      // every comp rendered as a paragraph. Reports with no real comparison instead
      // carry promo filler ("Check out my latest Mock Draft"), which must be dropped
      // rather than stored. extractCompName() returns null for those.
      const compName = extractCompName(playerComp);

      if (compName) {
        await supabase
          .from("players")
          .update({ walter_profile: { player_comp: compName, player_comp_text: playerComp } })
          .eq("id", playerId);

        const { data: existing } = await supabase
          .from("player_comps")
          .select("id")
          .eq("player_id", playerId)
          .eq("source", SOURCE)
          .maybeSingle();

        if (existing) {
          await supabase.from("player_comps").update({ comp: compName }).eq("id", existing.id);
        } else {
          await supabase.from("player_comps").insert({ player_id: playerId, source: SOURCE, comp: compName });
        }
      } else if (playerComp) {
        // No real comparison in this report. Earlier runs stored the raw paragraph
        // (often promo filler) as the comp, so clear that stale row rather than
        // leaving it behind — skipping the write alone would preserve the garbage.
        // An empty comp section (every "Prospect Preview") says nothing, so a comp
        // from an earlier report is left alone.
        await supabase.from("player_comps").delete().eq("player_id", playerId).eq("source", SOURCE);
        await supabase.from("players").update({ walter_profile: {} }).eq("id", playerId);
      }

      // ── Upsert commentary ─────────────────────────────────────────────
      const sections: { title: string; text: string }[] = [];
      // A "Prospect Preview" is one paragraph, not a report: say so on the profile.
      if (summary)     sections.push({ title: reportKind(html) === "preview" ? PREVIEW_SECTION : "Overview", text: summary });
      if (strengths)   sections.push({ title: "Strengths",    text: strengths });
      if (weaknesses)  sections.push({ title: "Weaknesses",   text: weaknesses });
      // Keep the full comp sentence as prose, but only when it was a real comparison.
      if (compName)    sections.push({ title: "Player Comp",  text: playerComp });

      if (sections.length > 0) {
        // The rankings import's "Big Board" / "Position Rankings" sections share
        // this row: keep them. Its position-page note is the newer copy of a
        // preview's paragraph, so a preview adds nothing once that is in.
        const { data: prior } = await supabase.from("commentary").select("sections").eq("player_id", playerId).eq("source", SOURCE);
        const kept = (prior ?? []).flatMap((r) => (r.sections ?? []) as { title: string; text: string }[])
          .filter((s) => (RANKING_SECTIONS as readonly string[]).includes(s.title));
        const mine = kept.some((s) => s.title === "Position Rankings")
          ? sections.filter((s) => s.title !== PREVIEW_SECTION)
          : sections;
        await supabase.from("commentary").delete().eq("player_id", playerId).eq("source", SOURCE);
        if (mine.length + kept.length > 0) {
          await supabase.from("commentary").insert({ player_id: playerId, source: SOURCE, sections: [...mine, ...kept] });
        }
      }

      result.imported++;
    } catch (err) {
      result.errors.push(`${player.name}: ${err instanceof Error ? err.message : "Unknown error"}`);
      result.skipped++;
    }
  }

  // Every other importer revalidates after mutating; this one never did.
  if (result.imported > 0) {
    for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) {
      revalidatePath(path);
    }
  }

  return result;
}

// ─── Step 1b: Preview a single scouting report ────────────────────────────

export interface WFProfilePreview {
  name: string;
  position: string;
  school: string;
  summary: string;
  strengths: string;
  weaknesses: string;
  playerComp: string;
  error?: string;
}

export async function previewWFProfile(url: string): Promise<WFProfilePreview> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0" },
      next: { revalidate: 0 },
    });
    if (!res.ok) return { name: "", position: "", school: "", summary: "", strengths: "", weaknesses: "", playerComp: "", error: `HTTP ${res.status}` };

    const html = await res.text();

    const bioMatch = html.match(/<ul[^>]*class="card-bio-data"[^>]*>([\s\S]*?)<\/ul>/i);
    let name = "", position = "", school = "";
    if (bioMatch) {
      const liMatches = [...bioMatch[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)];
      if (liMatches[0]) name = stripTags(liMatches[0][1]).replace(BIO_SIZE, "").trim();
      if (liMatches[1]) position = stripTags(liMatches[1][1]).trim();
      if (liMatches[2]) school = stripTags(liMatches[2][1]).trim();
    }

    return {
      name,
      position,
      school,
      strengths:  parseDivSection(html, "SR-Strengths replace-break", "li"),
      weaknesses: parseDivSection(html, "SR-Weaknesses replace-break", "li"),
      summary:    parseDivSection(html, "SR-Prospect-Sum replace-break", "p"),
      playerComp: parseDivSection(html, "SR-Prospect-Comp replace-break", "p"),
    };
  } catch (err) {
    return { name: "", position: "", school: "", summary: "", strengths: "", weaknesses: "", playerComp: "", error: err instanceof Error ? err.message : "Unknown error" };
  }
}

// ─── Helpers ───────────────────────────────────────────────────────────────

/** A report URL reduced to its page name, so index and API links compare equal. */
function reportKey(url: string): string {
  return (url.split(/[?#]/)[0].split("/").pop() ?? "").toLowerCase();
}

/** "2026-11-24" → "11/24/2026", the index's own date style. */
function isoToDisplay(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${parseInt(m, 10)}/${parseInt(d, 10)}/${y}`;
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">",
  rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "\u2013", mdash: "\u2014", hellip: "\u2026",
};

/** Decode HTML entities once (&amp; last, so "&amp;#8217;" stays literal). */
function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(parseInt(n, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
    .replace(/&amp;/g, "&")
    .replace(/[\u2018\u2019]/g, "'");
}

interface WPReport { name: string; url: string; modified: string; position: string; school: string; kind?: "report" | "preview" }

/**
 * Every "<year> NFL Scouting Report: Name" post edited on or after the cutoff,
 * from the site's public WordPress API (advertised in its pages' <head>).
 * A second request fetches just those posts' bodies for position, school and
 * whether each is a full report or a short "Prospect Preview". The search
 * also returns mock drafts of 30-100 KB each, so bodies aren't asked for there.
 */
async function fetchWPReports(draftYear: number, cutoffDate: string): Promise<WPReport[]> {
  const found: (WPReport & { id: number })[] = [];
  const title = new RegExp(`^\\s*${draftYear} NFL Scouting Report:\\s*(.+)$`, "i");
  const link = new RegExp(`/scoutingreports${draftYear}[a-z0-9._-]*\\.php`, "i");
  for (let page = 1; page <= 10; page++) {
    const params = new URLSearchParams({
      search: `${draftYear} NFL Scouting Report`,
      per_page: "100",
      page: String(page),
      _fields: "id,link,title,modified",
    });
    if (cutoffDate) params.set("modified_after", `${cutoffDate}T00:00:00`);
    const posts = await wpGet<{ id: number; link: string; title: { rendered: string }; modified: string }[]>(params);
    for (const p of posts.body) {
      const m = decodeEntities(p.title?.rendered ?? "").match(title);
      if (m && link.test(p.link)) found.push({ id: p.id, name: m[1].trim(), url: p.link, modified: p.modified.slice(0, 10), position: "", school: "" });
    }
    if (page >= posts.totalPages) break;
  }

  // Details are a nicety: without them the import still reads each page itself.
  try {
    for (let i = 0; i < found.length; i += 50) {
      const batch = found.slice(i, i + 50);
      const params = new URLSearchParams({ include: batch.map((p) => p.id).join(","), per_page: "50", _fields: "id,content" });
      const { body } = await wpGet<{ id: number; content: { rendered: string } }[]>(params);
      const byId = new Map(body.map((p) => [p.id, p.content?.rendered ?? ""]));
      for (const p of batch) {
        const html = byId.get(p.id);
        if (!html) continue;
        const bio = parseBio(html);
        p.position = normalizeWFPositionWord(bio.position) ?? bio.position;
        p.school = bio.school;
        p.kind = reportKind(html);
      }
    }
  } catch { /* leave position, school and kind blank */ }
  return found.map((r) => ({ name: r.name, url: r.url, modified: r.modified, position: r.position, school: r.school, kind: r.kind }));
}

async function wpGet<T>(params: URLSearchParams): Promise<{ body: T; totalPages: number }> {
  const res = await fetch(`https://walterfootball.com/wp-json/wp/v2/posts?${params}`, {
    headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" },
    next: { revalidate: 0 },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { body: (await res.json()) as T, totalPages: Number(res.headers.get("x-wp-totalpages") ?? 1) };
}

/** Name, position (spelled out) and school from a report's bio card. */
function parseBio(html: string): { name: string; position: string; school: string } {
  const bio = html.match(/<ul[^>]*class="card-bio-data"[^>]*>([\s\S]*?)<\/ul>/i);
  if (!bio) return { name: "", position: "", school: "" };
  const li = [...bio[1].matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => stripTags(m[1]).trim());
  return { name: (li[0] ?? "").replace(BIO_SIZE, "").trim(), position: li[1] ?? "", school: li[2] ?? "" };
}

/** "Romanas Frederique Jr. Prospect Preview" vs "Austin Simmons Scouting Report". */
function reportKind(html: string): "report" | "preview" {
  const heading = stripTags(extractDivInner(html, "SR-Title")).toLowerCase();
  return heading.includes("prospect preview") ? "preview" : "report";
}

/** Convert "BERNHARD RAIMANN" → "Bernhard Raimann" (title-case ALL-CAPS, preserve Roman numerals) */
/** The ", 6-0/185" after a bio card's name, or the blank ", /" some reports leave. */
const BIO_SIZE = /,\s*(?:\d+[-']\d+)?\s*\/\s*\d*.*$/;

function normalizeCompName(name: string): string {
  const roman = new Set(["II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"]);
  return name.split(/\s+/).map(word => {
    const core = word.replace(/\.$/, "").toUpperCase();
    if (roman.has(core)) return core;
    if (core === "JR" || core === "SR") return core.charAt(0) + core.charAt(1).toLowerCase() + ".";
    if (word.includes(".")) return word; // initials: "T.J.", "D.J."
    if (word === word.toUpperCase() && word.length > 2) { // "DK", "AJ" stay as written
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    }
    return word;
  }).join(" ");
}

/**
 * Strip HTML tags and decode entities, so names and scouting text come out as
 * plain text ("Ja'Bril", "Texas A&M") rather than "Ja&#x2019;Bril".
 */
function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

/**
 * Return the full inner HTML of the first <div> carrying `className`, counting
 * nesting depth so the correct closing tag is found.
 *
 * The previous implementation used a non-greedy `([\s\S]*?)</div>` which stopped
 * at the FIRST closing tag. SR-Prospect-Sum contains ~17 nested ad divs, so that
 * truncated the scouting summary to its first paragraph — measured at 783 of
 * 2,993 characters (74% of the report silently discarded).
 */
function extractDivInner(html: string, className: string): string {
  const escaped = className.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const open = new RegExp(`<div[^>]*class="[^"]*${escaped}[^"]*"[^>]*>`, "i").exec(html);
  if (!open) return "";

  const start = open.index + open[0].length;
  const tagRe = /<(\/?)div\b[^>]*>/gi;
  tagRe.lastIndex = start;

  let depth = 1;
  let t: RegExpExecArray | null;
  while ((t = tagRe.exec(html)) !== null) {
    depth += t[1] ? -1 : 1;
    if (depth === 0) return html.slice(start, t.index);
  }
  return html.slice(start); // unbalanced markup — take the remainder
}

/** Remove complete nested <div> blocks (ad slots) innermost-first. */
function stripNestedDivs(html: string): string {
  let prev: string;
  let out = html;
  do {
    prev = out;
    out = out.replace(/<div\b[^>]*>(?:(?!<div\b)[\s\S])*?<\/div>/gi, " ");
  } while (out !== prev);
  return out;
}

/** Self-promotional trailers WF appends to summaries — not scouting content. */
const WF_PROMO = /(check\s+(out\s+)?my\s+latest|mock\s+draft\s+to\s+see|click\s+here|follow\s+me\s+on|@walterfootball)/i;

/**
 * Parse all <li> or <p> text inside a div with a given class, joined by newline.
 * Nested ad divs are removed first so their markup can't leak into the output.
 */
function parseDivSection(
  html: string,
  className: string,
  childTag: "li" | "p",
): string {
  const inner = stripNestedDivs(extractDivInner(html, className));
  if (!inner) return "";

  const tagRe = new RegExp(`<${childTag}[^>]*>([\\s\\S]*?)<\\/${childTag}>`, "gi");
  const texts: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(inner)) !== null) {
    const text = stripTags(m[1]).trim();
    if (text && !WF_PROMO.test(text)) texts.push(text);
  }
  // "Prospect Preview" posts put their one paragraph straight in the div, with
  // no <p> around it ("<i>8/10/26:</i> Frederique has one tackle..."), so the
  // loop above finds nothing. Take the div's own text then.
  if (!texts.length) {
    const text = stripTags(inner.replace(/<!--[\s\S]*?-->/g, " ")).trim();
    if (text && !WF_PROMO.test(text)) texts.push(text);
  }
  return texts.join("\n");
}

/**
 * Pull the NFL comparison name off the front of a comp paragraph.
 *
 *   "Joe Flacco. In terms of skill set…"  → "Joe Flacco"
 *   "T.J. Hockenson. Both are athletic…"  → "T.J. Hockenson"
 *   "Entering the 2026 season, Johnson…"  → null  (promo filler, no real comp)
 *
 * Returning null is meaningful: the caller skips writing player_comps entirely
 * rather than storing a paragraph where a name belongs.
 */
function extractCompName(raw: string): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;

  // "Michael Penix, Jr. In terms of..." — a comma may sit before the suffix.
  const m = text.match(
    /^((?:[A-Z]\.){1,3}\s*[A-Z][a-zA-Z'’-]+|[A-Z][a-zA-Z'’-]+(?:\s+[A-Z][a-zA-Z'’-]+){1,2})(?:,?\s+(Jr|Sr|II|III|IV)\b\.?)?\s*\./,
  );
  if (!m) return null;

  const base = m[1].replace(/\s+/g, " ").trim();
  if (base.length < 4 || base.length > 40) return null;
  const suffix = m[2] ? ` ${m[2]}${m[2] === "Jr" || m[2] === "Sr" ? "." : ""}` : "";
  return normalizeCompName(base + suffix);
}

/**
 * Profile pages spell positions out in full ("Quarterback"); normalizePosition()
 * in lib/types.ts only knows abbreviation→abbreviation aliases, so a full word
 * falls through unchanged and can never equal the stored "QB". Used only as a
 * fallback — the index page already supplies the abbreviation.
 */
const WF_POSITION_WORDS: Record<string, string> = {
  quarterback: "QB",
  "running back": "RB", halfback: "RB", fullback: "RB", "tail back": "RB",
  "wide receiver": "WR", receiver: "WR",
  "tight end": "TE",
  "offensive tackle": "OT", tackle: "OT", "offensive lineman": "OT",
  "offensive guard": "OG", guard: "OG",
  center: "C",
  "defensive end": "ED", "edge rusher": "ED", edge: "ED", "outside linebacker": "ED",
  "defensive tackle": "DT", "defensive lineman": "DT", "nose tackle": "DT",
  linebacker: "LB", "inside linebacker": "LB", "middle linebacker": "LB",
  cornerback: "CB", "defensive back": "CB",
  safety: "SAF", "free safety": "SAF", "strong safety": "SAF",
  kicker: "K", "place kicker": "K", punter: "P",
  // Scheme-specific: a 3-4 end lines up inside; a 3-4 outside linebacker rushes.
  "3-4 defensive end": "DT", "3-4de": "DT", "3-4 outside linebacker": "ED", "3-4olb": "ED",
  "4-3 defensive end": "ED", "4-3de": "ED", "4-3 outside linebacker": "LB", "4-3olb": "LB",
};

function normalizeWFPositionWord(word: string): string | undefined {
  const key = (word ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return WF_POSITION_WORDS[key];
}

/**
 * Parse date strings into ISO "YYYY-MM-DD".
 * Handles "M/D/YYYY" (e.g. "2/18/2026") and "Month D, YYYY" (e.g. "March 15, 2026").
 * Returns "" on failure.
 */
function parseDateToISO(raw: string): string {
  if (!raw) return "";
  // M/D/YYYY or MM/DD/YYYY
  const slashMatch = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashMatch) {
    const [, m, d, y] = slashMatch;
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  // Try generic Date parse as fallback
  try {
    const dt = new Date(raw);
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  } catch { /* ignore */ }
  return "";
}

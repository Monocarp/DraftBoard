// Birth dates from Wikidata (the open database behind Wikipedia, CC0) for a
// draft class. Looks players up by name among Wikidata's American football
// players, keeps day-exact birth dates in a plausible range, and uses the
// player's school to choose between people with the same name. It only fills
// players with no birth date: where the site already has one that differs, the
// player is listed for review and nothing is written. No Next.js imports here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ageOn, ageReferenceDate, formatBirthDate, parseBirthDate } from "../age";

const ENDPOINT = "https://query.wikidata.org/sparql";
// Wikimedia asks automated clients to identify themselves.
const USER_AGENT = "BirthDateLookup/1.0 (Wikidata birth dates for a draft board)";
const AMERICAN_FOOTBALL_PLAYER = "Q19204627";
const NAMES_PER_QUERY = 120;
/** The bio_sources key and priority (below DraftBuzz's 1, so DraftBuzz wins if it later has a date). */
export const WIKIDATA_SOURCE = "wikidata";
export const WIKIDATA_PRIORITY = 0.5;

export interface WikidataPerson {
  qid: string;
  label: string;
  /** YYYY-MM-DD */
  dob: string;
  teams: string[];
}

export type BirthDateStatus = "new" | "same" | "differs";

export interface BirthDateMatch {
  playerId: string;
  name: string;
  position: string | null;
  college: string | null;
  /** MM/DD/YYYY, as players.dob stores it. */
  dob: string;
  age: number;
  qid: string;
  wikidataLabel: string;
  status: BirthDateStatus;
  /** The site's birth date now, and which source gave it (for "same" / "differs"). */
  siteDob: string | null;
  siteSource: string | null;
}

export interface BirthDatePreview {
  draftYear: number;
  players: number;
  withBirthDate: number;
  found: BirthDateMatch[];
  ambiguous: { name: string; reason: string }[];
  notFound: number;
  errors: string[];
}

interface ClassPlayer {
  id: string;
  name: string;
  position: string | null;
  college: string | null;
  dob: string | null;
  bio_sources: Record<string, Record<string, unknown>> | null;
}

type FetchFn = typeof fetch;

// ─── Names ──────────────────────────────────────────────────────────────────

const SUFFIX = /,?\s+(Jr\.?|Sr\.?|II|III|IV|V)$/i;

/** Ways a name may be written on Wikidata: "A.J. Holmes Jr." → "A. J. Holmes Jr.", "AJ Holmes", ... */
export function nameVariants(name: string): string[] {
  const base = name.replace(/\s+/g, " ").trim();
  const suffixMatch = SUFFIX.exec(base);
  const core = base.replace(SUFFIX, "").trim();
  const cores = new Set([core, core.replace(/\./g, "").replace(/\s+/g, " ").trim()]);
  // Leading initials: "A.J." / "AJ" / "A. J."
  const initials = /^([A-Z])\.?\s?([A-Z])\.?(\s.+)$/.exec(core);
  if (initials) {
    const [, a, b, rest] = initials;
    for (const c of [`${a}. ${b}.${rest}`, `${a}.${b}.${rest}`, `${a}${b}${rest}`]) cores.add(c);
  }
  const out = new Set<string>([base]);
  for (const c of cores) {
    out.add(c);
    if (suffixMatch) {
      const s = suffixMatch[1].replace(/\.$/, "");
      if (/^(jr|sr)$/i.test(s)) {
        out.add(`${c} ${s}.`);
        out.add(`${c} ${s}`);
        out.add(`${c}, ${s}.`);
      } else {
        out.add(`${c} ${s}`);
      }
    }
  }
  return [...out].filter(Boolean);
}

const schoolKey = (s: string) =>
  s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/\b(university|college|of|the|at)\b/g, " ").replace(/[^a-z0-9& ]/g, " ").replace(/\s+/g, " ").trim();

// ─── Wikidata ───────────────────────────────────────────────────────────────

const sparqlString = (s: string, lang: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"@${lang}`;

function buildQuery(names: string[], minYear: number, maxYear: number): string {
  // People's names are often stored as "mul" (all languages) labels rather than English ones.
  return `SELECT ?name ?item ?itemLabel ?dob ?prec (GROUP_CONCAT(DISTINCT ?teamLabel; separator="|") AS ?teams) WHERE {
  VALUES ?name { ${names.flatMap((n) => [sparqlString(n, "en"), sparqlString(n, "mul")]).join(" ")} }
  { ?item rdfs:label ?name } UNION { ?item skos:altLabel ?name }
  ?item wdt:P106 wd:${AMERICAN_FOOTBALL_PLAYER} .
  ?item p:P569 ?st .
  ?st psv:P569 [ wikibase:timeValue ?dob ; wikibase:timePrecision ?prec ] .
  FILTER NOT EXISTS { ?st wikibase:rank wikibase:DeprecatedRank }
  FILTER(YEAR(?dob) >= ${minYear} && YEAR(?dob) <= ${maxYear})
  OPTIONAL { ?item wdt:P54 ?team . ?team rdfs:label ?teamLabel . FILTER(LANG(?teamLabel) = "en") }
  OPTIONAL { ?item rdfs:label ?itemLabel . FILTER(LANG(?itemLabel) = "en" || LANG(?itemLabel) = "mul") }
} GROUP BY ?name ?item ?itemLabel ?dob ?prec`;
}

async function runQuery(query: string, fetchFn: FetchFn): Promise<Array<Record<string, { value: string }>>> {
  for (let attempt = 0; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45_000);
    try {
      const res = await fetchFn(ENDPOINT, {
        method: "POST",
        headers: {
          "Accept": "application/sparql-results+json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": USER_AGENT,
        },
        body: new URLSearchParams({ query }).toString(),
        signal: controller.signal,
      });
      if (res.ok) {
        const json = await res.json() as { results?: { bindings?: Array<Record<string, { value: string }>> } };
        return json.results?.bindings ?? [];
      }
      if (attempt >= 2 || !(res.status === 429 || res.status >= 500)) throw new Error(`Wikidata answered ${res.status}`);
      const wait = Math.min(10, Number(res.headers.get("retry-after")) || 3 * (attempt + 1));
      await new Promise((r) => setTimeout(r, wait * 1000));
    } catch (e) {
      if (attempt >= 2 || (e instanceof Error && e.message.startsWith("Wikidata answered"))) throw e;
      await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Wikidata people for each name (exactly as given), with day-exact birth dates in the year range. */
export async function lookupBirthDates(
  names: string[],
  opts: { minYear: number; maxYear: number; fetchFn?: FetchFn },
): Promise<{ byName: Map<string, WikidataPerson[]>; errors: string[] }> {
  const fetchFn = opts.fetchFn ?? fetch;
  const unique = [...new Set(names)];
  const byName = new Map<string, WikidataPerson[]>();
  const errors: string[] = [];
  for (let i = 0; i < unique.length; i += NAMES_PER_QUERY) {
    const batch = unique.slice(i, i + NAMES_PER_QUERY);
    let rows: Array<Record<string, { value: string }>>;
    try {
      rows = await runQuery(buildQuery(batch, opts.minYear, opts.maxYear), fetchFn);
    } catch (e) {
      errors.push(`Names ${i + 1}–${i + batch.length}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }
    for (const r of rows) {
      if (Number(r.prec?.value) !== 11) continue; // year- or month-only dates
      const name = r.name.value;
      const person: WikidataPerson = {
        qid: r.item.value.replace(/^.*\//, ""),
        label: r.itemLabel?.value ?? name,
        dob: r.dob.value.slice(0, 10),
        teams: r.teams?.value ? r.teams.value.split("|") : [],
      };
      const list = byName.get(name) ?? [];
      list.push(person);
      byName.set(name, list);
    }
  }
  return { byName, errors };
}

// ─── Matching ───────────────────────────────────────────────────────────────

/** Which source the site's birth date came from: the bio source holding the same date, if any. */
function siteSourceOf(p: ClassPlayer): string | null {
  const site = parseBirthDate(p.dob);
  if (!site) return null;
  for (const [src, vals] of Object.entries(p.bio_sources ?? {})) {
    const d = parseBirthDate(typeof vals?.dob === "string" ? vals.dob : null);
    if (d && d.getTime() === site.getTime()) return src;
  }
  return "entered by hand or an older import";
}

export function matchBirthDates(
  players: ClassPlayer[],
  byName: Map<string, WikidataPerson[]>,
  draftYear: number,
  today: Date = new Date(),
): Pick<BirthDatePreview, "found" | "ambiguous" | "notFound"> {
  const ref = ageReferenceDate(draftYear, today);
  const picks = new Map<string, { player: ClassPlayer; person: WikidataPerson }>();
  const ambiguous: { name: string; reason: string }[] = [];
  let notFound = 0;

  for (const p of players) {
    // Everyone found under any of the player's name variants, one entry per Wikidata item.
    const items = new Map<string, WikidataPerson[]>();
    for (const v of nameVariants(p.name)) {
      for (const person of byName.get(v) ?? []) {
        const list = items.get(person.qid) ?? [];
        if (!list.some((x) => x.dob === person.dob)) list.push(person);
        items.set(person.qid, list);
      }
    }
    if (!items.size) { notFound++; continue; }

    let candidates = [...items.values()];
    if (candidates.length > 1 && p.college) {
      const school = schoolKey(p.college);
      const atSchool = candidates.filter((c) => c[0].teams.some((t) => school && schoolKey(t).includes(school)));
      if (atSchool.length) candidates = atSchool;
    }
    if (candidates.length > 1) {
      ambiguous.push({ name: p.name, reason: `${candidates.length} American football players with this name on Wikidata` });
      continue;
    }
    const versions = candidates[0];
    if (versions.length > 1) {
      ambiguous.push({ name: p.name, reason: `Wikidata lists more than one birth date (${versions.map((v) => v.dob).join(", ")})` });
      continue;
    }
    picks.set(p.id, { player: p, person: versions[0] });
  }

  // One Wikidata person matched to two players of the class (same name): skip both.
  const byQid = new Map<string, string[]>();
  for (const [id, { person }] of picks) byQid.set(person.qid, [...(byQid.get(person.qid) ?? []), id]);
  for (const ids of byQid.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      ambiguous.push({ name: picks.get(id)!.player.name, reason: "more than one player on your board has this name" });
      picks.delete(id);
    }
  }

  const found: BirthDateMatch[] = [];
  for (const { player, person } of picks.values()) {
    const birth = parseBirthDate(person.dob);
    if (!birth) continue;
    const site = parseBirthDate(player.dob);
    const status: BirthDateStatus = !site ? "new" : site.getTime() === birth.getTime() ? "same" : "differs";
    found.push({
      playerId: player.id,
      name: player.name,
      position: player.position,
      college: player.college,
      dob: formatBirthDate(birth),
      age: ageOn(birth, ref),
      qid: person.qid,
      wikidataLabel: person.label,
      status,
      siteDob: site ? formatBirthDate(site) : null,
      siteSource: site ? siteSourceOf(player) : null,
    });
  }
  found.sort((a, b) => a.name.localeCompare(b.name));
  ambiguous.sort((a, b) => a.name.localeCompare(b.name));
  return { found, ambiguous, notFound };
}

// ─── Preview and import ─────────────────────────────────────────────────────

async function loadClass(db: SupabaseClient, draftYear: number): Promise<ClassPlayer[]> {
  let all: ClassPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("players")
      .select("id, name, position, college, dob, bio_sources")
      .eq("draft_year", draftYear)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`Couldn't load the ${draftYear} class: ${error.message}`);
    all = all.concat((data ?? []) as ClassPlayer[]);
    if (!data || data.length < 1000) break;
  }
  return all;
}

export async function buildBirthDatePreview(
  db: SupabaseClient,
  draftYear: number,
  opts: { fetchFn?: FetchFn; today?: Date } = {},
): Promise<BirthDatePreview> {
  const players = await loadClass(db, draftYear);
  const { byName, errors } = await lookupBirthDates(players.flatMap((p) => nameVariants(p.name)), {
    // Draft-eligible players are about 20 to 25.
    minYear: draftYear - 27,
    maxYear: draftYear - 19,
    fetchFn: opts.fetchFn,
  });
  return {
    draftYear,
    players: players.length,
    withBirthDate: players.filter((p) => parseBirthDate(p.dob)).length,
    ...matchBirthDates(players, byName, draftYear, opts.today),
    errors,
  };
}

/**
 * Save Wikidata birth dates for players who still have none: players.dob and a
 * "wikidata" bio source. Nothing else on the player changes. Players who have a
 * birth date by now are skipped.
 */
export async function importBirthDates(
  db: SupabaseClient,
  draftYear: number,
  items: Array<{ playerId: string; dob: string }>,
): Promise<{ added: number; skipped: string[]; errors: string[] }> {
  const res = { added: 0, skipped: [] as string[], errors: [] as string[] };
  if (!Array.isArray(items) || !items.length) return res;
  if (items.length > 200) throw new Error("At most 200 players per step.");

  const ids = [...new Set(items.map((i) => i.playerId))];
  const { data, error } = await db.from("players").select("id, name, draft_year, dob, bio_sources").in("id", ids);
  if (error) throw new Error(`Couldn't load the players: ${error.message}`);
  const byId = new Map((data ?? []).map((p) => [p.id as string, p]));

  for (const item of items) {
    const p = byId.get(item.playerId);
    const birth = parseBirthDate(item.dob);
    if (!p || p.draft_year !== draftYear) { res.skipped.push(`${p?.name ?? item.playerId}: not in the ${draftYear} class`); continue; }
    if (!birth) { res.skipped.push(`${p.name}: "${item.dob}" isn't a birth date`); continue; }
    if (parseBirthDate(p.dob as string | null)) { res.skipped.push(`${p.name}: has a birth date now`); continue; }
    const dob = formatBirthDate(birth);
    const bio = (p.bio_sources as Record<string, Record<string, unknown>> | null) ?? {};
    const { error: upErr } = await db.from("players").update({
      dob,
      bio_sources: { ...bio, [WIKIDATA_SOURCE]: { ...(bio[WIKIDATA_SOURCE] ?? {}), dob, __priority: WIKIDATA_PRIORITY } },
    }).eq("id", p.id);
    if (upErr) res.errors.push(`${p.name}: ${upErr.message}`);
    else res.added++;
  }
  return res;
}

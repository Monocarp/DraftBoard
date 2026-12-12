// Matching an outside site's prospect list to the board, shared by the ranking
// importers (Walter Football, CBS). No Next.js imports here.
//
// Order of checks for each prospect (best-ranked prospects claim players first):
//   1. name_corrections (variant → slug in this class), if position or school agrees
//   2. exact name, then name without suffix: a lone candidate must share the
//      position family or the school; several are told apart by position, then school
//   3. nickname: same last name and school, one first name starts the other
//      (Greg / Gregory)
//   4. similar name (Jaro-Winkler ≥ 0.92) with the school and position family
//      agreeing and no close second ("Amare Farrell" → Amare Ferrell)
// Nothing is queued to pending players: these lists run to hundreds of
// prospects a class and many are late-rounders who aren't on the board.

import { normalizePosition } from "./types";

export interface BoardPlayer { id: string; slug: string; name: string; position: string | null; college: string | null }

export type MatchKind = "correction" | "exact" | "suffix" | "nickname" | "fuzzy";

/** What the matcher needs to know about one prospect from the outside list. */
export interface MatchCandidate {
  name: string;
  /** Every name the site uses for him; the first is usually `name`. */
  aliases: string[];
  school: string;
  /** Board positions (QB, OT, OG, C, ED, DT, LB, CB, SAF...) the site lists him at. */
  boardPositions: string[];
}

export interface MatchOutcome<T extends MatchCandidate> {
  matched: { cand: T; player: BoardPlayer; kind: MatchKind }[];
  unmatched: { cand: T; reason: string }[];
}

/** Board positions a player at one position could plausibly be listed under elsewhere. */
export const FAMILY: Record<string, string[]> = {
  QB: ["QB"], RB: ["RB"], WR: ["WR"], TE: ["TE"],
  OT: ["OT", "OG"], OG: ["OG", "OT", "C"], C: ["C", "OG"],
  ED: ["ED", "DT", "LB"], DT: ["DT", "ED"], LB: ["LB", "ED", "SAF"],
  CB: ["CB", "SAF"], SAF: ["SAF", "CB", "LB"], K: ["K", "P"], P: ["P", "K"],
};

// ─── Names and schools ─────────────────────────────────────────────────────

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&rsquo;|&lsquo;/g, "'").replace(/&ldquo;|&rdquo;/g, '"').replace(/&ndash;/g, "–").replace(/&mdash;/g, "—")
    .replace(/[‘’]/g, "'");
}

export const fold = (s: string) => decodeEntities(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const compact = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b\.?/g;
export const baseName = (s: string) => compact(fold(s).replace(/\./g, "").replace(SUFFIX, " "));
export const schoolKey = (s: string) => compact(s.replace(/\(.*?\)/g, ""));
const nameWords = (s: string) => fold(s).replace(/\./g, "").replace(SUFFIX, " ").replace(/[^a-z0-9' -]/g, " ").trim().split(/\s+/).filter(Boolean);
export const lastName = (s: string) => compact(nameWords(s).slice(-1)[0] ?? "");
export const firstName = (s: string) => compact(nameWords(s)[0] ?? "");

/** "Ohio St." / "Ohio State", "Miami (FL)" / "Miami": word by word, prefixes allowed. */
export function sameSchool(a: string | null, b: string): boolean {
  if (!a || !b) return false;
  const x = fold(a.replace(/\(.*?\)/g, "")).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const y = fold(b.replace(/\(.*?\)/g, "")).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (!x.length || !y.length) return false;
  if (x.join("") === y.join("")) return true;
  return x.length === y.length && x.every((w, i) => w.startsWith(y[i]) || y[i].startsWith(w));
}

function positionFits(p: BoardPlayer, c: MatchCandidate): boolean {
  const pos = normalizePosition(p.position);
  if (!pos) return true;
  const fam = FAMILY[pos] ?? [pos];
  return c.boardPositions.some((b) => fam.includes(b));
}

function exactPosition(p: BoardPlayer, c: MatchCandidate): boolean {
  const pos = normalizePosition(p.position);
  return !!pos && c.boardPositions.includes(pos);
}

function jaroWinkler(s1: string, s2: string): number {
  if (s1 === s2) return 1;
  const l1 = s1.length, l2 = s2.length;
  if (!l1 || !l2) return 0;
  const dist = Math.max(Math.floor(Math.max(l1, l2) / 2) - 1, 0);
  const m1 = new Array(l1).fill(false), m2 = new Array(l2).fill(false);
  let matches = 0;
  for (let i = 0; i < l1; i++) {
    for (let j = Math.max(0, i - dist); j < Math.min(i + dist + 1, l2); j++) {
      if (m2[j] || s1[i] !== s2[j]) continue;
      m1[i] = m2[j] = true; matches++; break;
    }
  }
  if (!matches) return 0;
  let k = 0, t = 0;
  for (let i = 0; i < l1; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) t++;
    k++;
  }
  const jaro = (matches / l1 + matches / l2 + (matches - t / 2) / matches) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, l1, l2) && s1[i] === s2[i]; i++) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Corrections keyed the way the matcher looks them up. */
export function correctionKey(variant: string): string {
  return variant.replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase();
}

// ─── Matching ──────────────────────────────────────────────────────────────

/**
 * Match prospects to board players. `cands` must already be in claim order
 * (best-ranked first), so a same-name late-rounder can't take a top prospect's
 * player. `sourceLabel` names the site in messages ("WF", "CBS").
 */
export function matchCandidates<T extends MatchCandidate>(
  cands: T[],
  board: BoardPlayer[],
  corrections: Map<string, string>,
  sourceLabel: string,
): MatchOutcome<T> {
  const bySlug = new Map(board.map((p) => [p.slug, p]));
  const byExact = new Map<string, BoardPlayer[]>();
  const byBase = new Map<string, BoardPlayer[]>();
  for (const p of board) {
    byExact.set(compact(p.name), [...(byExact.get(compact(p.name)) ?? []), p]);
    byBase.set(baseName(p.name), [...(byBase.get(baseName(p.name)) ?? []), p]);
  }

  const claimed = new Map<string, { cand: T; player: BoardPlayer; kind: MatchKind }>();
  const unmatched: { cand: T; reason: string }[] = [];

  for (const w of cands) {
    let found: { player: BoardPlayer; kind: MatchKind } | null = null;
    let decided = false;
    let reason = "Not on your board.";
    const fits = (c: BoardPlayer) => positionFits(c, w) || sameSchool(c.college, w.school);

    // Corrections are global, so the player must still look right.
    for (const n of w.aliases) {
      const slug = corrections.get(correctionKey(n));
      const c = slug ? bySlug.get(slug) : undefined;
      if (c && fits(c)) { found = { player: c, kind: "correction" }; break; }
    }

    // Same name: a lone candidate must share the position family or the school;
    // several are told apart by position, then school. Either way the search stops.
    const pick = (cands: BoardPlayer[] | undefined, kind: MatchKind): boolean => {
      if (!cands?.length) return false;
      decided = true;
      if (cands.length === 1) {
        const c = cands[0];
        if (fits(c)) found = { player: c, kind };
        else reason = `Same name as ${c.name} (${c.position ?? "?"}, ${c.college ?? "?"}) on your board, but a different position and school.`;
        return true;
      }
      let pool = cands.filter((c) => exactPosition(c, w));
      if (pool.length !== 1) pool = (pool.length ? pool : cands.filter((c) => positionFits(c, w))).filter((c) => sameSchool(c.college, w.school));
      if (pool.length === 1) found = { player: pool[0], kind };
      else reason = `Several players on your board are named ${w.name}; couldn't tell which.`;
      return true;
    };
    if (!found) w.aliases.some((n) => pick(byExact.get(compact(n)), "exact"));
    if (!found && !decided) w.aliases.some((n) => pick(byBase.get(baseName(n)), "suffix"));

    // Nickname: same last name and school, position family agrees, and one first
    // name starts the other (Greg / Gregory, Josh / Joshua).
    if (!found && !decided) {
      const near = board.filter((p) => positionFits(p, w) && sameSchool(p.college, w.school) && w.aliases.some((n) => {
        if (lastName(n) !== lastName(p.name)) return false;
        const a = firstName(n), b = firstName(p.name);
        return a.length >= 3 && b.length >= 3 && a !== b && (a.startsWith(b) || b.startsWith(a));
      }));
      if (near.length === 1) found = { player: near[0], kind: "nickname" };
    }

    // Similar name, with school and position family agreeing and no close second.
    if (!found && !decided) {
      let best: { p: BoardPlayer; sim: number } | null = null, second = 0;
      for (const p of board) {
        if (!positionFits(p, w) || !sameSchool(p.college, w.school)) continue;
        const sim = Math.max(...w.aliases.map((n) => jaroWinkler(baseName(n), baseName(p.name))));
        if (!best || sim > best.sim) { second = best?.sim ?? second; best = { p, sim }; }
        else if (sim > second) second = sim;
      }
      if (best && best.sim >= 0.92 && best.sim - second >= 0.03) found = { player: best.p, kind: "fuzzy" };
    }

    const hit = found as { player: BoardPlayer; kind: MatchKind } | null;
    if (!hit) { unmatched.push({ cand: w, reason }); continue; }
    const prior = claimed.get(hit.player.id);
    if (prior) {
      unmatched.push({ cand: w, reason: `${hit.player.name} on your board is already matched to ${sourceLabel}'s ${prior.cand.name} (${prior.cand.school}).` });
      continue;
    }
    claimed.set(hit.player.id, { cand: w, player: hit.player, kind: hit.kind });
  }
  return { matched: [...claimed.values()], unmatched };
}

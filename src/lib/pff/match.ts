// Matching PFF report rows to board players.
//
// A board player already carrying players.pff_id matches on that id alone.
// Everyone else is matched by name against the PFF players who could be in the
// draft class (college eligibility running to the draft year or later, and not
// already drafted — see inDraftClass):
//   1. exact name   — case, accents, punctuation and spacing ignored
//   2. suffix       — the same with Jr / Sr / II / III / IV / V dropped
//   3. fuzzy        — Jaro-Winkler ≥ 0.93, only when the position family and
//                     the school both agree and no other candidate comes close
// Two PFF players with the same name are told apart by position family; if
// that still leaves more than one, the player is reported as ambiguous and left
// out rather than guessed.
//
// Unlike the spreadsheet importer's resolvePlayerId, nothing here writes to
// pending_players: PFF lists ~10,000 college players a season and almost none
// of them are on the board.

import { resolveTemplate, type PositionTemplate } from "../position-templates";
import type { PffRow } from "./client";

export interface BoardPlayer {
  id: string;
  name: string;
  position: string | null;
  college: string | null;
  pff_id: number | null;
}

export type MatchKind = "pff_id" | "exact" | "suffix" | "fuzzy";

export interface RowMatch {
  playerId: string;
  row: PffRow;
  kind: MatchKind;
}

export interface ReportMatches {
  matches: RowMatch[];
  ambiguous: { playerId: string; candidates: string[] }[];
}

/** PFF position codes each board template may appear under. */
const POSITION_FAMILY: Record<PositionTemplate, string[]> = {
  QB: ["QB"],
  RB: ["HB", "FB"],
  WR: ["WR"],
  TE: ["TE"],
  OL: ["T", "G", "C"],
  OT: ["T", "G", "C"],
  IOL: ["T", "G", "C"],
  DT: ["DI", "ED"],
  EDGE: ["ED", "DI", "LB"],
  LB: ["LB", "ED", "S"],
  CB: ["CB", "S"],
  SAF: ["S", "CB", "LB"],
};

export function templateFor(position: string | null): PositionTemplate | null {
  return position ? resolveTemplate(position) : null;
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
export const compactName = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
const SUFFIX = /\b(jr|sr|ii|iii|iv|v)\b\.?/g;
export const baseName = (s: string) => compactName(fold(s).replace(/\./g, "").replace(SUFFIX, " "));

/**
 * Whether a PFF row could belong to the draft class. PFF's eligibleSeason is the
 * LAST draft a player's college eligibility runs to (Jeremiah Smith, a 2024
 * freshman, is 2029; a 2026 senior is 2027) — so anyone in the class has it at
 * or after the draft year. Players already drafted in another year are out.
 */
export function inDraftClass(row: PffRow, draftYear: number): boolean {
  const eligible = Number(row.eligibleSeason ?? row.eligible_season);
  const drafted = row.draftSeason ?? row.draft_season;
  if (drafted != null && Number(drafted) !== draftYear) return false;
  return !Number.isFinite(eligible) || eligible >= draftYear;
}

function teamOf(row: PffRow): string {
  return String(row.teamName ?? row.teamAbbreviation ?? row.team ?? "");
}

const words = (s: string) => fold(s).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);

/**
 * School agreement between the board's college and PFF's abbreviated team name:
 * "Ole Miss" / "OLE MISS", "Michigan State" / "MICH STATE", "North Texas" /
 * "N TEXAS", "Miami (FL)" / "MIAMI FL". Same number of words, each PFF word a
 * prefix of the board's — so "TEXAS" never matches "Texas Tech".
 */
function sameSchool(college: string | null, team: string): boolean {
  if (!college || !team) return false;
  const a = words(college), b = words(team);
  if (!a.length || !b.length) return false;
  if (a.join("") === b.join("")) return true;
  return a.length === b.length && b.every((w, i) => a[i].startsWith(w));
}

function familyFits(p: BoardPlayer, row: PffRow): boolean {
  const t = templateFor(p.position);
  return !t || POSITION_FAMILY[t].includes(String(row.position).toUpperCase());
}

/** Jaro-Winkler similarity, 0–1. */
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

/** Match one report's rows to the board. */
export function matchReport(rows: PffRow[], board: BoardPlayer[], draftYear: number): ReportMatches {
  const matches: RowMatch[] = [];
  const ambiguous: ReportMatches["ambiguous"] = [];

  const byId = new Map<number, PffRow[]>();
  const byExact = new Map<string, PffRow[]>();
  const byBase = new Map<string, PffRow[]>();
  const classRows: PffRow[] = [];
  const push = (m: Map<string | number, PffRow[]>, k: string | number, r: PffRow) => {
    const list = m.get(k); if (list) list.push(r); else m.set(k, [r]);
  };
  for (const r of rows) {
    if (typeof r.playerId !== "number" || !r.player) continue;
    push(byId as Map<string | number, PffRow[]>, r.playerId, r);
    if (!inDraftClass(r, draftYear)) continue;
    classRows.push(r);
    push(byExact as Map<string | number, PffRow[]>, compactName(r.player), r);
    push(byBase as Map<string | number, PffRow[]>, baseName(r.player), r);
  }

  // A row can't be claimed by two board players: the first strong claim wins.
  for (const p of board) {
    if (p.pff_id != null) {
      for (const r of byId.get(p.pff_id) ?? []) matches.push({ playerId: p.id, row: r, kind: "pff_id" });
      continue;
    }

    const pick = (cands: PffRow[] | undefined, kind: MatchKind): boolean => {
      if (!cands?.length) return false;
      const ids = new Set(cands.map((c) => c.playerId));
      let pool = cands;
      // A lone same-name candidate must still look like this player: a report
      // the real player isn't in can hold a different player with his name.
      if (ids.size === 1 && !cands.some((c) => familyFits(p, c) || sameSchool(p.college, teamOf(c)))) return false;
      if (ids.size > 1) {
        const fit = cands.filter((c) => familyFits(p, c));
        const fitIds = new Set(fit.map((c) => c.playerId));
        if (fitIds.size > 1) {
          const school = fit.filter((c) => sameSchool(p.college, teamOf(c)));
          if (new Set(school.map((c) => c.playerId)).size === 1) pool = school;
          else {
            ambiguous.push({ playerId: p.id, candidates: [...fitIds].map((id) => {
              const c = fit.find((x) => x.playerId === id)!;
              return `${c.player} (${c.position}, ${teamOf(c)}, PFF ${id})`;
            }) });
            return true; // stop: don't fall through to a weaker match
          }
        } else if (fitIds.size === 1) pool = fit;
        else return false;
      }
      for (const r of pool) matches.push({ playerId: p.id, row: r, kind });
      return true;
    };

    if (pick(byExact.get(compactName(p.name)), "exact")) continue;
    if (pick(byBase.get(baseName(p.name)), "suffix")) continue;

    // Fuzzy: position family and school must both agree, and the best must lead clearly.
    const target = baseName(p.name);
    let best: { r: PffRow; sim: number } | null = null, second = 0;
    for (const r of classRows) {
      if (!familyFits(p, r) || !sameSchool(p.college, teamOf(r))) continue;
      const sim = jaroWinkler(target, baseName(r.player));
      if (!best || sim > best.sim) { second = best?.sim ?? second; best = { r, sim }; }
      else if (sim > second) second = sim;
    }
    if (best && best.sim >= 0.93 && best.sim - second >= 0.03) {
      matches.push({ playerId: p.id, row: best.r, kind: "fuzzy" });
    }
  }

  return { matches, ambiguous };
}

const KIND_RANK: Record<MatchKind, number> = { pff_id: 4, exact: 3, suffix: 2, fuzzy: 1 };

/**
 * Settle one PFF id per board player from every report's matches: the saved
 * pff_id if any, otherwise the id matched most strongly and most often. A PFF id
 * claimed by two board players goes to the stronger claim; the other is dropped.
 */
export function settleIds(
  matches: { player_id: string; pff_player_id: number; match_kind: MatchKind }[],
): { chosen: Map<string, { pffId: number; kind: MatchKind }>; conflicts: { playerId: string; pffId: number; heldBy: string }[] } {
  const score = new Map<string, Map<number, { kind: MatchKind; n: number }>>();
  for (const m of matches) {
    const per = score.get(m.player_id) ?? new Map<number, { kind: MatchKind; n: number }>();
    const cur = per.get(m.pff_player_id);
    if (!cur) per.set(m.pff_player_id, { kind: m.match_kind, n: 1 });
    else { cur.n++; if (KIND_RANK[m.match_kind] > KIND_RANK[cur.kind]) cur.kind = m.match_kind; }
    score.set(m.player_id, per);
  }

  const proposals: { playerId: string; pffId: number; kind: MatchKind; n: number }[] = [];
  for (const [playerId, per] of score) {
    const [pffId, s] = [...per].sort((a, b) => KIND_RANK[b[1].kind] - KIND_RANK[a[1].kind] || b[1].n - a[1].n)[0];
    proposals.push({ playerId, pffId, kind: s.kind, n: s.n });
  }

  proposals.sort((a, b) => KIND_RANK[b.kind] - KIND_RANK[a.kind] || b.n - a.n);
  const chosen = new Map<string, { pffId: number; kind: MatchKind }>();
  const holder = new Map<number, string>();
  const conflicts: { playerId: string; pffId: number; heldBy: string }[] = [];
  for (const p of proposals) {
    const held = holder.get(p.pffId);
    if (held) { conflicts.push({ playerId: p.playerId, pffId: p.pffId, heldBy: held }); continue; }
    holder.set(p.pffId, p.playerId);
    chosen.set(p.playerId, { pffId: p.pffId, kind: p.kind });
  }
  return { chosen, conflicts };
}

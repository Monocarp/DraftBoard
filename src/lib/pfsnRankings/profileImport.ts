// PFN profile import: for board players matched to PFN's big board, read each
// player's PFN profile and write, under source "PFSN":
//   commentary        "Scouting Report" (the written report) and "Trait Grades"
//   projected_rounds  "1st Round"...
//   player_comps      the NFL comparison
// Each write reflects the profile as it is now: a report, round or comparison
// PFN has since removed is removed here too. A profile that fails to load or
// parse changes nothing for that player. No Next.js imports here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { baseName, lastName } from "../boardMatch";
import { fetchPFSNProfile, traitGradesText, type PFSNProfile } from "./profile";

export const CONTENT_SOURCE = "PFSN";
/** Profiles per server call, and how many load at once within a call. */
export const PROFILES_PER_STEP = 6;
const CONCURRENCY = 2;

export interface ProfileTarget {
  playerId: string;
  /** The board player's name. */
  name: string;
  /** PFN's profile slug: profootballnetwork.com/players/<slug>/draft (not always the board's slug) */
  pfsnSlug: string;
}

export interface ProfileStepResult {
  loaded: number;
  reports: number;
  traits: number;
  rounds: number;
  comps: number;
  /** Players whose profile didn't load or parse (nothing written for them). */
  failed: { playerId: string; name: string; error: string }[];
  /** Write errors for profiles that did load. */
  errors: string[];
}

/** Make the player's single row for `source` in `table` hold `values`, or remove it when `values` is null. */
async function replaceRow(
  db: SupabaseClient,
  table: "commentary" | "projected_rounds" | "player_comps",
  playerId: string,
  values: Record<string, unknown> | null,
): Promise<void> {
  const { data: rows, error } = await db.from(table).select("id").eq("player_id", playerId).eq("source", CONTENT_SOURCE).order("id");
  if (error) throw new Error(`${table}: ${error.message}`);
  const ids = (rows ?? []).map((r) => r.id as string);
  if (!values) {
    if (ids.length) {
      const { error: delErr } = await db.from(table).delete().in("id", ids);
      if (delErr) throw new Error(`${table}: ${delErr.message}`);
    }
    return;
  }
  // Update in place rather than delete-then-insert, so a failed write never leaves the player with nothing.
  if (ids.length) {
    const { error: upErr } = await db.from(table).update(values).eq("id", ids[0]);
    if (upErr) throw new Error(`${table}: ${upErr.message}`);
    if (ids.length > 1) {
      const { error: delErr } = await db.from(table).delete().in("id", ids.slice(1));
      if (delErr) throw new Error(`${table}: ${delErr.message}`);
    }
  } else {
    const { error: insErr } = await db.from(table).insert({ player_id: playerId, source: CONTENT_SOURCE, ...values });
    if (insErr) throw new Error(`${table}: ${insErr.message}`);
  }
}

/** The profile is for this player: same name, or at least the same last name. */
function samePerson(profileName: string, boardName: string): boolean {
  if (!profileName) return true;
  return baseName(profileName) === baseName(boardName) || lastName(profileName) === lastName(boardName);
}

export async function writeProfile(db: SupabaseClient, playerId: string, p: PFSNProfile): Promise<Omit<ProfileStepResult, "loaded" | "failed" | "errors">> {
  const sections: { title: string; text: string }[] = [];
  if (p.report) sections.push({ title: "Scouting Report", text: p.report });
  const traits = traitGradesText(p);
  if (traits) sections.push({ title: "Trait Grades", text: traits });
  await replaceRow(db, "commentary", playerId, sections.length ? { sections } : null);
  await replaceRow(db, "projected_rounds", playerId, p.projectedRound ? { round: p.projectedRound } : null);
  await replaceRow(db, "player_comps", playerId, p.comp ? { comp: p.comp } : null);
  return { reports: p.report ? 1 : 0, traits: traits ? 1 : 0, rounds: p.projectedRound ? 1 : 0, comps: p.comp ? 1 : 0 };
}

/** Load and write one batch of profiles, a few at a time. */
export async function importProfiles(
  db: SupabaseClient,
  targets: ProfileTarget[],
  load: (slug: string) => Promise<PFSNProfile> = fetchPFSNProfile,
): Promise<ProfileStepResult> {
  const out: ProfileStepResult = { loaded: 0, reports: 0, traits: 0, rounds: 0, comps: 0, failed: [], errors: [] };
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    await Promise.all(targets.slice(i, i + CONCURRENCY).map(async (t) => {
      let profile: PFSNProfile;
      try {
        profile = await load(t.pfsnSlug);
      } catch (e) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: e instanceof Error ? e.message : String(e) });
        return;
      }
      if (!samePerson(profile.name, t.name)) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: `PFN's page is for ${profile.name}, not ${t.name}.` });
        return;
      }
      out.loaded++;
      try {
        const w = await writeProfile(db, t.playerId, profile);
        out.reports += w.reports; out.traits += w.traits; out.rounds += w.rounds; out.comps += w.comps;
      } catch (e) {
        out.errors.push(`${t.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }));
  }
  return out;
}

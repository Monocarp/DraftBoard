// B/R scouting report import: for board players with a report linked from B/R's
// big board, read the report and write, under source "Bleacher Report":
//   commentary        Overview, Positives, Negatives (the titles the 2026
//                     spreadsheet uploads used), "Grade and Archetype" (the
//                     grade slide less its dated rank lines), and measurables
//                     once B/R adds testing numbers
//   projected_rounds  "1st Round"..., only when the grade line gives a round;
//                     removed when it doesn't (the 2027 grades give a tier)
//   player_comps      only from a "PRO COMPARISON:" line (the 2026 reports);
//                     the 2027 comps come from the board import, so a report
//                     without one leaves the comp alone
// A report that fails to load or parse changes nothing for that player.
// No Next.js imports here.

import type { SupabaseClient } from "@supabase/supabase-js";
import { baseName, lastName } from "../boardMatch";
import { fetchBRReport, type BRReport } from "./parse";

export const BR_SOURCE = "Bleacher Report";
/** Reports per server call, and how many load at once within a call. */
export const REPORTS_PER_STEP = 6;
const CONCURRENCY = 2;

export interface ReportTarget {
  playerId: string;
  /** The board player's name. */
  name: string;
  /** His B/R scouting report. */
  url: string;
}

export interface ReportStepResult {
  loaded: number;
  reports: number;
  comps: number;
  rounds: number;
  /** Players whose report didn't load or parse (nothing written for them). */
  failed: { playerId: string; name: string; error: string }[];
  /** Write errors for reports that did load. */
  errors: string[];
}

/** Make the player's single B/R row in `table` hold `values`, or remove it when `values` is null. */
async function replaceRow(
  db: SupabaseClient,
  table: "commentary" | "projected_rounds" | "player_comps",
  playerId: string,
  values: Record<string, unknown> | null,
): Promise<void> {
  const { data: rows, error } = await db.from(table).select("id").eq("player_id", playerId).eq("source", BR_SOURCE).order("id");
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
    const { error: insErr } = await db.from(table).insert({ player_id: playerId, source: BR_SOURCE, ...values });
    if (insErr) throw new Error(`${table}: ${insErr.message}`);
  }
}

/** The report is about this player: his last name is in its title. */
function aboutPlayer(title: string, boardName: string): boolean {
  if (!title) return true;
  const t = baseName(title); // letters and digits only
  return t.includes(baseName(boardName)) || t.includes(lastName(boardName));
}

export async function writeReport(db: SupabaseClient, playerId: string, r: BRReport): Promise<{ reports: number; comps: number; rounds: number }> {
  // An empty parse leaves the player's last report in place rather than wiping it.
  if (r.sections.length) await replaceRow(db, "commentary", playerId, { sections: r.sections });
  if (r.comp) await replaceRow(db, "player_comps", playerId, { comp: r.comp });
  await replaceRow(db, "projected_rounds", playerId, r.round ? { round: r.round } : null);
  return { reports: r.sections.length ? 1 : 0, comps: r.comp ? 1 : 0, rounds: r.round ? 1 : 0 };
}

/** Load and write one batch of reports, a few at a time. */
export async function importReports(
  db: SupabaseClient,
  targets: ReportTarget[],
  draftYear: number,
  load: (url: string, playerName: string) => Promise<BRReport> = fetchBRReport,
): Promise<ReportStepResult> {
  const out: ReportStepResult = { loaded: 0, reports: 0, comps: 0, rounds: 0, failed: [], errors: [] };
  for (let i = 0; i < targets.length; i += CONCURRENCY) {
    await Promise.all(targets.slice(i, i + CONCURRENCY).map(async (t) => {
      let report: BRReport;
      try {
        report = await load(t.url, t.name);
      } catch (e) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: e instanceof Error ? e.message : String(e) });
        return;
      }
      if (!aboutPlayer(report.title, t.name)) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: `B/R's report is "${report.title}", not about ${t.name}.` });
        return;
      }
      if (report.classYear && report.classYear !== draftYear) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: `B/R's report is for the ${report.classYear} class, not ${draftYear}.` });
        return;
      }
      if (!report.sections.length) {
        out.failed.push({ playerId: t.playerId, name: t.name, error: "The report had no text to read: B/R's page layout may have changed." });
        return;
      }
      out.loaded++;
      try {
        const w = await writeReport(db, t.playerId, report);
        out.reports += w.reports; out.comps += w.comps; out.rounds += w.rounds;
      } catch (e) {
        out.errors.push(`${t.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }));
  }
  return out;
}

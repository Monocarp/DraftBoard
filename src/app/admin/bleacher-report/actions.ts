"use server";

// Bleacher Report big board and scouting reports. Parsing is in
// src/lib/bleacherReport, board matching and rank writes in src/lib/rankingImport;
// this file adds auth, the grade, and the client calls.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { articleUrl, fetchBRBoard } from "@/lib/bleacherReport/parse";
import {
  BR_SOURCE, REPORTS_PER_STEP, importReports, type ReportStepResult, type ReportTarget,
} from "@/lib/bleacherReport/reportImport";
import {
  buildRankingPreview, finishRankImport, importRankItems,
  type RankImportItem, type RankingPreview, type StepResult,
} from "@/lib/rankingImport";
import { BR_BOARD_URL_KEY } from "@/lib/site-settings";
import { importData } from "../upload/actions";

/** Bio priority for B/R height / weight / class year: the same tier as CBS. */
const BIO_PRIORITY = 2;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

function revalidateAll() {
  for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) revalidatePath(path);
}

export async function fetchBRBoardPreview(url: string): Promise<RankingPreview> {
  const db = await adminClient();
  const { classYear, updated, prospects, problems } = await fetchBRBoard(url);
  if (!classYear || !prospects.length) {
    return {
      draftYear: classYear ?? 0, items: [], unmatched: [], complete: false, summary: "", updated,
      problems: problems.length ? problems : ["No players found in B/R's big board."],
    };
  }
  return buildRankingPreview(db, { label: "B/R", classYear, prospects, problems, updated });
}

export async function importBRBoardStep(items: RankImportItem[], draftYear: number): Promise<StepResult> {
  const db = await adminClient();
  const res = await importRankItems(db, BR_SOURCE, items, draftYear, {
    importBio: (rows, year) => importData(
      "bio_data",
      rows,
      { player_name: "player_name", player_id: "player_id", height: "height", weight: "weight", year: "year" },
      BR_SOURCE,
      BIO_PRIORITY,
      year,
    ),
  });

  // The grade and comps, stored the way the "Bleacher Report Profiles" upload stores them.
  for (const it of items) {
    const grade = (it.grade ?? "").slice(0, 12);
    if (grade) {
      try {
        const { data: p, error } = await db.from("players").select("site_ratings, overview").eq("id", it.playerId).single();
        if (error) throw new Error(error.message);
        const { error: upErr } = await db.from("players").update({
          site_ratings: { ...((p?.site_ratings as Record<string, unknown>) ?? {}), [BR_SOURCE]: grade },
          overview: { ...((p?.overview as Record<string, unknown>) ?? {}), [BR_SOURCE]: grade },
        }).eq("id", it.playerId);
        if (upErr) throw new Error(upErr.message);
      } catch (e) {
        res.errors.push(`${it.name} (grade): ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // A player the board gives no comps for keeps any comp he has.
    if (it.comp) {
      const { error } = await db.from("player_comps").upsert(
        { player_id: it.playerId, source: BR_SOURCE, comp: it.comp.slice(0, 200) }, { onConflict: "player_id,source" });
      if (error) res.errors.push(`${it.name} (comp): ${error.message}`);
    }
  }
  return res;
}

export async function finishBRBoardImport(
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
  updated: string | null,
  url: string,
): Promise<{ cleared: number }> {
  const db = await adminClient();
  const res = await finishRankImport(db, BR_SOURCE, draftYear, importedIds, clearStale, updated);
  // Remember the article for next time; not worth failing the import over.
  const saved = articleUrl(url);
  if (saved) await db.from("site_settings").upsert({ key: BR_BOARD_URL_KEY, value: saved, updated_at: new Date().toISOString() });
  revalidateAll();
  revalidatePath("/admin/bleacher-report");
  return res;
}

// ─── Scouting reports ──────────────────────────────────────────────────────

export interface BRReportTargets {
  draftYear: number;
  targets: ReportTarget[];
  summary: string;
  problems: string[];
}

/** Board players matched to B/R's big board who have a scouting report linked from it. */
export async function fetchBRReportTargets(url: string): Promise<BRReportTargets> {
  const preview = await fetchBRBoardPreview(url);
  const targets = preview.items
    .filter((it) => it.siteUrl)
    .map((it) => ({ playerId: it.playerId, name: it.name, url: it.siteUrl }));
  return {
    draftYear: preview.draftYear,
    targets,
    summary: preview.items.length
      ? `${preview.items.length} of your ${preview.draftYear} players are on B/R's big board; ${targets.length} have a B/R scouting report`
      : "",
    problems: preview.problems,
  };
}

export async function importBRReportsStep(targets: ReportTarget[], draftYear: number): Promise<ReportStepResult> {
  const db = await adminClient();
  if (targets.length > REPORTS_PER_STEP * 2) throw new Error("Too many reports in one step.");
  return importReports(db, targets, draftYear);
}

export async function finishBRReportsImport(): Promise<void> {
  await adminClient();
  revalidateAll();
}

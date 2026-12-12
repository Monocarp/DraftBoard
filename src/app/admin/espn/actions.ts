"use server";

// ESPN best-available rankings. The bookmarklet collects the rows in the admin's
// browser (src/lib/espnRankings); matching and rank writes are in
// src/lib/rankingImport. This file adds auth, the grade and the analysis.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { sanitizeCollection } from "@/lib/espnRankings/collect";
import {
  buildRankingPreview, finishRankImport, importRankItems,
  type RankImportItem, type RankingPreview, type StepResult,
} from "@/lib/rankingImport";
import { importData } from "../upload/actions";

/** The ranking, rating and commentary source the ESPN profile uploads used. */
const SOURCE = "ESPN";
/** Bio priority for ESPN height / weight. */
const BIO_PRIORITY = 2;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

/** Match what the bookmarklet sent to the board for its class. */
export async function previewESPNRankings(collected: unknown): Promise<RankingPreview> {
  const db = await adminClient();
  const { classYear, prospects, problems } = sanitizeCollection(collected);
  if (!classYear || !prospects.length) {
    return {
      draftYear: classYear ?? 0, items: [], unmatched: [], complete: false, summary: "", updated: null,
      problems: problems.length ? problems : ["No players arrived from ESPN's page."],
    };
  }
  // ESPN's page shows no "updated" date: the import records the day it ran.
  return buildRankingPreview(db, { label: SOURCE, classYear, prospects, problems, updated: null });
}

export async function importESPNRankingsStep(items: RankImportItem[], draftYear: number): Promise<StepResult> {
  const db = await adminClient();
  const res = await importRankItems(db, SOURCE, items, draftYear, {
    importBio: (rows, year) => importData(
      "bio_data",
      rows, // ESPN shows no class year; the mapping leaves it out
      { player_name: "player_name", player_id: "player_id", height: "height", weight: "weight" },
      SOURCE,
      BIO_PRIORITY,
      year,
    ),
  });

  // Grade and analysis, stored the way the "ESPN Profiles" upload stores them.
  for (const it of items) {
    try {
      const grade = (it.grade ?? "").slice(0, 12);
      if (grade) {
        const { data: p, error } = await db.from("players").select("site_ratings, overview").eq("id", it.playerId).single();
        if (error) throw new Error(error.message);
        const { error: upErr } = await db.from("players").update({
          site_ratings: { ...((p?.site_ratings as Record<string, unknown>) ?? {}), [SOURCE]: grade },
          overview: { ...((p?.overview as Record<string, unknown>) ?? {}), [SOURCE]: grade },
        }).eq("id", it.playerId);
        if (upErr) throw new Error(upErr.message);
      }
      const analysis = (it.analysis ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 8000);
      if (analysis) {
        // Update in place, so a failed write never leaves the player with no ESPN analysis.
        const sections = [{ title: "Analysis", text: analysis }];
        const { data: rows, error } = await db.from("commentary").select("id").eq("player_id", it.playerId).eq("source", SOURCE).order("id");
        if (error) throw new Error(error.message);
        const ids = (rows ?? []).map((r) => r.id as string);
        const { error: wErr } = ids.length
          ? await db.from("commentary").update({ sections }).eq("id", ids[0])
          : await db.from("commentary").insert({ player_id: it.playerId, source: SOURCE, sections });
        if (wErr) throw new Error(wErr.message);
        if (ids.length > 1) {
          const { error: dErr } = await db.from("commentary").delete().in("id", ids.slice(1));
          if (dErr) throw new Error(dErr.message);
        }
      }
    } catch (e) {
      res.errors.push(`${it.name} (grade / analysis): ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return res;
}

export async function finishESPNRankingsImport(
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
  updated: string | null,
): Promise<{ cleared: number }> {
  const db = await adminClient();
  const res = await finishRankImport(db, SOURCE, draftYear, importedIds, clearStale, updated);
  for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) revalidatePath(path);
  return res;
}

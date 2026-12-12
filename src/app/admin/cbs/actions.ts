"use server";

// CBS Sports prospect rankings. Parsing is in src/lib/cbsRankings, matching and
// writes in src/lib/rankingImport; this file adds auth and the client calls.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { fetchCBSRankings } from "@/lib/cbsRankings/parse";
import {
  buildRankingPreview, finishRankImport, importRankItems,
  type RankImportItem, type RankingPreview, type StepResult,
} from "@/lib/rankingImport";
import { importData } from "../upload/actions";

const SOURCE = "CBS";
/** Bio priority for CBS height / weight / class year: the usual CBS default. */
const BIO_PRIORITY = 2;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

export async function fetchCBSRankingsPreview(): Promise<RankingPreview> {
  const db = await adminClient();
  const { classYear, prospects, problems } = await fetchCBSRankings();
  if (!classYear || !prospects.length) {
    return {
      draftYear: classYear ?? 0, items: [], unmatched: [], complete: false, summary: "", updated: null,
      problems: problems.length ? problems : ["No players found on CBS's rankings page."],
    };
  }
  // CBS's page shows no "updated" date: the import records the day it ran.
  return buildRankingPreview(db, { label: SOURCE, classYear, prospects, problems, updated: null });
}

export async function importCBSRankingsStep(items: RankImportItem[], draftYear: number): Promise<StepResult> {
  const db = await adminClient();
  return importRankItems(db, SOURCE, items, draftYear, {
    importBio: (rows, year) => importData(
      "bio_data",
      rows,
      { player_name: "player_name", player_id: "player_id", height: "height", weight: "weight", year: "year" },
      SOURCE,
      BIO_PRIORITY,
      year,
    ),
  });
}

export async function finishCBSRankingsImport(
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

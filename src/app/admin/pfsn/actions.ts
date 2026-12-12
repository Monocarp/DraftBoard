"use server";

// Pro Football Network big board. Parsing is in src/lib/pfsnRankings, matching
// and writes in src/lib/rankingImport; this file adds auth and the client calls.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { fetchPFSNBoard } from "@/lib/pfsnRankings/parse";
import {
  buildRankingPreview, finishRankImport, importRankItems,
  type RankImportItem, type RankingPreview, type StepResult,
} from "@/lib/rankingImport";
import { importData } from "../upload/actions";

/** The ranking source and bio key earlier PFSN spreadsheet uploads used. */
const SOURCE = "PFSN";
/** Bio priority for PFSN height / weight / class year: what the earlier uploads stored. */
const BIO_PRIORITY = 3;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

export async function fetchPFSNBoardPreview(): Promise<RankingPreview> {
  const db = await adminClient();
  const { classYear, updated, prospects, problems } = await fetchPFSNBoard();
  if (!classYear || !prospects.length) {
    return {
      draftYear: classYear ?? 0, items: [], unmatched: [], complete: false, summary: "", updated,
      problems: problems.length ? problems : ["No players found on PFN's big board page."],
    };
  }
  return buildRankingPreview(db, { label: SOURCE, classYear, prospects, problems, updated });
}

export async function importPFSNBoardStep(items: RankImportItem[], draftYear: number): Promise<StepResult> {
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

export async function finishPFSNBoardImport(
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

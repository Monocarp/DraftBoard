"use server";

// CBS Sports prospect rankings. The parsing, matching and writes live in
// src/lib/cbsRankings; this file adds auth and the client calls.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { correctionKey } from "@/lib/boardMatch";
import { fetchCBSRankings } from "@/lib/cbsRankings/parse";
import {
  finishImport, importItems, matchCBS,
  type BoardPlayer, type CBSImportItem, type CBSUnmatched, type StepResult,
} from "@/lib/cbsRankings/importStep";
import { importData } from "../upload/actions";

/** Bio priority for CBS height / weight / class year: the usual CBS default. */
const BIO_PRIORITY = 2;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

export interface CBSRankingsPreview {
  /** The class CBS's page is for; the import writes to that class. */
  draftYear: number;
  items: CBSImportItem[];
  unmatched: (CBSUnmatched & { otherClass: string })[];
  /** The whole list parsed cleanly: the import may remove ranks CBS no longer lists. */
  complete: boolean;
  summary: string;
  problems: string[];
}

export async function fetchCBSRankingsPreview(): Promise<CBSRankingsPreview> {
  const db = await adminClient();
  const { classYear, prospects, problems } = await fetchCBSRankings();
  if (!classYear || !prospects.length) {
    return {
      draftYear: classYear ?? 0, items: [], unmatched: [], complete: false, summary: "",
      problems: problems.length ? problems : ["No players found on CBS's rankings page."],
    };
  }

  const players: BoardPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("id, slug, name, position, college")
      .eq("draft_year", classYear).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    players.push(...(data as BoardPlayer[]));
    if (!data || data.length < 1000) break;
  }
  const corrections = new Map<string, string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("name_corrections").select("variant_name, canonical_slug").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const c of data ?? []) corrections.set(correctionKey(String(c.variant_name)), c.canonical_slug);
    if (!data || data.length < 1000) break;
  }

  const { items, unmatched } = matchCBS(prospects, players, corrections);

  // Say when an unmatched name belongs to a player in another class.
  const others = new Map<string, number[]>();
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("name, draft_year").neq("draft_year", classYear).order("id").range(from, from + 999);
    if (error) break;
    for (const p of data ?? []) others.set(fold(p.name), [...(others.get(fold(p.name)) ?? []), p.draft_year]);
    if (!data || data.length < 1000) break;
  }
  const unmatchedOut = unmatched.map((u) => ({ ...u, otherClass: (others.get(fold(u.name)) ?? []).join(", ") }));

  const complete = problems.length === 0;
  const summary = [
    `CBS ${classYear} prospect rankings: ${prospects.length} players`,
    `${items.length} on your ${classYear} board`,
    `${unmatched.length} not matched`,
  ].join(" · ");

  return { draftYear: classYear, items, unmatched: unmatchedOut, complete, summary, problems };
}

export async function importCBSRankingsStep(items: CBSImportItem[], draftYear: number): Promise<StepResult> {
  const db = await adminClient();
  return importItems(db, items, draftYear, {
    importBio: (rows, year) => importData(
      "bio_data",
      rows,
      { player_name: "player_name", player_id: "player_id", height: "height", weight: "weight", year: "year" },
      "CBS",
      BIO_PRIORITY,
      year,
    ),
  });
}

export async function finishCBSRankingsImport(
  draftYear: number,
  importedIds: string[],
  clearStale: boolean,
): Promise<{ cleared: number }> {
  const db = await adminClient();
  const res = await finishImport(db, draftYear, importedIds, clearStale);
  for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) revalidatePath(path);
  return res;
}

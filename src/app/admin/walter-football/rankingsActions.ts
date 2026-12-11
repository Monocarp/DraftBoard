"use server";

// Walter Football rankings: the Big Board and position pages. The matching and
// writes live in src/lib/walterRankings; this file adds auth and the client calls.
// "use server": only async functions and types are exported.

import { createSupabaseServer } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { fetchWFRankings } from "@/lib/walterRankings/parse";
import {
  combine, finishImport, importItems, matchToBoard, toItems,
  type BoardPlayer, type StepResult, type WFImportItem, type WFUnmatched,
} from "@/lib/walterRankings/importStep";
import { importData } from "../upload/actions";

/** Bio priority: above DraftBuzz (1), below CBS / NFL.com (2) and PFF (4). */
const BIO_PRIORITY = 1.5;

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");
  return supabase;
}

export interface WFRankingsPreview {
  items: WFImportItem[];
  unmatched: (WFUnmatched & { otherClass: string })[];
  boardDate: string;
  /** Every page loaded and parsed: the import may remove ranks WF no longer lists. */
  complete: boolean;
  summary: string;
  problems: string[];
}

export async function fetchWFRankingsPreview(draftYear: number): Promise<WFRankingsPreview> {
  const db = await adminClient();
  const { board, pages, problems, unpublished } = await fetchWFRankings(draftYear);
  if (!board && !pages.length) {
    return { items: [], unmatched: [], boardDate: "", complete: false, summary: "", problems: problems.length ? problems : ["Nothing found on Walter Football."] };
  }

  const players: BoardPlayer[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("id, slug, name, position, college")
      .eq("draft_year", draftYear).order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    players.push(...(data as BoardPlayer[]));
    if (!data || data.length < 1000) break;
  }
  const corrections = new Map<string, string>();
  const { data: corr } = await db.from("name_corrections").select("variant_name, canonical_slug").limit(5000);
  for (const c of corr ?? []) corrections.set(String(c.variant_name).replace(/\./g, "").replace(/\s+/g, " ").trim().toLowerCase(), c.canonical_slug);

  const wf = combine(board, pages);
  const { matched, unmatched } = matchToBoard(wf, players, corrections);
  const items = toItems(matched).sort((a, b) => (a.overallRank ?? 1000) - (b.overallRank ?? 1000) || a.name.localeCompare(b.name));

  // Say when an unmatched name belongs to a player in another class.
  const others = new Map<string, number[]>();
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("players").select("name, draft_year").neq("draft_year", draftYear).range(from, from + 999);
    if (error) break;
    for (const p of data ?? []) others.set(fold(p.name), [...(others.get(fold(p.name)) ?? []), p.draft_year]);
    if (!data || data.length < 1000) break;
  }
  const unmatchedOut = unmatched
    .map((u) => ({ ...u, otherClass: (others.get(fold(u.name)) ?? []).join(", ") }))
    .sort((a, b) => (a.boardRank ?? 1000) - (b.boardRank ?? 1000) || roundKey(a.projectedRound) - roundKey(b.projectedRound));

  const complete = problems.length === 0 && !!board && board.entries.length >= 50;
  const positionPlayers = pages.reduce((n, p) => n + p.entries.length, 0);
  const summary = [
    board ? `Big Board: ${board.entries.length} players (updated ${board.updated || "?"})` : "Big Board: not loaded",
    `${pages.length} position pages: ${positionPlayers} listings`,
    unpublished.length ? `not published yet: ${unpublished.join(", ")}` : "",
    `${wf.length} distinct players · ${items.length} on your ${draftYear} board · ${unmatched.length} not matched`,
    `${items.filter((i) => i.positionalRank == null).length} matched players have no WF page at their board position`,
  ].filter(Boolean).join(" · ");

  return { items, unmatched: unmatchedOut, boardDate: board?.updated ?? "", complete, summary, problems };
}

function roundKey(r: string): number {
  const n = parseInt(r.replace(/^Top-/i, ""), 10);
  return /^FA$/i.test(r) ? 8 : Number.isFinite(n) ? n : 9;
}

export async function importWFRankingsStep(items: WFImportItem[], draftYear: number): Promise<StepResult> {
  const db = await adminClient();
  return importItems(db, items, draftYear, {
    importBio: (rows, year) => importData(
      "bio_data",
      rows,
      { player_name: "player_name", player_id: "player_id", height: "height", weight: "weight", projected_round: "projected_round" },
      "Walter Football",
      BIO_PRIORITY,
      year,
    ),
  });
}

export async function finishWFRankingsImport(
  draftYear: number,
  importedIds: string[],
  boardDate: string,
  clearStale: boolean,
): Promise<{ cleared: number }> {
  const db = await adminClient();
  const res = await finishImport(db, draftYear, importedIds, boardDate, clearStale);
  for (const path of ["/", "/players", "/player", "/boards", "/rankings", "/admin"]) revalidatePath(path);
  return res;
}

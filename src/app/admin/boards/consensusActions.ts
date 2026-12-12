"use server";

// "Rebuild from consensus" for the board editor. The logic is in
// src/lib/consensusBoard.ts; this file adds the admin check and revalidation.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import {
  buildConsensusPreview, replaceConsensusBoard, saveBigBoardBuild,
  type BigBoardBuild, type ConsensusBoardPreview, type RebuiltEntry,
} from "@/lib/consensusBoard";

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

/** The top players by consensus for a class, and how they compare with its board now. */
export async function previewConsensusBoard(
  draftYear: number,
  count: number,
  sources: string[] | null,
  minSources: number,
): Promise<ConsensusBoardPreview> {
  const db = await adminClient();
  return buildConsensusPreview(db, { draftYear, count, sources, minSources });
}

/**
 * Replace the class's consensus board with these players, in this order, and
 * save the sources and minimum it was built with (the Big Board's {sources}
 * and rank ranges use them).
 */
export async function rebuildConsensusBoard(
  draftYear: number,
  playerIds: string[],
  settings: { sources: string[]; minSources: number },
): Promise<{ entries: RebuiltEntry[]; removed: number; build: BigBoardBuild | null; buildError: string | null }> {
  const db = await adminClient();
  const res = await replaceConsensusBoard(db, draftYear, playerIds);
  // The board is already replaced; a failed save is reported, not thrown.
  let build: BigBoardBuild | null = null;
  let buildError: string | null = null;
  try {
    build = await saveBigBoardBuild(db, draftYear, { count: res.entries.length, sources: settings.sources, minSources: settings.minSources });
  } catch (e) {
    buildError = e instanceof Error ? e.message : String(e);
  }
  for (const path of ["/admin/boards", "/", "/boards"]) revalidatePath(path);
  return { ...res, build, buildError };
}

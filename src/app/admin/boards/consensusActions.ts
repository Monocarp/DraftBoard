"use server";

// "Rebuild from consensus" for the board editor. The logic is in
// src/lib/consensusBoard.ts; this file adds the admin check and revalidation.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import {
  buildConsensusPreview, replaceConsensusBoard,
  type ConsensusBoardPreview, type RebuiltEntry,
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

/** Replace the class's consensus board with these players, in this order. */
export async function rebuildConsensusBoard(
  draftYear: number,
  playerIds: string[],
): Promise<{ entries: RebuiltEntry[]; removed: number }> {
  const db = await adminClient();
  const res = await replaceConsensusBoard(db, draftYear, playerIds);
  for (const path of ["/admin/boards", "/", "/boards"]) revalidatePath(path);
  return res;
}

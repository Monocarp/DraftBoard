"use server";

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";

// board_entries / position_board_entries have no draft_year column: each class's
// boards are the rows whose player is in that class. Ranks run 1..n within a
// class, so adding, removing and re-ranking are all scoped to the entry's class.

type Db = Awaited<ReturnType<typeof createSupabaseServer>>;

/** Entry ids of one board for one class, in rank order. */
async function classEntryIds(
  supabase: Db,
  table: "board_entries" | "position_board_entries",
  boardColumn: "board_type" | "position_group",
  board: string,
  rankColumn: "rank" | "pos_rank",
  draftYear: number,
): Promise<string[]> {
  const { data, error } = await supabase
    .from(table)
    .select("id, players!inner(draft_year)")
    .eq(boardColumn, board)
    .eq("players.draft_year", draftYear)
    .order(rankColumn);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => r.id as string);
}

async function renumber(
  supabase: Db,
  table: "board_entries" | "position_board_entries",
  rankColumn: "rank" | "pos_rank",
  ids: string[],
) {
  await Promise.all(ids.map((id, i) => supabase.from(table).update({ [rankColumn]: i + 1 }).eq("id", id)));
}

// ─── Big Board Actions ──────────────────────────────────────────────────────

export async function reorderBoard(
  boardType: string,
  orderedEntryIds: string[]
) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  // Update ranks based on array order
  const updates = orderedEntryIds.map((id, index) =>
    supabase
      .from("board_entries")
      .update({ rank: index + 1 })
      .eq("id", id)
      .eq("board_type", boardType)
  );

  await Promise.all(updates);

  revalidatePath("/admin/boards");
  revalidatePath("/");
}

export async function addPlayerToBoard(
  boardType: string,
  playerSlug: string
) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  // Get the player ID (and class) from slug
  const { data: player } = await supabase
    .from("players")
    .select("id, draft_year")
    .eq("slug", playerSlug)
    .single();

  if (!player) return { error: "Player not found" };

  // Check if already on this board
  const { data: existing } = await supabase
    .from("board_entries")
    .select("id")
    .eq("player_id", player.id)
    .eq("board_type", boardType)
    .maybeSingle();

  if (existing) return { error: "Player is already on this board" };

  // Next rank on this board within the player's class
  let ids: string[];
  try {
    ids = await classEntryIds(supabase, "board_entries", "board_type", boardType, "rank", player.draft_year as number);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const newRank = ids.length + 1;

  const { error } = await supabase.from("board_entries").insert({
    player_id: player.id,
    board_type: boardType,
    rank: newRank,
    grades: {},
    ranks: {},
    summary: null,
  });

  if (error) return { error: error.message };

  revalidatePath("/admin/boards");
  revalidatePath("/");
  return { success: true };
}

export async function removePlayerFromBoard(entryId: string) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  // Get the entry to know the board type and rank for re-ranking
  const { data: entry } = await supabase
    .from("board_entries")
    .select("board_type, rank, players(draft_year)")
    .eq("id", entryId)
    .single();

  if (!entry) return { error: "Entry not found" };
  const draftYear = (entry.players as unknown as { draft_year: number }).draft_year;

  const { error: delError } = await supabase.from("board_entries").delete().eq("id", entryId);
  if (delError) return { error: delError.message };

  // Re-rank the rest of this board in the same class only
  try {
    const ids = await classEntryIds(supabase, "board_entries", "board_type", entry.board_type as string, "rank", draftYear);
    await renumber(supabase, "board_entries", "rank", ids);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  revalidatePath("/admin/boards");
  revalidatePath("/");
  return { success: true };
}

// ─── Position Board Actions ─────────────────────────────────────────────────

export async function reorderPositionBoard(
  positionGroup: string,
  orderedEntryIds: string[]
) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  const updates = orderedEntryIds.map((id, index) =>
    supabase
      .from("position_board_entries")
      .update({ pos_rank: index + 1 })
      .eq("id", id)
      .eq("position_group", positionGroup)
  );

  await Promise.all(updates);

  revalidatePath("/admin/boards/positions");
  revalidatePath("/boards");
}

export async function addPlayerToPositionBoard(
  positionGroup: string,
  playerSlug: string
) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  const { data: player } = await supabase
    .from("players")
    .select("id, draft_year, position, college, height, weight, age, projected_round, projected_role, strengths, weaknesses")
    .eq("slug", playerSlug)
    .single();

  if (!player) return { error: "Player not found" };

  const { data: existing } = await supabase
    .from("position_board_entries")
    .select("id")
    .eq("player_id", player.id)
    .eq("position_group", positionGroup)
    .maybeSingle();

  if (existing) return { error: "Player is already on this position board" };

  let ids: string[];
  try {
    ids = await classEntryIds(supabase, "position_board_entries", "position_group", positionGroup, "pos_rank", player.draft_year as number);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const newRank = ids.length + 1;

  const { error } = await supabase.from("position_board_entries").insert({
    player_id: player.id,
    position_group: positionGroup,
    pos_rank: newRank,
    height: player.height,
    weight: player.weight,
    age: player.age?.toString() ?? null,
    projected_role: player.projected_role,
    projected_round: player.projected_round,
    strengths: player.strengths,
    weaknesses: player.weaknesses,
    grades: {},
    pff_scores: {},
    athletic_scores: {},
    overall_rankings: {},
    pos_rankings: {},
  });

  if (error) return { error: error.message };

  revalidatePath("/admin/boards/positions");
  revalidatePath("/boards");
  return { success: true };
}

export async function removePlayerFromPositionBoard(entryId: string) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  const { data: entry } = await supabase
    .from("position_board_entries")
    .select("position_group, pos_rank, players(draft_year)")
    .eq("id", entryId)
    .single();

  if (!entry) return { error: "Entry not found" };
  const draftYear = (entry.players as unknown as { draft_year: number }).draft_year;

  const { error: delError } = await supabase.from("position_board_entries").delete().eq("id", entryId);
  if (delError) return { error: delError.message };

  try {
    const ids = await classEntryIds(supabase, "position_board_entries", "position_group", entry.position_group as string, "pos_rank", draftYear);
    await renumber(supabase, "position_board_entries", "pos_rank", ids);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  revalidatePath("/admin/boards/positions");
  revalidatePath("/boards");
  return { success: true };
}

// ─── Player Search (for add-player dropdowns) ──────────────────────────────

export async function searchPlayers(query: string, draftYear?: number) {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");

  if (!query || query.length < 2) return [];

  let q = supabase
    .from("players")
    .select("slug, name, position, college")
    .ilike("name", `%${query}%`);
  if (draftYear) q = q.eq("draft_year", draftYear);
  const { data } = await q.order("name").limit(20);

  return (data ?? []).map((p) => ({
    slug: p.slug as string,
    name: p.name as string,
    position: (p.position as string) ?? null,
    college: (p.college as string) ?? null,
  }));
}

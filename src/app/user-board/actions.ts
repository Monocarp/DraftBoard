"use server";

import { createSupabaseServer } from "@/lib/supabase-server";
import { getActiveDraftYear } from "@/lib/draft-year";
import { revalidatePath } from "next/cache";

// A user keeps one big board and one set of position ranks per draft class, all
// in the same tables (user_boards / user_position_ranks have no draft_year
// column). Every action works only on the active class's players, so copying,
// clearing or re-ranking one class never touches the other class's board.

type Db = Awaited<ReturnType<typeof createSupabaseServer>>;

// ─── Helpers ────────────────────────────────────────────────────────────────

async function getAuthUser() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Not authenticated");
  return { supabase, user, year: await getActiveDraftYear() };
}

/** Slug → player id for the given slugs, limited to one class (null on error). */
async function classIdsBySlug(supabase: Db, slugs: string[], year: number): Promise<Map<string, string> | null> {
  const map = new Map<string, string>();
  for (let i = 0; i < slugs.length; i += 200) {
    const { data, error } = await supabase
      .from("players")
      .select("id, slug")
      .eq("draft_year", year)
      .in("slug", slugs.slice(i, i + 200));
    if (error || !data) return null;
    for (const p of data) map.set(p.slug as string, p.id as string);
  }
  return map;
}

/** The user's big-board rows for one class, in rank order. */
async function classBoardRows(supabase: Db, userId: string, year: number) {
  const { data, error } = await supabase
    .from("user_boards")
    .select("id, rank, players!inner(slug, draft_year)")
    .eq("user_id", userId)
    .eq("players.draft_year", year)
    .order("rank");
  if (error) throw new Error(`Failed to load board: ${error.message}`);
  return (data ?? []).map((r) => ({
    id: r.id as string,
    rank: r.rank as number,
    slug: (r.players as unknown as { slug: string }).slug,
  }));
}

/** Ids of the user's position-rank rows for one group and class. */
async function classPositionRankIds(supabase: Db, userId: string, positionGroup: string, year: number): Promise<string[]> {
  const { data, error } = await supabase
    .from("user_position_ranks")
    .select("id, players!inner(draft_year)")
    .eq("user_id", userId)
    .eq("position_group", positionGroup)
    .eq("players.draft_year", year);
  if (error) throw new Error(`Failed to load position ranks: ${error.message}`);
  return (data ?? []).map((r) => r.id as string);
}

async function deleteByIds(supabase: Db, table: string, ids: string[]): Promise<string | null> {
  for (let i = 0; i < ids.length; i += 200) {
    const { error } = await supabase.from(table).delete().in("id", ids.slice(i, i + 200));
    if (error) return error.message;
  }
  return null;
}

// ─── User Big Board ─────────────────────────────────────────────────────────

export async function populateUserBoard(orderedSlugs: string[]) {
  const { supabase, user, year } = await getAuthUser();

  const slugToId = await classIdsBySlug(supabase, orderedSlugs, year);
  if (!slugToId) return { error: "Failed to load players" };

  // Replace this class's board only
  let existing;
  try {
    existing = await classBoardRows(supabase, user.id, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const deleteError = await deleteByIds(supabase, "user_boards", existing.map((r) => r.id));
  if (deleteError) return { error: deleteError };

  const inserts = orderedSlugs
    .map((slug) => slugToId.get(slug))
    .filter((id): id is string => !!id)
    .map((playerId, i) => ({ user_id: user.id, player_id: playerId, rank: i + 1 }));

  if (inserts.length > 0) {
    const { error } = await supabase.from("user_boards").insert(inserts);
    if (error) return { error: error.message };
  }

  revalidatePath("/");
  return { success: true };
}

export async function addToUserBoard(playerSlug: string) {
  const { supabase, user, year } = await getAuthUser();

  const { data: player } = await supabase
    .from("players")
    .select("id")
    .eq("slug", playerSlug)
    .eq("draft_year", year)
    .maybeSingle();

  if (!player) return { error: "Player not found" };

  const { data: existing } = await supabase
    .from("user_boards")
    .select("id")
    .eq("user_id", user.id)
    .eq("player_id", player.id)
    .maybeSingle();

  if (existing) return { error: "Already on your board" };

  // Next rank within this class's board
  let rows;
  try {
    rows = await classBoardRows(supabase, user.id, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const newRank = rows.reduce((max, r) => Math.max(max, r.rank), 0) + 1;

  const { error } = await supabase.from("user_boards").insert({
    user_id: user.id,
    player_id: player.id,
    rank: newRank,
  });

  if (error) return { error: error.message };

  revalidatePath("/");
  return { success: true };
}

export async function removeFromUserBoard(playerSlug: string) {
  const { supabase, user, year } = await getAuthUser();

  const { data: player } = await supabase
    .from("players")
    .select("id")
    .eq("slug", playerSlug)
    .eq("draft_year", year)
    .maybeSingle();

  if (!player) return { error: "Player not found" };

  const { error } = await supabase
    .from("user_boards")
    .delete()
    .eq("user_id", user.id)
    .eq("player_id", player.id);
  if (error) return { error: error.message };

  // Re-rank the rest of this class's board
  let remaining;
  try {
    remaining = await classBoardRows(supabase, user.id, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  await Promise.all(
    remaining
      .map((r, i) => ({ ...r, next: i + 1 }))
      .filter((r) => r.rank !== r.next)
      .map((r) => supabase.from("user_boards").update({ rank: r.next }).eq("id", r.id)),
  );

  revalidatePath("/");
  return { success: true };
}

export async function reorderUserBoard(orderedSlugs: string[]) {
  const { supabase, user, year } = await getAuthUser();

  let entries;
  try {
    entries = await classBoardRows(supabase, user.id, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }

  const slugToId = new Map(entries.map((e) => [e.slug, e.id]));

  const updates = orderedSlugs
    .map((slug, i) => {
      const id = slugToId.get(slug);
      if (!id) return null;
      return supabase.from("user_boards").update({ rank: i + 1 }).eq("id", id);
    })
    .filter(Boolean);

  await Promise.all(updates);

  revalidatePath("/");
  return { success: true };
}

export async function searchPlayersForBoard(query: string) {
  if (!query || query.length < 2) return [];

  const supabase = await createSupabaseServer();
  const year = await getActiveDraftYear();
  const { data } = await supabase
    .from("players")
    .select("slug, name, position, college")
    .eq("draft_year", year)
    .ilike("name", `%${query}%`)
    .order("name")
    .limit(20);

  return (data ?? []).map((p) => ({
    slug: p.slug as string,
    name: p.name as string,
    position: (p.position as string) ?? null,
    college: (p.college as string) ?? null,
  }));
}

// ─── User Position Ranks ────────────────────────────────────────────────────

export async function setUserPositionRanks(
  positionGroup: string,
  orderedSlugs: string[],
) {
  const { supabase, user, year } = await getAuthUser();

  const slugToId = await classIdsBySlug(supabase, orderedSlugs, year);
  if (!slugToId) return { error: "Failed to load players" };

  // Replace this group's ranks for this class only
  let oldIds: string[];
  try {
    oldIds = await classPositionRankIds(supabase, user.id, positionGroup, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const deleteError = await deleteByIds(supabase, "user_position_ranks", oldIds);
  if (deleteError) return { error: deleteError };

  const inserts = orderedSlugs
    .map((slug) => slugToId.get(slug))
    .filter((id): id is string => !!id)
    .map((playerId, i) => ({
      user_id: user.id,
      player_id: playerId,
      position_group: positionGroup,
      rank: i + 1,
    }));

  if (inserts.length > 0) {
    const { error } = await supabase.from("user_position_ranks").insert(inserts);
    if (error) return { error: error.message };
  }

  revalidatePath("/boards");
  return { success: true };
}

export async function clearUserPositionRanks(positionGroup: string) {
  const { supabase, user, year } = await getAuthUser();

  let ids: string[];
  try {
    ids = await classPositionRankIds(supabase, user.id, positionGroup, year);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const deleteError = await deleteByIds(supabase, "user_position_ranks", ids);
  if (deleteError) return { error: deleteError };

  revalidatePath("/boards");
  return { success: true };
}

"use server";

// Admin › Injuries: research one player's injury history (Claude with web
// search, src/lib/injuries/research.ts) and save rows to injury_history.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { researchInjuries, type InjuryResearch, type InjuryRow } from "@/lib/injuries/research";

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Research one player. The site's current rows come back too, for the before/after and undo. */
export async function researchPlayerInjuries(
  playerId: string,
): Promise<{ research: InjuryResearch; current: InjuryRow[] } | { error: string }> {
  try {
    const db = await adminClient();
    const { data: p, error } = await db
      .from("players")
      .select("name, position, college, year, draft_year")
      .eq("id", playerId)
      .single();
    if (error || !p) return { error: error?.message ?? "Player not found." };
    const { data: rows } = await db.from("injury_history").select("detail, recovery_time, year").eq("player_id", playerId);
    const current = (rows ?? []) as InjuryRow[];
    const research = await researchInjuries(
      { name: p.name, position: p.position, college: p.college, classYear: p.year, draftYear: p.draft_year },
      current,
    );
    return { research, current };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Replace a player's injury history with these rows (also used to undo). */
export async function saveInjuries(playerId: string, rows: InjuryRow[]): Promise<{ ok: true } | { error: string }> {
  try {
    const db = await adminClient();
    const clean = rows
      .map((r) => ({
        player_id: playerId,
        detail: String(r.detail ?? "").trim().slice(0, 120),
        recovery_time: String(r.recovery_time ?? "").trim().slice(0, 40) || null,
        year: String(r.year ?? "").trim().slice(0, 20) || null,
      }))
      .filter((r) => r.detail)
      .slice(0, 25);
    const { error: delErr } = await db.from("injury_history").delete().eq("player_id", playerId);
    if (delErr) return { error: delErr.message };
    if (clean.length) {
      const { error: insErr } = await db.from("injury_history").insert(clean);
      if (insErr) return { error: insErr.message };
    }
    const { data: p } = await db.from("players").select("slug").eq("id", playerId).single();
    if (p?.slug) revalidatePath(`/player/${p.slug}`);
    return { ok: true };
  } catch (e) {
    return { error: message(e) };
  }
}

"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { VALID_YEARS } from "@/lib/draft-year";
import { HIDDEN_BOARD_YEARS_KEY } from "@/lib/site-settings";

/** Hide or show one draft class's Position Boards to everyone but the admin. */
export async function setPositionBoardsHidden(
  year: number,
  hidden: boolean,
): Promise<{ error?: string }> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) return { error: "Unauthorized" };
  if (!(VALID_YEARS as readonly number[]).includes(year)) return { error: `Unknown draft year ${year}` };

  const { data, error: readErr } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", HIDDEN_BOARD_YEARS_KEY)
    .maybeSingle();
  if (readErr) {
    return { error: "The site_settings table is missing: run supabase/migrations/20261214_site_settings.sql in Supabase first." };
  }

  const current = Array.isArray(data?.value) ? (data.value as unknown[]).filter((y): y is number => typeof y === "number") : [];
  const next = hidden
    ? [...new Set([...current, year])].sort((a, b) => a - b)
    : current.filter((y) => y !== year);

  const { error } = await supabase
    .from("site_settings")
    .upsert({ key: HIDDEN_BOARD_YEARS_KEY, value: next, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };

  // The nav link lives in the root layout, so refresh every page.
  revalidatePath("/", "layout");
  return {};
}

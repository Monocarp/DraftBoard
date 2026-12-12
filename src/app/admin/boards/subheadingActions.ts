"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { VALID_YEARS } from "@/lib/draft-year";
import { BIG_BOARD_SUBHEADING_KEY } from "@/lib/site-settings";

const MAX_LENGTH = 400;

/**
 * Set the sub-heading under "The Big Board" for one draft class. Empty text goes
 * back to the automatic sub-heading. {count} and {sources} are filled in on the page.
 */
export async function setBigBoardSubheading(
  year: number,
  text: string,
): Promise<{ error?: string }> {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) return { error: "Unauthorized" };
  if (!(VALID_YEARS as readonly number[]).includes(year)) return { error: `Unknown draft year ${year}` };

  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length > MAX_LENGTH) return { error: `Keep it under ${MAX_LENGTH} characters (now ${clean.length}).` };

  const { data, error: readErr } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", BIG_BOARD_SUBHEADING_KEY)
    .maybeSingle();
  if (readErr) return { error: readErr.message };

  const next: Record<string, string> = { ...((data?.value as Record<string, string> | null) ?? {}) };
  if (clean) next[String(year)] = clean;
  else delete next[String(year)];

  const { error } = await supabase
    .from("site_settings")
    .upsert({ key: BIG_BOARD_SUBHEADING_KEY, value: next, updated_at: new Date().toISOString() });
  if (error) return { error: error.message };

  revalidatePath("/");
  return {};
}

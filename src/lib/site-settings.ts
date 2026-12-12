import "server-only";
import { cache } from "react";
import { supabase } from "@/lib/supabase";
import { BIG_BOARD_BUILD_KEY, readBigBoardBuild, type BigBoardBuild } from "@/lib/consensusBoard";

// Admin switches stored in the site_settings table
// (supabase/migrations/20261214_site_settings.sql).

export const HIDDEN_BOARD_YEARS_KEY = "position_boards_hidden_years";

/**
 * Draft years whose Position Boards only the admin can see. `ready` is false
 * until the site_settings migration has been run; until then nothing is hidden.
 * Cached per request so the layout and the page share one query.
 */
export const getHiddenBoardYears = cache(async (): Promise<{ years: number[]; ready: boolean }> => {
  const { data, error } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", HIDDEN_BOARD_YEARS_KEY)
    .maybeSingle();
  if (error) return { years: [], ready: false };
  const value = data?.value;
  const years = Array.isArray(value) ? value.filter((y): y is number => typeof y === "number") : [];
  return { years, ready: true };
});

export async function arePositionBoardsHidden(year: number): Promise<boolean> {
  return (await getHiddenBoardYears()).years.includes(year);
}

/** The last Bleacher Report big board article imported (a URL string). */
export const BR_BOARD_URL_KEY = "bleacher_report_board_url";

/** A setting's stored value, or null when it is unset or the table is missing. */
export async function getSiteSetting(key: string): Promise<unknown> {
  const { data, error } = await supabase.from("site_settings").select("value").eq("key", key).maybeSingle();
  return error || !data ? null : data.value;
}

/** Admin-written sub-heading under "The Big Board", per draft year: { "2027": "…" }. */
export const BIG_BOARD_SUBHEADING_KEY = "big_board_subheading";

/** The admin's sub-heading template for this class, or null to use the automatic one. */
export async function getBigBoardSubheading(year: number): Promise<string | null> {
  const { data, error } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", BIG_BOARD_SUBHEADING_KEY)
    .maybeSingle();
  if (error || !data) return null;
  const text = (data.value as Record<string, unknown> | null)?.[String(year)];
  return typeof text === "string" && text.trim() ? text : null;
}

/** How this class's consensus board was last built (Admin › Boards › Rebuild), or null. */
export async function getBigBoardBuild(year: number): Promise<BigBoardBuild | null> {
  const { data, error } = await supabase
    .from("site_settings")
    .select("value")
    .eq("key", BIG_BOARD_BUILD_KEY)
    .maybeSingle();
  if (error || !data) return null;
  return readBigBoardBuild(data.value, year);
}

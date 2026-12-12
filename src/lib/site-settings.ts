import "server-only";
import { cache } from "react";
import { supabase } from "@/lib/supabase";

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

"use server";

// Birth dates from Wikidata. The lookup and writes are in
// src/lib/wikidata/birthDates.ts; this file adds the admin check and revalidation.
// "use server": only async functions and types are exported.

import { createSupabaseServer, isAdminUser } from "@/lib/supabase-server";
import { revalidatePath } from "next/cache";
import { buildBirthDatePreview, importBirthDates, type BirthDatePreview } from "@/lib/wikidata/birthDates";

async function adminClient() {
  const supabase = await createSupabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!isAdminUser(user)) throw new Error("Unauthorized");
  return supabase;
}

/** Look up the class's players on Wikidata and compare with the birth dates the site has. */
export async function previewBirthDates(draftYear: number): Promise<BirthDatePreview> {
  const db = await adminClient();
  return buildBirthDatePreview(db, draftYear);
}

/** Save Wikidata birth dates for players who have none (one step of up to 200). */
export async function importBirthDatesStep(
  draftYear: number,
  items: Array<{ playerId: string; dob: string }>,
): Promise<{ added: number; skipped: string[]; errors: string[] }> {
  const db = await adminClient();
  return importBirthDates(db, draftYear, items);
}

export async function finishBirthDatesImport(): Promise<void> {
  await adminClient();
  for (const path of ["/", "/players", "/boards", "/admin"]) revalidatePath(path);
  revalidatePath("/player/[slug]", "page");
}

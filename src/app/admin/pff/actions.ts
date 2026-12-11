"use server";

// Server actions for /admin/pff. Each one checks the caller is the admin, then
// delegates to lib/pff/sync.ts with a service-role client (pff_sync_* tables
// have RLS on with no policies).

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { createSupabaseServer } from "@/lib/supabase-server";
import * as sync from "@/lib/pff/sync";

export type { RunSummary, TaskState, StepResult, Preview, PreviewPlayer, ApplyResult } from "@/lib/pff/sync";

function createServiceClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
}

async function requireAdmin() {
  const auth = await createSupabaseServer();
  const { data: { user } } = await auth.auth.getUser();
  const adminEmail = process.env.ADMIN_EMAIL;
  if (!user || !adminEmail || user.email !== adminEmail) throw new Error("Unauthorized");
  return createServiceClient();
}

export async function listRuns() {
  return sync.listRuns(await requireAdmin());
}

export async function createRun(draftYear: number) {
  if (![2026, 2027].includes(draftYear)) throw new Error("Unsupported draft year.");
  return sync.createRun(await requireAdmin(), draftYear);
}

export async function runStep(id: string) {
  return sync.runStep(await requireAdmin(), id);
}

export async function retryFailed(id: string) {
  return sync.retryFailed(await requireAdmin(), id);
}

export async function getPreview(id: string) {
  return sync.getPreview(await requireAdmin(), id);
}

export async function rejectMatch(id: string, playerId: string) {
  return sync.rejectMatch(await requireAdmin(), id, playerId);
}

export async function applyRun(id: string) {
  const result = await sync.applyRun(await requireAdmin(), id);
  for (const path of ["/", "/players", "/player", "/boards", "/admin/pff"]) revalidatePath(path, "layout");
  return result;
}

export async function deleteRun(id: string) {
  return sync.deleteRun(await requireAdmin(), id);
}

// Endpoint for the PFF Big Board collector (public/pff-board-collector.js),
// which runs in the admin's signed-in browser tab on pff.com and posts the
// board and each player's modal data here.
//
// Auth is the run code created on /admin/pff-board (sent as a Bearer token and
// matched by SHA-256 hash), not a login cookie: the request comes from the PFF
// page, where the admin site's cookies aren't available. Codes expire after 24
// hours and a run stops accepting data once it has been imported.
//
// CORS only allows pff.com. Nothing here writes player records; players are
// staged until the admin imports them from the admin page.

import { createHash } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizeCode } from "@/lib/draftbuzz/mapping";
import { sanitizeEntry, sanitizeProfile } from "@/lib/pffBoard/mapping";

export const dynamic = "force-dynamic";

const ALLOWED_ORIGINS = new Set(["https://www.pff.com", "https://pff.com"]);
const MAX_BATCH = 25;
const MAX_MANIFEST = 1500;

function corsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function json(origin: string | null, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...corsHeaders(origin) },
  });
}

export async function OPTIONS(request: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(request.headers.get("origin")) });
}

function db(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
}

async function receivedIds(client: SupabaseClient, runId: string): Promise<number[]> {
  const ids: number[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from("pff_board_profiles").select("pff_id").eq("run_id", runId).range(from, from + 999);
    if (error) throw new Error(error.message);
    ids.push(...(data ?? []).map((r) => r.pff_id));
    if (!data || data.length < 1000) break;
  }
  return ids;
}

async function countReceived(client: SupabaseClient, runId: string): Promise<number> {
  const { count } = await client.from("pff_board_profiles").select("id", { count: "exact", head: true }).eq("run_id", runId);
  return count ?? 0;
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(origin, 403, { error: "Origin not allowed." });

  const auth = request.headers.get("authorization") ?? "";
  const code = normalizeCode(auth.replace(/^Bearer\s+/i, ""));
  if (code.length !== 12) return json(origin, 401, { error: "Missing or malformed run code." });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json(origin, 400, { error: "Invalid JSON." });
  }

  const client = db();
  const { data: run, error: runErr } = await client
    .from("pff_board_runs")
    .select("id, draft_year, status, expires_at, manifest")
    .eq("code_hash", createHash("sha256").update(code).digest("hex"))
    .maybeSingle();
  if (runErr) return json(origin, 500, { error: "Could not look up run." });
  if (!run) return json(origin, 401, { error: "That run code isn't valid. Create a new run on your admin page." });
  if (new Date(run.expires_at).getTime() < Date.now()) return json(origin, 401, { error: "That run code has expired. Create a new run on your admin page." });
  if (run.status === "imported") return json(origin, 409, { error: "This run was already imported. Create a new run to collect again." });

  const now = new Date().toISOString();

  try {
    switch (body.action) {
      case "start": {
        return json(origin, 200, {
          runId: run.id,
          draftYear: run.draft_year,
          manifest: Array.isArray(run.manifest) ? run.manifest : null,
          received: await receivedIds(client, run.id),
        });
      }

      case "manifest": {
        if (Array.isArray(run.manifest)) return json(origin, 200, { ok: true, alreadySet: true });
        const seen = new Set<number>();
        const entries = (Array.isArray(body.entries) ? body.entries : []).slice(0, MAX_MANIFEST)
          .map(sanitizeEntry)
          .filter((e): e is NonNullable<typeof e> => e !== null && !seen.has(e.pffId) && !!seen.add(e.pffId));
        if (entries.length === 0) return json(origin, 400, { error: "The board contained no valid players." });
        const { error } = await client.from("pff_board_runs").update({
          manifest: entries,
          board_updated_at: typeof body.updatedAt === "string" ? body.updatedAt.slice(0, 40) : null,
          players_expected: entries.length,
          updated_at: now,
        }).eq("id", run.id);
        if (error) throw new Error(error.message);
        return json(origin, 200, { ok: true, expected: entries.length });
      }

      case "batch": {
        const raw = Array.isArray(body.profiles) ? body.profiles : [];
        if (raw.length > MAX_BATCH) return json(origin, 413, { error: `At most ${MAX_BATCH} players per batch.` });
        const profiles = raw.map(sanitizeProfile).filter((p): p is NonNullable<typeof p> => p !== null);
        if (profiles.length) {
          const { error } = await client.from("pff_board_profiles").upsert(
            profiles.map((p) => ({
              run_id: run.id, pff_id: p.pffId, rank: p.rank, data: p, received_at: now,
              player_id: null, import_status: null, import_note: null,
            })),
            { onConflict: "run_id,pff_id" },
          );
          if (error) throw new Error(error.message);
        }
        const received = await countReceived(client, run.id);
        await client.from("pff_board_runs").update({ players_received: received, updated_at: now }).eq("id", run.id);
        return json(origin, 200, { accepted: profiles.length, rejected: raw.length - profiles.length, received });
      }

      case "finish": {
        const received = await countReceived(client, run.id);
        const { error } = await client.from("pff_board_runs")
          .update({ status: "collected", collected_at: now, players_received: received, updated_at: now })
          .eq("id", run.id);
        if (error) throw new Error(error.message);
        return json(origin, 200, { ok: true, received });
      }

      default:
        return json(origin, 400, { error: "Unknown action." });
    }
  } catch (e) {
    return json(origin, 500, { error: e instanceof Error ? e.message : "Server error." });
  }
}

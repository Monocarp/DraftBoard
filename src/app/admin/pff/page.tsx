import { requireAdmin } from "@/lib/supabase-server";
import { PffSyncManager } from "./PffSyncManager";

// Server actions invoked from this page inherit these settings. A fetch step
// runs three PFF reports in parallel (each 30–60 s, capped at 200 s); 300 s is
// the Vercel Hobby maximum.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default async function PffPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">PFF Sync</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Pull grades, stats and snap alignments for the draft class from the PFF Premium Stats API,
          check who matched, then write them to player profiles. Replaces uploading the PFF_Stats
          spreadsheet; Big Board scouting text still comes from the PFF Big Board upload.
        </p>
      </header>
      <PffSyncManager />
    </div>
  );
}

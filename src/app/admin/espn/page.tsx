import { requireAdmin } from "@/lib/supabase-server";
import { ESPNCollector } from "./ESPNCollector";

// Each import step writes 25 players (ranks, bio, grade, analysis).
export const maxDuration = 120;

export default async function ESPNRankingsPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">ESPN Best Available</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Collect ESPN&apos;s best available rankings with a bookmarklet and import them as the ESPN source.
        </p>
      </header>

      <ESPNCollector />
    </div>
  );
}

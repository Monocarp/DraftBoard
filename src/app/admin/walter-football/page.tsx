import { requireAdmin } from "@/lib/supabase-server";
import { WalterFootballManager } from "./WalterFootballManager";

// Each import call fetches up to 10 report pages; give it room.
export const maxDuration = 300;

export default async function WalterFootballPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Walter Football Profiles</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Scrape scouting reports from walterfootball.com and import them into Supabase.
        </p>
      </header>

      <WalterFootballManager />
    </div>
  );
}

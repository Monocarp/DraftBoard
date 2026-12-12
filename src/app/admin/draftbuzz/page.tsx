import { requireAdmin } from "@/lib/supabase-server";
import { DraftBuzzManager } from "./DraftBuzzManager";

// Import steps call the existing DraftBuzz importer ~40 profiles at a time.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default async function DraftBuzzPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">DraftBuzz</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Collect every NFL Draft Buzz profile from your own browser, review what came back, then import it
          into player profiles through the same importer the DraftBuzz spreadsheet upload uses.
        </p>
      </header>
      <DraftBuzzManager />
    </div>
  );
}

import { requireAdmin } from "@/lib/supabase-server";
import { PffBoardManager } from "./PffBoardManager";

// Import steps call the existing PFF Big Board importer ~40 players at a time.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default async function PffBoardPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">PFF Big Board</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Collect PFF&apos;s Big Board — ranks, bios and scouting reports — from your own signed-in browser, review how
          it matches your board, then import it through the same importer the PFF Big Board spreadsheet upload uses.
        </p>
      </header>
      <PffBoardManager />
    </div>
  );
}

import { requireAdmin } from "@/lib/supabase-server";
import { getPendingData } from "./actions";
import { PendingPlayersManager } from "./PendingPlayersManager";

export const revalidate = 0;

export default async function PendingPlayersPage() {
  await requireAdmin();
  const { pending, players, pendingCount } = await getPendingData();

  return (
    <div className="space-y-6">
      <header>
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Needs attention</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Pending Players</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          These names were uploaded but couldn&apos;t be matched to any existing player.
          Map each to an existing player (adds a name correction) or create a new player row.
        </p>
      </header>

      {pendingCount > 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-good">Pending</span>
          {pendingCount} unresolved name{pendingCount !== 1 ? "s" : ""} need attention.
        </div>
      )}

      <PendingPlayersManager initialPending={pending} players={players} />
    </div>
  );
}

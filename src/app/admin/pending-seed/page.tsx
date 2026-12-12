import { requireAdmin } from "@/lib/supabase-server";
import { getPendingSeedData } from "./actions";
import { PendingSeedManager } from "./PendingSeedManager";

export const revalidate = 0;

export default async function PendingSeedPage() {
  await requireAdmin();
  const { pending, players, pendingCount } = await getPendingSeedData();

  return (
    <div className="space-y-6">
      <header>
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Needs attention</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Pending Seed Players</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          These 2027 players couldn&apos;t be auto-seeded due to duplicate names. Create each as
          a new player (rename to break the slug conflict) or map to an existing 2027 player.
        </p>
      </header>

      {pendingCount > 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-good">Pending</span>
          {pendingCount} unresolved player{pendingCount !== 1 ? "s" : ""} need attention.
        </div>
      )}

      <PendingSeedManager initialPending={pending} players={players} />
    </div>
  );
}

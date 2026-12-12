import { requireAdmin } from "@/lib/supabase-server";
import { getSourcePriorities } from "./actions";
import { PriorityManager } from "./PriorityManager";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bio Source Priorities — Admin" };

export default async function PrioritiesPage() {
  await requireAdmin();
  const entries = await getSourcePriorities();

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Data quality</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Bio Source Priorities</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Manage which data sources take precedence for player bio fields (height, weight, age, year, etc.).
          Higher priority sources win when multiple sources provide the same field.
        </p>
      </header>

      <PriorityManager entries={entries} />
    </div>
  );
}

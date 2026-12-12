import { requireAdmin } from "@/lib/supabase-server";
import { getCollegeReviewData } from "./actions";
import { CollegeReviewManager } from "./CollegeReviewManager";

export const revalidate = 0;

export default async function CollegeReviewPage() {
  await requireAdmin();
  const { pending, canonicals } = await getCollegeReviewData();

  return (
    <div className="space-y-6">
      <header>
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Needs attention</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">College Review</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          School names that couldn&apos;t be auto-normalized. Map each to a canonical name to
          back-fill existing players and prevent future mismatches.
        </p>
      </header>

      {pending.length > 0 && (
        <div className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-good">Pending</span>
          {pending.length} school name{pending.length !== 1 ? "s" : ""} need attention.
        </div>
      )}

      <CollegeReviewManager initialPending={pending} canonicals={canonicals} />
    </div>
  );
}

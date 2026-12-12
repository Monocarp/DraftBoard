import { requireAdmin } from "@/lib/supabase-server";
import { getSourceDates } from "./actions";
import { SourceDatesManager } from "./SourceDatesManager";

export const metadata = { title: "Source Dates — Admin" };

export default async function SourceDatesPage() {
  await requireAdmin();
  const dates = await getSourceDates();

  const rankings = dates.filter((d) => d.source_type === "ranking");
  const mocks = dates.filter((d) => d.source_type === "mock");

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Data quality</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Source Dates</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Track when each ranking or mock draft source was last updated. Dates auto-update when you upload new data.
        </p>
      </header>

      <SourceDatesManager rankings={rankings} mocks={mocks} />
    </div>
  );
}

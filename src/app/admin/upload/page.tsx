import { createSupabaseServer, requireAdmin } from "@/lib/supabase-server";
import { UploadManager } from "./UploadManager";

export const metadata = { title: "Upload Data — Admin" };

export default async function UploadPage() {
  await requireAdmin();
  const supabase = await createSupabaseServer();

  // Pre-fetch existing source counts per data type for the overview
  const [
    { count: rankingsCount },
    { count: posRankingsCount },
    { count: adpCount },
    { count: mocksCount },
    { count: sourceDatesCount },
  ] = await Promise.all([
    supabase.from("rankings").select("id", { count: "exact", head: true }),
    supabase.from("positional_rankings").select("id", { count: "exact", head: true }),
    supabase.from("adp_entries").select("id", { count: "exact", head: true }),
    supabase.from("mock_picks").select("id", { count: "exact", head: true }),
    supabase.from("source_dates").select("id", { count: "exact", head: true }),
  ]);

  const stats = {
    rankings: rankingsCount ?? 0,
    positional_rankings: posRankingsCount ?? 0,
    adp: adpCount ?? 0,
    mocks: mocksCount ?? 0,
    source_dates: sourceDatesCount ?? 0,
  };

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Upload Data</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Import rankings, ADP, mocks, and other data from CSV or Excel files.
        </p>
      </header>

      {/* Current data overview */}
      <dl className="mb-8 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-rule py-4 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: "Rankings", count: stats.rankings },
          { label: "Pos. Rankings", count: stats.positional_rankings },
          { label: "ADP", count: stats.adp },
          { label: "Mocks", count: stats.mocks },
          { label: "Source Dates", count: stats.source_dates },
        ].map((s) => (
          <div key={s.label}>
            <dt className="label-caps text-[11px] text-muted">{s.label}</dt>
            <dd className="mt-1 font-serif text-[28px] leading-none tabular-nums text-ink">{s.count.toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <UploadManager />
    </div>
  );
}

import { getCorrections, ensureCorrectionsTable } from "./actions";
import { createSupabaseServer, requireAdmin } from "@/lib/supabase-server";
import { CorrectionsManager } from "./CorrectionsManager";

export const metadata = { title: "Name Corrections — Admin" };

export default async function CorrectionsPage() {
  await requireAdmin();
  // Check if table exists
  const tableCheck = await ensureCorrectionsTable();

  if (!tableCheck.exists) {
    return (
      <div>
        <PageHeader />
        <section className="border-t border-ink pt-4">
          <h2 className="label-caps text-[13px] text-ink">
            <span className="mr-2 text-grade-good">Warning</span>
            Table Setup Required
          </h2>
          <p className="mt-2 mb-4 font-serif text-[15px] text-ink">
            The <code className="font-mono text-[13px]">name_corrections</code> table needs to be created in Supabase.
          </p>
          <pre className="overflow-x-auto whitespace-pre-wrap border border-rule bg-paper-light p-3 font-mono text-[12.5px] leading-relaxed text-ink">
            {tableCheck.error?.split("\n\n")[1]}
          </pre>
        </section>
      </div>
    );
  }

  // Fetch corrections with player names
  const corrections = await getCorrections();

  // Build a map of slug → player name
  const supabase = await createSupabaseServer();
  const slugs = [...new Set(corrections.map((c) => c.canonical_slug))];
  const playerMap: Record<string, string> = {};

  if (slugs.length > 0) {
    // Fetch in batches of 100
    for (let i = 0; i < slugs.length; i += 100) {
      const batch = slugs.slice(i, i + 100);
      const { data } = await supabase
        .from("players")
        .select("slug, name")
        .in("slug", batch);
      for (const p of data ?? []) {
        playerMap[p.slug] = p.name;
      }
    }
  }

  const enriched = corrections.map((c) => ({
    ...c,
    canonical_name: playerMap[c.canonical_slug] || c.canonical_slug,
  }));

  return (
    <div>
      <PageHeader description="Map variant player names to their canonical version. Applied automatically during data uploads." />

      <CorrectionsManager corrections={enriched} />
    </div>
  );
}

function PageHeader({ description }: { description?: string }) {
  return (
    <header className="mb-6">
      <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Data quality</p>
      <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Name Corrections</h1>
      {description && <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">{description}</p>}
    </header>
  );
}

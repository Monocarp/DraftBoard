import { requireAdmin } from "@/lib/supabase-server";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import { AdminPlayerList } from "./AdminPlayerList";

function createServiceClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  await requireAdmin();
  const { year } = await searchParams;
  const draftYear = year === "2027" ? 2027 : 2026;

  const db = createServiceClient();

  // Paginate through all players for the selected draft year
  const allPlayers: Record<string, unknown>[] = [];
  let page = 0;
  while (true) {
    const { data } = await db
      .from("players")
      .select("id, name, slug, position, college, year, projected_round, overview, draft_year")
      .eq("draft_year", draftYear)
      .order("name")
      .range(page * 1000, page * 1000 + 999);
    if (!data || data.length === 0) break;
    allPlayers.push(...data);
    if (data.length < 1000) break;
    page++;
  }

  // Mark which players have profiles (non-empty overview)
  const playerList = allPlayers.map((p) => ({
    id: p.id as string,
    name: p.name as string,
    slug: p.slug as string,
    position: (p.position as string) ?? null,
    college: (p.college as string) ?? null,
    year: (p.year as string) ?? null,
    projected_round: (p.projected_round as string) ?? null,
    hasProfile: p.overview != null && JSON.stringify(p.overview) !== "{}",
  }));

  return (
    <div>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Players &amp; boards</p>
          <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Player Management</h1>
          <p className="mt-1 font-serif text-base italic text-muted">
            {playerList.length} players · {playerList.filter((p) => p.hasProfile).length} with profiles
          </p>
        </div>
        <Link
          href="/admin/player/new"
          className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent"
        >
          + New Player
        </Link>
      </header>

      {/* Draft year tabs */}
      <div role="group" aria-label="Draft class" className="mb-5 flex gap-0.5">
        {[2026, 2027].map((y) => (
          <a
            key={y}
            href={`/admin?year=${y}`}
            aria-current={draftYear === y ? "page" : undefined}
            className={`label-caps px-3 py-2 text-[13px] transition-colors ${
              draftYear === y ? "bg-ink text-paper" : "text-muted hover:bg-paper-deep hover:text-ink"
            }`}
          >
            {y}
          </a>
        ))}
      </div>

      <AdminPlayerList players={playerList} />
    </div>
  );
}

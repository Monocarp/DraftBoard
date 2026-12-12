import { createSupabaseServer, requireAdmin } from "@/lib/supabase-server";
import { getActiveDraftYear } from "@/lib/draft-year";
import { getBigBoardBuild } from "@/lib/site-settings";
import { BigBoardEditor } from "./BigBoardEditor";

export default async function AdminBoardsPage() {
  await requireAdmin();
  const supabase = await createSupabaseServer();
  // Follows the site's 2026/2027 toggle, like the public boards
  const draftYear = await getActiveDraftYear();

  const build = await getBigBoardBuild(draftYear);
  const { data: entries } = await supabase
    .from("board_entries")
    .select("id, board_type, rank, player_id, players!inner(slug, name, position, college, draft_year)")
    .eq("players.draft_year", draftYear)
    .order("rank");

  const boards = {
    consensus: [] as Array<{ id: string; rank: number; playerName: string; position: string | null; college: string | null; slug: string }>,
    bengals: [] as Array<{ id: string; rank: number; playerName: string; position: string | null; college: string | null; slug: string }>,
    expanded: [] as Array<{ id: string; rank: number; playerName: string; position: string | null; college: string | null; slug: string }>,
  };

  for (const e of entries ?? []) {
    const p = e.players as unknown as { slug: string; name: string; position: string | null; college: string | null };
    const entry = {
      id: e.id as string,
      rank: e.rank as number,
      playerName: p.name,
      position: p.position,
      college: p.college,
      slug: p.slug,
    };
    const bt = e.board_type as keyof typeof boards;
    if (boards[bt]) boards[bt].push(entry);
  }

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Players &amp; boards</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Board Editor: {draftYear} class</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Switch classes with the year toggle at the top. Drag to reorder, search to add, ✕ to remove.{" "}
          <a
            href="/admin/boards/positions"
            className="not-italic text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
          >
            Position Boards →
          </a>
        </p>
      </header>

      <BigBoardEditor boards={boards} draftYear={draftYear} build={build} />
    </div>
  );
}

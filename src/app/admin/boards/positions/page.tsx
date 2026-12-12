import { createSupabaseServer, requireAdmin } from "@/lib/supabase-server";
import { getActiveDraftYear, VALID_YEARS } from "@/lib/draft-year";
import { getHiddenBoardYears } from "@/lib/site-settings";
import { PositionBoardEditor } from "./PositionBoardEditor";
import { BoardVisibilityPanel } from "./BoardVisibilityPanel";

export default async function AdminPositionBoardsPage() {
  await requireAdmin();
  const supabase = await createSupabaseServer();
  // Follows the site's 2026/2027 toggle, like the public boards
  const draftYear = await getActiveDraftYear();
  const hidden = await getHiddenBoardYears();

  const { data: entries } = await supabase
    .from("position_board_entries")
    .select("id, position_group, pos_rank, player_id, players!inner(slug, name, position, college, draft_year)")
    .eq("players.draft_year", draftYear)
    .order("pos_rank");

  const groups: Record<string, Array<{
    id: string;
    rank: number;
    playerName: string;
    position: string | null;
    college: string | null;
    slug: string;
  }>> = {};

  for (const e of entries ?? []) {
    const p = e.players as unknown as { slug: string; name: string; position: string | null; college: string | null };
    const group = e.position_group as string;
    if (!groups[group]) groups[group] = [];
    groups[group].push({
      id: e.id as string,
      rank: e.pos_rank as number,
      playerName: p.name,
      position: p.position,
      college: p.college,
      slug: p.slug,
    });
  }

  // Sort group keys in a sensible order. Every standard group gets a tab, even
  // an empty one, so a new class's boards can be started from scratch.
  const groupOrder = ["QB", "RB", "WR", "TE", "OT", "IOL", "ED", "DT", "LB", "CB", "SAF"];
  for (const g of groupOrder) groups[g] ??= [];
  const sortedGroupNames = Object.keys(groups).sort((a, b) => {
    const ai = groupOrder.indexOf(a);
    const bi = groupOrder.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Players &amp; boards</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Position Board Editor: {draftYear} class</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Switch classes with the year toggle at the top. Drag to reorder within each position group.{" "}
          <a
            href="/admin/boards"
            className="not-italic text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
          >
            ← Big Boards
          </a>
        </p>
      </header>

      <BoardVisibilityPanel years={VALID_YEARS} hiddenYears={hidden.years} ready={hidden.ready} />

      <PositionBoardEditor groups={groups} groupOrder={sortedGroupNames} draftYear={draftYear} />
    </div>
  );
}

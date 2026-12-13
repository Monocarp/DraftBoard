import { createSupabaseServer, requireAdmin } from "@/lib/supabase-server";
import { getActiveDraftYear } from "@/lib/draft-year";
import { INJURY_MODEL, type InjuryRow } from "@/lib/injuries/research";
import { InjuryResearchPanel, type InjuryCandidate } from "./InjuryResearchPanel";

// Each player's research takes about a minute and a half (several web searches).
export const maxDuration = 300;

export default async function InjuriesPage() {
  await requireAdmin();
  const db = await createSupabaseServer();
  // Follows the site's 2026/2027 toggle
  const draftYear = await getActiveDraftYear();

  const [{ data: players }, { data: board }] = await Promise.all([
    db.from("players").select("id, name, slug, position, college").eq("draft_year", draftYear).order("name"),
    db.from("board_entries").select("player_id, rank, players!inner(draft_year)")
      .eq("board_type", "consensus").eq("players.draft_year", draftYear).order("rank"),
  ]);

  // injury_history grows past PostgREST's 1,000-row page once a class is researched.
  const injuries = new Map<string, InjuryRow[]>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("injury_history")
      .select("player_id, detail, recovery_time, year").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      const list = injuries.get(r.player_id) ?? [];
      list.push({ detail: r.detail, recovery_time: r.recovery_time, year: r.year });
      injuries.set(r.player_id, list);
    }
    if (!data || data.length < 1000) break;
  }

  const boardRank = new Map((board ?? []).map((b) => [b.player_id as string, b.rank as number]));
  const candidates: InjuryCandidate[] = (players ?? [])
    .map((p) => ({
      id: p.id as string,
      name: p.name as string,
      slug: p.slug as string,
      position: p.position as string | null,
      college: p.college as string | null,
      boardRank: boardRank.get(p.id as string) ?? null,
      injuries: injuries.get(p.id as string) ?? [],
    }))
    // Big Board order first, then the rest of the class by name
    .sort((a, b) => (a.boardRank ?? Infinity) - (b.boardRank ?? Infinity) || a.name.localeCompare(b.name));

  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">
          Injury History: {draftYear} class
        </h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Claude ({INJURY_MODEL}) searches the web for each player&apos;s injuries and writes them in the site&apos;s format,
          with sources. New injuries are saved as each player finishes; anything that would change or remove injuries already
          on the site waits for you. Every save can be undone here.
        </p>
      </header>

      <InjuryResearchPanel key={draftYear} draftYear={draftYear} players={candidates} />
    </div>
  );
}

import { getPlayers } from "@/lib/data";
import PlayerGrid from "@/components/PlayerGrid";
import { getActiveDraftYear, siteTitle } from "@/lib/draft-year";

export const dynamic = "force-dynamic";

export async function generateMetadata() {
  return {
    title: await siteTitle("All Players"),
    description: `Browse every scouted player for the ${await getActiveDraftYear()} NFL Draft.`,
  };
}

export default async function PlayersPage() {
  const [players, year] = await Promise.all([getPlayers(), getActiveDraftYear()]);
  return (
    <div>
      <header className="mb-8 sm:mb-10">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">{year} NFL Draft · Directory</p>
        <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
          All Players
        </h1>
        <p className="mt-3 max-w-2xl font-serif text-lg italic leading-relaxed text-muted">
          {players.length} players with detailed scouting profiles.
        </p>
      </header>
      <PlayerGrid players={players} />
    </div>
  );
}

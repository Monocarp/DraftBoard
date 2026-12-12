import { requireAdmin } from "@/lib/supabase-server";
import { getActiveDraftYear } from "@/lib/draft-year";
import { BirthDatesPanel } from "./BirthDatesPanel";

// The Wikidata lookup runs several queries (about 15 seconds for 700 players).
export const maxDuration = 120;

export default async function BirthDatesPage() {
  await requireAdmin();
  // Follows the site's 2026/2027 toggle
  const draftYear = await getActiveDraftYear();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Birth Dates: {draftYear} class</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Fill in missing birth dates from Wikidata, the open database behind Wikipedia. Ages on the boards and player
          pages are worked out from birth dates: as of today, or as of draft day once a class has been drafted.
        </p>
      </header>

      <BirthDatesPanel key={draftYear} draftYear={draftYear} />
    </div>
  );
}

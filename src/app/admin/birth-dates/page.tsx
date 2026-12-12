import { getActiveDraftYear } from "@/lib/draft-year";
import { BirthDatesPanel } from "./BirthDatesPanel";

// The Wikidata lookup runs several queries (about 15 seconds for 700 players).
export const maxDuration = 120;

export default async function BirthDatesPage() {
  // Follows the site's 2026/2027 toggle
  const draftYear = await getActiveDraftYear();
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">Birth Dates: {draftYear} class</h1>
        <p className="text-sm text-gray-400 mt-1">
          Fill in missing birth dates from Wikidata, the open database behind Wikipedia. Ages on the boards and player
          pages are worked out from birth dates: as of today, or as of draft day once a class has been drafted.
        </p>
      </div>

      <BirthDatesPanel key={draftYear} draftYear={draftYear} />
    </div>
  );
}

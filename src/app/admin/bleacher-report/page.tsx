import { requireAdmin } from "@/lib/supabase-server";
import { BR_BOARD_URL_KEY, getSiteSetting } from "@/lib/site-settings";
import { BRImporter } from "./BRImporter";

// The preview downloads the article (~2 MB) and the board widget; each report
// step loads 6 reports (~2 MB each, 2 at a time, with retries).
export const maxDuration = 300;

export default async function BleacherReportPage() {
  await requireAdmin();
  const saved = await getSiteSetting(BR_BOARD_URL_KEY);
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">Bleacher Report Big Board</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Pull the B/R NFL Scouting Dept.&apos;s big board and scouting reports and import them as the Bleacher Report source.
        </p>
      </header>

      <BRImporter initialUrl={typeof saved === "string" ? saved : ""} />
    </div>
  );
}

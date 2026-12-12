import { requireAdmin } from "@/lib/supabase-server";
import { RankingImportPanel } from "../RankingImportPanel";
import { fetchCBSRankingsPreview, finishCBSRankingsImport, importCBSRankingsStep } from "./actions";

// The preview downloads a ~4 MB page; each import step writes 25 players.
export const maxDuration = 120;

export default async function CBSRankingsPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">CBS Prospect Rankings</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Pull CBS Sports&apos; prospect rankings and import them as the CBS ranking source.
        </p>
      </header>

      <RankingImportPanel
        label="CBS"
        description={
          "Reads CBS's prospect rankings page, which always shows the current draft class, and matches each player to "
          + "your board for that class. Saves CBS's rank as the CBS overall rank, its position rank (within CBS's own "
          + "position labels, such as DL or OL) as the CBS position rank, and height, weight and class year as CBS bio "
          + "data, which the usual priority rules weigh against other sources. Players not on your board are listed, "
          + "not added. A new import replaces the last one: players CBS no longer lists lose their CBS ranks."
        }
        fetchPreview={fetchCBSRankingsPreview}
        importStep={importCBSRankingsStep}
        finish={finishCBSRankingsImport}
      />
    </div>
  );
}

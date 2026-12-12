import { requireAdmin } from "@/lib/supabase-server";
import { RankingImportPanel } from "../RankingImportPanel";
import { fetchPFSNBoardPreview, finishPFSNBoardImport, importPFSNBoardStep } from "./actions";
import { PFSNProfilesPanel } from "./PFSNProfilesPanel";

// The preview downloads the board page; each board step writes 25 players, and
// each profile step loads 6 profiles (1–4 MB each, 2 at a time, with retries).
export const maxDuration = 300;

export default async function PFSNBoardPage() {
  await requireAdmin();
  return (
    <div>
      <header className="mb-6">
        <p className="label-caps text-xs tracking-[0.14em] text-accent">Admin · Import data</p>
        <h1 className="mt-2 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.015em] text-ink">PFSN Big Board</h1>
        <p className="mt-1 max-w-3xl font-serif text-base italic text-muted">
          Pull Pro Football Network&apos;s big board and player profiles and import them as the PFSN source.
        </p>
      </header>

      <RankingImportPanel
        label="PFSN"
        description={
          "Reads PFN's big board, which always shows the current draft class (the whole board, not only the 100 players "
          + "the page's table shows), and matches each player to your board for that class. Saves PFN's rank as the PFSN "
          + "overall rank, its position rank (within PFN's own position labels, such as OC or NB) as the PFSN position "
          + "rank, and height, weight and class year as PFSN bio data, which the usual priority rules weigh against "
          + "other sources. The PFSN date is the board's own \"last updated\" date. Players not on your board are listed, "
          + "not added. A new import replaces the last one: players PFN no longer ranks lose their PFSN ranks."
        }
        fetchPreview={fetchPFSNBoardPreview}
        importStep={importPFSNBoardStep}
        finish={finishPFSNBoardImport}
      />

      <div className="mt-10">
        <PFSNProfilesPanel />
      </div>
    </div>
  );
}

import { RankingImportPanel } from "../RankingImportPanel";
import { fetchCBSRankingsPreview, finishCBSRankingsImport, importCBSRankingsStep } from "./actions";

// The preview downloads a ~4 MB page; each import step writes 25 players.
export const maxDuration = 120;

export default function CBSRankingsPage() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">CBS Prospect Rankings</h1>
        <p className="text-sm text-gray-400 mt-1">
          Pull CBS Sports&apos; prospect rankings and import them as the CBS ranking source.
        </p>
      </div>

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

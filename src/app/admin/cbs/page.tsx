import { CBSRankingsPanel } from "./CBSRankingsPanel";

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

      <CBSRankingsPanel />
    </div>
  );
}

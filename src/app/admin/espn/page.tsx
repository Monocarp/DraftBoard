import { ESPNCollector } from "./ESPNCollector";

// Each import step writes 25 players (ranks, bio, grade, analysis).
export const maxDuration = 120;

export default function ESPNRankingsPage() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">ESPN Best Available</h1>
        <p className="text-sm text-gray-400 mt-1">
          Collect ESPN&apos;s best available rankings with a bookmarklet and import them as the ESPN source.
        </p>
      </div>

      <ESPNCollector />
    </div>
  );
}

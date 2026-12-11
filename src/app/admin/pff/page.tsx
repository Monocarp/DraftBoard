import { PffSyncManager } from "./PffSyncManager";

// Server actions invoked from this page inherit these settings. A fetch step
// runs three PFF reports in parallel (each 30–60 s, capped at 200 s); 300 s is
// the Vercel Hobby maximum.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default function PffPage() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">PFF Sync</h1>
        <p className="text-sm text-gray-400 mt-1">
          Pull grades, stats and snap alignments for the draft class from the PFF Premium Stats API,
          check who matched, then write them to player profiles. Replaces uploading the PFF_Stats
          spreadsheet; Big Board scouting text still comes from the PFF Big Board upload.
        </p>
      </div>
      <PffSyncManager />
    </div>
  );
}

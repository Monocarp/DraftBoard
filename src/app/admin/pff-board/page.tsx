import { PffBoardManager } from "./PffBoardManager";

// Import steps call the existing PFF Big Board importer ~40 players at a time.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export default function PffBoardPage() {
  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-white">PFF Big Board</h1>
        <p className="text-sm text-gray-400 mt-1">
          Collect PFF&apos;s Big Board — ranks, bios and scouting reports — from your own signed-in browser, review how
          it matches your board, then import it through the same importer the PFF Big Board spreadsheet upload uses.
        </p>
      </div>
      <PffBoardManager />
    </div>
  );
}

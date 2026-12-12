"use client";

import { useState } from "react";
import { SortableBoardEditor, type BoardEntry } from "./SortableBoardEditor";
import { reorderBoard, addPlayerToBoard, removePlayerFromBoard } from "./actions";
import { ConsensusRebuildPanel } from "./ConsensusRebuildPanel";

const TABS = [
  { key: "consensus", label: "Consensus" },
  { key: "bengals", label: "Bengals" },
  { key: "expanded", label: "Expanded" },
] as const;

type BoardType = (typeof TABS)[number]["key"];

export function BigBoardEditor({
  boards,
  draftYear,
}: {
  boards: Record<BoardType, BoardEntry[]>;
  draftYear: number;
}) {
  const [activeTab, setActiveTab] = useState<BoardType>("consensus");
  // After "Rebuild from consensus": the new entries, and a counter that remounts
  // the consensus editor with them (its entries are initial state).
  // Dropped when the class changes, so coming back to this class reads the board fresh.
  const [rebuilt, setRebuilt] = useState<{ version: number; year: number; entries: BoardEntry[] } | null>(null);
  if (rebuilt && rebuilt.year !== draftYear) setRebuilt(null);
  const entriesFor = (key: BoardType) =>
    key === "consensus" && rebuilt && rebuilt.year === draftYear ? rebuilt.entries : boards[key];

  return (
    <div>
      {/* Tabs */}
      <div className="flex gap-1 mb-6 rounded-lg border border-[#2a3a4e] bg-[#0d1320] p-1 w-fit">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              activeTab === tab.key
                ? "bg-orange-500/20 text-orange-400"
                : "text-gray-400 hover:text-white"
            }`}
          >
            {tab.label}
            <span className="ml-1.5 text-xs text-gray-600">{boards[tab.key].length}</span>
          </button>
        ))}
      </div>

      {/* Board editor per tab */}
      {TABS.map((tab) => (
        <div key={tab.key} className={activeTab === tab.key ? "" : "hidden"}>
          {tab.key === "consensus" && (
            <ConsensusRebuildPanel
              key={draftYear}
              draftYear={draftYear}
              onRebuilt={(entries) => setRebuilt((prev) => ({ version: (prev?.version ?? 0) + 1, year: draftYear, entries }))}
            />
          )}
          {/* keyed by class: entries are initial state, so switching class must remount */}
          <SortableBoardEditor
            key={`${draftYear}-${tab.key}-${tab.key === "consensus" ? rebuilt?.version ?? 0 : 0}`}
            initialEntries={entriesFor(tab.key)}
            boardLabel={`${draftYear} ${tab.label} Board`}
            draftYear={draftYear}
            onReorder={(ids) => reorderBoard(tab.key, ids)}
            onAdd={(slug) => addPlayerToBoard(tab.key, slug)}
            onRemove={(id) => removePlayerFromBoard(id)}
          />
        </div>
      ))}
    </div>
  );
}

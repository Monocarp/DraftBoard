"use client";

import { useState } from "react";
import { SortableBoardEditor, type BoardEntry } from "./SortableBoardEditor";
import { reorderBoard, addPlayerToBoard, removePlayerFromBoard } from "./actions";
import { ConsensusRebuildPanel } from "./ConsensusRebuildPanel";
import type { BigBoardBuild } from "@/lib/consensusBoard";

const TABS = [
  { key: "consensus", label: "Consensus" },
  { key: "bengals", label: "Bengals" },
  { key: "expanded", label: "Expanded" },
] as const;

type BoardType = (typeof TABS)[number]["key"];

export function BigBoardEditor({
  boards,
  draftYear,
  build = null,
}: {
  boards: Record<BoardType, BoardEntry[]>;
  draftYear: number;
  /** How this class's consensus board was last built, if saved. */
  build?: BigBoardBuild | null;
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
      <div role="group" aria-label="Board" className="mb-6 flex flex-wrap gap-x-7 border-b border-rule">
        {TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            aria-pressed={activeTab === tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`-mb-px border-b-2 py-2.5 font-serif text-base transition-colors ${
              activeTab === tab.key
                ? "border-ink font-semibold text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {tab.label}
            <span className="ml-1.5 text-sm font-normal tabular-nums text-muted">{boards[tab.key].length}</span>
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
              saved={build}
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

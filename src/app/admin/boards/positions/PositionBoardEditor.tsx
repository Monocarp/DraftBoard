"use client";

import { useState } from "react";
import { SortableBoardEditor, type BoardEntry } from "../SortableBoardEditor";
import {
  reorderPositionBoard,
  addPlayerToPositionBoard,
  removePlayerFromPositionBoard,
} from "../actions";

export function PositionBoardEditor({
  groups,
  groupOrder,
  draftYear,
}: {
  groups: Record<string, BoardEntry[]>;
  groupOrder: string[];
  draftYear: number;
}) {
  const [activeGroup, setActiveGroup] = useState(groupOrder[0] ?? "QB");

  return (
    <div>
      {/* Group tabs */}
      <div role="group" aria-label="Position group" className="mb-6 flex flex-wrap gap-0.5">
        {groupOrder.map((group) => (
          <button
            key={group}
            type="button"
            aria-pressed={activeGroup === group}
            onClick={() => setActiveGroup(group)}
            className={`label-caps px-2.5 py-2 text-xs transition-colors ${
              activeGroup === group
                ? "bg-ink text-paper"
                : "text-ink hover:bg-paper-deep"
            }`}
          >
            {group}
            <span className={`ml-1 font-serif text-[13px] font-normal tracking-normal tabular-nums ${activeGroup === group ? "text-paper" : "text-muted"}`}>{groups[group]?.length ?? 0}</span>
          </button>
        ))}
      </div>

      {/* Board editor per group */}
      {groupOrder.map((group) => (
        <div key={group} className={activeGroup === group ? "" : "hidden"}>
          {/* keyed by class: entries are initial state, so switching class must remount */}
          <SortableBoardEditor
            key={`${draftYear}-${group}`}
            initialEntries={groups[group] ?? []}
            boardLabel={`${draftYear} ${group}`}
            draftYear={draftYear}
            onReorder={(ids) => reorderPositionBoard(group, ids)}
            onAdd={(slug) => addPlayerToPositionBoard(group, slug)}
            onRemove={(id) => removePlayerFromPositionBoard(id)}
          />
        </div>
      ))}
    </div>
  );
}

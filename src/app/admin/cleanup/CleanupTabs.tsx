"use client";

import { useState } from "react";
import { CleanupManager } from "./CleanupManager";
import { SchoolAuditTab } from "./SchoolAuditTab";
import { DuplicatePlayersTab } from "./DuplicatePlayersTab";

type Tab = "incomplete" | "schools" | "duplicates";

export function CleanupTabs() {
  const [tab, setTab] = useState<Tab>("incomplete");

  return (
    <div>
      {/* Tab bar */}
      <div role="group" aria-label="Cleanup tools" className="mb-6 flex flex-wrap gap-x-7 border-b border-rule">
        {(
          [
            { id: "incomplete", label: "Incomplete Players" },
            { id: "schools", label: "School Names" },
            { id: "duplicates", label: "Duplicate Players" },
          ] as { id: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 py-2.5 font-serif text-base transition-colors ${
              tab === t.id
                ? "border-ink font-semibold text-ink"
                : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "incomplete" && <CleanupManager />}
      {tab === "schools" && <SchoolAuditTab />}
      {tab === "duplicates" && <DuplicatePlayersTab />}
    </div>
  );
}

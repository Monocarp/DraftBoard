"use client";

import { useState } from "react";
import { EpisodesTab } from "./EpisodesTab";
import { ReviewTab } from "./ReviewTab";
import { ReconcileTab } from "./ReconcileTab";

type Tab = "episodes" | "review" | "reconcile";

export function PodcastsManager() {
  const [tab, setTab] = useState<Tab>("episodes");

  return (
    <div>
      <nav aria-label="Podcast tools" className="mb-6 flex flex-wrap gap-x-7 border-b border-rule">
        {(
          [
            { id: "episodes", label: "Episodes" },
            { id: "review", label: "Review & Publish" },
            { id: "reconcile", label: "Reconcile Unmatched" },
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
      </nav>

      {tab === "episodes" && <EpisodesTab onGoToReview={() => setTab("review")} />}
      {tab === "review" && <ReviewTab />}
      {tab === "reconcile" && <ReconcileTab />}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import {
  approveCollegeCorrection,
  dismissPendingCollege,
  dismissAllPendingColleges,
  type PendingCollege,
} from "./actions";

function CollegeRow({
  entry,
  canonicals,
  onResolved,
}: {
  entry: PendingCollege;
  canonicals: string[];
  onResolved: (id: string) => void;
}) {
  const [selected, setSelected] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleApprove() {
    if (!selected) return;
    setError(null);
    startTransition(async () => {
      const res = await approveCollegeCorrection(entry.id, entry.raw_name, selected);
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  function handleDismiss() {
    setError(null);
    startTransition(async () => {
      const res = await dismissPendingCollege(entry.id);
      if (res.error) setError(res.error);
      else onResolved(entry.id);
    });
  }

  return (
    <div className="board-row border-b border-rule py-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        {/* Raw name + source */}
        <div className="flex-1 min-w-0">
          <p className="truncate font-mono text-[13px] text-ink">{entry.raw_name}</p>
          {entry.source && (
            <p className="label-caps mt-0.5 text-[11px] text-muted">source: {entry.source}</p>
          )}
        </div>

        {/* Arrow */}
        <span aria-hidden="true" className="hidden sm:block text-muted">→</span>

        {/* Canonical picker */}
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={isPending}
          aria-label={`Canonical name for ${entry.raw_name}`}
          className="w-full sm:w-56 border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink focus:border-ink focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          <option value="">— pick canonical —</option>
          {canonicals.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        {/* Actions */}
        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={handleApprove}
            disabled={isPending || !selected}
            className="label-caps bg-ink px-3 py-2.5 text-[12px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-ink"
          >
            Approve
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            disabled={isPending}
            className="label-caps border border-ink px-3 py-2.5 text-[12px] text-ink transition-colors hover:bg-paper-light disabled:cursor-not-allowed disabled:opacity-40"
          >
            Dismiss
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 font-serif text-sm text-accent">{error}</p>
      )}
    </div>
  );
}

export function CollegeReviewManager({
  initialPending,
  canonicals,
}: {
  initialPending: PendingCollege[];
  canonicals: string[];
}) {
  const [items, setItems] = useState(initialPending);
  const [isPending, startTransition] = useTransition();
  const [globalError, setGlobalError] = useState<string | null>(null);

  function handleResolved(id: string) {
    setItems((prev) => prev.filter((e) => e.id !== id));
  }

  function handleDismissAll() {
    setGlobalError(null);
    startTransition(async () => {
      const res = await dismissAllPendingColleges();
      if (res.error) setGlobalError(res.error);
      else setItems([]);
    });
  }

  if (items.length === 0) {
    return (
      <div className="border-y border-rule px-6 py-12 text-center">
        <p className="font-serif text-lg italic text-muted">No pending colleges — all school names are normalized.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="font-serif text-[15px] italic text-muted">{items.length} unresolved school name{items.length !== 1 ? "s" : ""}</p>
        <button
          type="button"
          onClick={handleDismissAll}
          disabled={isPending}
          className="label-caps border border-accent px-2.5 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40"
        >
          Dismiss all
        </button>
      </div>

      {globalError && (
        <p role="alert" className="font-serif text-[15px] text-accent">{globalError}</p>
      )}

      <div className="border-t-[1.5px] border-ink [&>div:last-child]:border-b-[1.5px] [&>div:last-child]:border-b-ink">
        {items.map((entry) => (
          <CollegeRow
            key={entry.id}
            entry={entry}
            canonicals={canonicals}
            onResolved={handleResolved}
          />
        ))}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import type { SourcePriorityEntry } from "./actions";
import { updateSourcePriority } from "./actions";

interface Props {
  entries: SourcePriorityEntry[];
}

export function PriorityManager({ entries: initialEntries }: Props) {
  const [entries, setEntries] = useState(initialEntries);
  const [edited, setEdited] = useState<Record<string, number>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ source: string; message: string; ok: boolean } | null>(null);

  const hasChanges = Object.keys(edited).length > 0;

  const handlePriorityChange = (source: string, value: number) => {
    const original = entries.find((e) => e.source === source);
    if (original && original.priority === value) {
      // Reset to original — no change
      setEdited((prev) => {
        const next = { ...prev };
        delete next[source];
        return next;
      });
    } else {
      setEdited((prev) => ({ ...prev, [source]: value }));
    }
  };

  const handleSave = async (source: string) => {
    const newPriority = edited[source];
    if (newPriority === undefined) return;

    setSaving(source);
    setFeedback(null);

    try {
      const res = await updateSourcePriority(source, newPriority);
      if (res.success) {
        setFeedback({
          source,
          message: `Updated "${source}" to priority ${newPriority}. Re-resolved ${res.updated} player${res.updated !== 1 ? "s" : ""}.`,
          ok: true,
        });
        // Update local state
        setEntries((prev) =>
          prev.map((e) => (e.source === source ? { ...e, priority: newPriority } : e))
        );
        setEdited((prev) => {
          const next = { ...prev };
          delete next[source];
          return next;
        });
      } else {
        setFeedback({ source, message: res.error || "Unknown error", ok: false });
      }
    } catch (err) {
      setFeedback({ source, message: err instanceof Error ? err.message : String(err), ok: false });
    } finally {
      setSaving(null);
    }
  };

  const handleSaveAll = async () => {
    for (const source of Object.keys(edited)) {
      await handleSave(source);
    }
  };

  const priorityLabel = (p: number): string => {
    if (p === 0) return "Manual fallback";
    if (p <= 2) return "Low";
    if (p <= 4) return "Medium";
    if (p <= 6) return "High";
    if (p <= 8) return "Very High";
    return "Highest";
  };

  const th = "label-caps pb-2.5 text-[11px] font-semibold text-muted";

  return (
    <div className="space-y-6">
      {/* Feedback banner */}
      {feedback && (
        <div
          role={feedback.ok ? "status" : "alert"}
          className="border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink"
        >
          <span className={`label-caps mr-2 text-[11px] ${feedback.ok ? "text-grade-great" : "text-accent"}`}>
            {feedback.ok ? "Done" : "Error"}
          </span>
          {feedback.message}
        </div>
      )}

      {/* Save All button */}
      {hasChanges && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={handleSaveAll}
            disabled={saving !== null}
            className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
          >
            {saving ? "Saving…" : `Save All Changes (${Object.keys(edited).length})`}
          </button>
        </div>
      )}

      {/* Priority table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} pr-4 text-left`}>
                Source
              </th>
              <th scope="col" className={`${th} pr-4 text-left`}>
                Priority
              </th>
              <th scope="col" className={`${th} pr-4 text-left`}>
                Level
              </th>
              <th scope="col" className={`${th} pr-4 text-left`}>
                Bio Fields
              </th>
              <th scope="col" className={`${th} pr-4 text-right`}>
                Players
              </th>
              <th scope="col" className={`${th} text-center`}>
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {entries.map((entry) => {
              const currentPriority = edited[entry.source] ?? entry.priority;
              const isEdited = edited[entry.source] !== undefined;
              const isSaving = saving === entry.source;

              return (
                <tr
                  key={entry.source}
                  className={`border-b border-rule ${
                    isEdited ? "bg-paper-deep" : "board-row"
                  }`}
                >
                  {/* Source name */}
                  <td className="py-2 pr-4 text-[15px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-ink">{entry.source}</span>
                      {entry.isDefault && (
                        <span className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-grade-elite">
                          default
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Priority picker */}
                  <td className="py-2 pr-4">
                    <select
                      value={currentPriority}
                      onChange={(e) => handlePriorityChange(entry.source, parseInt(e.target.value, 10))}
                      disabled={isSaving}
                      aria-label={`Priority for ${entry.source}`}
                      className={`w-20 border bg-paper-light px-2 py-1 font-serif text-sm text-ink focus:border-ink focus:outline-none disabled:opacity-50 ${
                        isEdited ? "border-ink" : "border-rule"
                      }`}
                    >
                      {Array.from({ length: 11 }, (_, i) => (
                        <option key={i} value={i}>
                          {i}
                        </option>
                      ))}
                    </select>
                  </td>

                  {/* Level label */}
                  <td className="py-2 pr-4">
                    <span
                      className={`label-caps whitespace-nowrap text-[11px] ${
                        currentPriority >= 7
                          ? "text-grade-great"
                          : currentPriority >= 4
                            ? "text-grade-good"
                            : currentPriority >= 1
                              ? "text-ink"
                              : "text-muted"
                      }`}
                    >
                      {priorityLabel(currentPriority)}
                    </span>
                  </td>

                  {/* Bio fields */}
                  <td className="py-2 pr-4">
                    {entry.fields.length > 0 ? (
                      <div className="flex flex-wrap gap-1">
                        {entry.fields.map((f) => (
                          <span
                            key={f}
                            className="label-caps border border-rule px-1.5 py-0.5 text-[11px] text-muted"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>

                  {/* Player count */}
                  <td className="py-2 pr-4 text-right text-[15px] text-ink">
                    {entry.playerCount}
                  </td>

                  {/* Save button */}
                  <td className="py-2 text-center">
                    {isEdited && (
                      <button
                        type="button"
                        onClick={() => handleSave(entry.source)}
                        disabled={isSaving}
                        className="label-caps bg-ink px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
                      >
                        {isSaving ? "…" : "Save"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Legend */}
      <section className="border-t border-ink pt-3">
        <h2 className="label-caps mb-2 text-[13px] text-ink">How Priority Works</h2>
        <div className="max-w-3xl space-y-1.5 font-serif text-[15px] text-muted">
          <p>
            When multiple sources provide the same bio field (e.g. height), the source with the <span className="font-semibold text-ink">highest priority</span> wins.
            The winning value is saved to the player&apos;s top-level profile fields.
          </p>
          <p>
            Changing a priority will re-resolve <span className="font-semibold text-ink">all affected players</span> immediately — no re-upload needed.
          </p>
          <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-rule pt-3 text-sm tabular-nums">
            <span><span className="font-semibold text-muted">0</span> = Manual fallback</span>
            <span><span className="font-semibold text-ink">1–2</span> = Low</span>
            <span><span className="font-semibold text-grade-good">3–4</span> = Medium</span>
            <span><span className="font-semibold text-grade-good">5–6</span> = High</span>
            <span><span className="font-semibold text-grade-great">7–8</span> = Very High</span>
            <span><span className="font-semibold text-grade-great">9–10</span> = Highest</span>
          </div>
        </div>
      </section>
    </div>
  );
}

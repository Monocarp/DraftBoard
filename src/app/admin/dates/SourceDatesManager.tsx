"use client";

import { useState } from "react";
import { updateSourceDate, addSourceDate, deleteSourceDate } from "./actions";
import type { SourceDate } from "./actions";

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function toInputDate(dateStr: string | null): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  return d.toISOString().split("T")[0];
}

function DateRow({ item, onRemove }: { item: SourceDate; onRemove: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [dateVal, setDateVal] = useState(toInputDate(item.date));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [displayDate, setDisplayDate] = useState(item.date);

  const handleSave = async () => {
    setSaving(true);
    const isoDate = dateVal ? new Date(dateVal + "T12:00:00Z").toISOString() : null;
    const res = await updateSourceDate(item.id, isoDate);
    if (res.success) {
      setDisplayDate(isoDate);
      setEditing(false);
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    const res = await deleteSourceDate(item.id);
    if (res.success) onRemove(item.id);
  };

  return (
    <tr className="board-row border-b border-rule">
      <td className="py-2 pr-4 text-[15px] font-semibold text-ink">{item.source}</td>
      <td className="py-2 pr-4 text-[15px]">
        {editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="date"
              value={dateVal}
              onChange={(e) => setDateVal(e.target.value)}
              aria-label={`Last updated date for ${item.source}`}
              className="border border-rule bg-paper-light px-2 py-1 font-serif text-sm text-ink focus:border-ink focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="label-caps bg-ink px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
            >
              {saving ? "..." : "Save"}
            </button>
            <button
              type="button"
              onClick={() => { setEditing(false); setDateVal(toInputDate(displayDate)); }}
              className="label-caps px-1 py-1.5 text-[11px] text-muted transition-colors hover:text-ink"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-ink underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
            title="Click to edit"
          >
            {formatDate(displayDate)}
          </button>
        )}
      </td>
      <td className="py-2 text-right">
        {confirmDelete ? (
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleDelete}
              className="label-caps bg-accent px-2.5 py-1.5 text-[11px] text-paper transition-colors hover:bg-ink"
            >
              Delete
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="label-caps px-1 py-1.5 text-[11px] text-muted transition-colors hover:text-ink"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            aria-label={`Delete ${item.source}`}
            title={`Delete ${item.source}`}
            className="px-1 text-lg leading-none text-muted transition-colors hover:text-accent"
          >
            ×
          </button>
        )}
      </td>
    </tr>
  );
}

export function SourceDatesManager({
  rankings: initialRankings,
  mocks: initialMocks,
}: {
  rankings: SourceDate[];
  mocks: SourceDate[];
}) {
  const [rankings, setRankings] = useState(initialRankings);
  const [mocks, setMocks] = useState(initialMocks);

  // Add form
  const [showAdd, setShowAdd] = useState(false);
  const [newSource, setNewSource] = useState("");
  const [newType, setNewType] = useState<"ranking" | "mock">("ranking");
  const [newDate, setNewDate] = useState(new Date().toISOString().split("T")[0]);
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);

  const handleAdd = async () => {
    if (!newSource.trim()) { setAddError("Enter a source name."); return; }

    setAdding(true);
    setAddError("");

    const isoDate = newDate ? new Date(newDate + "T12:00:00Z").toISOString() : null;
    const res = await addSourceDate(newSource.trim(), newType, isoDate);

    if (res.success) {
      const entry: SourceDate = {
        id: crypto.randomUUID(),
        source: newSource.trim(),
        source_type: newType,
        date: isoDate,
      };
      if (newType === "ranking") {
        setRankings((prev) => [...prev, entry].sort((a, b) => a.source.localeCompare(b.source)));
      } else {
        setMocks((prev) => [...prev, entry].sort((a, b) => a.source.localeCompare(b.source)));
      }
      setNewSource("");
      setShowAdd(false);
    } else {
      setAddError(res.error ?? "Failed to add.");
    }
    setAdding(false);
  };

  const handleRemove = (id: string) => {
    setRankings((prev) => prev.filter((d) => d.id !== id));
    setMocks((prev) => prev.filter((d) => d.id !== id));
  };

  const th = "label-caps pb-2 text-[11px] font-semibold text-muted";
  const inputClass = "border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none";
  const labelClass = "label-caps mb-1.5 block text-[11px] text-muted";

  const renderTable = (items: SourceDate[], label: string) => (
    <section>
      <h2 className="label-caps mb-3 border-t border-ink pt-3 text-[13px] text-ink">
        {label} <span className="text-muted">({items.length})</span>
      </h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse font-serif tabular-nums">
          <thead>
            <tr className="border-b-[1.5px] border-ink">
              <th scope="col" className={`${th} pr-4 text-left`}>Source</th>
              <th scope="col" className={`${th} pr-4 text-left`}>Last Updated</th>
              <th scope="col" className={`${th} w-20 text-right`}><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="[&>tr:last-child]:border-b-[1.5px] [&>tr:last-child]:border-ink">
            {items.length === 0 ? (
              <tr>
                <td colSpan={3} className="py-6 text-center font-serif italic text-muted">
                  No {label.toLowerCase()} dates yet.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <DateRow key={item.id} item={item} onRemove={handleRemove} />
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );

  return (
    <div className="space-y-8">
      {/* Info note + add button */}
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <p className="max-w-2xl font-serif text-sm italic text-muted">
          Dates are <strong className="font-semibold not-italic text-ink">automatically updated</strong> when you upload new rankings or mocks via the Upload page.
          Click any date to edit it manually.
        </p>
        <button
          type="button"
          onClick={() => setShowAdd(!showAdd)}
          aria-expanded={showAdd}
          className="label-caps shrink-0 bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent"
        >
          + Add Source Date
        </button>
      </div>

      {/* Add form */}
      {showAdd && (
        <section className="border-t border-ink pt-4">
          <h2 className="label-caps mb-3 text-[13px] text-ink">Add Source Date</h2>

          {addError && (
            <div role="alert" className="mb-3 border border-rule bg-paper-light px-4 py-3 font-serif text-[15px] text-ink">
              <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
              {addError}
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="source-date-source" className={labelClass}>Source</label>
              <input
                id="source-date-source"
                type="text"
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                placeholder="e.g. PFF, CBS, ESPN"
                className={`${inputClass} w-48`}
              />
            </div>
            <div>
              <label htmlFor="source-date-type" className={labelClass}>Type</label>
              <select
                id="source-date-type"
                value={newType}
                onChange={(e) => setNewType(e.target.value as "ranking" | "mock")}
                className={inputClass}
              >
                <option value="ranking">Ranking</option>
                <option value="mock">Mock Draft</option>
              </select>
            </div>
            <div>
              <label htmlFor="source-date-date" className={labelClass}>Date</label>
              <input
                id="source-date-date"
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className={inputClass}
              />
            </div>
            <button
              type="button"
              onClick={handleAdd}
              disabled={adding}
              className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
            >
              {adding ? "Adding..." : "Add"}
            </button>
          </div>
        </section>
      )}

      {/* Tables */}
      {renderTable(rankings, "Rankings")}
      {renderTable(mocks, "Mock Drafts")}
    </div>
  );
}

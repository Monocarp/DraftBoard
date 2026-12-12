"use client";

import { useState } from "react";
import { createUpdate, deleteUpdate, togglePin, updateDate } from "./actions";

interface SiteUpdate {
  id: string;
  title: string;
  body: string;
  category: string;
  pinned: boolean;
  created_at: string;
}

// Same labels as the public Draft Wire page (src/app/updates/page.tsx), where
// the category name is set in label caps in the accent colour.
const CATEGORIES = [
  { value: "feature", label: "Feature" },
  { value: "content", label: "Content" },
  { value: "data", label: "Data" },
  { value: "announcement", label: "Announcement" },
];

function categoryBadge(cat: string) {
  const c = CATEGORIES.find((c) => c.value === cat) ?? CATEGORIES[3];
  return <span className="label-caps text-[11px] tracking-[0.12em] text-accent">{c.label}</span>;
}

const inputClass =
  "border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink placeholder:text-faint focus:border-ink focus:outline-none";
const labelClass = "label-caps mb-1.5 block text-[11px] text-muted";

/** Format an ISO date to local YYYY-MM-DDTHH:mm for datetime-local inputs */
function toLocalInput(iso: string) {
  const d = new Date(iso);
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

export default function UpdatesManager({ updates: initial }: { updates: SiteUpdate[] }) {
  const [updates, setUpdates] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [editingDate, setEditingDate] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);

    const form = e.currentTarget;
    const fd = new FormData(form);
    const result = await createUpdate(fd);

    if (result.error) {
      setMessage(`Error: ${result.error}`);
    } else {
      setMessage("Update posted!");
      form.reset();
      const dateVal = fd.get("date") as string;
      const newUpdate: SiteUpdate = {
        id: crypto.randomUUID(),
        title: fd.get("title") as string,
        body: fd.get("body") as string,
        category: fd.get("category") as string,
        pinned: fd.get("pinned") === "on",
        created_at: dateVal ? new Date(dateVal).toISOString() : new Date().toISOString(),
      };
      // Insert pinned at top, otherwise before first non-pinned
      if (newUpdate.pinned) {
        setUpdates([newUpdate, ...updates]);
      } else {
        const pinnedCount = updates.filter((u) => u.pinned).length;
        const next = [...updates];
        next.splice(pinnedCount, 0, newUpdate);
        setUpdates(next);
      }
    }
    setSaving(false);
  }

  async function handleDelete(id: string) {
    if (!confirm("Delete this update?")) return;
    const result = await deleteUpdate(id);
    if (result.error) {
      alert(result.error);
    } else {
      setUpdates(updates.filter((u) => u.id !== id));
    }
  }

  async function handleTogglePin(id: string, currentPinned: boolean) {
    const result = await togglePin(id, !currentPinned);
    if (result.error) {
      alert(result.error);
    } else {
      const updated = updates.map((u) =>
        u.id === id ? { ...u, pinned: !currentPinned } : u
      );
      // Re-sort: pinned first, then by date desc
      updated.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
      setUpdates(updated);
    }
  }

  async function handleDateChange(id: string, newDate: string) {
    if (!newDate) return;
    const result = await updateDate(id, newDate);
    if (result.error) {
      alert(result.error);
    } else {
      const updated = updates.map((u) =>
        u.id === id ? { ...u, created_at: new Date(newDate).toISOString() } : u
      );
      updated.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
      setUpdates(updated);
      setEditingDate(null);
    }
  }

  return (
    <div className="space-y-10">
      {/* Post Form */}
      <form onSubmit={handleSubmit} className="space-y-4 border-t border-ink pt-4">
        <h2 className="label-caps text-[13px] text-ink">Post New Update</h2>

        <div>
          <label htmlFor="update-title" className={labelClass}>Title</label>
          <input
            id="update-title"
            name="title"
            required
            placeholder="e.g. Added Pick Projection Tab"
            className={`w-full ${inputClass}`}
          />
        </div>

        <div>
          <label htmlFor="update-body" className={labelClass}>Body</label>
          <textarea
            id="update-body"
            name="body"
            required
            rows={3}
            placeholder="Brief description of the update..."
            className={`w-full resize-y leading-relaxed ${inputClass}`}
          />
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="update-category" className={labelClass}>Category</label>
            <select
              id="update-category"
              name="category"
              defaultValue="announcement"
              className={inputClass}
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="update-date" className={labelClass}>Date (optional, defaults to now)</label>
            <input
              id="update-date"
              name="date"
              type="datetime-local"
              className={`tabular-nums ${inputClass}`}
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 pb-2.5">
            <input name="pinned" type="checkbox" className="h-4 w-4 accent-ink" />
            <span className="font-serif text-[15px] text-ink">Pin to top</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-ink"
          >
            {saving ? "Posting..." : "Post Update"}
          </button>
          <span aria-live="polite" className="font-serif text-[15px]">
            {message && (
              <span className={message.startsWith("Error") ? "text-accent" : "text-grade-great"}>
                {message}
              </span>
            )}
          </span>
        </div>
      </form>

      {/* Existing Updates */}
      <section className="border-t border-ink pt-4">
        <h2 className="label-caps text-[13px] tabular-nums text-ink">
          Previous Updates ({updates.length})
        </h2>

        {updates.length === 0 ? (
          <p className="mt-3 font-serif italic text-muted">No updates yet.</p>
        ) : (
          <div className="mt-1 divide-y divide-rule">
            {updates.map((u) => (
              <article
                key={u.id}
                className="flex items-start justify-between gap-3 py-4"
              >
                <div className="flex-1 min-w-0">
                  <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                    {u.pinned && (
                      <span className="label-caps border border-current px-1.5 py-0.5 text-[11px] tracking-[0.12em] text-accent">
                        Pinned
                      </span>
                    )}
                    {categoryBadge(u.category)}
                    <span aria-hidden="true" className="text-muted">·</span>
                    {editingDate === u.id ? (
                      <input
                        type="datetime-local"
                        defaultValue={toLocalInput(u.created_at)}
                        onBlur={(e) => handleDateChange(u.id, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            handleDateChange(u.id, (e.target as HTMLInputElement).value);
                          }
                          if (e.key === "Escape") setEditingDate(null);
                        }}
                        autoFocus
                        aria-label="Date"
                        className="border border-rule bg-paper-light px-2 py-1 font-serif text-sm tabular-nums text-ink focus:border-ink focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setEditingDate(u.id)}
                        className="label-caps text-[11px] tracking-[0.12em] tabular-nums text-muted underline decoration-rule underline-offset-2 transition-colors hover:text-accent hover:decoration-accent"
                        title="Click to edit date"
                      >
                        {new Date(u.created_at).toLocaleDateString("en-US", {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                          hour: "numeric",
                          minute: "2-digit",
                        })}
                      </button>
                    )}
                  </div>
                  <h3 className="font-serif text-lg font-semibold leading-snug text-ink">{u.title}</h3>
                  <p className="mt-0.5 line-clamp-2 font-serif text-[15px] leading-relaxed text-muted">{u.body}</p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => handleTogglePin(u.id, u.pinned)}
                    className="label-caps px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep"
                    title={u.pinned ? "Unpin" : "Pin to top"}
                  >
                    {u.pinned ? "Unpin" : "Pin to top"}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(u.id)}
                    className="label-caps px-2.5 py-1.5 text-[11px] text-accent transition-colors hover:bg-accent-soft"
                    title="Delete"
                  >
                    Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setBigBoardSubheading } from "@/app/admin/boards/subheadingActions";

/** What the sub-heading says when the admin hasn't written one. */
export const DEFAULT_SUBHEADING = "{count} prospects, ranked by blending {sources}.";

const textClass = "max-w-2xl font-serif text-lg sm:text-[19px] italic leading-relaxed text-muted";

/** Fills {count} and {sources} into the admin's text. */
function fill(template: string, count: number, sourcesText: string): string {
  let text = template.replaceAll("{count}", String(count));
  // With no sources, the default reads "{count} prospects." rather than "… blending ."
  if (!sourcesText && template === DEFAULT_SUBHEADING) return `${count} prospects.`;
  text = text.replaceAll("{sources}", sourcesText);
  return text;
}

export default function BigBoardSubheading({
  template,
  count,
  sourcesText,
  year,
  isAdmin,
}: {
  /** The admin's text, or null for the default. */
  template: string | null;
  count: number;
  /** "PFF, ESPN and CBS Sports" */
  sourcesText: string;
  year: number;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(template ?? DEFAULT_SUBHEADING);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = fill(template ?? DEFAULT_SUBHEADING, count, sourcesText);

  async function save(text: string) {
    setSaving(true);
    setError(null);
    // Saving the default text unchanged stores nothing, so the page keeps following it.
    const result = await setBigBoardSubheading(year, text.trim() === DEFAULT_SUBHEADING ? "" : text);
    setSaving(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setEditing(false);
    router.refresh();
  }

  if (!isAdmin) return <p className={`mt-3.5 ${textClass}`}>{shown}</p>;

  if (!editing) {
    return (
      <p className={`mt-3.5 ${textClass}`}>
        {shown}{" "}
        <button
          type="button"
          onClick={() => {
            setDraft(template ?? DEFAULT_SUBHEADING);
            setError(null);
            setEditing(true);
          }}
          className="label-caps ml-1 align-middle text-[11px] not-italic text-faint underline decoration-rule underline-offset-4 transition-colors hover:text-accent"
        >
          Edit
        </button>
      </p>
    );
  }

  return (
    <div className="mt-3.5 max-w-2xl">
      <label htmlFor="big-board-subheading" className="label-caps text-[11px] text-muted">
        Sub-heading for the {year} class
      </label>
      <textarea
        id="big-board-subheading"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        maxLength={400}
        className="mt-1 block w-full border border-rule bg-paper-light px-3 py-2 font-serif text-lg italic leading-relaxed text-ink focus:border-ink focus:outline-none"
      />
      <p className="mt-1 font-serif text-[15px] italic text-muted">
        <code className="font-mono text-[13px] not-italic">{"{count}"}</code> becomes the number of prospects ({count}),{" "}
        <code className="font-mono text-[13px] not-italic">{"{sources}"}</code> the sources the board was built from
        (chosen in Admin › Boards when you rebuild it). Preview:{" "}
        <span className="text-ink">{fill(draft, count, sourcesText) || "(empty: the default will be used)"}</span>
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => save(draft)}
          disabled={saving}
          className="label-caps bg-ink px-3 py-1.5 text-[11px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          disabled={saving}
          className="label-caps border border-ink px-3 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:opacity-40"
        >
          Cancel
        </button>
        {template !== null && (
          <button
            type="button"
            onClick={() => save("")}
            disabled={saving}
            className="label-caps px-2 py-1.5 text-[11px] text-muted underline decoration-rule underline-offset-4 transition-colors hover:text-accent disabled:opacity-40"
          >
            Reset to default
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </p>
      )}
    </div>
  );
}

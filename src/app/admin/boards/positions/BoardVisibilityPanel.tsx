"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { setPositionBoardsHidden } from "./visibilityActions";

/** Per draft class: whether visitors can see the public Position Boards page. */
export function BoardVisibilityPanel({
  years,
  hiddenYears,
  ready,
}: {
  years: readonly number[];
  hiddenYears: number[];
  ready: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function toggle(year: number, hide: boolean) {
    setPending(year);
    setError(null);
    const result = await setPositionBoardsHidden(year, hide);
    setPending(null);
    if (result.error) setError(result.error);
    else router.refresh();
  }

  return (
    <section className="mb-8 border-t border-ink pt-3" aria-labelledby="board-visibility-heading">
      <h2 id="board-visibility-heading" className="label-caps text-[13px] text-ink">Public visibility</h2>
      <p className="mt-1 max-w-3xl font-serif text-[15px] italic text-muted">
        Hide a class&apos;s Position Boards from visitors until they&apos;re filled in. You still see them,
        with a banner; visitors get a short &ldquo;coming soon&rdquo; note and no nav link.
      </p>

      {!ready && (
        <p role="alert" className="mt-3 border border-rule bg-paper-light px-3 py-2 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-grade-good">Setup</span>
          Run <code className="font-mono text-[13px]">supabase/migrations/20261214_site_settings.sql</code> in the
          Supabase SQL editor to turn this on. Until then every class is visible.
        </p>
      )}

      <ul className="mt-3 divide-y divide-rule border-y border-rule">
        {years.map((year) => {
          const hidden = hiddenYears.includes(year);
          return (
            <li key={year} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
              <p className="font-serif text-[17px] text-ink">
                <span className="font-semibold">{year} class</span>
                <span className="mx-2 text-faint">·</span>
                {hidden ? (
                  <span className="label-caps text-[11px] text-grade-poor">Hidden from visitors</span>
                ) : (
                  <span className="label-caps text-[11px] text-grade-great">Visible to everyone</span>
                )}
              </p>
              <button
                type="button"
                onClick={() => toggle(year, !hidden)}
                disabled={!ready || pending !== null}
                className={
                  hidden
                    ? "label-caps whitespace-nowrap bg-ink px-3 py-1.5 text-[11px] text-paper transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40"
                    : "label-caps whitespace-nowrap border border-ink px-3 py-1.5 text-[11px] text-ink transition-colors hover:bg-paper-deep disabled:cursor-not-allowed disabled:opacity-40"
                }
              >
                {pending === year ? "Saving…" : hidden ? "Show to visitors" : "Hide from visitors"}
              </button>
            </li>
          );
        })}
      </ul>

      {error && (
        <p role="alert" className="mt-3 font-serif text-[15px] text-ink">
          <span className="label-caps mr-2 text-[11px] text-accent">Error</span>
          {error}
        </p>
      )}
    </section>
  );
}

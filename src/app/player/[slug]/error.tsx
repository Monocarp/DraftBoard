"use client";
import { useEffect } from "react";
import Link from "next/link";
export default function Error({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="label-caps text-xs tracking-[0.14em] text-accent">Player profile</p>
      <h2 className="mt-2.5 font-serif text-3xl sm:text-4xl font-normal leading-tight tracking-[-0.01em] text-ink">Failed to load player profile</h2>
      <p className="mt-3 max-w-md font-serif text-lg italic leading-relaxed text-muted">{error.message || "Could not fetch player data. Please try again."}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent">Try again</button>
        <Link href="/" className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep">Back to board</Link>
      </div>
    </div>
  );
}

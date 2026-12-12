"use client";
import { useEffect } from "react";
import Link from "next/link";
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center px-4">
      <h2 className="font-serif text-2xl font-semibold text-ink">Failed to load position boards</h2>
      <p className="max-w-md font-serif text-lg italic leading-relaxed text-muted">{error.message || "Could not fetch the position boards. Please try again."}</p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={reset} className="label-caps bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent">Try again</button>
        <Link href="/" className="label-caps border border-ink px-4 py-2.5 text-[13px] text-ink transition-colors hover:bg-paper-deep">Back to board</Link>
      </div>
    </div>
  );
}

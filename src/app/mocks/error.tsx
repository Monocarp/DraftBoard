"use client";
import { useEffect } from "react";
export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center px-4">
      <h2 className="font-serif text-2xl font-semibold text-ink">Failed to load mock drafts</h2>
      <p className="max-w-md font-serif text-lg italic leading-relaxed text-muted">{error.message || "Could not fetch mock draft data. Please try again."}</p>
      <button type="button" onClick={reset} className="mt-2 label-caps bg-ink px-4 py-2.5 text-[13px] text-paper hover:bg-accent transition-colors">Try again</button>
    </div>
  );
}

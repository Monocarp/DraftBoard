"use client";
import { useEffect } from "react";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="label-caps text-xs tracking-[0.14em] text-accent">Error</p>
      <h2 className="mt-2.5 font-serif text-[32px] sm:text-[40px] font-normal leading-tight tracking-[-0.02em] text-ink">
        Something went wrong
      </h2>
      <p className="mt-3 max-w-md font-serif text-lg italic leading-relaxed text-muted">
        {error.message || "An unexpected error occurred. Please try again."}
      </p>
      <button
        type="button"
        onClick={reset}
        className="label-caps mt-7 bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        Try again
      </button>
    </div>
  );
}

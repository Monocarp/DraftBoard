import Link from "next/link";

export default function PlayerNotFound() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <p className="label-caps text-xs tracking-[0.14em] text-accent">Player profile</p>
      <h1 className="mt-2.5 font-serif text-[40px] sm:text-[56px] font-normal leading-none tracking-[-0.02em] text-ink">
        Profile In Progress
      </h1>
      <p className="mt-4 max-w-md font-serif text-lg italic leading-relaxed text-muted">
        This player&rsquo;s full profile is still being compiled. Check back soon!
      </p>
      <Link
        href="/"
        className="label-caps mt-8 inline-flex items-center gap-2 bg-ink px-4 py-2.5 text-[13px] text-paper transition-colors hover:bg-accent"
      >
        <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
        </svg>
        Return to Big Board
      </Link>
    </div>
  );
}

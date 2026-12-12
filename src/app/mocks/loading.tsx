export default function Loading() {
  return (
    <div className="animate-pulse" role="status">
      <span className="sr-only">Loading mock drafts…</span>
      <div className="mb-8 sm:mb-10">
        <div className="h-3 w-36 bg-paper-deep" />
        <div className="mt-3 h-10 sm:h-14 w-64 sm:w-80 bg-paper-deep" />
        <div className="mt-4 h-5 w-full max-w-md bg-paper-deep" />
      </div>
      <div className="flex gap-x-7 border-b border-rule pb-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="h-6 w-24 bg-paper-deep" />
        ))}
      </div>
      <div className="mt-6 flex flex-wrap gap-0.5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-11 w-24 bg-paper-deep" />
        ))}
      </div>
      <div className="mt-6 border-t-[1.5px] border-ink">
        {Array.from({ length: 32 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-rule py-3">
            <div className="h-7 w-8 bg-paper-deep" />
            <div className="h-4 w-20 bg-paper-deep" />
            <div className="h-5 w-40 bg-paper-deep" />
          </div>
        ))}
      </div>
    </div>
  );
}

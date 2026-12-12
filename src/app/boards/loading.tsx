export default function Loading() {
  return (
    <div className="animate-pulse">
      <span className="sr-only">Loading position boards…</span>
      <div className="mb-8 sm:mb-10">
        <div className="h-3 w-24 bg-paper-deep" />
        <div className="mt-3 h-10 w-64 max-w-full bg-paper-deep sm:h-14 sm:w-96" />
        <div className="mt-4 h-5 w-full max-w-xl bg-paper-deep" />
      </div>
      <div className="mb-6 flex flex-wrap gap-0.5">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="h-8 w-14 bg-paper-deep" />
        ))}
      </div>
      <div className="border-b-[1.5px] border-ink pb-2.5">
        <div className="h-3 w-full bg-paper-deep" />
      </div>
      <div>
        {Array.from({ length: 12 }).map((_, i) => (
          <div key={i} className="border-b border-rule py-3">
            <div className="h-8 bg-paper-deep" />
          </div>
        ))}
      </div>
    </div>
  );
}

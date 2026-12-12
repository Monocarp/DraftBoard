export default function Loading() {
  return (
    <div className="animate-pulse">
      <span className="sr-only">Loading rankings…</span>
      <div className="mb-8 sm:mb-10">
        <div className="h-3 w-40 bg-paper-deep" />
        <div className="mt-3 h-10 w-56 bg-paper-deep sm:h-14 sm:w-72" />
        <div className="mt-4 h-5 w-full max-w-md bg-paper-deep" />
      </div>
      <div className="border-t border-ink pt-3">
        <div className="h-3 w-20 bg-paper-deep" />
        <div className="mt-4 h-20 bg-paper-deep" />
      </div>
      <div className="mt-8 border-b-[1.5px] border-ink pb-2.5">
        <div className="h-3 w-full bg-paper-deep" />
      </div>
      <div>
        {Array.from({ length: 20 }).map((_, i) => (
          <div key={i} className="border-b border-rule py-3">
            <div className="h-6 bg-paper-deep" />
          </div>
        ))}
      </div>
    </div>
  );
}

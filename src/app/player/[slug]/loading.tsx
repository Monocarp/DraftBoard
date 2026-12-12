export default function Loading() {
  return (
    <div className="animate-pulse" role="status">
      <span className="sr-only">Loading player profile…</span>
      <div className="h-3.5 w-28 bg-paper-deep" />
      <div className="mt-8 h-3 w-40 bg-paper-deep" />
      <div className="mt-3 h-11 w-80 max-w-full bg-paper-deep sm:h-14" />
      <div className="mt-4 h-5 w-48 bg-paper-deep" />
      <div className="mt-8 grid grid-cols-4 gap-x-4 gap-y-5 border-t-[1.5px] border-b border-ink py-4 lg:grid-cols-8">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="space-y-2">
            <div className="h-2.5 w-10 bg-paper-deep" />
            <div className="h-5 w-14 max-w-full bg-paper-deep" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Loading() {
  return (
    <div role="status" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      {/* Page header */}
      <div className="h-3 w-36 bg-paper-deep" />
      <div className="mt-3.5 h-11 sm:h-14 w-72 max-w-full bg-paper-deep" />
      <div className="mt-4 h-5 w-96 max-w-full bg-paper-deep" />
      {/* Ruled rows */}
      <div className="mt-10 border-t-[1.5px] border-rule">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-rule py-3.5">
            <div className="h-6 w-8 bg-paper-deep" />
            <div className="h-5 w-48 max-w-[50%] bg-paper-deep" />
            <div className="ml-auto h-4 w-12 bg-paper-deep" />
          </div>
        ))}
      </div>
    </div>
  );
}

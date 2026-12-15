export default function Loading() {
  return (
    <div
      className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pb-24 pt-8 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Loading ApexPulse workbench"
    >
      <div className="flex flex-col gap-3">
        <div className="h-6 w-48 animate-pulse rounded-full bg-well" />
        <div className="h-12 w-full max-w-2xl animate-pulse rounded-2xl bg-well" />
        <div className="h-5 w-full max-w-xl animate-pulse rounded-xl bg-well" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="double-bezel-shell">
            <div className="double-bezel-core h-36 animate-pulse bg-well/60 p-4" />
          </div>
        ))}
      </div>
      <div className="double-bezel-shell">
        <div className="double-bezel-core h-80 animate-pulse bg-well/50 p-6" />
      </div>
    </div>
  );
}

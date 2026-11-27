/** Shown while the result loads: the shape of the result screen, without spinners. */
export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading the audit result">
      <div className="h-5 w-48 rounded bg-sunken" />
      <div className="h-8 w-full max-w-xl rounded bg-sunken" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="h-16 rounded-md bg-sunken" />
        ))}
      </div>
      <div className="h-64 rounded-lg bg-sunken" />
    </div>
  );
}

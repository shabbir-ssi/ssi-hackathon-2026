/**
 * Loading placeholders. A sunken block with a soft sweep (`.skeleton` in globals.css; still under reduced
 * motion). Hidden from screen readers: the surrounding region should announce its own busy state.
 */
export function Skeleton({ className = "h-4 w-full" }: { className?: string }) {
  return <span aria-hidden className={`skeleton block rounded-md ${className}`} />;
}

/** A few lines of placeholder text, the last one shorter, as a paragraph would end. */
export function SkeletonText({ lines = 3 }: { lines?: number }) {
  return (
    <span aria-hidden className="block space-y-2">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={`h-3.5 ${i === lines - 1 ? "w-3/5" : "w-full"}`} />
      ))}
    </span>
  );
}

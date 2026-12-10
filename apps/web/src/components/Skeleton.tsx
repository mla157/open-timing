import './skeleton.css';

/** A shimmering placeholder block while data loads. Purely decorative. */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={className === undefined ? 'skeleton' : `skeleton ${className}`}
    />
  );
}

/** Placeholder rows for a table or list that is loading. */
export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="skeleton-rows">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="skeleton--row" />
      ))}
    </div>
  );
}

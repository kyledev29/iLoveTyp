/** The one loading effect used for imports. A failed one stops and turns red. */
export function Spinner({ label, failed, size = 40 }: { label: string; failed?: boolean; size?: number }) {
  return (
    <span role="img" aria-label={label} className="flex shrink-0">
      <svg width={size} height={size} viewBox="0 0 36 36" className={failed ? "" : "animate-spin"} aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-line" />
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" strokeLinecap="round" pathLength={100} strokeDasharray={failed ? "100" : "25 100"} stroke="currentColor" className={failed ? "text-danger" : "text-accent"} />
      </svg>
    </span>
  );
}

/** Circular progress on a project icon; spins when the amount of work is unknown. */
export function ProgressRing({ value, failed, label, small }: { value: number | null; failed?: boolean; label: string; small?: boolean }) {
  const size = small ? 24 : 48;
  const arc = failed ? 100 : value === null ? 25 : Math.round(Math.min(1, value) * 100);
  return (
    <span role="progressbar" aria-label={label} aria-valuenow={value === null || failed ? undefined : arc} className="relative flex shrink-0 items-center justify-center">
      <svg width={size} height={size} viewBox="0 0 36 36" className={value === null && !failed ? "animate-spin" : "-rotate-90"} aria-hidden="true">
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" className="stroke-line" />
        <circle cx="18" cy="18" r="15" fill="none" strokeWidth="4" strokeLinecap="round" pathLength={100} strokeDasharray={`${arc} 100`} stroke="currentColor" className={failed ? "text-danger" : "text-accent"} />
      </svg>
      {!small && value !== null && !failed && <span className="absolute text-[10px] font-semibold">{arc}%</span>}
    </span>
  );
}

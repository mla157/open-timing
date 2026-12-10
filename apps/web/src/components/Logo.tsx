/** The brand mark: a stopwatch. Decorative; the wordmark next to it carries the name. */
export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg
      className="logo"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 10v3.5l2.5 2" />
      <path d="M9.5 2h5" />
      <path d="M12 2v3" />
      <path d="M18.5 6.5 20 5" />
    </svg>
  );
}

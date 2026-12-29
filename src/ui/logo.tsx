/** A margin line and a highlighter stroke, meeting as an L. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect
        x="0.5"
        y="0.5"
        width="31"
        height="31"
        rx="7.5"
        fill="#171b2b"
        stroke="light-dark(#171b2b, #3a4056)"
      />
      <path d="M11 8v16" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      <path d="M11 24h12" stroke="#ffe04a" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

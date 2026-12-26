/** The comma from `public/favicon.svg`, without its background, in the colors of the current theme. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="344 254 336 516" aria-hidden="true" className={className}>
      <path fill="var(--text-primary)" d="M673 463A167 167 0 1 0 499 588Z" />
      <path fill="var(--semantic-income)" d="M678 500A267 267 0 0 1 384 767A205 205 0 0 0 511 620Z" />
    </svg>
  );
}

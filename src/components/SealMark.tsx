/**
 * The site's seal mark: a ring with "DB" and a short red rule, drawn in the
 * current text colour so it works on paper and on ink. The app icons and
 * favicon (public/icons, src/app/favicon.ico) are pictures of the same mark.
 */
export default function SealMark({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className={className}>
      <circle cx="32" cy="32" r="28" fill="none" stroke="currentColor" strokeWidth="4" />
      <text
        x="32"
        y="39"
        textAnchor="middle"
        fontSize="22"
        fontWeight="600"
        fill="currentColor"
        className="font-serif"
      >
        DB
      </text>
      <rect x="23" y="44" width="18" height="3.5" className="fill-accent" />
    </svg>
  );
}

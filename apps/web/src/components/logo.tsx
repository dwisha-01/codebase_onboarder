/** The app mark: one file importing two others, like a tiny dependency map. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 28 28" className={className} aria-hidden="true">
      <rect width="28" height="28" rx="6" fill="var(--primary)" />
      <path
        d="M9 9 L19.5 12.5 M9 9 L12 20"
        fill="none"
        stroke="var(--primary-foreground)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="9" cy="9" r="3" fill="#f2c94c" />
      <circle cx="19.5" cy="12.5" r="2.5" fill="var(--primary-foreground)" />
      <circle cx="12" cy="20" r="2.5" fill="var(--primary-foreground)" />
    </svg>
  );
}

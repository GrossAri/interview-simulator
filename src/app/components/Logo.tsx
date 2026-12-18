// The app's mark: an amber tile with a microphone. Used in the top bar and on the sign-in page.
export default function Logo({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex items-center justify-center rounded-sm bg-accent"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" width={size * 0.55} height={size * 0.55} fill="none" stroke="var(--canvas)" strokeWidth={2} strokeLinecap="round">
        <rect x="9" y="3" width="6" height="11" rx="3" fill="var(--canvas)" stroke="none" />
        <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
      </svg>
    </span>
  );
}

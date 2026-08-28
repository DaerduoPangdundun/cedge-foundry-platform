export function RobotAvatar({ className = "" }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={`agent-studio__robot-avatar ${className}`}
      focusable="false"
      viewBox="0 0 24 24"
    >
      <rect x="6.2" y="8" width="11.6" height="9.8" rx="2" />
      <path d="M12 8V5.2" />
      <circle cx="9.7" cy="12.3" r="1" />
      <circle cx="14.3" cy="12.3" r="1" />
      <path d="M9.5 15h5" />
      <path d="M4.7 11.2v3.4M19.3 11.2v3.4" />
      <path d="M9.5 5.2h5" />
    </svg>
  );
}

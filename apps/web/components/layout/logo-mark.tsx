export function LogoMark({ className = 'size-8' }: { className?: string }): React.ReactNode {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="10" fill="#0c3f48" />
      <rect x="6" y="7" width="7" height="18" rx="2.5" fill="#ffffff" />
      <rect x="16" y="7" width="10" height="7" rx="2.5" fill="#ffb020" />
      <rect x="16" y="18" width="10" height="7" rx="2.5" fill="#3ee0c5" />
    </svg>
  );
}

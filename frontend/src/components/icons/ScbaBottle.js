// SCBA bottle: tilted cylinder with a valve / neck — hand-drawn SVG, takes lucide-style className
export const ScbaBottle = ({ className = 'h-4 w-4', ...rest }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...rest}>
    <g transform="rotate(-40 12 12)">
      <rect x="8.5" y="7" width="7" height="14" rx="3.5" />
      <path d="M10.5 7V5.5h3V7" />
      <path d="M12 5.5V3.5" />
      <path d="M10 3.5h4" />
      <path d="M15.5 10.5h2" />
    </g>
  </svg>
);

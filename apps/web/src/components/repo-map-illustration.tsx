/**
 * Decorative sketch for the home page: a small repository drawn as a map, with the entry file
 * marked "start here". Hidden from screen readers; the text beside it says the same thing.
 */
export function RepoMapIllustration({ className }: { className?: string }) {
  const nodes = [
    { x: 24, y: 128, w: 118, label: 'src/server.ts', start: true },
    { x: 184, y: 58, w: 124, label: 'routes/notes' },
    { x: 184, y: 128, w: 124, label: 'routes/health' },
    { x: 184, y: 198, w: 124, label: 'middleware/auth' },
    { x: 352, y: 92, w: 124, label: 'services/notes' },
    { x: 352, y: 198, w: 124, label: 'utils/logger' },
    { x: 352, y: 268, w: 124, label: 'db/memory-store' },
  ];
  const H = 30;
  const mid = (i: number) => nodes[i]!.y + H / 2;
  const right = (i: number) => nodes[i]!.x + nodes[i]!.w;
  const edge = (a: number, b: number) => {
    const x1 = right(a);
    const y1 = mid(a);
    const x2 = nodes[b]!.x;
    const y2 = mid(b);
    const c = (x2 - x1) / 2;
    return `M${x1} ${y1} C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
  };
  const path = [
    [0, 1],
    [1, 4],
  ];
  const rest = [
    [0, 2],
    [0, 3],
    [3, 5],
    [3, 6],
  ];
  return (
    <svg
      viewBox="0 0 492 320"
      className={className}
      aria-hidden="true"
      fontFamily="var(--font-mono)"
      fontSize="11.5"
    >
      <defs>
        <pattern id="map-grid" width="18" height="18" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="var(--border)" />
        </pattern>
      </defs>
      <rect width="492" height="320" rx="10" fill="url(#map-grid)" />
      {rest.map(([a, b]) => (
        <path
          key={`${a}-${b}`}
          d={edge(a!, b!)}
          fill="none"
          stroke="var(--input)"
          strokeWidth="1.2"
        />
      ))}
      {path.map(([a, b]) => (
        <path
          key={`${a}-${b}`}
          d={edge(a!, b!)}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="2.2"
        />
      ))}
      {nodes.map((n) => (
        <g key={n.label}>
          <rect
            x={n.x}
            y={n.y}
            width={n.w}
            height={H}
            rx="5"
            fill={n.start ? 'var(--accent)' : 'var(--card)'}
            stroke={n.start ? 'var(--primary)' : 'var(--input)'}
            strokeWidth={n.start ? 2 : 1}
          />
          <text x={n.x + 10} y={n.y + 19} fill="var(--foreground)">
            {n.label}
          </text>
        </g>
      ))}
      <g transform="translate(24 92)">
        <rect width="78" height="22" rx="4" fill="#f2c94c" />
        <text
          x="9"
          y="15"
          fill="#3a2c05"
          fontFamily="var(--font-sans)"
          fontSize="12"
          fontWeight="600"
        >
          Start here
        </text>
        <path d="M14 22 L20 30 L26 22 Z" fill="#f2c94c" />
      </g>
    </svg>
  );
}

import { cn } from "@/shared/lib/utils";

/** Saját, kitalált rúnajelek (nem valós írásrendszer, nem védett játékjel). */
const glyphs = [
  "M-4 -6 L4 -6 M0 -6 L0 6 M-4 2 L4 6",
  "M-4 6 L0 -6 L4 6 M-2 1 L2 1",
  "M-4 -6 L4 6 M4 -6 L-4 6 M-4 0 L4 0",
  "M-3 -6 L-3 6 L3 2 L-3 -2",
  "M-4 -2 A4 4 0 1 1 4 -2 M0 2 L0 6",
  "M-4 6 L-4 -6 L4 -2 L-4 2",
];

function point(r: number, deg: number): [string, string] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [(r * Math.cos(a)).toFixed(1), (r * Math.sin(a)).toFixed(1)];
}

function triangle(rot: number) {
  return [0, 120, 240].map((d) => point(140, d + rot).join(",")).join(" ");
}

/**
 * Arkán rúnakör: forgó rúnagyűrűk, ki- és visszarajzolódó hexagram, lüktető rubin és zafír csúcsok.
 * Tisztán SVG + CSS-animáció (globals.css, `kg-sigil-*`), szerverkomponens; csökkentett mozgásnál áll.
 */
export function ArcaneSigil({ id, className }: { id: string; className?: string }) {
  const ticks = Array.from({ length: 72 }, (_, i) => i * 5);

  return (
    <svg
      viewBox="-200 -200 400 400"
      aria-hidden="true"
      focusable="false"
      className={cn("overflow-visible", className)}
    >
      <defs>
        <filter id={`${id}-glow`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.4" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id={`${id}-core`}>
          <stop offset="0" stopColor="#fff6d8" />
          <stop offset=".5" stopColor="#ff6a4a" />
          <stop offset="1" stopColor="#9a1a2c" />
        </radialGradient>
      </defs>
      <g
        filter={`url(#${id}-glow)`}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <g className="kg-sigil-spin" style={{ "--t": "90s" } as React.CSSProperties}>
          <circle r="190" strokeWidth="2" />
          <circle r="182" strokeWidth=".8" />
          <g strokeWidth="1">
            {ticks.map((a) => (
              <line
                key={a}
                x1="0"
                y1={a % 30 === 0 ? -174 : -182}
                x2="0"
                y2="-190"
                transform={`rotate(${a})`}
              />
            ))}
          </g>
        </g>
        <g
          className="kg-sigil-spin"
          data-reverse=""
          style={{ "--t": "60s" } as React.CSSProperties}
          strokeWidth="1.5"
        >
          {Array.from({ length: 24 }, (_, i) => (
            <path
              key={i}
              d={glyphs[(i * 5) % glyphs.length]}
              transform={`rotate(${i * 15}) translate(0 -165)`}
            />
          ))}
        </g>
        <circle r="150" strokeWidth="1.2" strokeDasharray="1 7" />
        <g className="kg-sigil-draw" strokeWidth="1.6">
          <polygon pathLength={100} points={triangle(0)} />
          <polygon pathLength={100} points={triangle(60)} />
        </g>
        <g
          className="kg-sigil-spin"
          style={{ "--t": "40s" } as React.CSSProperties}
          strokeWidth="1.1"
        >
          <circle r="96" />
          <rect x="-65" y="-65" width="130" height="130" />
          <rect x="-65" y="-65" width="130" height="130" transform="rotate(45)" />
        </g>
        <g
          className="kg-sigil-spin"
          data-reverse=""
          style={{ "--t": "24s" } as React.CSSProperties}
          strokeWidth="1"
        >
          <circle r="40" strokeDasharray="6 4" />
        </g>
        <g stroke="none">
          {Array.from({ length: 6 }, (_, j) => {
            const [x, y] = point(140, j * 60);
            return (
              <path
                key={j}
                className="kg-sigil-node"
                style={{ "--d": `${(j * 0.4).toFixed(1)}s` } as React.CSSProperties}
                fill={j % 2 ? "#6aa6ff" : "#ff5a4a"}
                d="M0 -8 L5.5 0 L0 8 L-5.5 0Z"
                transform={`translate(${x} ${y})`}
              />
            );
          })}
          <path d="M0 -22 L15 0 L0 22 L-15 0Z" fill={`url(#${id}-core)`} />
        </g>
      </g>
    </svg>
  );
}

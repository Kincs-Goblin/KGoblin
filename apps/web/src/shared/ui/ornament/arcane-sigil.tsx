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

function point(r: number, deg: number): [number, number] {
  const a = ((deg - 90) * Math.PI) / 180;
  return [r * Math.cos(a), r * Math.sin(a)];
}

function triangle(rot: number) {
  return [0, 120, 240]
    .map((d) =>
      point(140, d + rot)
        .map((v) => v.toFixed(1))
        .join(","),
    )
    .join(" ");
}

type LayerProps = {
  children: React.ReactNode;
  glowId?: string;
  /** Forgási periódus (a CSS 1,6-tal szorozza); hiányában a réteg áll. */
  spin?: string;
  reverse?: boolean;
  /** A réteg középről körbefordulva rajzolódik ki és tűnik el (`clip-path`); az érték a késleltetés. */
  sweep?: string;
  strokeWidth?: number;
};

/**
 * Egy réteg a rúnakörből: teljes méretű SVG ugyanazzal a nézettel. A forgás a réteg egészén fut
 * (`transform` a HTML-szintű SVG-n), így a tartalma egyszer raszterizálódik, és a kompozitor forgatja;
 * az SVG-n belüli csoportok animálása minden képkockán layoutot és festést kérne.
 */
function Layer({ children, glowId, spin, reverse, sweep, strokeWidth }: LayerProps) {
  return (
    <svg
      viewBox="-200 -200 400 400"
      focusable="false"
      className={cn("kg-sigil-layer", spin && "kg-sigil-spin", sweep && "kg-sigil-sweep")}
      data-reverse={reverse ? "" : undefined}
      style={
        spin || sweep ? ({ "--t": spin, animationDelay: sweep } as React.CSSProperties) : undefined
      }
    >
      <g
        filter={glowId ? `url(#${glowId})` : undefined}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={strokeWidth}
      >
        {children}
      </g>
    </svg>
  );
}

/**
 * Arkán rúnakör: forgó rúnagyűrűk, ki- és visszarajzolódó hexagram, lüktető rubin és zafír csúcsok.
 * Tisztán SVG + CSS-animáció (globals.css, `kg-sigil-*`), szerverkomponens. A forgó gyűrűk, a
 * kirajzolódó háromszögek, a lüktető csúcsok és az álló részek külön rétegek, és mind kompozitált
 * tulajdonságot animálnak (`transform`, `opacity`, `clip-path`).
 */
export function ArcaneSigil({ id, className }: { id: string; className?: string }) {
  const ticks = Array.from({ length: 72 }, (_, i) => i * 5);
  const glow = `${id}-glow`;

  return (
    <span aria-hidden="true" className={cn("kg-sigil", className)}>
      <svg width="0" height="0" focusable="false" className="absolute">
        <defs>
          <filter id={glow} x="-20%" y="-20%" width="140%" height="140%">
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
      </svg>

      <Layer glowId={glow} spin="90s">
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
      </Layer>

      <Layer glowId={glow} spin="60s" reverse strokeWidth={1.5}>
        {Array.from({ length: 24 }, (_, i) => (
          <path
            key={i}
            d={glyphs[(i * 5) % glyphs.length]}
            transform={`rotate(${i * 15}) translate(0 -165)`}
          />
        ))}
      </Layer>

      <Layer glowId={glow}>
        <circle r="150" strokeWidth="1.2" strokeDasharray="1 7" />
        <path d="M0 -22 L15 0 L0 22 L-15 0Z" stroke="none" fill={`url(#${id}-core)`} />
      </Layer>

      {/* A hexagram két háromszöge egymáshoz képest fél ciklussal eltolva rajzolódik ki. */}
      <Layer glowId={glow} sweep="0s" strokeWidth={1.6}>
        <polygon points={triangle(0)} />
      </Layer>
      <Layer glowId={glow} sweep="-7s" strokeWidth={1.6}>
        <polygon points={triangle(60)} />
      </Layer>

      <Layer glowId={glow} spin="40s" strokeWidth={1.1}>
        <circle r="96" />
        <rect x="-65" y="-65" width="130" height="130" />
        <rect x="-65" y="-65" width="130" height="130" transform="rotate(45)" />
      </Layer>

      <Layer glowId={glow} spin="24s" reverse strokeWidth={1}>
        <circle r="40" strokeDasharray="6 4" />
      </Layer>

      {Array.from({ length: 6 }, (_, j) => {
        const [x, y] = point(140, j * 60);
        return (
          <svg
            key={j}
            viewBox="-6 -9 12 18"
            focusable="false"
            className="kg-sigil-node"
            style={
              {
                left: `${((x + 200) / 4).toFixed(2)}%`,
                top: `${((y + 200) / 4).toFixed(2)}%`,
                "--d": `${(j * 0.4).toFixed(1)}s`,
                color: j % 2 ? "#6aa6ff" : "#ff5a4a",
              } as React.CSSProperties
            }
          >
            <path d="M0 -8 L5.5 0 L0 8 L-5.5 0Z" fill="currentColor" />
          </svg>
        );
      })}
    </span>
  );
}

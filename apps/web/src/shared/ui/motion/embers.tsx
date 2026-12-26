"use client";

import { useEffect, useRef, useState } from "react";

import { SPARKS_EVENT, type SparksDetail } from "./sparks";

/** Egy felszálló parázs CSS-paraméterei (a kliens sorsolja, a CSS animálja). */
type Ember = {
  left: number;
  size: number;
  rise: number;
  delay: number;
  sway: number;
  life: number;
  blue: boolean;
};

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  blue: boolean;
};

/** 700px alatt (mobilon) nincs parázs és robbanás. */
const MIN_WIDTH = 700;

function spawnEmbers(width: number): Ember[] {
  // Minden parázs külön CSS-animáció, és mindegyik újraszámolódik minden fő szálas képkockán (pl. kártya-
  // hover közben), ezért legfeljebb 40 van.
  return Array.from({ length: Math.min(40, Math.round(width / 40)) }, () => {
    const rise = 35 + Math.random() * 105;
    return {
      left: Math.random() * 100,
      size: 5 + Math.random() * 15,
      rise,
      delay: -Math.random() * rise,
      sway: 6 + Math.random() * 14,
      life: 0.35 + Math.random() * 0.55,
      blue: Math.random() < 0.3,
    };
  });
}

/**
 * Felszálló parázs- és manaszikrák a képernyőn, plusz a lebegő tárgyak kattintásos szikra-robbanása
 * (`SPARKS_EVENT`). A parazsak HTML-elemek kompozitált CSS-animációval (globals.css `.kg-ember`), így
 * nyugalomban nincs fő szálas képkocka; egy folyamatos rAF-hurok minden képkockán az oldal összes
 * animált elemének stílusát újraszámoltatná. A canvas csak egy robbanás idejére fut. Csak 700px felett;
 * a rendszer mozgásbeállításától függetlenül (ADR-0022).
 */
export function Embers() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [embers, setEmbers] = useState<Ember[]>([]);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;

    let w = 0;
    let h = 0;
    const sparks: Spark[] = [];
    let frame = 0;
    let running = false;

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      // A szikrák puha fénypontok: 1x felbontás is elég (a pixelsűrűséget nem követjük).
      cv.width = w;
      cv.height = h;
      setEmbers(w >= MIN_WIDTH ? spawnEmbers(w) : []);
    };

    const dot = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    };
    const tick = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.globalCompositeOperation = "lighter";
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k]!;
        s.x += s.vx;
        s.y += s.vy;
        s.vx *= 0.975;
        s.vy = s.vy * 0.975 + 0.035;
        s.life -= 0.009;
        if (s.life <= 0) {
          sparks.splice(k, 1);
          continue;
        }
        dot(
          s.x,
          s.y,
          s.r * 4,
          `rgba(${s.blue ? "120,175,255" : "255,140,70"},${(s.life * 0.3).toFixed(3)})`,
        );
        dot(s.x, s.y, s.r, `rgba(${s.blue ? "220,235,255" : "255,230,170"},${s.life.toFixed(3)})`);
      }
      ctx.globalCompositeOperation = "source-over";
      if (sparks.length > 0) {
        frame = requestAnimationFrame(tick);
      } else {
        running = false;
      }
    };

    const onSparks = (e: Event) => {
      if (w < MIN_WIDTH) return;
      const { x, y, tone } = (e as CustomEvent<SparksDetail>).detail;
      for (let k = 0; k < 34; k++) {
        const a = Math.random() * Math.PI * 2;
        const v = 0.8 + Math.random() * 2.8;
        sparks.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v - 0.8,
          r: 0.8 + Math.random() * 2.2,
          life: 1,
          blue: tone === "sapphire" ? Math.random() < 0.85 : Math.random() < 0.15,
        });
      }
      if (!running) {
        running = true;
        frame = requestAnimationFrame(tick);
      }
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener(SPARKS_EVENT, onSparks);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener(SPARKS_EVENT, onSparks);
    };
  }, []);

  return (
    <>
      <div aria-hidden="true" className="kg-embers">
        {embers.map((e, i) => (
          <span
            key={i}
            className="kg-ember"
            data-tone={e.blue ? "mana" : "fire"}
            style={
              {
                left: `${e.left.toFixed(2)}%`,
                width: `${e.size.toFixed(1)}px`,
                "--rise": `${e.rise.toFixed(1)}s`,
                "--delay": `${e.delay.toFixed(1)}s`,
                "--life": e.life.toFixed(2),
                "--sway": `${e.sway.toFixed(1)}px`,
              } as React.CSSProperties
            }
          />
        ))}
      </div>
      <canvas ref={ref} aria-hidden="true" className="kg-embers" />
    </>
  );
}

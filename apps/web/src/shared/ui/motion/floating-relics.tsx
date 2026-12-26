"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

import { emitSparks, type SparkTone } from "./sparks";

/** Alapkép, fölötte opcionális szikra-réteg (a szikrapontok JSON-adatfájlja). */
export type Relic = { src: string; sparks?: string; tone: SparkTone };

/**
 * Egy szikrapont a tárgy képén: hely és méret a kép szélességének/magasságának %-ában, színes fényudvar
 * pislákoló maggal, két tengelyen eltérő ütemű sodródással.
 */
type Spark = {
  x: number;
  y: number;
  size: number;
  core: number;
  halo: string;
  color: string;
  dx: number;
  dy: number;
  tx: number;
  ty: number;
  tw: number;
  d: number;
};

/** Ugyanazt az adatfájlt több tárgy is használja; egyszer töltjük le. */
const sparkCache = new Map<string, Promise<Spark[]>>();

function loadSparks(url: string): Promise<Spark[]> {
  let pending = sparkCache.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((res) => (res.ok ? (res.json() as Promise<{ dots: Spark[] }>) : { dots: [] }))
      .then((data) => data.dots)
      .catch(() => []);
    sparkCache.set(url, pending);
  }
  return pending;
}

/**
 * A szikrák HTML-elemként, csak `transform`/`opacity` CSS-animációval: így a kompozitoron futnak.
 * Képként betöltött SVG belső animációja minden képkockán a fő szálon festene.
 */
function RelicSparks({ url }: { url: string }) {
  const [sparks, setSparks] = useState<Spark[]>([]);

  useEffect(() => {
    let alive = true;
    void loadSparks(url).then((dots) => {
      if (alive) setSparks(dots);
    });
    return () => {
      alive = false;
    };
  }, [url]);

  if (sparks.length === 0) return null;

  return (
    <span className="kg-relic-sparks">
      {sparks.map((s, i) => (
        <span
          key={i}
          className="kg-spark"
          style={
            {
              left: `${s.x}%`,
              top: `${s.y}%`,
              "--size": `${s.size}%`,
              "--halo": s.halo,
              "--dx": `${s.dx}%`,
              "--dy": `${s.dy}%`,
              "--tx": `${s.tx}s`,
              "--ty": `${s.ty}s`,
              "--d": `${s.d}s`,
            } as React.CSSProperties
          }
        >
          <i
            style={
              {
                width: `${s.core}%`,
                height: `${s.core}%`,
                background: s.color,
              } as React.CSSProperties
            }
          />
        </span>
      ))}
    </span>
  );
}

type Slot = {
  side: "l" | "r";
  /** Függőleges hely a lap magasságának százalékában. */
  top: number;
  size: string;
  /** Parallax-arány: mennyivel tér el a görgetéstől. */
  speed: number;
  dur: number;
  delay: number;
  /**
   * 1280 px alatt is látszik. Ott legfeljebb négy tárgy van, egyenletesen elosztva a lap hosszán (a rövid
   * lapon kevesebb), felváltva a két oldalon; a többi csak széles képernyőn.
   */
  compact?: boolean;
};

const slots: Slot[] = [
  // A legfelső tárgyat a parallax felfelé tolja, ezért lejjebb indul, hogy ne csússzon a fejléc alá.
  {
    side: "r",
    top: 6,
    size: "clamp(80px, 8vw, 140px)",
    speed: 0.28,
    dur: 10.5,
    delay: 0,
    compact: true,
  },
  { side: "l", top: 9, size: "clamp(70px, 6.5vw, 112px)", speed: 0.2, dur: 12.8, delay: -3 },
  {
    side: "l",
    top: 19,
    size: "clamp(80px, 7vw, 124px)",
    speed: 0.3,
    dur: 13.5,
    delay: -1,
    compact: true,
  },
  {
    side: "r",
    top: 27,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.24,
    dur: 11.2,
    delay: -5,
  },
  {
    side: "l",
    top: 37,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.26,
    dur: 12,
    delay: -2,
  },
  {
    side: "r",
    top: 46,
    size: "clamp(70px, 6vw, 108px)",
    speed: 0.3,
    dur: 14.2,
    delay: -4,
    compact: true,
  },
  {
    side: "l",
    top: 55,
    size: "clamp(64px, 5.5vw, 96px)",
    speed: 0.22,
    dur: 12,
    delay: -6,
  },
  {
    side: "r",
    top: 64,
    size: "clamp(76px, 6.5vw, 116px)",
    speed: 0.26,
    dur: 13.2,
    delay: -2.5,
  },
  {
    side: "l",
    top: 73,
    size: "clamp(84px, 7.5vw, 130px)",
    speed: 0.28,
    dur: 13.5,
    delay: -1.5,
  },
  {
    side: "r",
    top: 82,
    size: "clamp(70px, 6vw, 108px)",
    speed: 0.22,
    dur: 12.3,
    delay: -3.5,
  },
  {
    side: "l",
    top: 91,
    size: "clamp(76px, 6.5vw, 116px)",
    speed: 0.26,
    dur: 11.7,
    delay: -3,
    compact: true,
  },
];

/** Keskeny kijelzőn ennyi lapmagasság jut egy tárgyra (rövid lapon így kevesebb tárgy van). */
const COMPACT_SPACING = 850;
const COMPACT_QUERY = "(max-width: 1279px)";

/** Legfeljebb ennyi pixelt tér ki a tárgy a kurzor elől, hogy rá lehessen kattintani. */
const MAX_DODGE = 42;
const DODGE_RADIUS = 200;

/**
 * Lebegő díszítő tárgyak (kövek, bájitalok) a pergamen margójában. A lebegés CSS; a JS a parallaxot, az
 * egér elől való rugós kitérést és a kattintásra villanást adja, a rendszer mozgásbeállításától
 * függetlenül (ADR-0022).
 */
export function FloatingRelics({ relics }: { relics: Relic[] }) {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const els = Array.from(root.querySelectorAll<HTMLElement>(".kg-relic"));
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    const state = els.map(() => ({ cx: 0, cy: 0, ox: 0, oy: 0, kick: 0, css: "" }));
    let mx = -9999;
    let my = -9999;
    let frame = 0;

    // Keskeny kijelzőn a kompakt tárgyakból annyi látszik, amennyi a lap hosszán ritkásan elfér, egyenletes
    // közökkel; a többi rejtve marad.
    const compactEls = els.filter((el) => el.hasAttribute("data-compact"));
    const layoutCompact = () => {
      const compact = window.matchMedia(COMPACT_QUERY).matches;
      const count = Math.min(
        compactEls.length,
        Math.max(1, Math.round(root.offsetHeight / COMPACT_SPACING)),
      );
      compactEls.forEach((el, i) => {
        const shown = !compact || i < count;
        el.toggleAttribute("data-compact-hidden", !shown);
        if (compact && shown) {
          el.style.setProperty("--compact-top", `${(((i + 0.5) / count) * 100).toFixed(1)}%`);
        }
      });
    };

    const measure = () => {
      els.forEach((el, i) => {
        const prev = el.style.transform;
        el.style.transform = "none";
        const r = el.getBoundingClientRect();
        state[i]!.cx = r.left + r.width / 2;
        state[i]!.cy = r.top + window.scrollY + r.height / 2;
        el.style.transform = prev;
      });
    };

    /** Kiírja a tárgyak helyzetét; a visszatérési érték a legnagyobb rugós elmozdulás ebben a lépésben. */
    const update = () => {
      const y = window.scrollY;
      const vh = window.innerHeight;
      let moved = 0;
      els.forEach((el, i) => {
        const s = state[i]!;
        const par = (s.cy - (y + vh / 2)) * Number(el.dataset.speed);
        let tx = 0;
        let ty = 0;
        const dx = s.cx - mx;
        const dy = s.cy - y + par - my;
        const d = Math.hypot(dx, dy);
        if (d < DODGE_RADIUS) {
          const k = 1 - d / DODGE_RADIUS;
          const push = k * k * MAX_DODGE;
          tx = (dx / (d || 1)) * push;
          ty = (dy / (d || 1)) * push;
        }
        const stepX = (tx - s.ox) * 0.045;
        const stepY = (ty - s.oy) * 0.045;
        s.ox += stepX;
        s.oy += stepY;
        s.kick = s.kick < 0.05 ? 0 : s.kick * 0.96;
        moved = Math.max(moved, Math.abs(stepX), Math.abs(stepY), s.kick);
        const css = `translate3d(${s.ox.toFixed(1)}px, ${(par + s.oy - s.kick).toFixed(1)}px, 0) rotate(${(s.ox * 0.25).toFixed(2)}deg)`;
        // Változatlan értéket nem írunk vissza, hogy ne érvénytelenítsük feleslegesen a stílust.
        if (css !== s.css) {
          el.style.transform = css;
          s.css = css;
        }
      });
      return moved;
    };

    // A hurok csak addig fut, amíg valami mozog (kurzor, görgetés, rugózás, kattintás); ha a rugók
    // beálltak, megáll, és a következő esemény indítja újra. Nyugalomban így nincs képkockánkénti
    // stílusírás a tárgyakon.
    let running = false;
    let lastEvent = 0;
    const loop = () => {
      const moved = update();
      if (moved < 0.02 && performance.now() - lastEvent > 200) {
        running = false;
        return;
      }
      frame = requestAnimationFrame(loop);
    };
    const wake = () => {
      lastEvent = performance.now();
      if (running) return;
      running = true;
      frame = requestAnimationFrame(loop);
    };
    const onMove = (e: PointerEvent) => {
      mx = e.clientX;
      my = e.clientY;
      wake();
    };
    const onLeave = () => {
      mx = -9999;
      my = -9999;
      wake();
    };
    const onResize = () => {
      layoutCompact();
      measure();
      update();
    };

    layoutCompact();
    measure();
    update();
    // A lap magassága a betöltődő tartalommal változik (pl. Suspense), ezzel a kompakt elosztás is.
    const sizeObserver = new ResizeObserver(onResize);
    sizeObserver.observe(root);
    window.addEventListener("resize", onResize);
    window.addEventListener("load", onResize);
    window.addEventListener("scroll", wake, { passive: true });
    if (finePointer) {
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
    }

    // A képernyőn kívüli tárgyak szikrái szünetelnek: minden futó animáció iterációhatára fő szálas
    // képkockát kér, ami az összes animált elem stílusát újraszámolja.
    const visibility = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          (entry.target as HTMLElement).toggleAttribute("data-offscreen", !entry.isIntersecting);
        }
      },
      { rootMargin: "120px 0px" },
    );
    els.forEach((el) => visibility.observe(el));

    // A képernyő alatti tárgyak akkor gurulnak be, amikor odaér a görgetés.
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          delete (entry.target as HTMLElement).dataset.pending;
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    els.forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight) {
        el.dataset.pending = "";
        io.observe(el);
      }
    });

    // Kattintásra villanás, fénygyűrű és szikrák a tárgy színében.
    const cleanups = els.map((el, i) => {
      const fx = el.querySelector<HTMLElement>(".kg-relic-fx");
      if (!fx) return () => {};
      const onClick = () => {
        delete fx.dataset.zap;
        void fx.offsetWidth;
        fx.dataset.zap = "";
        const ring = document.createElement("span");
        ring.className = "kg-relic-ring";
        ring.addEventListener("animationend", () => ring.remove());
        fx.append(ring);
        state[i]!.kick = 26;
        wake();
        const r = fx.getBoundingClientRect();
        emitSparks({
          x: r.left + r.width / 2,
          y: r.top + r.height / 2,
          tone: el.dataset.tone === "sapphire" ? "sapphire" : "ruby",
        });
      };
      const onEnd = (e: AnimationEvent) => {
        if (e.animationName === "kg-zap") delete fx.dataset.zap;
      };
      fx.addEventListener("click", onClick);
      fx.addEventListener("animationend", onEnd);
      return () => {
        fx.removeEventListener("click", onClick);
        fx.removeEventListener("animationend", onEnd);
      };
    });

    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      io.disconnect();
      visibility.disconnect();
      cleanups.forEach((fn) => fn());
      window.removeEventListener("resize", onResize);
      window.removeEventListener("load", onResize);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", wake);
      document.documentElement.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  if (relics.length === 0) return null;

  return (
    <div ref={rootRef} aria-hidden="true" className="kg-relics">
      {slots.map((slot, i) => {
        const relic = relics[i % relics.length]!;
        const left = slot.side === "l";
        return (
          <div
            key={`${slot.side}-${slot.top}`}
            className="kg-relic"
            data-side={slot.side}
            data-tone={relic.tone}
            data-speed={slot.speed}
            data-compact={slot.compact ? "" : undefined}
            style={
              { "--relic-top": `${slot.top}%`, "--relic-size": slot.size } as React.CSSProperties
            }
          >
            <div
              className="kg-relic-roll"
              style={
                {
                  "--from": left ? "-120px" : "120px",
                  "--spin": left ? "-60deg" : "60deg",
                } as React.CSSProperties
              }
            >
              <span className="kg-relic-fx">
                <span
                  className="kg-relic-bob"
                  style={
                    { "--dur": `${slot.dur}s`, "--delay": `${slot.delay}s` } as React.CSSProperties
                  }
                >
                  <span className="kg-relic-sway">
                    <Image
                      src={relic.src}
                      alt=""
                      width={420}
                      height={420}
                      unoptimized
                      draggable={false}
                      className="kg-relic-img"
                    />
                    {relic.sparks ? <RelicSparks url={relic.sparks} /> : null}
                  </span>
                </span>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
